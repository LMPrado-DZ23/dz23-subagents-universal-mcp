import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ProjectMemory} from '../src/memory.js';
import {SQLiteMemory} from '../src/sqlite-memory.js';

const limits = {dailyCostUsd: 1, projectCostUsd: 1, missionCostUsd: 1, missionCalls: 1, missionTokens: 100};
const DAY = new Date().toISOString().slice(0, 10);
const reservation = id => ({id, usage_id: id, day: DAY, scope: 'mission', calls: 1, tokens: 10, cost: 0.1,
  input_tokens: 2, status: 'reserved', created_at: '2026-12-11T12:00:00.000Z', project_id: 'p', mission_id: 'm',
  attempt_id: `attempt-${id}`, provider_call_id: `call-${id}`, provider: 'fixture', model: 'fixture-model'});
const workerPath = fileURLToPath(new URL('../test-fixtures/budget-reservation-worker.mjs', import.meta.url));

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
  store.close(); left.close();
  const reopened = new SQLiteMemory(file);
  const afterRestart = await reopened.reserveBudgetReservation(reservation('reservation-c'), limits);
  assert.equal(afterRestart.denied, 'mission_calls');
  await reopened.recordUsage('p', 'm', {usage_id: winnerId, at: '2026-12-11T12:01:00.000Z', status: 'failed', provider: 'fixture', model: 'fixture-model',
    input_tokens: 2, output_tokens: 8, total_tokens: 10, estimated_cost_usd: 0.1, cost_source: 'configured_price'}, {budget_reservation_id: winnerId});
  const afterSettle = await reopened.reserveBudgetReservation(reservation('reservation-d'), {...limits, missionCalls: 2});
  assert.equal(afterSettle.ok, true, 'settlement must atomically remove the completed reservation');
  assert.equal((await reopened.getDailyUsage(DAY)).calls, 1);
  reopened.close();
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
