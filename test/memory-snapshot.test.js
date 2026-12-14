import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {atomicJson, readJson} from '../src/fsutil.js';
import {sealMemorySnapshot, validateMemorySnapshot, MEMORY_SNAPSHOT_FORMAT, MAX_MEMORY_SNAPSHOT_BYTES, MAX_MEMORY_SNAPSHOT_FILE_BYTES} from '../src/memory-snapshot.js';

test('snapshot file byte limit includes the SHA-256 envelope field and trailing newline', () => {
  assert.equal(MAX_MEMORY_SNAPSHOT_FILE_BYTES - MAX_MEMORY_SNAPSHOT_BYTES, 77);
});

test('portable snapshot envelope is deterministic to validate and detects payload tampering', () => {
  const snapshot = sealMemorySnapshot({projects: [{id: 'demo'}]}, {store: 'filesystem', schema: 1});
  assert.equal(snapshot.format, MEMORY_SNAPSHOT_FORMAT);
  assert.deepEqual(validateMemorySnapshot(snapshot), {projects: [{id: 'demo'}]});
  assert.throws(() => validateMemorySnapshot({...snapshot, payload: {projects: []}}), /integrity check failed/);
});

test('portable snapshots refuse secret-like values in payload and metadata', () => {
  const fakeToken = 'sk-ant-' + 'abcdefghijklmnopqrstuvwxyz123456';
  const keyName = 'api_' + 'key';
  const fakeKey = 'abcdefgh' + '12345678';
  assert.throws(() => sealMemorySnapshot({token: fakeToken}, {}), /secret patterns/);
  assert.throws(() => sealMemorySnapshot({}, {[keyName]: fakeKey}), /secret patterns/);
});

test('portable snapshot validator rejects unsupported and extended envelope shapes', () => {
  const snapshot = sealMemorySnapshot({projects: []}, {store: 'filesystem'});
  assert.throws(() => validateMemorySnapshot({...snapshot, version: 2}), /malformed/);
  assert.throws(() => validateMemorySnapshot({...snapshot, unsigned: true}), /malformed/);
});

test('portable snapshot handles shared references but rejects cycles and excessive nesting', () => {
  const shared = {id: 'same'};
  assert.deepEqual(validateMemorySnapshot(sealMemorySnapshot({items: [shared, shared]}, {})), {items: [shared, shared]});
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => sealMemorySnapshot(cyclic, {}), /circular reference/);
  let deep = {};
  for (let i = 0; i < 66; i++) deep = {child: deep};
  assert.throws(() => sealMemorySnapshot(deep, {}), /nesting exceeds/);
  assert.throws(() => sealMemorySnapshot({value: undefined}, {}), /non-JSON value/);
});

test('filesystem snapshot round-trip preserves mission, events, usage, checkpoint and recovery archive', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-memory-snapshot-'));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const source = new ProjectMemory(path.join(base, 'source'));
  await source.initProject('portable', {summary: 'project state'});
  await source.startMission('portable', 'mission-1', {goal: 'round-trip'});
  await source.appendEvent('portable', 'mission-1', 'checkpointed', {seq: 1});
  await source.recordCheckpoint('portable', 'mission-1', {summary: 'kept'});
  await source.mutateMission('portable', 'mission-1', current => ({...current, sequence: 999_999}));
  assert.equal((await source.checkpoint('portable', 'mission-1', {summary: 'latest checkpoint'})).sequence, 1_000_000);
  await fs.writeFile(source.missionFile('portable', 'mission-1'), '{broken mission state', 'utf8');
  const repairReport = await source.inspectIntegrity();
  const repair = await source.repairIntegrity(repairReport, {apply: true});
  assert.equal(repair.actions[0].status, 'restored');
  assert.equal((await source.getMission('portable', 'mission-1')).sequence, 1_000_000);
  await source.recordUsage('portable', 'mission-1', {at: new Date().toISOString(), status: 'success', provider: 'test', model: 'test', input_tokens: 1, output_tokens: 2, total_tokens: 3, estimated_cost_usd: 0});
  await source.recordSystemUsage({at: new Date().toISOString(), status: 'success', provider: 'test', model: 'system', input_tokens: 2, output_tokens: 1, total_tokens: 3, estimated_cost_usd: 0});
  await source.updateProviderStatus('test', current => ({...current, status: 'healthy'}));
  const admissionPolicy = {schema: 1, global_limit: 3, project_limit: 2};
  await source.withMissionAdmissionLock(directory => atomicJson(path.join(directory, 'policy.json'), admissionPolicy));
  const archive = path.join(source.missionDir('portable', 'mission-1'), 'state.json.corrupt-2026-12-10T120000000Z-01234567-89ab-cdef-0123-456789abcdef');
  await fs.writeFile(archive, '{previous corrupt state}', 'utf8');

  const snapshot = await source.exportSnapshot();
  assert.deepEqual(JSON.parse(snapshot.payload.entries.find(entry => entry.path === 'mission-admission/policy.json').content), admissionPolicy);
  const destination = new ProjectMemory(path.join(base, 'restored'));
  const result = await destination.importSnapshot(snapshot);
  assert.equal(result.imported, true);
  assert.deepEqual(await destination.withMissionAdmissionLock(directory => readJson(path.join(directory, 'policy.json'), null)), admissionPolicy);
  assert.equal((await destination.getProject('portable')).summary, 'project state');
  assert.equal((await destination.getMission('portable', 'mission-1')).goal, 'round-trip');
  assert.equal((await destination.readJournal('portable', 'mission-1')).events.length, 2);
  assert.equal((await destination.usageRecords('portable', 'mission-1')).length, 1);
  assert.equal((await destination.getDailyUsage(new Date().toISOString().slice(0, 10))).calls, 2);
  assert.equal((await destination.getProviderStatus()).providers.test.status, 'healthy');
  assert.equal(await fs.readFile(path.join(destination.missionDir('portable', 'mission-1'), path.basename(archive)), 'utf8'), '{previous corrupt state}');
  await assert.rejects(destination.importSnapshot(snapshot), /destination that does not already exist/);
});

test('filesystem snapshot import rejects unsafe paths and corrupt state without publishing destination', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-memory-snapshot-invalid-'));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const destinationPath = path.join(base, 'restored');
  const destination = new ProjectMemory(destinationPath);
  const unsafe = sealMemorySnapshot({entries: [{path: '../escape', content: 'x'}]}, {adapter: 'filesystem'});
  await assert.rejects(destination.importSnapshot(unsafe), /invalid or duplicate entry/);
  assert.equal(await fs.stat(destinationPath).then(() => true, error => error.code !== 'ENOENT'), false);

  const corrupt = sealMemorySnapshot({entries: [{path: 'projects/bad/project.json', content: '{broken'}]}, {adapter: 'filesystem'});
  await assert.rejects(destination.importSnapshot(corrupt), /invalid JSON/);
  assert.equal(await fs.stat(destinationPath).then(() => true, error => error.code !== 'ENOENT'), false);
});

test('filesystem snapshots reject non-file SQLite adapter paths at the state root', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-memory-snapshot-sqlite-path-'));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  for (const name of ['memory.sqlite', 'memory.sqlite-wal', 'memory.sqlite-shm']) {
    const root = path.join(base, name);
    await fs.mkdir(root);
    const memory = new ProjectMemory(root);
    await fs.mkdir(path.join(root, name));
    await assert.rejects(memory.exportSnapshot(), /non-regular SQLite adapter path/);
  }
});

test('concurrent filesystem imports to the same absent destination serialize without overwriting the winner', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-memory-snapshot-concurrent-'));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const source = new ProjectMemory(path.join(base, 'source'));
  await source.initProject('portable', {summary: 'single published winner'});
  const snapshot = await source.exportSnapshot();
  const destinationPath = path.join(base, 'restored');
  const first = new ProjectMemory(destinationPath);
  const second = new ProjectMemory(destinationPath);
  const outcomes = await Promise.allSettled([first.importSnapshot(snapshot), second.importSnapshot(snapshot)]);
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(result => result.status === 'rejected').length, 1);
  assert.equal((await new ProjectMemory(destinationPath).getProject('portable')).summary, 'single published winner');
});
