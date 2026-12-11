import path from 'node:path';
import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {emptyUsage} from './usage.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {readJson} from './fsutil.js';
import {withUsageTransactions} from './usage-transactions.js';
import {migrateProject, migrateMission} from './memory-schema.js';

const MAX_BUDGET_RESERVATIONS_PER_DAY = 10_000;

function reservationsOf(value) {
  const reservations = value?._budget_reservations;
  if (reservations !== undefined && (!reservations || typeof reservations !== 'object' || Array.isArray(reservations))) {
    throw new ToolError('memory_integrity', 'Budget reservations have an invalid shape', {kind: 'budget_reservations_invalid'});
  }
  return Object.assign(Object.create(null), reservations || {});
}

function assertUsageSchema(value) {
  if (value && Number.isInteger(value.schema) && value.schema > SCHEMA_VERSIONS.usage) {
    throw new ToolError('memory_integrity', 'Daily usage schema is newer than this implementation supports', {kind: 'future_schema'});
  }
}

export async function reserveFilesystemBudgetReservation(memory, reservation, limits) {
  return withUsageTransactions(memory, async transactions => {
    const reserve = async () => {
      const file = path.join(memory.usageDir(), `${reservation.day}.json`);
      const daily = await readJson(file, null, {root: memory.root});
      assertUsageSchema(daily);
      const reservations = reservationsOf(daily);
      if (Object.hasOwn(reservations, reservation.id)) {
        if (JSON.stringify(reservations[reservation.id]) !== JSON.stringify(reservation)) throw new ToolError('idempotency_conflict', 'Budget reservation id was reused with different data');
        return {ok: true, idempotent: true};
      }
      if (Object.keys(reservations).length >= MAX_BUDGET_RESERVATIONS_PER_DAY) throw new ToolError('budget_reservations_full', 'Daily budget reservation ledger reached its fixed safety limit');
      const pending = Object.values(reservations);
      const project = reservation.scope === 'mission' ? await memory.readRecord(memory.projectFile(reservation.project_id), migrateProject) : null;
      const mission = reservation.scope === 'mission' ? await memory.readRecord(memory.missionFile(reservation.project_id, reservation.mission_id), migrateMission) : null;
      if (reservation.scope === 'mission' && !mission) throw new ToolError('mission_not_found', 'Mission not found');
      const reservedFor = (predicate, field) => pending.filter(predicate).reduce((sum, item) => sum + (item[field] || 0), 0);
      const checks = [
        ['daily_cost', limits.dailyCostUsd, daily?.cost_usd || 0, reservedFor(() => true, 'cost')],
        ...(reservation.scope === 'mission' ? [
          ['project_cost', limits.projectCostUsd, project?.usage_totals?.cost_usd || 0, reservedFor(item => item.project_id === reservation.project_id, 'cost')],
          ['mission_cost', limits.missionCostUsd, mission?.usage?.cost_usd || 0, reservedFor(item => item.project_id === reservation.project_id && item.mission_id === reservation.mission_id, 'cost')]
        ] : [])
      ];
      for (const [name, limit, used, reserved] of checks) if (limit != null && used + reserved + reservation.cost > limit) return {ok: false, denied: `${name}_limit`, used, reserved, requested: reservation.cost, max: limit};
      if (reservation.scope === 'mission') {
        const missionPending = pending.filter(item => item.project_id === reservation.project_id && item.mission_id === reservation.mission_id);
        const calls = mission.usage?.calls || 0;
        const tokens = mission.usage?.total_tokens || 0;
        const reservedCalls = missionPending.reduce((sum, item) => sum + (item.calls || 0), 0);
        const reservedTokens = missionPending.reduce((sum, item) => sum + (item.tokens || 0), 0);
        if (limits.missionCalls != null && calls + reservedCalls + reservation.calls > limits.missionCalls) return {ok: false, denied: 'mission_calls', used: calls, reserved: reservedCalls, requested: reservation.calls, max: limits.missionCalls};
        if (limits.missionTokens != null && tokens + reservedTokens + reservation.tokens > limits.missionTokens) return {ok: false, denied: 'mission_tokens', used: tokens, reserved: reservedTokens, requested: reservation.tokens, max: limits.missionTokens};
      }
      reservations[reservation.id] = reservation;
      await transactions.commit(`budget-reserve-${reservation.id}`, [{path: path.relative(memory.root, file), contents: {...(daily || emptyUsage()), _budget_reservations: reservations, schema: SCHEMA_VERSIONS.usage, day: reservation.day}}]);
      return {ok: true};
    };
    if (reservation.scope === 'mission') return memory.lockAt(memory.projectDir(reservation.project_id), reserve);
    return reserve();
  });
}

export async function updateFilesystemBudgetReservation(memory, id, update) {
  return withUsageTransactions(memory, async transactions => {
    if (!update?.day) return false;
    const file = path.join(memory.usageDir(), `${update.day}.json`);
    const daily = await readJson(file, null, {root: memory.root});
    assertUsageSchema(daily);
    const reservations = reservationsOf(daily);
    if (!Object.hasOwn(reservations, id)) return false;
    if (update.status) reservations[id] = {...reservations[id], status: update.status, updated_at: update.updated_at};
    else delete reservations[id];
    await transactions.commit(`budget-update-${id}-${crypto.randomUUID()}`, [{path: path.relative(memory.root, file), contents: {...(daily || emptyUsage()), _budget_reservations: reservations}}]);
    return true;
  });
}
