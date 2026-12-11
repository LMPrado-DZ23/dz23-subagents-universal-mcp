import {ToolError} from './errors.js';
import {emptyUsage} from './usage.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {migrateProject, migrateMission} from './memory-schema.js';

const MAX_BUDGET_RESERVATIONS_PER_DAY = 10_000;

function reservationsOf(value) {
  const reservations = value?._budget_reservations;
  if (reservations !== undefined && (!reservations || typeof reservations !== 'object' || Array.isArray(reservations))) {
    throw new ToolError('memory_integrity', 'Budget reservations have an invalid shape', {kind: 'budget_reservations_invalid'});
  }
  return Object.assign(Object.create(null), reservations || {});
}

export async function reserveSQLiteBudgetReservation(store, reservation, limits) {
  const reserve = () => store.transaction(() => {
    const daily = store.dailyUsageStored(reservation.day);
    const reservations = reservationsOf(daily);
    if (Object.hasOwn(reservations, reservation.id)) {
      if (JSON.stringify(reservations[reservation.id]) !== JSON.stringify(reservation)) throw new ToolError('idempotency_conflict', 'Budget reservation id was reused with different data');
      return {ok: true, idempotent: true};
    }
    if (Object.keys(reservations).length >= MAX_BUDGET_RESERVATIONS_PER_DAY) throw new ToolError('budget_reservations_full', 'Daily budget reservation ledger reached its fixed safety limit');
    const pending = Object.values(reservations);
    const missionRaw = reservation.scope === 'mission' ? store.read('missions', 'project_id = ? AND mission_id = ?', [reservation.project_id, reservation.mission_id]) : null;
    if (reservation.scope === 'mission' && !missionRaw) throw new ToolError('mission_not_found', 'Mission not found');
    const mission = missionRaw && migrateMission(missionRaw);
    const projectRaw = reservation.scope === 'mission' ? store.read('projects', 'project_id = ?', [reservation.project_id]) : null;
    const project = projectRaw && migrateProject(projectRaw);
    const sum = (items, field) => items.reduce((total, item) => total + (item[field] || 0), 0);
    const projectPending = pending.filter(item => item.project_id === reservation.project_id);
    const missionPending = projectPending.filter(item => item.mission_id === reservation.mission_id);
    const checks = [
      ['daily_cost', limits.dailyCostUsd, daily?.cost_usd || 0, sum(pending, 'cost')],
      ...(reservation.scope === 'mission' ? [
        ['project_cost', limits.projectCostUsd, project?.usage_totals?.cost_usd || 0, sum(projectPending, 'cost')],
        ['mission_cost', limits.missionCostUsd, mission?.usage?.cost_usd || 0, sum(missionPending, 'cost')]
      ] : [])
    ];
    for (const [name, limit, used, reserved] of checks) if (limit != null && used + reserved + reservation.cost > limit) return {ok: false, denied: `${name}_limit`, used, reserved, requested: reservation.cost, max: limit};
    if (reservation.scope === 'mission') {
      const calls = mission.usage?.calls || 0;
      const tokens = mission.usage?.total_tokens || 0;
      const reservedCalls = sum(missionPending, 'calls');
      const reservedTokens = sum(missionPending, 'tokens');
      if (limits.missionCalls != null && calls + reservedCalls + reservation.calls > limits.missionCalls) return {ok: false, denied: 'mission_calls', used: calls, reserved: reservedCalls, requested: reservation.calls, max: limits.missionCalls};
      if (limits.missionTokens != null && tokens + reservedTokens + reservation.tokens > limits.missionTokens) return {ok: false, denied: 'mission_tokens', used: tokens, reserved: reservedTokens, requested: reservation.tokens, max: limits.missionTokens};
    }
    reservations[reservation.id] = reservation;
    const stored = {...(daily || emptyUsage()), _budget_reservations: reservations, schema: SCHEMA_VERSIONS.usage, day: reservation.day};
    store.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data').run(reservation.day, JSON.stringify(stored));
    return {ok: true};
  });
  if (reservation.scope !== 'mission') return reserve();
  store.assertProjectId(reservation.project_id);
  store.assertMissionId(reservation.project_id, reservation.mission_id);
  return store.withProjectLock(reservation.project_id, reservation.mission_id, reserve);
}

export async function updateSQLiteBudgetReservation(store, id, update) {
  if (!update?.day) return false;
  return store.transaction(() => {
    const daily = store.dailyUsageStored(update.day);
    const reservations = reservationsOf(daily);
    if (!Object.hasOwn(reservations, id)) return false;
    if (update.status) reservations[id] = {...reservations[id], status: update.status, updated_at: update.updated_at};
    else delete reservations[id];
    const stored = {...(daily || emptyUsage()), _budget_reservations: reservations};
    store.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data').run(update.day, JSON.stringify(stored));
    return true;
  });
}
