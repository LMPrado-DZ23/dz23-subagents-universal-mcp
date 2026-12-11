import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {SQLiteMemory} from '../src/sqlite-memory.js';
import {makeSystemProviderAttemptEvent} from '../src/system-provider-attempts.js';

const metadata = Object.freeze({attempt_id: 'attempt-system-1', provider_call_id: 'call-system-1', reservation_id: 'reservation-system-1',
  provider: 'fixture', model: 'fixture-model', operation: 'verify_model'});

async function verifyStore(t, createStore) {
  const store = await createStore(t);
  const day = new Date().toISOString().slice(0, 10);
  await store.reserveBudgetReservation({id: metadata.reservation_id, usage_id: metadata.reservation_id, day, scope: 'system', calls: 1, tokens: 2, cost: 0.1,
    input_tokens: 1, status: 'reserved', created_at: new Date().toISOString(), attempt_id: metadata.attempt_id,
    provider_call_id: metadata.provider_call_id, provider: metadata.provider, model: metadata.model},
  {dailyCostUsd: 1, projectCostUsd: null, missionCostUsd: null, missionCalls: null, missionTokens: null});
  const prepared = makeSystemProviderAttemptEvent(metadata, 'prepared');
  const submitted = makeSystemProviderAttemptEvent(metadata, 'submitted');
  const succeeded = makeSystemProviderAttemptEvent(metadata, 'succeeded');
  await store.appendSystemProviderAttemptEvent(prepared);
  assert.deepEqual(await store.appendSystemProviderAttemptEvent(prepared), prepared, 'identical appends are idempotent');
  await store.appendSystemProviderAttemptEvent(submitted);
  await store.appendSystemProviderAttemptEvent(succeeded);
  await assert.rejects(store.appendSystemProviderAttemptEvent(makeSystemProviderAttemptEvent(metadata, 'unknown')),
    {code: 'invalid_system_provider_attempt_transition'});
  assert.deepEqual(await store.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id}),
    {total: 3, events: [prepared, submitted, succeeded]});
}

test('filesystem system provider attempt history validates transitions and survives reopen', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-attempt-fs-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  await verifyStore(t, async () => new ProjectMemory(dir));
  const reopened = new ProjectMemory(dir);
  assert.equal((await reopened.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).total, 3);
  const snapshot = await reopened.exportSnapshot();
  const imported = new ProjectMemory(path.join(dir, 'imported-fs'));
  await imported.importSnapshot(snapshot);
  assert.equal((await new ProjectMemory(path.join(dir, 'imported-fs')).listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).total, 3);
});

test('SQLite system provider attempt history validates transitions and survives reopen', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-attempt-sqlite-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'memory.sqlite');
  const store = new SQLiteMemory(file);
  await verifyStore(t, async () => store);
  store.close();
  const reopened = new SQLiteMemory(file);
  assert.equal((await reopened.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).total, 3);
  const snapshot = await reopened.exportSnapshot();
  const imported = new SQLiteMemory(path.join(dir, 'imported.sqlite'));
  await imported.importSnapshot(snapshot);
  assert.equal((await imported.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).total, 3);
  imported.close();
  reopened.close();
});

test('system provider attempt event rejects missing fields and untrusted payload additions', () => {
  assert.throws(() => makeSystemProviderAttemptEvent({...metadata, prompt: 'secret'}, 'prepared'), {code: 'invalid_system_provider_attempt'});
  assert.throws(() => makeSystemProviderAttemptEvent(metadata, 'done'), {code: 'invalid_system_provider_attempt'});
});
