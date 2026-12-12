import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {emptyUsage} from './usage.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {readJson} from './fsutil.js';
import {withUsageTransactions} from './usage-transactions.js';
import {migrateProject, migrateMission} from './memory-schema.js';
import {assertSystemProviderAttemptTransition, validateSystemProviderAttemptEvent, validateSystemProviderAttemptHistory, SYSTEM_PROVIDER_ATTEMPT_LIMIT} from './system-provider-attempts.js';
import {assertFilesystemSystemProviderAttemptsConsistent as assertFilesystemSystemProviderAttemptsConsistentImpl} from './filesystem-system-provider-integrity.js';
import {assertTerminalSystemProviderReconciliation, assertUnresolvedSystemProviderReconciliation,
  systemProviderReconciliationUsageRecord, validateSystemProviderReconciliation, validateSystemProviderReconciliationHistory} from './system-provider-reconciliations.js';

const MAX_BUDGET_RESERVATIONS_PER_DAY = 10_000;
const MAX_BUDGET_RESERVATIONS_TOTAL = 100_000;
const BUDGET_LEDGER_SCHEMA = 1;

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

function assertUsageSchema(value) {
  if (value && Number.isInteger(value.schema) && value.schema > SCHEMA_VERSIONS.usage) {
    throw new ToolError('memory_integrity', 'Daily usage schema is newer than this implementation supports', {kind: 'future_schema'});
  }
}

async function allBudgetReservations(memory) {
  let names;
  try { names = await fs.readdir(memory.usageDir()); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const output = [];
  const seen = new Set();
  for (const name of names.filter(item => /^\d{4}-\d{2}-\d{2}\.json$/.test(item)).sort()) {
    const daily = await readJson(path.join(memory.usageDir(), name), null, {root: memory.root});
    assertUsageSchema(daily);
    for (const item of validateReservations(reservationsOf(daily), name.slice(0, 10))) {
      if (seen.has(item.id)) throw new ToolError('memory_integrity', 'Budget reservation id appears in multiple daily buckets', {kind: 'budget_reservation_duplicate'});
      seen.add(item.id);
      output.push(item);
    }
  }
  return output;
}

export async function listFilesystemBudgetReservationIds(memory, projectId) { return (await allBudgetReservations(memory)).filter(item => projectId === undefined || item.project_id === projectId).map(item => item.id); }

function ledgerFile(memory) {
  return path.join(memory.usageDir(), 'budget-reservations.json');
}

function validateLedger(value) {
  if (!value || value.schema !== BUDGET_LEDGER_SCHEMA || !Number.isInteger(value.count) || value.count < 0 || value.count > MAX_BUDGET_RESERVATIONS_TOTAL ||
      !value.reservations || typeof value.reservations !== 'object' || Array.isArray(value.reservations) ||
      !value.by_day || typeof value.by_day !== 'object' || Array.isArray(value.by_day) ||
      !value.by_project || typeof value.by_project !== 'object' || Array.isArray(value.by_project) ||
      !value.by_mission || typeof value.by_mission !== 'object' || Array.isArray(value.by_mission)) {
    throw new ToolError('memory_integrity', 'Active budget ledger has an invalid shape', {kind: 'budget_ledger_invalid'});
  }
  for (const index of [value.by_day, value.by_project, value.by_mission]) {
    if (Object.values(index).some(ids => !Array.isArray(ids) || ids.some(id => typeof id !== 'string'))) {
      throw new ToolError('memory_integrity', 'Active budget ledger index has an invalid shape', {kind: 'budget_ledger_invalid'});
    }
  }
  const reservations = Object.assign(Object.create(null), value.reservations);
  const expected = {by_day: Object.create(null), by_project: Object.create(null), by_mission: Object.create(null)};
  for (const [id, item] of Object.entries(reservations)) {
    validateReservations({[id]: item}, item?.day);
    (expected.by_day[item.day] ||= []).push(id);
    if (item.scope === 'mission') {
      (expected.by_project[item.project_id] ||= []).push(id);
      (expected.by_mission[missionIndexKey(item)] ||= []).push(id);
    }
  }
  for (const name of ['by_day', 'by_project', 'by_mission']) {
    const actual = value[name];
    if (Object.keys(actual).length !== Object.keys(expected[name]).length ||
        Object.entries(expected[name]).some(([key, ids]) => !Array.isArray(actual[key]) || actual[key].length !== ids.length || ids.some(id => !actual[key].includes(id)))) {
      throw new ToolError('memory_integrity', 'Active budget ledger index disagrees with its records', {kind: 'budget_ledger_mismatch'});
    }
  }
  if (value.count !== Object.keys(reservations).length) throw new ToolError('memory_integrity', 'Active budget ledger count disagrees with its records', {kind: 'budget_ledger_mismatch'});
  return {...value, reservations,
    by_day: Object.assign(Object.create(null), value.by_day), by_project: Object.assign(Object.create(null), value.by_project),
    by_mission: Object.assign(Object.create(null), value.by_mission)};
}

function missionIndexKey(item) { return `${item.project_id}\0${item.mission_id}`; }

function updateIndex(index, key, id, add) {
  const ids = [...(index[key] || [])];
  const existing = ids.indexOf(id);
  if (add && existing < 0) ids.push(id);
  else if (add && existing >= 0) throw new ToolError('memory_integrity', 'Active budget ledger contains a duplicate index entry', {kind: 'budget_ledger_mismatch'});
  else if (!add && existing < 0) throw new ToolError('memory_integrity', 'Active budget ledger index is missing a reservation', {kind: 'budget_ledger_mismatch'});
  else if (!add) ids.splice(existing, 1);
  if (ids.length) index[key] = ids;
  else delete index[key];
}

function addLedgerReservation(ledger, reservation) {
  if (Object.hasOwn(ledger.reservations, reservation.id)) throw new ToolError('memory_integrity', 'Active budget reservation id already exists', {kind: 'budget_reservation_duplicate'});
  ledger.reservations[reservation.id] = reservation;
  updateIndex(ledger.by_day, reservation.day, reservation.id, true);
  if (reservation.scope === 'mission') {
    updateIndex(ledger.by_project, reservation.project_id, reservation.id, true);
    updateIndex(ledger.by_mission, missionIndexKey(reservation), reservation.id, true);
  }
  ledger.count++;
}

function removeLedgerReservation(ledger, id) {
  const reservation = ledger.reservations[id];
  if (!reservation) throw new ToolError('memory_integrity', 'Active budget reservation is missing', {kind: 'budget_reservation_missing'});
  updateIndex(ledger.by_day, reservation.day, id, false);
  if (reservation.scope === 'mission') {
    updateIndex(ledger.by_project, reservation.project_id, id, false);
    updateIndex(ledger.by_mission, missionIndexKey(reservation), id, false);
  }
  delete ledger.reservations[id];
  ledger.count--;
  return reservation;
}

function indexedReservations(ledger, indexName, key, predicate) {
  const ids = ledger[indexName][key] || [];
  const seen = new Set();
  return ids.map(id => {
    const item = ledger.reservations[id];
    if (seen.has(id) || !item || !predicate(item)) throw new ToolError('memory_integrity', 'Active budget ledger index disagrees with its records', {kind: 'budget_ledger_mismatch'});
    seen.add(id);
    return item;
  });
}

export async function readFilesystemActiveBudgetLedger(memory, transactions) {
  const file = ledgerFile(memory);
  const stored = await readJson(file, null, {root: memory.root});
  if (stored !== null) return {file, ...validateLedger(stored)};
  const ledger = {schema: BUDGET_LEDGER_SCHEMA, count: 0, reservations: Object.create(null), by_day: Object.create(null),
    by_project: Object.create(null), by_mission: Object.create(null)};
  for (const item of await allBudgetReservations(memory)) addLedgerReservation(ledger, item);
  await transactions.commit(`budget-ledger-migrate-${crypto.randomUUID()}`,
    [{path: path.relative(memory.root, file), contents: ledger}]);
  return {file, ...ledger};
}

export async function assertFilesystemBudgetLedgerConsistent(memory) {
  const stored = await readJson(ledgerFile(memory), null, {root: memory.root});
  if (stored === null) return;
  const ledger = validateLedger(stored);
  const mirrors = await allBudgetReservations(memory);
  if (mirrors.length !== ledger.count || mirrors.some(item => JSON.stringify(ledger.reservations[item.id]) !== JSON.stringify(item))) {
    throw new ToolError('memory_integrity', 'Filesystem budget ledger disagrees with daily mirrors', {kind: 'budget_ledger_mismatch'});
  }
}

/** List project reservations for operator inspection; verify the index against daily mirrors first. */
export async function listFilesystemBudgetReservations(memory, projectId, {limit = 100, offset = 0} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || !Number.isInteger(offset) || offset < 0 || offset > 99_999) {
    throw new ToolError('invalid_budget_reservation_page', 'Budget reservation pagination is outside its supported bounds');
  }
  return withUsageTransactions(memory, async transactions => {
    const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
    const items = indexedReservations(ledger, 'by_project', projectId, item => item.scope === 'mission' && item.project_id === projectId);
    for (const day of new Set(items.map(item => item.day))) {
      const daily = await readJson(path.join(memory.usageDir(), `${day}.json`), null, {root: memory.root});
      assertUsageSchema(daily);
      assertBucketMatchesLedger(daily, day, ledger);
    }
    items.sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
    return {total: items.length, items: items.slice(offset, offset + limit)};
  });
}

/** List system-scope reservations across UTC days for an authorized operator. */
export async function listFilesystemSystemBudgetReservations(memory, {limit = 100, offset = 0} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || !Number.isInteger(offset) || offset < 0 || offset > 99_999) {
    throw new ToolError('invalid_budget_reservation_page', 'Budget reservation pagination is outside its supported bounds');
  }
  return withUsageTransactions(memory, async transactions => {
    const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
    const mirrors = await allBudgetReservations(memory);
    if (mirrors.length !== ledger.count || mirrors.some(item => JSON.stringify(ledger.reservations[item.id]) !== JSON.stringify(item))) {
      throw new ToolError('memory_integrity', 'Filesystem budget ledger disagrees with daily mirrors', {kind: 'budget_ledger_mismatch'});
    }
    const days = Object.keys(ledger.by_day).sort();
    const items = days.flatMap(day => indexedReservations(ledger, 'by_day', day, item => item.day === day).filter(item => item.scope === 'system'));
    for (const day of new Set(items.map(item => item.day))) {
      const daily = await readJson(path.join(memory.usageDir(), `${day}.json`), null, {root: memory.root});
      assertUsageSchema(daily);
      assertBucketMatchesLedger(daily, day, ledger);
    }
    items.sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
    return {total: items.length, items: items.slice(offset, offset + limit)};
  });
}

const SYSTEM_PROVIDER_ATTEMPT_SCHEMA = 1;
function systemProviderAttemptFile(memory) { return path.join(memory.root, 'usage', 'system-provider-attempts.json'); }

async function readSystemProviderAttemptLedger(memory) {
  const value = await readJson(systemProviderAttemptFile(memory), {schema: SYSTEM_PROVIDER_ATTEMPT_SCHEMA, events: []}, {root: memory.root});
  if (!value || value.schema !== SYSTEM_PROVIDER_ATTEMPT_SCHEMA || !Array.isArray(value.events) || value.events.length > SYSTEM_PROVIDER_ATTEMPT_LIMIT) {
    throw new ToolError('memory_integrity', 'System provider attempt ledger has an invalid schema or size', {kind: 'system_provider_attempt_ledger_invalid'});
  }
  validateSystemProviderAttemptHistory(value.events);
  return value;
}

/** Persist one metadata-only system attempt transition through the recoverable usage transaction journal. */
export async function appendFilesystemSystemProviderAttemptEvent(memory, event) {
  if (event?.state !== 'unknown') throw new ToolError('invalid_system_provider_attempt_transition', 'Standalone system attempt appends are reserved for unknown provider effects');
  validateSystemProviderAttemptEvent(event);
  return withUsageTransactions(memory, async transactions => {
    const prepared = await prepareFilesystemSystemProviderAttemptWrite(memory, event, transactions);
    if (prepared.duplicate) return prepared.duplicate;
    await transactions.commit(`system-attempt-${crypto.randomUUID()}`, [prepared.write]);
    return event;
  });
}

export async function prepareFilesystemSystemProviderAttemptWrite(memory, event, transactions, newReservation = null) {
  validateSystemProviderAttemptEvent(event);
  const ledger = await readSystemProviderAttemptLedger(memory);
  const duplicate = ledger.events.find(item => item.attempt_id === event.attempt_id && item.state === event.state);
  if (duplicate) {
    if (JSON.stringify(duplicate) !== JSON.stringify(event)) throw new ToolError('system_provider_attempt_conflict', 'System provider attempt state already exists with different data');
    return {duplicate};
  }
  if (ledger.events.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT) {
    throw new ToolError('system_provider_attempt_ledger_full', 'System provider attempt ledger reached its fixed safety limit');
  }
  const previous = [...ledger.events].reverse().find(item => item.attempt_id === event.attempt_id) || null;
  assertSystemProviderAttemptTransition(previous, event);
  if (previous && Date.parse(event.at) < Date.parse(previous.at)) {
    throw new ToolError('invalid_system_provider_attempt_transition', 'System provider attempt timestamp precedes its prior event');
  }
  const budgetLedger = newReservation ? null : await readFilesystemActiveBudgetLedger(memory, transactions);
  const reservation = newReservation || budgetLedger.reservations[event.reservation_id];
  if (!reservation || reservation.scope !== 'system' || reservation.id !== event.reservation_id || reservation.attempt_id !== event.attempt_id ||
      reservation.provider_call_id !== event.provider_call_id || reservation.provider !== event.provider || reservation.model !== event.model) {
    throw new ToolError('memory_integrity', 'System provider attempt does not match its active budget reservation', {kind: 'system_provider_attempt_reservation_mismatch'});
  }
  if (budgetLedger) {
    const reservationFile = path.join(memory.usageDir(), `${reservation.day}.json`);
    const daily = await readJson(reservationFile, null, {root: memory.root});
    assertBucketMatchesLedger(daily, reservation.day, budgetLedger);
  }
  const next = {schema: SYSTEM_PROVIDER_ATTEMPT_SCHEMA, events: [...ledger.events, event]};
  return {write: {path: path.relative(memory.root, systemProviderAttemptFile(memory)), contents: next}};
}

export async function prepareFilesystemSystemProviderAttemptSettlementWrite(memory, event, receiptDuplicate, transactions) {
  if (!['succeeded', 'failed_before_effect'].includes(event?.state)) {
    throw new ToolError('invalid_system_provider_attempt', 'Usage settlement requires a terminal system provider attempt state');
  }
  const prepared = await prepareFilesystemSystemProviderAttemptWrite(memory, event, transactions);
  if (receiptDuplicate && !prepared.duplicate) {
    throw new ToolError('memory_integrity', 'System usage receipt exists without its terminal provider attempt event', {kind: 'system_provider_attempt_settlement_mismatch'});
  }
  return prepared.duplicate ? null : prepared.write;
}

/** Return a bounded, stable page of system provider attempt events. */
export async function listFilesystemSystemProviderAttemptEvents(memory, {attempt_id, limit = 100} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || (attempt_id !== undefined && (typeof attempt_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(attempt_id)))) {
    throw new ToolError('invalid_system_provider_attempt_page', 'System provider attempt query is outside its supported bounds');
  }
  return withUsageTransactions(memory, async () => {
    const ledger = await readSystemProviderAttemptLedger(memory);
    const events = attempt_id === undefined ? ledger.events : ledger.events.filter(event => event.attempt_id === attempt_id);
    return {total: events.length, events: events.slice(-limit)};
  });
}

/** Append an operator's unresolved system-attempt decision with CAS; the reservation remains active. */
export async function appendFilesystemSystemProviderReconciliation(memory, record) {
  validateSystemProviderReconciliation(record);
  return withUsageTransactions(memory, async transactions => {
    const attempts = await readSystemProviderAttemptLedger(memory);
    const reservations = await allBudgetReservations(memory);
    const file = path.join(memory.root, 'usage', 'system-provider-reconciliations.json');
    const ledger = await readJson(file, {schema: 1, records: []}, {root: memory.root});
    if (!ledger || ledger.schema !== 1 || !Array.isArray(ledger.records) || ledger.records.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
      throw new ToolError('memory_integrity', 'System provider reconciliation ledger has an invalid schema or size', {kind: 'system_provider_reconciliation_ledger_invalid'});
    }
    validateSystemProviderReconciliationHistory(ledger.records, {integrity: true});
    const {duplicate} = assertUnresolvedSystemProviderReconciliation(record, attempts.events, reservations, ledger.records);
    if (duplicate) return duplicate;
    const next = {schema: 1, records: [...ledger.records, record]};
      const transactionId = `system-reconcile-${crypto.createHash('sha256').update(record.action_id, 'utf8').digest('hex')}`;
      await transactions.commit(transactionId, [{path: path.relative(memory.root, file), contents: next}]);
    return record;
  });
}

/** Atomically records a confirmed no-effect review and releases its system reservation without adding usage. */
export async function appendFilesystemSystemProviderTerminalReconciliation(memory, record) {
  validateSystemProviderReconciliation(record);
  if (record.schema !== 2) throw new ToolError('invalid_system_provider_reconciliation', 'Terminal reconciliation requires a schema-2 record');
  if (record.decision === 'confirmed_applied') {
    const {events} = await memory.listSystemProviderAttemptEvents({attempt_id: record.attempt_id, limit: 200});
    const latest = events.at(-1);
    await memory.recordSystemUsage(systemProviderReconciliationUsageRecord(record, latest),
      {budget_reservation_id: record.reservation_id, system_provider_reconciliation: record});
    return record;
  }
  return withUsageTransactions(memory, async transactions => {
    const attempts = await readSystemProviderAttemptLedger(memory);
    const reservations = (await allBudgetReservations(memory)).filter(item => item.scope === 'system');
    const file = path.join(memory.root, 'usage', 'system-provider-reconciliations.json');
    const ledger = await readJson(file, {schema: 1, records: []}, {root: memory.root});
    if (!ledger || ledger.schema !== 1 || !Array.isArray(ledger.records) || ledger.records.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
      throw new ToolError('memory_integrity', 'System provider reconciliation ledger has an invalid schema or size', {kind: 'system_provider_reconciliation_ledger_invalid'});
    }
    validateSystemProviderReconciliationHistory(ledger.records, {integrity: true});
    const {duplicate, reservation} = assertTerminalSystemProviderReconciliation(record, attempts.events, reservations, ledger.records);
    if (duplicate) return duplicate;
    const reservationWrites = await prepareFilesystemBudgetSettlementWrite(memory, reservation.id, record.at.slice(0, 10), transactions,
      {alwaysWriteReservationDay: true});
    const next = {schema: 1, records: [...ledger.records, record]};
    const transactionId = `system-reconcile-${crypto.createHash('sha256').update(record.action_id, 'utf8').digest('hex')}`;
    await transactions.commit(transactionId, [...reservationWrites, {path: path.relative(memory.root, file), contents: next}]);
    return record;
  });
}

/** Prepare the terminal ledger event for the same journal that records applied provider usage and releases its reservation. */
export async function prepareFilesystemSystemProviderAppliedReconciliationWrite(memory, record, usageRecord, usageId, recordHash, receiptDuplicate, budgetReservationId, transactions) {
  validateSystemProviderReconciliation(record);
  if (record.schema !== 2 || record.decision !== 'confirmed_applied' || budgetReservationId !== record.reservation_id) {
    throw new ToolError('invalid_system_provider_reconciliation', 'Applied provider usage requires its matching terminal reconciliation and reservation');
  }
  const attempts = await readSystemProviderAttemptLedger(memory);
  const activeBudget = await readFilesystemActiveBudgetLedger(memory, transactions);
  const reservations = Object.values(activeBudget.reservations).filter(item => item.scope === 'system');
  const file = path.join(memory.root, 'usage', 'system-provider-reconciliations.json');
  const ledger = await readJson(file, {schema: 1, records: []}, {root: memory.root});
  if (!ledger || ledger.schema !== 1 || !Array.isArray(ledger.records) || ledger.records.length > SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
    throw new ToolError('memory_integrity', 'System provider reconciliation ledger has an invalid schema or size', {kind: 'system_provider_reconciliation_ledger_invalid'});
  }
  validateSystemProviderReconciliationHistory(ledger.records, {integrity: true});
  const {duplicate, latest} = assertTerminalSystemProviderReconciliation(record, attempts.events, reservations, ledger.records);
  const expected = systemProviderReconciliationUsageRecord(record, latest);
  const {usage_id: expectedUsageId, ...expectedUsageRecord} = expected;
  if (usageId !== expectedUsageId || JSON.stringify(usageRecord) !== JSON.stringify(expectedUsageRecord) ||
      crypto.createHash('sha256').update(JSON.stringify(expectedUsageRecord), 'utf8').digest('hex') !== recordHash || Boolean(duplicate) !== receiptDuplicate) {
    throw new ToolError('memory_integrity', 'Applied provider usage receipt disagrees with the terminal reconciliation decision', {kind: 'system_provider_reconciliation_usage_mismatch'});
  }
  if (duplicate) return null;
  if (ledger.records.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
    throw new ToolError('system_provider_reconciliation_ledger_full', 'System provider reconciliation ledger reached its fixed safety limit');
  }
  return {path: path.relative(memory.root, file), contents: {schema: 1, records: [...ledger.records, record]}};
}

export {listFilesystemSystemProviderReconciliations} from './filesystem-system-provider-integrity.js';
export async function assertFilesystemSystemProviderAttemptsConsistent(memory) {
  return assertFilesystemSystemProviderAttemptsConsistentImpl(memory, {allBudgetReservations, readSystemProviderAttemptLedger, assertUsageSchema});
}
function assertBucketMatchesLedger(daily, day, ledger) {
  const bucket = reservationsOf(daily);
  validateReservations(bucket, day);
  for (const [id, item] of Object.entries(bucket)) {
    if (JSON.stringify(ledger.reservations[id]) !== JSON.stringify(item)) throw new ToolError('memory_integrity', 'Daily reservation bucket disagrees with the active ledger', {kind: 'budget_ledger_mismatch'});
  }
  for (const item of indexedReservations(ledger, 'by_day', day, entry => entry.day === day)) {
    if (JSON.stringify(bucket[item.id]) !== JSON.stringify(item)) throw new ToolError('memory_integrity', 'Daily reservation bucket disagrees with the active ledger', {kind: 'budget_ledger_mismatch'});
  }
  return bucket;
}

export async function prepareFilesystemBudgetSettlementWrite(memory, id, settlementDay, transactions, {alwaysWriteReservationDay = false} = {}) {
  const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
  const reservation = ledger.reservations[id];
  if (!reservation) throw new ToolError('memory_integrity', 'Budget reservation is missing during settlement', {kind: 'budget_reservation_missing'});
  const dailyFile = path.join(memory.usageDir(), `${reservation.day}.json`);
  const daily = await readJson(dailyFile, null, {root: memory.root});
  const bucket = assertBucketMatchesLedger(daily, reservation.day, ledger);
  if (!Object.hasOwn(bucket, id)) throw new ToolError('memory_integrity', 'Budget reservation is missing from its daily bucket', {kind: 'budget_reservation_missing'});
  removeLedgerReservation(ledger, id);
  const writes = [{path: path.relative(memory.root, ledger.file), contents: ledger}];
  delete bucket[id];
  const {_budget_reservations: _old, ...base} = daily || emptyUsage();
  if (alwaysWriteReservationDay || reservation.day !== settlementDay) writes.push({path: path.relative(memory.root, dailyFile), contents: {...base, ...(Object.keys(bucket).length ? {_budget_reservations: bucket} : {})}});
  return writes;
}

export async function reserveFilesystemBudgetReservation(memory, reservation, limits, system_provider_attempt_event) {
  validateReservations({[reservation?.id]: reservation}, reservation?.day);
  return withUsageTransactions(memory, async transactions => {
    const reserve = async () => {
      const file = path.join(memory.usageDir(), `${reservation.day}.json`);
      const daily = await readJson(file, null, {root: memory.root});
      assertUsageSchema(daily);
      const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
      const reservations = assertBucketMatchesLedger(daily, reservation.day, ledger);
      const existing = ledger.reservations[reservation.id];
      if (existing) {
        if (JSON.stringify(existing) !== JSON.stringify(reservation)) throw new ToolError('idempotency_conflict', 'Budget reservation id was reused with different data');
        return {ok: true, idempotent: true};
      }
      if (Object.keys(reservations).length >= MAX_BUDGET_RESERVATIONS_PER_DAY) throw new ToolError('budget_reservations_full', 'Daily budget reservation ledger reached its fixed safety limit');
      if (ledger.count >= MAX_BUDGET_RESERVATIONS_TOTAL) throw new ToolError('budget_reservations_full', 'Active budget ledger reached its fixed safety limit');
      const pendingToday = indexedReservations(ledger, 'by_day', reservation.day, item => item.day === reservation.day);
      const project = reservation.scope === 'mission' ? await memory.readRecord(memory.projectFile(reservation.project_id), migrateProject) : null;
      const mission = reservation.scope === 'mission' ? await memory.readRecord(memory.missionFile(reservation.project_id, reservation.mission_id), migrateMission) : null;
      if (reservation.scope === 'mission' && !mission) throw new ToolError('mission_not_found', 'Mission not found');
      const reservedFor = (items, field) => items.reduce((sum, item) => sum + (item[field] || 0), 0);
      const checks = [
        ['daily_cost', limits.dailyCostUsd, daily?.cost_usd || 0, reservedFor(pendingToday, 'cost')],
        ...(reservation.scope === 'mission' ? [
          ['project_cost', limits.projectCostUsd, project?.usage_totals?.cost_usd || 0, reservedFor(indexedReservations(ledger, 'by_project', reservation.project_id, item => item.project_id === reservation.project_id), 'cost')],
          ['mission_cost', limits.missionCostUsd, mission?.usage?.cost_usd || 0, reservedFor(indexedReservations(ledger, 'by_mission', missionIndexKey(reservation), item => item.project_id === reservation.project_id && item.mission_id === reservation.mission_id), 'cost')]
        ] : [])
      ];
      for (const [name, limit, used, reserved] of checks) if (limit != null && used + reserved + reservation.cost > limit) return {ok: false, denied: `${name}_limit`, used, reserved, requested: reservation.cost, max: limit};
      if (reservation.scope === 'mission') {
        const missionPending = indexedReservations(ledger, 'by_mission', missionIndexKey(reservation), item => item.project_id === reservation.project_id && item.mission_id === reservation.mission_id);
        const calls = mission.usage?.calls || 0;
        const tokens = mission.usage?.total_tokens || 0;
        const reservedCalls = missionPending.reduce((sum, item) => sum + (item.calls || 0), 0);
        const reservedTokens = missionPending.reduce((sum, item) => sum + (item.tokens || 0), 0);
        if (limits.missionCalls != null && calls + reservedCalls + reservation.calls > limits.missionCalls) return {ok: false, denied: 'mission_calls', used: calls, reserved: reservedCalls, requested: reservation.calls, max: limits.missionCalls};
        if (limits.missionTokens != null && tokens + reservedTokens + reservation.tokens > limits.missionTokens) return {ok: false, denied: 'mission_tokens', used: tokens, reserved: reservedTokens, requested: reservation.tokens, max: limits.missionTokens};
      }
      reservations[reservation.id] = reservation;
      addLedgerReservation(ledger, reservation);
      let attemptWrite = null;
      if (system_provider_attempt_event) {
        if (system_provider_attempt_event.state !== 'prepared' || system_provider_attempt_event.reservation_id !== reservation.id) {
          throw new ToolError('invalid_system_provider_attempt', 'System reservation requires its matching prepared attempt event');
        }
        attemptWrite = await prepareFilesystemSystemProviderAttemptWrite(memory, system_provider_attempt_event, transactions, reservation);
      }
      await transactions.commit(`budget-reserve-${reservation.id}`, [
        {path: path.relative(memory.root, file), contents: {...(daily || emptyUsage()), _budget_reservations: reservations, schema: SCHEMA_VERSIONS.usage, day: reservation.day}},
        {path: path.relative(memory.root, ledger.file), contents: ledger},
        ...(attemptWrite && !attemptWrite.duplicate ? [attemptWrite.write] : [])
      ]);
      return {ok: true};
    };
    if (reservation.scope === 'mission') return memory.lockAt(memory.projectDir(reservation.project_id), reserve);
    return reserve();
  });
}

export async function updateFilesystemBudgetReservation(memory, id, update) {
  return withUsageTransactions(memory, async transactions => {
    if (!update?.day) return false;
    const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
    const reservation = ledger.reservations[id];
    if (!reservation) return false;
    const file = path.join(memory.usageDir(), `${reservation.day}.json`);
    const daily = await readJson(file, null, {root: memory.root});
    assertUsageSchema(daily);
    const reservations = assertBucketMatchesLedger(daily, reservation.day, ledger);
    if (!Object.hasOwn(reservations, id)) throw new ToolError('memory_integrity', 'Budget reservation index is inconsistent', {kind: 'budget_reservation_index_mismatch'});
    let attemptWrite = null;
    if (update.system_provider_attempt_event) {
      if (!['submitted', 'failed_before_effect'].includes(update.system_provider_attempt_event.state) || update.system_provider_attempt_event.reservation_id !== id ||
          (update.status ? update.system_provider_attempt_event.state !== 'submitted' : update.system_provider_attempt_event.state !== 'failed_before_effect')) {
        throw new ToolError('invalid_system_provider_attempt', 'Reservation update requires a matching submitted or pre-effect terminal attempt event');
      }
      attemptWrite = await prepareFilesystemSystemProviderAttemptWrite(memory, update.system_provider_attempt_event, transactions);
    }
    if (update.status) reservations[id] = {...reservations[id], status: update.status, updated_at: update.updated_at};
    else delete reservations[id];
    if (update.status) ledger.reservations[id] = reservations[id];
    else removeLedgerReservation(ledger, id);
    await transactions.commit(`budget-update-${id}-${crypto.randomUUID()}`, [
      {path: path.relative(memory.root, file), contents: {...(daily || emptyUsage()), _budget_reservations: reservations}},
      {path: path.relative(memory.root, ledger.file), contents: ledger},
      ...(attemptWrite && !attemptWrite.duplicate ? [attemptWrite.write] : [])
    ]);
    return true;
  });
}
