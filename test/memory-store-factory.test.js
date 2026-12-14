import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {createMemoryStore} from '../src/memory-store-factory.js';
import {assertMemoryStore, assertMemoryStoreMaintenance} from '../src/memory-store.js';
import {config} from '../src/config.js';
import {ConfigError} from '../src/errors.js';

const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const sqliteBuiltinReady = nodeMajor > 23 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13);
const sqliteTest = (name, fn) => !sqliteBuiltinReady
  ? test(name, {skip: 'node:sqlite requires Node 22.13+ or 24+'}, fn)
  : test(name, fn);

async function tempRoot(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-store-factory-'));
  let closeStore;
  t.after(async () => {
    closeStore?.();
    await fs.rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 50});
  });
  return {root, setClose: close => { closeStore = close; }};
}

test('memory store configuration preserves filesystem as the default and rejects unknown names', () => {
  assert.equal(config({}).memoryStore, 'filesystem');
  assert.equal(config({DZ23_MEMORY_STORE: 'sqlite-wal'}).memoryStore, 'sqlite-wal');
  assert.throws(() => config({DZ23_MEMORY_STORE: 'remote'}), /DZ23_MEMORY_STORE must be filesystem or sqlite-wal/);
});

test('lock timeout defaults and custom values leave room for safe stale-lock recovery', () => {
  const defaults = config({});
  assert.deepEqual([defaults.lockTimeoutMs, defaults.lockStaleMs], [35_000, 30_000]);
  const customStale = config({DZ23_LOCK_STALE_MS: '60000'});
  assert.deepEqual([customStale.lockTimeoutMs, customStale.lockStaleMs], [65_000, 60_000]);
  const customPair = config({DZ23_LOCK_TIMEOUT_MS: '75000', DZ23_LOCK_STALE_MS: '60000'});
  assert.deepEqual([customPair.lockTimeoutMs, customPair.lockStaleMs], [75_000, 60_000]);
  assert.equal(customPair.configIssues.some(issue => issue.variable === 'DZ23_LOCK_TIMEOUT_MS' && issue.level === 'error'), false);
  const invalidPair = config({DZ23_LOCK_TIMEOUT_MS: '60000', DZ23_LOCK_STALE_MS: '60000'});
  assert.equal(invalidPair.configIssues.some(issue => issue.variable === 'DZ23_LOCK_TIMEOUT_MS' && issue.level === 'error'), true);
  const maximumStale = config({DZ23_LOCK_STALE_MS: '3600000'});
  assert.deepEqual([maximumStale.lockTimeoutMs, maximumStale.lockStaleMs], [3_605_000, 3_600_000]);
});

test('store factory keeps the filesystem adapter as default', async t => {
  const {root} = await tempRoot(t);
  const stateDir = path.join(root, 'state');
  const memory = await createMemoryStore({stateDir});
  assert.ok(memory instanceof ProjectMemory);
  assert.equal(memory.storeType, 'filesystem');
});

sqliteTest('store factory opens a validated SQLite store only when explicitly selected', async t => {
  const scope = await tempRoot(t);
  const stateDir = path.join(scope.root, 'state');
  const memory = await createMemoryStore({stateDir, memoryStore: 'sqlite-wal'});
  scope.setClose(() => memory.close());
  assert.equal(memory.storeType, 'sqlite-wal-prototype');
  assert.equal(memory.root, stateDir);
  assert.equal(assertMemoryStore(memory).ok, true);
  assert.equal(assertMemoryStoreMaintenance(memory).ok, true);
  assert.deepEqual([memory.lockTimeoutMs, memory.lockStaleMs], [35_000, 30_000]);
  await memory.initProject('alpha');
  assert.deepEqual(await memory.listProjects(), ['alpha']);
});

sqliteTest('store factory passes configured lock recovery bounds to SQLite', async t => {
  const scope = await tempRoot(t);
  const stateDir = path.join(scope.root, 'state');
  const cfg = config({DZ23_MEMORY_STORE: 'sqlite-wal', DZ23_STATE_DIR: stateDir,
    DZ23_LOCK_TIMEOUT_MS: '75000', DZ23_LOCK_STALE_MS: '60000'});
  const memory = await createMemoryStore(cfg);
  scope.setClose(() => memory.close());
  assert.deepEqual([memory.lockTimeoutMs, memory.lockStaleMs], [75_000, 60_000]);
});

sqliteTest('store factory refuses to silently switch back to empty filesystem memory while a SQLite database exists', async t => {
  const scope = await tempRoot(t);
  const stateDir = path.join(scope.root, 'state');
  const sqlite = await createMemoryStore({stateDir, memoryStore: 'sqlite-wal'});
  scope.setClose(() => sqlite.close());
  await sqlite.initProject('alpha');
  await assert.rejects(createMemoryStore({stateDir}),
    error => error instanceof ConfigError && /SQLite database exists/.test(error.message));
  assert.deepEqual(await sqlite.listProjects(), ['alpha']);
});

sqliteTest('store factory refuses to hide existing filesystem memory behind an empty SQLite database', async t => {
  const {root} = await tempRoot(t);
  const stateDir = path.join(root, 'state');
  const legacy = new ProjectMemory(stateDir);
  await legacy.initProject('alpha');
  await legacy.startMission('alpha', 'keep');

  await assert.rejects(createMemoryStore({stateDir, memoryStore: 'sqlite-wal'}),
    error => error instanceof ConfigError && /existing filesystem memory/.test(error.message));
  assert.ok(await legacy.getMission('alpha', 'keep'));
  await assert.rejects(fs.access(path.join(stateDir, 'memory.sqlite')), error => error.code === 'ENOENT');
});
