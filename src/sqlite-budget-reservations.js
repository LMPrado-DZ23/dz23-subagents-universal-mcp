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

function validateReservations(reservations, day) {
  for (const [id, item] of Object.entries(reservations)) {
    if (!item || item.id !== id || item.day !== day || !['mission', 'system'].includes(item.scope) ||
        !Number.isInteger(item.calls) || item.calls < 0 || !Number.isInteger(item.tokens) || item.tokens < 0 ||
        !Number.isFinite(item.cost) || item.cost < 0 ||
        (item.scope === 'mission' && (typeof item.project_id !== 'string' || typeof item.mission_id !== 'string'))) {
      throw new ToolError('memory_integrity', 'Budget reservation entry has an invalid shape', {kind: 'budget_reservation_invalid'});
    }
  }
  return Object.values(reservations);
}

function allSQLiteBudgetReservations(store) {
  const output = [];
  const seen = new Set();
  for (const row of store.db.prepare('SELECT day, data FROM usage_daily ORDER BY day').iterate()) {
    for (const item of validateReservations(reservationsOf(JSON.parse(row.data)), row.day)) {
      if (seen.has(item.id)) throw new ToolError('memory_integrity', 'Budget reservation id appears in multiple daily buckets', {kind: 'budget_reservation_duplicate'});
      seen.add(item.id);
      output.push(item);
    }
  }
  return output;
}

export function findSQLiteBudgetReservationDay(store, id) {
  return allSQLiteBudgetReservations(store).find(item => item.id === id)?.day || null;
}

export async function reserveSQLiteBudgetReservation(store, reservation, limits) {
  const reserve = () => store.transaction(() => {
    const daily = store.dailyUsageStored(reservation.day);
    const reservations = reservationsOf(daily);
    validateReservations(reservations, reservation.day);
    const allPending = allSQLiteBudgetReservations(store);
    const existing = allPending.find(item => item.id === reservation.id);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(reservation)) throw new ToolError('idempotency_conflict', 'Budget reservation id was reused with different data');
      return {ok: true, idempotent: true};
    }
    if (Object.keys(reservations).length >= MAX_BUDGET_RESERVATIONS_PER_DAY) throw new ToolError('budget_reservations_full', 'Daily budget reservation ledger reached its fixed safety limit');
    const pending = allPending;
    const pendingToday = pending.filter(item => item.day === reservation.day);
    const missionRaw = reservation.scope === 'mission' ? store.read('missions', 'project_id = ? AND mission_id = ?', [reservation.project_id, reservation.mission_id]) : null;
    if (reservation.scope === 'mission' && !missionRaw) throw new ToolError('mission_not_found', 'Mission not found');
    const mission = missionRaw && migrateMission(missionRaw);
    const projectRaw = reservation.scope === 'mission' ? store.read('projects', 'project_id = ?', [reservation.project_id]) : null;
    const project = projectRaw && migrateProject(projectRaw);
    const sum = (items, field) => items.reduce((total, item) => total + (item[field] || 0), 0);
    const projectPending = pending.filter(item => item.project_id === reservation.project_id);
    const missionPending = projectPending.filter(item => item.mission_id === reservation.mission_id);
    const checks = [
      ['daily_cost', limits.dailyCostUsd, daily?.cost_usd || 0, sum(pendingToday, 'cost')],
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
    const reservation = allSQLiteBudgetReservations(store).find(item => item.id === id);
    const found = reservation ? {day: reservation.day, data: store.dailyUsageStored(reservation.day)} : null;
    if (!found) return false;
    const daily = found.data;
    const reservations = reservationsOf(daily);
    validateReservations(reservations, found.day);
    if (!Object.hasOwn(reservations, id)) throw new ToolError('memory_integrity', 'Budget reservation index is inconsistent', {kind: 'budget_reservation_index_mismatch'});
    if (update.status) reservations[id] = {...reservations[id], status: update.status, updated_at: update.updated_at};
    else delete reservations[id];
    const stored = {...(daily || emptyUsage()), _budget_reservations: reservations};
    store.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data').run(found.day, JSON.stringify(stored));
    return true;
  });
}
