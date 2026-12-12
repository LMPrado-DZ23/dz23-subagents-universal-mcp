import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {assertSystemProviderAttemptTransition, validateSystemProviderAttemptEvent, validateSystemProviderAttemptHistory, SYSTEM_PROVIDER_ATTEMPT_LIMIT} from './system-provider-attempts.js';
import {assertTerminalSystemProviderReconciliation, assertUnresolvedSystemProviderReconciliation, systemProviderReconciliationUsageRecord,
  validateSystemProviderReconciliation, validateSystemProviderReconciliationHistory} from './system-provider-reconciliations.js';

function identical(left, right) {
  return ['schema', 'attempt_id', 'provider_call_id', 'reservation_id', 'provider', 'model', 'operation', 'state', 'at']
    .every(key => left[key] === right[key]);
}

export async function appendSQLiteSystemProviderAttemptEvent(memory, event) {
  if (event?.state !== 'unknown') throw new ToolError('invalid_system_provider_attempt_transition', 'Standalone system attempt appends are reserved for unknown provider effects');
  return memory.transaction(() => appendSQLiteSystemProviderAttemptEventInTransaction(memory, event));
}

export function appendSQLiteSystemProviderAttemptEventInTransaction(memory, event) {
  validateSystemProviderAttemptEvent(event);
  const duplicate = memory.db.prepare('SELECT data FROM system_provider_attempt_events WHERE attempt_id = ? AND state = ?')
    .get(event.attempt_id, event.state);
  if (duplicate) {
    const previousEvent = JSON.parse(duplicate.data);
    if (!identical(previousEvent, event)) throw new ToolError('system_provider_attempt_conflict', 'System provider attempt state already exists with different data');
    return previousEvent;
  }
  const row = memory.db.prepare(`SELECT reservation_id, day, scope, project_id, mission_id, calls, tokens, cost, data
      FROM budget_reservations WHERE reservation_id = ?`).get(event.reservation_id);
  if (!row) throw new ToolError('memory_integrity', 'System provider attempt reservation is missing', {kind: 'system_provider_attempt_reservation_missing'});
  let reservation;
  try { reservation = JSON.parse(row.data); }
  catch (error) { throw new ToolError('memory_integrity', 'System provider attempt reservation data is invalid', {kind: 'system_provider_attempt_reservation_invalid', cause: error}); }
  if (row.scope !== 'system' || reservation.scope !== 'system' || reservation.id !== row.reservation_id ||
        reservation.usage_id !== row.reservation_id || reservation.day !== row.day || (reservation.project_id ?? null) !== row.project_id ||
        (reservation.mission_id ?? null) !== row.mission_id || reservation.calls !== row.calls || reservation.tokens !== row.tokens ||
        reservation.cost !== row.cost || reservation.attempt_id !== event.attempt_id || reservation.provider_call_id !== event.provider_call_id ||
        reservation.provider !== event.provider || reservation.model !== event.model || row.project_id !== null || row.mission_id !== null) {
    throw new ToolError('memory_integrity', 'System provider attempt does not match its indexed system reservation', {kind: 'system_provider_attempt_reservation_mismatch'});
  }
  const dailyRow = memory.db.prepare('SELECT data FROM usage_daily WHERE day = ?').get(row.day);
  let daily;
  try { daily = dailyRow && JSON.parse(dailyRow.data); }
  catch (error) { throw new ToolError('memory_integrity', 'System provider attempt reservation mirror is invalid', {kind: 'system_provider_attempt_reservation_mismatch', cause: error}); }
  const mirror = daily?._budget_reservations;
  if (!mirror || typeof mirror !== 'object' || Array.isArray(mirror) || JSON.stringify(mirror[event.reservation_id]) !== JSON.stringify(reservation)) {
    throw new ToolError('memory_integrity', 'System provider attempt reservation disagrees with its daily mirror', {kind: 'system_provider_attempt_reservation_mismatch'});
  }
  if (memory.db.prepare('SELECT COUNT(*) AS count FROM system_provider_attempt_events').get().count >= SYSTEM_PROVIDER_ATTEMPT_LIMIT) {
    throw new ToolError('system_provider_attempt_ledger_full', 'System provider attempt ledger reached its fixed safety limit');
  }
  const prior = memory.db.prepare('SELECT data FROM system_provider_attempt_events WHERE attempt_id = ? ORDER BY sequence DESC LIMIT 1').get(event.attempt_id);
  const previousEvent = prior ? JSON.parse(prior.data) : null;
  assertSystemProviderAttemptTransition(previousEvent, event);
  if (previousEvent && Date.parse(event.at) < Date.parse(previousEvent.at)) {
    throw new ToolError('invalid_system_provider_attempt_transition', 'System provider attempt timestamp precedes its prior event');
  }
  memory.db.prepare('INSERT INTO system_provider_attempt_events(attempt_id, state, data) VALUES (?, ?, ?)')
    .run(event.attempt_id, event.state, JSON.stringify(event));
  return event;
}

export function appendSQLiteSystemProviderAttemptSettlementInTransaction(memory, event, receiptDuplicate, reservationId) {
  if (!['succeeded', 'failed_before_effect'].includes(event?.state) || event.reservation_id !== reservationId) {
    throw new ToolError('invalid_system_provider_attempt', 'Usage settlement requires its matching terminal system provider attempt');
  }
  if (receiptDuplicate) {
    const row = memory.db.prepare('SELECT data FROM system_provider_attempt_events WHERE attempt_id = ? AND state = ?').get(event.attempt_id, event.state);
    if (!row || !identical(JSON.parse(row.data), event)) {
      throw new ToolError('memory_integrity', 'System usage receipt exists without its terminal provider attempt event', {kind: 'system_provider_attempt_settlement_mismatch'});
    }
    return;
  }
  appendSQLiteSystemProviderAttemptEventInTransaction(memory, event);
}

export async function listSQLiteSystemProviderAttemptEvents(memory, {attempt_id, limit = 100} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 ||
      (attempt_id !== undefined && (typeof attempt_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(attempt_id)))) {
    throw new ToolError('invalid_system_provider_attempt_page', 'System provider attempt query is outside its supported bounds');
  }
  const where = attempt_id === undefined ? '' : ' WHERE attempt_id = ?';
  const params = attempt_id === undefined ? [] : [attempt_id];
  const rows = memory.db.prepare(`SELECT attempt_id, state, data FROM system_provider_attempt_events${where} ORDER BY sequence`).all(...params);
  const events = rows.map(row => {
    const event = JSON.parse(row.data);
    validateSystemProviderAttemptEvent(event, {integrity: true});
    if (event.attempt_id !== row.attempt_id || event.state !== row.state) {
      throw new ToolError('memory_integrity', 'System provider attempt index disagrees with its event', {kind: 'system_provider_attempt_ledger_invalid'});
    }
    return event;
  });
  validateSystemProviderAttemptHistory(events);
  return {total: events.length, events: events.slice(-limit)};
}

export async function appendSQLiteSystemProviderReconciliation(memory, record) {
  validateSystemProviderReconciliation(record);
  return memory.transaction(() => {
    const events = memory.db.prepare('SELECT data FROM system_provider_attempt_events ORDER BY sequence').all().map(row => JSON.parse(row.data));
    const reservations = memory.db.prepare("SELECT data FROM budget_reservations WHERE scope = 'system'").all().map(row => JSON.parse(row.data));
    const prior = memory.db.prepare('SELECT data FROM system_provider_reconciliations ORDER BY rowid').all().map(row => JSON.parse(row.data));
    validateSystemProviderReconciliationHistory(prior, {integrity: true});
    if (prior.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
      throw new ToolError('system_provider_reconciliation_ledger_full', 'System provider reconciliation ledger reached its fixed safety limit');
    }
    const {duplicate} = assertUnresolvedSystemProviderReconciliation(record, events, reservations, prior);
    if (duplicate) return duplicate;
    memory.db.prepare('INSERT INTO system_provider_reconciliations(action_id, attempt_id, data) VALUES (?, ?, ?)')
      .run(record.action_id, record.attempt_id, JSON.stringify(record));
    return record;
  });
}

/** Atomically records a confirmed no-effect review and releases its reservation without creating usage. */
export async function appendSQLiteSystemProviderTerminalReconciliation(memory, record) {
  validateSystemProviderReconciliation(record);
  if (record.schema !== 2) throw new ToolError('invalid_system_provider_reconciliation', 'Terminal reconciliation requires a schema-2 record');
  if (record.decision === 'confirmed_applied') {
    const {events} = await listSQLiteSystemProviderAttemptEvents(memory, {attempt_id: record.attempt_id, limit: 200});
    await memory.recordSystemUsage(systemProviderReconciliationUsageRecord(record, events.at(-1)),
      {budget_reservation_id: record.reservation_id, system_provider_reconciliation: record});
    return record;
  }
  return memory.transaction(() => {
    const events = memory.db.prepare('SELECT data FROM system_provider_attempt_events ORDER BY sequence').all().map(row => JSON.parse(row.data));
    const reservationRows = memory.db.prepare("SELECT reservation_id, day, scope, data FROM budget_reservations WHERE scope = 'system'").all();
    const reservations = reservationRows.map(row => JSON.parse(row.data));
    const prior = memory.db.prepare('SELECT data FROM system_provider_reconciliations ORDER BY rowid').all().map(row => JSON.parse(row.data));
    validateSystemProviderReconciliationHistory(prior, {integrity: true});
    if (prior.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
      throw new ToolError('system_provider_reconciliation_ledger_full', 'System provider reconciliation ledger reached its fixed safety limit');
    }
    const {duplicate, reservation} = assertTerminalSystemProviderReconciliation(record, events, reservations, prior);
    if (duplicate) return duplicate;
    const row = reservationRows.find(item => item.reservation_id === reservation.id);
    if (!row || row.day !== reservation.day || row.scope !== 'system') throw new ToolError('memory_integrity', 'System reservation index disagrees during terminal reconciliation', {kind: 'system_provider_attempt_reservation_mismatch'});
    const daily = memory.dailyUsageStored(reservation.day);
    const bucket = daily?._budget_reservations;
    if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket) || JSON.stringify(bucket[reservation.id]) !== JSON.stringify(reservation)) {
      throw new ToolError('memory_integrity', 'System reservation daily mirror disagrees during terminal reconciliation', {kind: 'system_provider_attempt_reservation_mismatch'});
    }
    delete bucket[reservation.id];
    const {_budget_reservations: _old, ...base} = daily;
    const stored = {...base, ...(Object.keys(bucket).length ? {_budget_reservations: bucket} : {})};
    memory.db.prepare('DELETE FROM budget_reservations WHERE reservation_id = ?').run(reservation.id);
    memory.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data')
      .run(reservation.day, JSON.stringify(stored));
    memory.db.prepare('INSERT INTO system_provider_reconciliations(action_id, attempt_id, data) VALUES (?, ?, ?)')
      .run(record.action_id, record.attempt_id, JSON.stringify(record));
    return record;
  });
}

/** Append an applied terminal decision inside the same SQLite transaction as its usage receipt and reservation release. */
export function appendSQLiteSystemProviderAppliedReconciliationInTransaction(memory, record, usageRecord, usageId, recordHash, receiptDuplicate, budgetReservationId) {
  validateSystemProviderReconciliation(record);
  if (record.schema !== 2 || record.decision !== 'confirmed_applied' || budgetReservationId !== record.reservation_id) {
    throw new ToolError('invalid_system_provider_reconciliation', 'Applied provider usage requires its matching terminal reconciliation and reservation');
  }
  const events = memory.db.prepare('SELECT data FROM system_provider_attempt_events ORDER BY sequence').all().map(row => JSON.parse(row.data));
  const reservations = memory.db.prepare("SELECT data FROM budget_reservations WHERE scope = 'system'").all().map(row => JSON.parse(row.data));
  const prior = memory.db.prepare('SELECT data FROM system_provider_reconciliations ORDER BY rowid').all().map(row => JSON.parse(row.data));
  validateSystemProviderReconciliationHistory(prior, {integrity: true});
  if (prior.length > SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
    throw new ToolError('memory_integrity', 'System provider reconciliation ledger has an invalid size', {kind: 'system_provider_reconciliation_ledger_invalid'});
  }
  const {duplicate, latest} = assertTerminalSystemProviderReconciliation(record, events, reservations, prior);
  const expected = systemProviderReconciliationUsageRecord(record, latest);
  const {usage_id: expectedUsageId, ...expectedUsageRecord} = expected;
  if (usageId !== expectedUsageId || JSON.stringify(usageRecord) !== JSON.stringify(expectedUsageRecord) ||
      crypto.createHash('sha256').update(JSON.stringify(expectedUsageRecord), 'utf8').digest('hex') !== recordHash || Boolean(duplicate) !== receiptDuplicate) {
    throw new ToolError('memory_integrity', 'Applied provider usage receipt disagrees with the terminal reconciliation decision', {kind: 'system_provider_reconciliation_usage_mismatch'});
  }
  if (duplicate) return false;
  if (prior.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
    throw new ToolError('system_provider_reconciliation_ledger_full', 'System provider reconciliation ledger reached its fixed safety limit');
  }
  memory.db.prepare('INSERT INTO system_provider_reconciliations(action_id, attempt_id, data) VALUES (?, ?, ?)')
    .run(record.action_id, record.attempt_id, JSON.stringify(record));
  return true;
}

export async function listSQLiteSystemProviderReconciliations(memory, {attempt_id, limit = 100} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || (attempt_id !== undefined && (typeof attempt_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(attempt_id)))) {
    throw new ToolError('invalid_system_provider_reconciliation_page', 'System provider reconciliation query is outside its supported bounds');
  }
  const where = attempt_id === undefined ? '' : ' WHERE attempt_id = ?';
  const params = attempt_id === undefined ? [] : [attempt_id];
  const records = memory.db.prepare(`SELECT action_id, attempt_id, data FROM system_provider_reconciliations${where} ORDER BY rowid`).all(...params).map(row => {
    const record = JSON.parse(row.data);
    validateSystemProviderReconciliation(record, {integrity: true});
    if (record.action_id !== row.action_id || record.attempt_id !== row.attempt_id) throw new ToolError('memory_integrity', 'System provider reconciliation index disagrees with its record', {kind: 'system_provider_reconciliation_index_mismatch'});
    return record;
  });
  validateSystemProviderReconciliationHistory(records, {integrity: true});
  return {total: records.length, records: records.slice(-limit)};
}
