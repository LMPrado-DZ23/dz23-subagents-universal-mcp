import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ProjectMemory} from '../src/memory.js';
import {SQLiteMemory} from '../src/sqlite-memory.js';
import {appendProviderAttemptEvent} from '../src/provider-attempt-ledger.js';
import {listProjectBudgetReservations} from '../src/budget-operations.js';

const limits = {dailyCostUsd: 1, projectCostUsd: 1, missionCostUsd: 1, missionCalls: 1, missionTokens: 100};
const DAY = new Date().toISOString().slice(0, 10);
const reservation = (id, day = DAY) => ({id, usage_id: id, day, scope: 'mission', calls: 1, tokens: 10, cost: 0.1,
  input_tokens: 2, status: 'reserved', created_at: '2026-12-11T12:00:00.000Z', project_id: 'p', mission_id: 'm',
  attempt_id: `attempt-${id}`, provider_call_id: `call-${id}`, provider: 'fixture', model: 'fixture-model'});
const systemReservation = (id, day = DAY) => ({id, usage_id: id, day, scope: 'system', calls: 1, tokens: 10, cost: 0.1,
  input_tokens: 2, status: 'submitted', created_at: '2026-12-11T12:00:00.000Z', provider: 'fixture', model: 'fixture-model'});
const workerPath = fileURLToPath(new URL('../test-fixtures/budget-reservation-worker.mjs', import.meta.url));
const nextDay = day => {
  const value = new Date(`${day}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
};

function reserveInChild(backend, location, id) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [workerPath, backend, location, id, DAY], {stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve(JSON.parse(stdout)) : reject(new Error(`budget reservation worker failed (${code}): ${stderr.slice(0, 400)}`)));
  });
}

async function exercise(t, makeStore) {
  const store = await makeStore(t);
  const other = await makeStore(t);
  await store.startMission('p', 'm');
  await other.startMission('p', 'm');
  const first = reservation('reservation-a');
  const second = reservation('reservation-b');
  const results = await Promise.all([store.reserveBudgetReservation(first, limits), other.reserveBudgetReservation(second, limits)]);
  assert.equal(results.filter(result => result.ok).length, 1, 'only one concurrent admission may consume the mission call limit');
  assert.equal(results.filter(result => !result.ok && result.denied === 'mission_calls').length, 1);
  const winner = results[0].ok ? first : second;
  const durableLedger = JSON.parse(await fs.readFile(path.join(store.root, 'usage', 'daily', 'budget-reservations.json'), 'utf8'));
  assert.equal(durableLedger.reservations[winner.id].id, winner.id);
  const daily = await store.getDailyUsage(winner.day);
  assert.equal(Object.hasOwn(daily, '_budget_reservations'), false, 'private reservations must not leak through the public daily summary');
  return {store, winner};
}

test('filesystem budget reservations are atomic across instances and survive reopening until settlement', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-reservation-fs-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const {store, winner} = await exercise(t, async () => new ProjectMemory(dir));
  const reopened = new ProjectMemory(dir);
  const afterRestart = await reopened.reserveBudgetReservation(reservation('reservation-c'), limits);
  assert.equal(afterRestart.denied, 'mission_calls');
  const record = {usage_id: winner.usage_id, at: '2026-12-11T12:01:00.000Z', status: 'failed', provider: 'fixture', model: 'fixture-model',
    input_tokens: 2, output_tokens: 8, total_tokens: 10, estimated_cost_usd: 0.1, cost_source: 'configured_price'};
  await reopened.recordUsage('p', 'm', record, {budget_reservation_id: winner.id});
  const settledLedger = JSON.parse(await fs.readFile(path.join(dir, 'usage', 'daily', 'budget-reservations.json'), 'utf8'));
  assert.equal(Object.hasOwn(settledLedger.reservations, winner.id), false);
  const afterSettle = await reopened.reserveBudgetReservation(reservation('reservation-d'), {...limits, missionCalls: 2});
  assert.equal(afterSettle.ok, true, 'settlement must atomically remove the completed reservation');
  assert.equal((await reopened.getDailyUsage(winner.day)).calls, 1);
});

test('SQLite budget reservations are atomic across instances and survive reopening until settlement', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-reservation-sqlite-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'memory.sqlite');
  const store = new SQLiteMemory(file);
  await store.startMission('p', 'm');
  const left = new SQLiteMemory(file);
  const results = await Promise.all([store.reserveBudgetReservation(reservation('reservation-a'), limits), left.reserveBudgetReservation(reservation('reservation-b'), limits)]);
  assert.equal(results.filter(result => result.ok).length, 1, 'only one concurrent admission may consume the mission call limit');
  assert.equal(results.filter(result => result.denied === 'mission_calls').length, 1);
  const winnerId = results[0].ok ? 'reservation-a' : 'reservation-b';
  assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM budget_reservations WHERE reservation_id = ?').get(winnerId).count, 1);
  store.close(); left.close();
  const reopened = new SQLiteMemory(file);
  const afterRestart = await reopened.reserveBudgetReservation(reservation('reservation-c'), limits);
  assert.equal(afterRestart.denied, 'mission_calls');
  await reopened.recordUsage('p', 'm', {usage_id: winnerId, at: '2026-12-11T12:01:00.000Z', status: 'failed', provider: 'fixture', model: 'fixture-model',
    input_tokens: 2, output_tokens: 8, total_tokens: 10, estimated_cost_usd: 0.1, cost_source: 'configured_price'}, {budget_reservation_id: winnerId});
  assert.equal(reopened.db.prepare('SELECT COUNT(*) AS count FROM budget_reservations WHERE reservation_id = ?').get(winnerId).count, 0);
  const afterSettle = await reopened.reserveBudgetReservation(reservation('reservation-d'), {...limits, missionCalls: 2});
  assert.equal(afterSettle.ok, true, 'settlement must atomically remove the completed reservation');
  assert.equal((await reopened.getDailyUsage(DAY)).calls, 1);
  reopened.close();
});

test('both MemoryStores list only verified active project reservations and correlate latest provider attempt', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-reservation-list-'));
  const stores = [new ProjectMemory(path.join(dir, 'fs')), new SQLiteMemory(path.join(dir, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(dir, {recursive: true, force: true}); });
  for (const store of stores) {
    await store.startMission('p', 'm');
    const active = reservation(`${store.storeType}-active`);
    assert.equal((await store.reserveBudgetReservation(active, limits)).ok, true);
    await assert.rejects(store.listBudgetReservations('p', {limit: 0}), {code: 'invalid_budget_reservation_page'});
    const metadata = {attempt_id: active.attempt_id, job_id: 'job-1', task_id: 'task-1', provider_call_id: active.provider_call_id,
      provider: active.provider, model: active.model, role: 'worker'};
    await appendProviderAttemptEvent(store, 'p', 'm', metadata, 'prepared');
    await appendProviderAttemptEvent(store, 'p', 'm', metadata, 'submitted');
    const result = await listProjectBudgetReservations(store, {project_id: 'p'});
    assert.equal(result.total, 1);
    assert.equal(result.reservations[0].usage_id, active.id);
    assert.equal(result.reservations[0].provider_attempt_state, 'submitted');
    assert.equal(result.reservations[0].provider_attempt_correlation, 'matched');
    assert.equal(Object.hasOwn(result.reservations[0], 'owner'), false);
    assert.equal((await store.listBudgetReservations('other')).total, 0);
    await store.mutateMission('p', 'm', mission => ({...mission, provider_attempt_events: mission.provider_attempt_events.map(event =>
      event.attempt_id === active.attempt_id && event.state === 'submitted' ? {...event, provider_call_id: 'different-call'} : event)}));
    const mismatch = await listProjectBudgetReservations(store, {project_id: 'p'});
    assert.equal(mismatch.reservations[0].provider_attempt_correlation, 'mismatch', 'attempt IDs alone must not correlate different provider calls');
  }
});

test('SQLite reservation listing rejects a daily mirror entry missing from the indexed table', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-reservation-mirror-'));
  t.after(async () => { store.close(); await fs.rm(dir, {recursive: true, force: true}); });
  const store = new SQLiteMemory(path.join(dir, 'memory.sqlite'));
  await store.startMission('p', 'm');
  assert.equal((await store.reserveBudgetReservation(reservation('indexed-a'), limits)).ok, true);
  const row = store.db.prepare('SELECT data FROM usage_daily WHERE day = ?').get(DAY);
  const daily = JSON.parse(row.data);
  daily._budget_reservations['orphan-a'] = {...reservation('orphan-a'), id: 'orphan-a', usage_id: 'orphan-a'};
  store.db.prepare('UPDATE usage_daily SET data = ? WHERE day = ?').run(JSON.stringify(daily), DAY);
  await assert.rejects(store.listBudgetReservations('p'), {code: 'memory_integrity'});
});

test('system reservation listing detects mirror-only entries when the active index has no matching row', async t => {
  const fsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-system-orphan-fs-'));
  t.after(() => fs.rm(fsDir, {recursive: true, force: true}));
  const fsStore = new ProjectMemory(fsDir);
  const fsReservation = systemReservation('system-orphan-fs');
  assert.equal((await fsStore.reserveBudgetReservation(fsReservation, limits)).ok, true);
  const sqlDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-system-orphan-sql-'));
  const sqlStore = new SQLiteMemory(path.join(sqlDir, 'memory.sqlite'));
  t.after(async () => { sqlStore.close(); await fs.rm(sqlDir, {recursive: true, force: true}); });
  const sqlReservation = systemReservation('system-orphan-sql');
  assert.equal((await sqlStore.reserveBudgetReservation(sqlReservation, limits)).ok, true);
  const sqlDaily = JSON.parse(sqlStore.db.prepare('SELECT data FROM usage_daily WHERE day = ?').get(DAY).data);
  sqlStore.db.prepare('UPDATE usage_daily SET data = ? WHERE day = ?').run(JSON.stringify({...sqlDaily,
    _budget_reservations: {...sqlDaily._budget_reservations, [sqlReservation.id]: sqlReservation}}), DAY);
  sqlStore.db.prepare('DELETE FROM budget_reservations WHERE reservation_id = ?').run(sqlReservation.id);
  await assert.rejects(sqlStore.listBudgetReservations(null, {scope: 'system'}), {code: 'memory_integrity'});

  const ledgerPath = path.join(fsDir, 'usage', 'daily', 'budget-reservations.json');
  const ledger = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
  delete ledger.reservations[fsReservation.id];
  ledger.count--;
  ledger.by_day[DAY] = ledger.by_day[DAY].filter(id => id !== fsReservation.id);
  if (!ledger.by_day[DAY].length) delete ledger.by_day[DAY];
  await fs.writeFile(ledgerPath, JSON.stringify(ledger));
  await assert.rejects(fsStore.listBudgetReservations(null, {scope: 'system'}), {code: 'memory_integrity'});
});

test('filesystem reservations remain counted across UTC days and settle from their original day', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-cross-day-fs-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const store = new ProjectMemory(dir);
  await store.startMission('p', 'm');
  const day = nextDay(DAY);
  const first = reservation('cross-day-fs-a', DAY);
  assert.equal((await store.reserveBudgetReservation(first, limits)).ok, true);
  const tight = {...limits, projectCostUsd: 0.15, missionCostUsd: 0.15, missionCalls: 2};
  assert.equal((await store.reserveBudgetReservation(reservation('cross-day-fs-b', day), tight)).denied, 'project_cost_limit');
  await store.recordUsage('p', 'm', {usage_id: first.usage_id, at: `${day}T00:01:00.000Z`, status: 'failed', provider: 'fixture', model: 'fixture-model',
    input_tokens: 2, output_tokens: 8, total_tokens: 10, estimated_cost_usd: 0.1, cost_source: 'configured_price'}, {budget_reservation_id: first.id});
  assert.equal((await store.reserveBudgetReservation(reservation('cross-day-fs-c', day), {...limits, missionCalls: 2})).ok, true,
    'settlement on the next day must release the original-day reservation exactly once');
});

test('SQLite reservations remain counted across UTC days and settle from their original day', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-cross-day-sqlite-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const store = new SQLiteMemory(path.join(dir, 'memory.sqlite'));
  await store.startMission('p', 'm');
  const day = nextDay(DAY);
  const first = reservation('cross-day-sqlite-a', DAY);
  assert.equal((await store.reserveBudgetReservation(first, limits)).ok, true);
  const tight = {...limits, projectCostUsd: 0.15, missionCostUsd: 0.15, missionCalls: 2};
  assert.equal((await store.reserveBudgetReservation(reservation('cross-day-sqlite-b', day), tight)).denied, 'project_cost_limit');
  await store.recordUsage('p', 'm', {usage_id: first.usage_id, at: `${day}T00:01:00.000Z`, status: 'failed', provider: 'fixture', model: 'fixture-model',
    input_tokens: 2, output_tokens: 8, total_tokens: 10, estimated_cost_usd: 0.1, cost_source: 'configured_price'}, {budget_reservation_id: first.id});
  assert.equal((await store.reserveBudgetReservation(reservation('cross-day-sqlite-c', day), {...limits, missionCalls: 2})).ok, true,
    'settlement on the next day must release the original-day reservation exactly once');
  store.close();
});

test('filesystem can inspect system-scope reservations across days without exposing mission reservations', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-system-fs-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const store = new ProjectMemory(dir);
  assert.equal((await store.reserveBudgetReservation(systemReservation('system-fs-a', DAY), limits)).ok, true);
  assert.equal((await store.reserveBudgetReservation(systemReservation('system-fs-b', nextDay(DAY)), limits)).ok, true);
  await store.startMission('p', 'm');
  assert.equal((await store.reserveBudgetReservation(reservation('mission-fs-a'), limits)).ok, true);
  const listed = await store.listBudgetReservations(null, {scope: 'system'});
  assert.deepEqual(listed.items.map(item => item.id).sort(), ['system-fs-a', 'system-fs-b']);
});

test('SQLite can inspect system-scope reservations across days without exposing mission reservations', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-system-sqlite-'));
  t.after(async () => { store.close(); await fs.rm(dir, {recursive: true, force: true}); });
  const store = new SQLiteMemory(path.join(dir, 'memory.sqlite'));
  assert.equal((await store.reserveBudgetReservation(systemReservation('system-sqlite-a', DAY), limits)).ok, true);
  assert.equal((await store.reserveBudgetReservation(systemReservation('system-sqlite-b', nextDay(DAY)), limits)).ok, true);
  await store.startMission('p', 'm');
  assert.equal((await store.reserveBudgetReservation(reservation('mission-sqlite-a'), limits)).ok, true);
  const listed = await store.listBudgetReservations(null, {scope: 'system'});
  assert.deepEqual(listed.items.map(item => item.id).sort(), ['system-sqlite-a', 'system-sqlite-b']);
});

test('filesystem and SQLite enforce shared budget limits across independent processes', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-budget-reservation-process-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const filesystem = new ProjectMemory(path.join(dir, 'fs'));
  await filesystem.startMission('p', 'm');
  const sqliteFile = path.join(dir, 'memory.sqlite');
  const sqlite = new SQLiteMemory(sqliteFile);
  await sqlite.startMission('p', 'm');
  sqlite.close();

  for (const [backend, location] of [['filesystem', path.join(dir, 'fs')], ['sqlite', sqliteFile]]) {
    const results = await Promise.all([reserveInChild(backend, location, `${backend}-a`), reserveInChild(backend, location, `${backend}-b`)]);
    assert.equal(results.filter(result => result.ok).length, 1, `${backend} must admit only one process under a one-call limit`);
    assert.equal(results.filter(result => result.denied === 'mission_calls').length, 1);
  }
});
