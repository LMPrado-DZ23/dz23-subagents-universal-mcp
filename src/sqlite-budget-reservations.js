import {ToolError} from './errors.js';
import {emptyUsage} from './usage.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {migrateProject, migrateMission} from './memory-schema.js';
import {appendSQLiteSystemProviderAttemptEventInTransaction} from './sqlite-system-provider-attempts.js';

const MAX_BUDGET_RESERVATIONS_PER_DAY = 10_000;
const MAX_BUDGET_RESERVATIONS_TOTAL = 100_000;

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
        !['reserved', 'submitted'].includes(item.status) || typeof item.created_at !== 'string' ||
        !Number.isFinite(Date.parse(item.created_at)) || new Date(item.created_at).toISOString() !== item.created_at ||
        !Number.isInteger(item.calls) || item.calls < 0 || !Number.isInteger(item.tokens) || item.tokens < 0 ||
        !Number.isFinite(item.cost) || item.cost < 0 ||
        (item.scope === 'mission' && (typeof item.project_id !== 'string' || typeof item.mission_id !== 'string'))) {
      throw new ToolError('memory_integrity', 'Budget reservation entry has an invalid shape', {kind: 'budget_reservation_invalid'});
    }
  }
  return Object.values(reservations);
}

function queryReservations(store, where, params = []) {
  return store.db.prepare(`SELECT reservation_id, day, scope, project_id, mission_id, calls, tokens, cost, data FROM budget_reservations WHERE ${where}`).all(...params).map(row => {
    const item = JSON.parse(row.data);
    if (item.id !== row.reservation_id || item.day !== row.day || item.scope !== row.scope ||
        (item.project_id ?? null) !== row.project_id || (item.mission_id ?? null) !== row.mission_id ||
        item.calls !== row.calls || item.tokens !== row.tokens || item.cost !== row.cost) {
      throw new ToolError('memory_integrity', 'Budget reservation SQL indexes disagree with the stored record', {kind: 'budget_reservation_index_mismatch'});
    }
    return item;
  });
}

function assertReservationMirrors(store, items) {
  const days = new Map();
  for (const item of items) {
    validateReservations({[item.id]: item}, item.day);
    if (!days.has(item.day)) days.set(item.day, reservationsOf(store.dailyUsageStored(item.day)));
    const bucket = days.get(item.day);
    if (!Object.hasOwn(bucket, item.id) || JSON.stringify(bucket[item.id]) !== JSON.stringify(item)) {
      throw new ToolError('memory_integrity', 'Budget reservation index disagrees with its daily mirror', {kind: 'budget_reservation_index_mismatch'});
    }
  }
}

function assertDailyBucketComplete(store, day, mirror) {
  const rows = queryReservations(store, 'day = ?', [day]);
  const fromIndex = Object.fromEntries(rows.map(item => [item.id, item]));
  if (Object.keys(fromIndex).length !== Object.keys(mirror).length || Object.entries(mirror).some(([id, item]) => JSON.stringify(fromIndex[id]) !== JSON.stringify(item))) {
    throw new ToolError('memory_integrity', 'Budget reservation daily mirror disagrees with its index', {kind: 'budget_reservation_index_mismatch'});
  }
}

function insertReservation(store, item) {
  store.db.prepare(`INSERT INTO budget_reservations
    (reservation_id, day, scope, project_id, mission_id, calls, tokens, cost, data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(item.id, item.day, item.scope,
    item.project_id ?? null, item.mission_id ?? null, item.calls, item.tokens, item.cost, JSON.stringify(item));
}

export function findSQLiteBudgetReservationDay(store, id) {
  return store.db.prepare('SELECT day FROM budget_reservations WHERE reservation_id = ?').get(id)?.day || null;
}

export function assertSQLiteBudgetReservationMatch(store, id, day, dailyReservations) {
  const row = store.db.prepare('SELECT day FROM budget_reservations WHERE reservation_id = ?').get(id);
  const item = row && queryReservations(store, 'reservation_id = ?', [id])[0];
  const mirror = day ? reservationsOf(store.dailyUsageStored(day)) : dailyReservations;
  if (!row || row.day !== item.day || !Object.hasOwn(mirror, id) || JSON.stringify(item) !== JSON.stringify(mirror[id])) {
    throw new ToolError('memory_integrity', 'Budget reservation index is inconsistent during settlement', {kind: 'budget_reservation_index_mismatch'});
  }
}

/** Release a single unknown mission-call reservation inside the caller's SQLite transaction. */
export function settleSQLiteMissionTaskReservation(store, record) {
  const reservation = queryReservations(store, 'reservation_id = ?', [record.reservation_id])[0];
  const matches = queryReservations(store, 'scope = ? AND project_id = ? AND mission_id = ?',
    ['mission', record.project_id, record.mission_id]).filter(item =>
    item.attempt_id === record.provider_attempt_id && item.provider_call_id === record.provider_call_id);
  if (matches.length !== 1 || matches[0].id !== record.reservation_id) {
    throw new ToolError('mission_reconciliation_unavailable', 'Exactly one active reservation may match the unknown provider call');
  }
  if (!reservation || reservation.scope !== 'mission' || reservation.status !== 'submitted' ||
      reservation.project_id !== record.project_id || reservation.mission_id !== record.mission_id ||
      reservation.attempt_id !== record.provider_attempt_id || reservation.provider_call_id !== record.provider_call_id ||
      reservation.provider !== record.provider || reservation.model !== record.model) {
    throw new ToolError('mission_reconciliation_unavailable', 'The active reservation does not match the unknown provider call');
  }
  const daily = store.dailyUsageStored(reservation.day);
  const reservations = reservationsOf(daily);
  validateReservations(reservations, reservation.day);
  assertDailyBucketComplete(store, reservation.day, reservations);
  assertSQLiteBudgetReservationMatch(store, reservation.id, reservation.day, reservations);
  delete reservations[reservation.id];
  store.db.prepare('DELETE FROM budget_reservations WHERE reservation_id = ?').run(reservation.id);
  const stored = {...(daily || emptyUsage()), ...(Object.keys(reservations).length ? {_budget_reservations: reservations} : {})};
  if (!Object.keys(reservations).length) delete stored._budget_reservations;
  store.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data')
    .run(reservation.day, JSON.stringify(stored));
  return reservation;
}

export async function reserveSQLiteBudgetReservation(store, reservation, limits, system_provider_attempt_event) {
  validateReservations({[reservation?.id]: reservation}, reservation?.day);
  const reserve = () => store.transaction(() => {
    const daily = store.dailyUsageStored(reservation.day);
    const reservations = reservationsOf(daily);
    validateReservations(reservations, reservation.day);
    assertDailyBucketComplete(store, reservation.day, reservations);
    const existing = queryReservations(store, 'reservation_id = ?', [reservation.id])[0];
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(reservation)) throw new ToolError('idempotency_conflict', 'Budget reservation id was reused with different data');
      return {ok: true, idempotent: true};
    }
    if (Object.keys(reservations).length >= MAX_BUDGET_RESERVATIONS_PER_DAY) throw new ToolError('budget_reservations_full', 'Daily budget reservation ledger reached its fixed safety limit');
    if (store.db.prepare('SELECT count(*) AS count FROM budget_reservations').get().count >= MAX_BUDGET_RESERVATIONS_TOTAL) throw new ToolError('budget_reservations_full', 'Active budget ledger reached its fixed safety limit');
    const pendingToday = queryReservations(store, 'day = ?', [reservation.day]);
    assertReservationMirrors(store, pendingToday);
    const missionRaw = reservation.scope === 'mission' ? store.read('missions', 'project_id = ? AND mission_id = ?', [reservation.project_id, reservation.mission_id]) : null;
    if (reservation.scope === 'mission' && !missionRaw) throw new ToolError('mission_not_found', 'Mission not found');
    const mission = missionRaw && migrateMission(missionRaw);
    const projectRaw = reservation.scope === 'mission' ? store.read('projects', 'project_id = ?', [reservation.project_id]) : null;
    const project = projectRaw && migrateProject(projectRaw);
    const sum = (items, field) => items.reduce((total, item) => total + (item[field] || 0), 0);
    const projectPending = reservation.scope === 'mission' ? queryReservations(store, 'project_id = ?', [reservation.project_id]) : [];
    const missionPending = reservation.scope === 'mission' ? queryReservations(store, 'project_id = ? AND mission_id = ?', [reservation.project_id, reservation.mission_id]) : [];
    assertReservationMirrors(store, reservation.scope === 'mission' ? projectPending : []);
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
    insertReservation(store, reservation);
    if (system_provider_attempt_event) {
      if (system_provider_attempt_event.state !== 'prepared' || system_provider_attempt_event.reservation_id !== reservation.id) {
        throw new ToolError('invalid_system_provider_attempt', 'System reservation requires its matching prepared attempt event');
      }
      appendSQLiteSystemProviderAttemptEventInTransaction(store, system_provider_attempt_event);
    }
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
    const reservation = queryReservations(store, 'reservation_id = ?', [id])[0];
    if (!reservation) return false;
    const day = reservation.day;
    const daily = store.dailyUsageStored(day);
    const reservations = reservationsOf(daily);
    validateReservations(reservations, day);
    assertDailyBucketComplete(store, day, reservations);
    if (!Object.hasOwn(reservations, id) || JSON.stringify(reservations[id]) !== JSON.stringify(reservation)) throw new ToolError('memory_integrity', 'Budget reservation index is inconsistent', {kind: 'budget_reservation_index_mismatch'});
    if (update.system_provider_attempt_event) {
      if (!['submitted', 'failed_before_effect'].includes(update.system_provider_attempt_event.state) || update.system_provider_attempt_event.reservation_id !== id ||
          (update.status ? update.system_provider_attempt_event.state !== 'submitted' : update.system_provider_attempt_event.state !== 'failed_before_effect')) {
        throw new ToolError('invalid_system_provider_attempt', 'Reservation update requires a matching submitted or pre-effect terminal attempt event');
      }
      appendSQLiteSystemProviderAttemptEventInTransaction(store, update.system_provider_attempt_event);
    }
    if (update.status) {
      reservations[id] = {...reservation, status: update.status, updated_at: update.updated_at};
      store.db.prepare('UPDATE budget_reservations SET data = ? WHERE reservation_id = ?').run(JSON.stringify(reservations[id]), id);
    } else {
      delete reservations[id];
      store.db.prepare('DELETE FROM budget_reservations WHERE reservation_id = ?').run(id);
    }
    const stored = {...(daily || emptyUsage()), ...(Object.keys(reservations).length ? {_budget_reservations: reservations} : {})};
    if (!Object.keys(reservations).length) delete stored._budget_reservations;
    store.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data').run(day, JSON.stringify(stored));
    return true;
  });
}

export async function listSQLiteBudgetReservations(store, projectId, {limit = 100, offset = 0} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || !Number.isInteger(offset) || offset < 0 || offset > 99_999) {
    throw new ToolError('invalid_budget_reservation_page', 'Budget reservation pagination is outside its supported bounds');
  }
  const items = queryReservations(store, 'project_id = ?', [projectId]);
  assertReservationMirrors(store, items);
  const days = new Set(items.map(item => item.day));
  for (const day of days) assertDailyBucketComplete(store, day, reservationsOf(store.dailyUsageStored(day)));
  items.sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
  return {total: items.length, items: items.slice(offset, offset + limit)};
}

/** List system-scope reservations across UTC days for an authorized operator. */
export async function listSQLiteSystemBudgetReservations(store, {limit = 100, offset = 0} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || !Number.isInteger(offset) || offset < 0 || offset > 99_999) {
    throw new ToolError('invalid_budget_reservation_page', 'Budget reservation pagination is outside its supported bounds');
  }
  const items = queryReservations(store, "scope = 'system'");
  assertReservationMirrors(store, items);
  const days = store.db.prepare('SELECT day FROM usage_daily ORDER BY day').all();
  for (const {day} of days) assertDailyBucketComplete(store, day, reservationsOf(store.dailyUsageStored(day)));
  items.sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
  return {total: items.length, items: items.slice(offset, offset + limit)};
}
