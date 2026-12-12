import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {SQLiteMemory} from '../src/sqlite-memory.js';
import {ProjectMemory} from '../src/memory.js';
import {atomicJson, readJson} from '../src/fsutil.js';

test('SQLite exports a portable snapshot that filesystem memory imports without losing receipts or recovery metadata', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-sqlite-snapshot-'));
  const source = new SQLiteMemory(path.join(base, 'source.sqlite'));
  t.after(async () => { source.close(); await fs.rm(base, {recursive: true, force: true}); });
  await source.initProject('portable');
  await source.startMission('portable', 'mission-1', {goal: 'sqlite to filesystem'});
  await source.appendEvent('portable', 'mission-1', 'snapshot_test', {ok: true});
  await source.recordCheckpoint('portable', 'mission-1', {summary: 'preserved'});
  await source.recordUsage('portable', 'mission-1', {usage_id: 'usage-1', at: new Date().toISOString(), status: 'success', provider: 'test', model: 'test', input_tokens: 1, output_tokens: 2, total_tokens: 3, estimated_cost_usd: 0});
  await source.recordSystemUsage({usage_id: 'system-1', at: new Date().toISOString(), status: 'success', provider: 'test', model: 'system', input_tokens: 2, output_tokens: 1, total_tokens: 3, estimated_cost_usd: 0});
  const reservationDay = new Date().toISOString().slice(0, 10);
  const portableReservation = {id: 'portable-active-reservation', usage_id: 'portable-reservation-usage', day: reservationDay,
    scope: 'mission', project_id: 'portable', mission_id: 'mission-1', calls: 1, tokens: 2, cost: 0.01, status: 'reserved', created_at: new Date().toISOString()};
  await source.reserveBudgetReservation(portableReservation, {});
  await source.updateProviderStatus('test', () => ({status: 'healthy'}));
  const archive = {archive_id: '01234567-89ab-cdef-0123-456789abcdef', project_id: 'portable', mission_id: 'mission-1', created_at: new Date().toISOString(), reason: 'corrupt_mission_state', checkpoint_sequence: 1, original_data: '{broken state'};
  source.db.prepare('INSERT INTO recovery_archive(archive_id, project_id, mission_id, created_at, reason, checkpoint_sequence, original_data) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(archive.archive_id, archive.project_id, archive.mission_id, archive.created_at, archive.reason, archive.checkpoint_sequence, archive.original_data);

  const admissionPolicy = {schema: 1, global_limit: 4, project_limit: 3};
  await source.withMissionAdmissionLock(directory => atomicJson(path.join(directory, 'policy.json'), admissionPolicy));
  const snapshot = await source.exportSnapshot();
  assert.equal(snapshot.source.adapter, 'sqlite-wal-prototype');
  assert.deepEqual(JSON.parse(snapshot.payload.entries.find(entry => entry.path === 'mission-admission/policy.json').content), admissionPolicy);
  const destination = new ProjectMemory(path.join(base, 'restored'));
  await destination.importSnapshot(snapshot);
  assert.deepEqual(await destination.withMissionAdmissionLock(directory => readJson(path.join(directory, 'policy.json'), null)), admissionPolicy);
  await destination.reserveBudgetReservation(portableReservation, {});
  assert.equal((await destination.getMission('portable', 'mission-1')).goal, 'sqlite to filesystem');
  assert.equal((await destination.readJournal('portable', 'mission-1')).events[0].type, 'snapshot_test');
  assert.equal((await destination.usageRecords('portable', 'mission-1')).length, 1);
  assert.equal((await destination.getDailyUsage(new Date().toISOString().slice(0, 10))).calls, 2);
  assert.equal(JSON.parse(await fs.readFile(path.join(destination.usageDir(), 'budget-reservations.json'), 'utf8')).reservations['portable-active-reservation'].id, 'portable-active-reservation');
  const importedArchive = JSON.parse(await fs.readFile(path.join(destination.missionDir('portable', 'mission-1'), 'recovery-archives', `${archive.archive_id}.json`), 'utf8'));
  assert.deepEqual(importedArchive, archive);
});

test('filesystem exports a portable snapshot that SQLite imports atomically into an empty database', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-filesystem-to-sqlite-'));
  const source = new ProjectMemory(path.join(base, 'source'));
  const databasePath = path.join(base, 'restored.sqlite');
  let restored;
  t.after(async () => { try { restored?.close(); } catch {} await fs.rm(base, {recursive: true, force: true}); });
  await source.initProject('portable');
  await source.startMission('portable', 'mission-2', {goal: 'filesystem to SQLite'});
  await source.appendEvent('portable', 'mission-2', 'portable_event', {seq: 7});
  await source.recordCheckpoint('portable', 'mission-2', {summary: 'preserved'});
  await source.mutateMission('portable', 'mission-2', current => ({...current, sequence: 999_999}));
  assert.equal((await source.checkpoint('portable', 'mission-2', {summary: 'large sequence'})).sequence, 1_000_000);
  await fs.access(path.join(source.checkpointDir('portable', 'mission-2'), '1000000.json'));
  await source.recordUsage('portable', 'mission-2', {usage_id: 'portable-usage', at: new Date().toISOString(), status: 'success', provider: 'test', model: 'test', input_tokens: 4, output_tokens: 5, total_tokens: 9, estimated_cost_usd: 0});
  const reservationDay = new Date().toISOString().slice(0, 10);
  await source.reserveBudgetReservation({id: 'sqlite-import-reservation', usage_id: 'sqlite-import-usage', day: reservationDay,
    scope: 'mission', project_id: 'portable', mission_id: 'mission-2', calls: 1, tokens: 9, cost: 0.01, status: 'reserved', created_at: new Date().toISOString()}, {});
  await source.updateProviderStatus('test', () => ({status: 'healthy'}));

  const admissionPolicy = {schema: 1, global_limit: 5, project_limit: 2};
  await source.withMissionAdmissionLock(directory => atomicJson(path.join(directory, 'policy.json'), admissionPolicy));
  const snapshot = await source.exportSnapshot();
  assert.deepEqual(JSON.parse(snapshot.payload.entries.find(entry => entry.path === 'mission-admission/policy.json').content), admissionPolicy);
  restored = new SQLiteMemory(databasePath);
  const result = await restored.importSnapshot(snapshot);
  assert.equal(result.imported, true);
  assert.deepEqual(await restored.withMissionAdmissionLock(directory => readJson(path.join(directory, 'policy.json'), null)), admissionPolicy);
  assert.equal((await restored.getMission('portable', 'mission-2')).goal, 'filesystem to SQLite');
  assert.equal((await restored.readJournal('portable', 'mission-2')).events[0].seq, 1);
  assert.equal(restored.db.prepare('SELECT COUNT(*) AS count FROM checkpoints WHERE project_id = ? AND mission_id = ? AND sequence = ?').get('portable', 'mission-2', 1_000_000).count, 1);
  assert.equal((await restored.usageRecords('portable', 'mission-2')).length, 1);
  assert.equal((await restored.getDailyUsage(new Date().toISOString().slice(0, 10))).calls, 1);
  assert.equal(restored.db.prepare('SELECT COUNT(*) AS count FROM budget_reservations WHERE reservation_id = ?').get('sqlite-import-reservation').count, 1);
  assert.equal((await restored.getProviderStatus()).providers.test.status, 'healthy');
  await assert.rejects(restored.importSnapshot(snapshot), /empty destination store/);
});
