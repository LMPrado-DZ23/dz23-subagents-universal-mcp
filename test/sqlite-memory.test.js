import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {SCHEMA_VERSIONS} from '../src/constants.js';
import {assertMemoryStore, assertMemoryStoreMaintenance} from '../src/memory-store.js';
import {claimMissionFence, releaseMissionFence} from '../src/mission-fencing.js';
import {inspectMemory, repairMemory} from '../src/memory-repair.js';
import {makeUnresolvedSystemProviderReconciliation, validateSystemProviderReconciliationHistory} from '../src/system-provider-reconciliations.js';
let SQLiteMemory;
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const sqliteBuiltinReady = nodeMajor > 23 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13);
if (sqliteBuiltinReady) ({SQLiteMemory} = await import('../src/sqlite-memory.js'));
const sqliteTest = (name, fn) => !sqliteBuiltinReady
  ? test(name, {skip: 'node:sqlite requires --experimental-sqlite on Node 22.5-22.12 and 23.0-23.3'}, fn)
  : test(name, fn);

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-sqlite-memory-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return path.join(dir, 'memory.sqlite');
}

function runWorker(file, count) {
  const source = `
    import {SQLiteMemory} from ${JSON.stringify(new URL('../src/sqlite-memory.js', import.meta.url).href)};
    const memory = new SQLiteMemory(process.argv[1], {busyTimeoutMs: 15000});
    for (let i = 0; i < Number(process.argv[2]); i++) await memory.appendEvent('p', 'm', 'worker', {i});
    memory.close();
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, file, String(count)], {stdio: 'ignore'});
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`SQLite worker exited ${code}`)));
  });
}

function runFreshWorker(file) {
  const source = `
    import {SQLiteMemory} from ${JSON.stringify(new URL('../src/sqlite-memory.js', import.meta.url).href)};
    const memory = new SQLiteMemory(process.argv[1], {busyTimeoutMs: 15000});
    await memory.startMission('fresh', 'm');
    await memory.appendEvent('fresh', 'm', 'initialized');
    memory.close();
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, file], {stdio: ['ignore', 'ignore', 'pipe']});
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-2000); });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`SQLite initializer exited ${code}: ${stderr}`)));
  });
}

function runConcurrentMigrator(file, startFile, workerId) {
  const source = `
    import fs from 'node:fs/promises';
    import {SQLiteMemory} from ${JSON.stringify(new URL('../src/sqlite-memory.js', import.meta.url).href)};
    process.stdout.write('READY\\n');
    while (true) {
      try { await fs.access(process.argv[2]); break; }
      catch { await new Promise(resolve => setTimeout(resolve, 5)); }
    }
    const memory = new SQLiteMemory(process.argv[1], {busyTimeoutMs: 15000});
    const version = memory.db.prepare('PRAGMA user_version').get().user_version;
    await memory.appendEvent('p', 'm', 'concurrent-migrator-complete', {worker_id: process.argv[3]});
    memory.close();
    process.stdout.write('DONE ' + version + '\\n');
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source, file, startFile, workerId], {stdio: ['ignore', 'pipe', 'pipe']});
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout = `${stdout}${chunk}`.slice(-2000); });
  child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-2000); });
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`Concurrent SQLite migrator ${workerId} did not become ready: ${stderr}`)); }, 10_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    const poll = () => {
      if (stdout.startsWith('READY')) { clearTimeout(timeout); resolve(); }
      else if (child.exitCode !== null || child.signalCode !== null) { clearTimeout(timeout); reject(new Error(`Concurrent SQLite migrator ${workerId} exited ${child.exitCode ?? child.signalCode}: ${stderr}`)); }
      else setTimeout(poll, 10);
    };
    poll();
  });
  const exit = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`Concurrent SQLite migrator ${workerId} timed out: ${stderr}`)); }, 30_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('close', code => {
      clearTimeout(timeout);
      code === 0 ? resolve({stdout, stderr}) : reject(new Error(`Concurrent SQLite migrator ${workerId} exited ${code}: ${stderr}`));
    });
  });
  return {ready, exit, terminate: () => child.kill()};
}

function runLegacyTransactionWriter(file, releaseFile, projectData) {
  const source = `
    import {DatabaseSync} from 'node:sqlite';
    import fs from 'node:fs/promises';
    const db = new DatabaseSync(process.argv[1]);
    db.exec('PRAGMA busy_timeout = 10000; BEGIN IMMEDIATE');
    db.prepare('INSERT INTO projects(project_id, data) VALUES (?, ?)').run('legacy-transaction', process.argv[3]);
    process.stdout.write('READY\\n');
    while (true) {
      try { await fs.access(process.argv[2]); break; }
      catch { await new Promise(resolve => setTimeout(resolve, 10)); }
    }
    db.exec('COMMIT');
    db.close();
    process.stdout.write('COMMITTED\\n');
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source, file, releaseFile, JSON.stringify(projectData)], {stdio: ['ignore', 'pipe', 'pipe']});
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-2000); });
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`Legacy transaction writer did not become ready: ${stderr}`)); }, 10_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    const poll = () => {
      if (stdout.includes('READY')) { clearTimeout(timeout); resolve(); }
      else if (child.exitCode !== null || child.signalCode !== null) { clearTimeout(timeout); reject(new Error(`Legacy transaction writer exited ${child.exitCode ?? child.signalCode}: ${stderr}`)); }
      else setTimeout(poll, 10);
    };
    poll();
  });
  const exit = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`Legacy transaction writer timed out: ${stderr}`)); }, 20_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('close', code => {
      clearTimeout(timeout);
      code === 0 ? resolve({stdout, stderr}) : reject(new Error(`Legacy transaction writer exited ${code}: ${stderr}`));
    });
  });
  return {ready, exit, release: () => fs.writeFile(releaseFile, 'release'), terminate: () => child.kill()};
}

function runActiveTransactionMigrator(file) {
  const source = `
    import {DatabaseSync} from 'node:sqlite';
    import {SQLiteMemory} from ${JSON.stringify(new URL('../src/sqlite-memory.js', import.meta.url).href)};
    const originalExec = DatabaseSync.prototype.exec;
    DatabaseSync.prototype.exec = function(sql, ...args) {
      if (sql === 'BEGIN IMMEDIATE') process.stdout.write('MIGRATION_LOCK_ATTEMPT\\n');
      const result = originalExec.call(this, sql, ...args);
      if (sql === 'BEGIN IMMEDIATE') process.stdout.write('MIGRATION_LOCK_ACQUIRED\\n');
      return result;
    };
    const memory = new SQLiteMemory(process.argv[1], {busyTimeoutMs: 10000});
    const version = memory.db.prepare('PRAGMA user_version').get().user_version;
    memory.close();
    process.stdout.write('MIGRATED ' + version + '\\n');
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source, file], {stdio: ['ignore', 'pipe', 'pipe']});
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-2000); });
  const attempting = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`SQLite migrator did not attempt BEGIN IMMEDIATE: ${stderr}`)); }, 10_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    const poll = () => {
      if (stdout.includes('MIGRATION_LOCK_ATTEMPT')) { clearTimeout(timeout); resolve(); }
      else if (child.exitCode !== null || child.signalCode !== null) { clearTimeout(timeout); reject(new Error(`SQLite migrator exited ${child.exitCode ?? child.signalCode}: ${stderr}`)); }
      else setTimeout(poll, 10);
    };
    poll();
  });
  const exit = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`SQLite migrator timed out: ${stderr}`)); }, 20_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('close', code => {
      clearTimeout(timeout);
      code === 0 ? resolve({stdout, stderr}) : reject(new Error(`SQLite migrator exited ${code}: ${stderr}`));
    });
  });
  return {attempting, exit, isRunning: () => child.exitCode === null && child.signalCode === null,
    hasAcquiredLock: () => stdout.includes('MIGRATION_LOCK_ACQUIRED'), terminate: () => child.kill()};
}

function runLegacyV7Writer(file) {
  const source = `
    import {DatabaseSync} from 'node:sqlite';
    import fs from 'node:fs/promises';
    const db = new DatabaseSync(process.argv[1]);
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version !== 7) throw new Error('Expected legacy schema v7, got ' + version);
    const insert = db.prepare('INSERT INTO system_provider_reconciliations(action_id, attempt_id, data) VALUES (?, ?, ?)');
    process.stdout.write('READY\\n');
    while (true) {
      try { await fs.access(process.argv[2]); break; }
      catch { await new Promise(resolve => setTimeout(resolve, 10)); }
    }
    insert.run('legacy-writer-action', 'legacy-writer-attempt', '{"schema":1,"decision":"unresolved"}');
    db.close();
  `;
  const releaseFile = `${file}.legacy-v7-release`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source, file, releaseFile], {stdio: ['ignore', 'pipe', 'pipe']});
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout = `${stdout}${chunk}`.slice(-2000); });
  child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-2000); });
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error(`Legacy SQLite writer did not become ready: ${stderr}`));
    }, 10_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    const poll = () => {
      if (stdout.startsWith('READY')) { clearTimeout(timeout); resolve(); }
      else if (child.exitCode !== null) { clearTimeout(timeout); reject(new Error(`Legacy SQLite writer exited ${child.exitCode}: ${stderr}`)); }
      else setTimeout(poll, 10);
    };
    poll();
  });
  let exitTimeout;
  let exitTimedOut = false;
  const exit = new Promise((resolve, reject) => {
    child.once('error', error => { clearTimeout(exitTimeout); reject(error); });
    child.once('exit', code => {
      clearTimeout(exitTimeout);
      if (exitTimedOut) reject(new Error(`Legacy SQLite writer did not exit after release: ${stderr}`));
      else code === 0 ? resolve() : reject(new Error(`Legacy SQLite writer exited ${code}: ${stderr}`));
    });
  });
  let releasePromise;
  return {
    ready,
    release: () => releasePromise ??= fs.writeFile(releaseFile, 'release').then(() => {
      if (child.exitCode === null) exitTimeout = setTimeout(() => {
        exitTimedOut = true;
        child.kill('SIGKILL');
      }, 10_000);
    }),
    exit,
    terminate: () => child.kill()
  };
}

function runMigrationCrash(file, targetVersion) {
  const migrationUrl = new URL('../src/sqlite-memory-migration.js', import.meta.url).href;
  const transactionUrl = new URL('../src/sqlite-memory-transactions.js', import.meta.url).href;
  const source = `
    import {DatabaseSync} from 'node:sqlite';
    import {migrateSQLiteDatabase} from ${JSON.stringify(migrationUrl)};
    import {runSQLiteTransaction} from ${JSON.stringify(transactionUrl)};
    const memory = {db: new DatabaseSync(process.argv[1]), transactionActive: false,
      transaction(fn) { return runSQLiteTransaction(this, fn); }};
    migrateSQLiteDatabase(memory, {afterVersionApplied(version) {
      if (version === Number(process.argv[2])) process.exit(86);
    }});
    memory.db.close();
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, file, String(targetVersion)], {stdio: ['ignore', 'ignore', 'pipe']});
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-2000); });
    child.once('error', reject);
    child.once('exit', code => resolve({code, stderr}));
  });
}

function runSQLiteCopyCrash(sourceFile, destination, mode) {
  const fsUrl = 'node:fs/promises';
  const sqliteMemoryUrl = new URL('../src/sqlite-memory.js', import.meta.url).href;
  const source = `
    import fs from ${JSON.stringify(fsUrl)};
    const link = fs.link.bind(fs);
    fs.link = async (...args) => {
      if (process.argv[4] === 'before-link') process.exit(86);
      await link(...args);
      process.exit(86);
    };
    const {SQLiteMemory} = await import(${JSON.stringify(sqliteMemoryUrl)});
    if (process.argv[3].startsWith('backup')) {
      const memory = new SQLiteMemory(process.argv[1]);
      await memory.backupTo(process.argv[2]);
    } else {
      await SQLiteMemory.restoreBackupTo(process.argv[1], process.argv[2]);
    }
  `;
  return new Promise((resolve, reject) => {
    const [operation, point = 'after-link'] = mode.split(':');
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, sourceFile, destination, operation, point], {stdio: 'ignore'});
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error(`SQLite ${mode} crash worker timed out for ${destination}`));
    }, 30_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('exit', code => { clearTimeout(timeout); resolve(code); });
  });
}

function usageRecord(id, overrides = {}) {
  return {usage_id: id, schema: 1, at: '2026-12-10T12:00:00.000Z', provider: 'local', model: 'test', role: 'worker', status: 'success',
    input_tokens: 10, output_tokens: 5, total_tokens: 15, estimated_cost_usd: 0.001, cost_source: 'configured_price', ...overrides};
}

sqliteTest('filesystem and SQLite return equivalent core MemoryStore results', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-memory-core-parity-'));
  const stores = [new ProjectMemory(path.join(dir, 'filesystem')), new SQLiteMemory(path.join(dir, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(dir, {recursive: true, force: true}); });
  const results = [];
  for (const store of stores) {
    await store.initProject('parity', {summary: 'shared project'});
    await store.startMission('parity', 'mission', {goal: 'shared behavior'});
    await store.updateMission('parity', 'mission', {summary: 'updated'});
    await store.appendEvent('parity', 'mission', 'started', {source: 'parity-test'});
    await store.checkpoint('parity', 'mission', {summary: 'checkpointed'});
    await store.recordUsage('parity', 'mission', usageRecord('parity-usage'));
    await store.updateProviderStatus('provider', current => ({...current, healthy: true}));
    const project = await store.getProject('parity');
    const mission = await store.getMission('parity', 'mission');
    const journal = await store.readJournal('parity', 'mission');
    const daily = await store.getDailyUsage('2026-12-10');
    const providers = await store.getProviderStatus();
    let missingMissionUsageError;
    try { await store.recordUsage('parity', 'missing', usageRecord('missing-mission-usage')); }
    catch (error) { missingMissionUsageError = {code: error.code, message: error.message}; }
    results.push({
      project: {summary: project.summary, usage_totals: project.usage_totals},
      mission: {goal: mission.goal, status: mission.status, summary: mission.summary, sequence: mission.sequence, usage: mission.usage},
      journal: {last_seq: journal.last_seq, invalid_lines: journal.invalid_lines,
        events: journal.events.map(({seq, type, payload}) => ({seq, type, payload}))},
      daily: {calls: daily.calls, failed_calls: daily.failed_calls, input_tokens: daily.input_tokens, output_tokens: daily.output_tokens,
        total_tokens: daily.total_tokens, cost_usd: daily.cost_usd, unknown_cost_calls: daily.unknown_cost_calls},
      usage: (await store.usageRecords('parity', 'mission')).map(({usage_id, status, input_tokens, output_tokens, total_tokens, estimated_cost_usd}) =>
        ({usage_id, status, input_tokens, output_tokens, total_tokens, estimated_cost_usd})),
      provider_healthy: providers.providers.provider.healthy,
      missingMissionUsageError,
      callsAfterRejectedUsage: (await store.getDailyUsage('2026-12-10')).calls
    });
  }
  assert.deepEqual(results[0], results[1]);
  assert.equal(results[0].missingMissionUsageError.code, 'mission_not_found');
  assert.equal(results[0].callsAfterRejectedUsage, 1);
});

sqliteTest('filesystem and SQLite reject async mission mutators without changing persisted state', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-memory-async-mutate-parity-'));
  const stores = [new ProjectMemory(path.join(dir, 'filesystem')), new SQLiteMemory(path.join(dir, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(dir, {recursive: true, force: true}); });
  for (const store of stores) {
    await store.startMission('parity', 'mission', {goal: 'preserve this mission'});
    const before = await store.getMission('parity', 'mission');
    await assert.rejects(
      store.mutateMission('parity', 'mission', async current => ({...current, goal: 'must not persist'})),
      error => error instanceof TypeError && /Mission mutator must return a synchronous object/.test(error.message)
    );
    assert.deepEqual(await store.getMission('parity', 'mission'), before);
  }
});

sqliteTest('filesystem and SQLite enforce the same fencing behavior for mission writes', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-memory-fence-parity-'));
  const stores = [new ProjectMemory(path.join(dir, 'filesystem')), new SQLiteMemory(path.join(dir, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(dir, {recursive: true, force: true}); });
  const outcomes = [];
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const checkpointCount = async store => {
    if (store.storeType === 'sqlite-wal-prototype') {
      return store.db.prepare('SELECT COUNT(*) AS count FROM checkpoints WHERE project_id = ? AND mission_id = ?').get('parity', 'mission').count;
    }
    return (await fs.readdir(store.checkpointDir('parity', 'mission'))).filter(name => /^\d{6,}\.json$/.test(name)).length;
  };
  for (const store of stores) {
    await store.startMission('parity', 'mission', {goal: 'compare fenced writes'});
    const owner = await claimMissionFence(store, 'parity', 'mission', 'current-owner', expiresAt);
    const fence = {epoch: owner.epoch, token: 'current-owner'};
    await store.recordAgentResult('parity', 'mission', {id: 'agent-1', role: 'worker', provider: 'local', model: 'fixture'}, 'accepted output', {fence});
    const acceptedEvent = await store.appendEvent('parity', 'mission', 'accepted', {value: 1}, {fence});
    const acceptedHandoff = await store.recordHandoff('parity', 'mission', {next: 'review'}, {fence});
    await releaseMissionFence(store, 'parity', 'mission', 'current-owner');
    const beforeStaleWrites = await store.getMission('parity', 'mission');
    const checkpointsBeforeStaleWrites = await checkpointCount(store);
    const staleErrors = [];
    for (const write of [
      () => store.recordAgentResult('parity', 'mission', {id: 'stale-agent', role: 'worker'}, 'must reject', {fence}),
      () => store.appendEvent('parity', 'mission', 'stale', {value: 2}, {fence}),
      () => store.recordHandoff('parity', 'mission', {next: 'must reject'}, {fence})
    ]) {
      await assert.rejects(write, error => {
        assert.equal(error.code, 'mission_lease_lost');
        staleErrors.push(error.code);
        return true;
      });
    }
    const afterStaleWrites = await store.getMission('parity', 'mission');
    const checkpointsAfterStaleWrites = await checkpointCount(store);
    const journal = await store.readJournal('parity', 'mission');
    const normalizeMission = mission => {
      const normalized = structuredClone(mission);
      delete normalized.created_at;
      delete normalized.updated_at;
      delete normalized.checkpoint_at;
      for (const output of normalized.agent_outputs || []) delete output.at;
      return normalized;
    };
    assert.deepEqual(normalizeMission(afterStaleWrites), normalizeMission(beforeStaleWrites));
    assert.equal(checkpointsAfterStaleWrites, checkpointsBeforeStaleWrites);
    outcomes.push({
      acceptedEvent: {seq: acceptedEvent.seq, type: acceptedEvent.type, payload: acceptedEvent.payload},
      acceptedHandoff,
      staleErrors,
      mission: normalizeMission(afterStaleWrites),
      checkpoints: checkpointsAfterStaleWrites,
      events: journal.events.map(({seq, type, payload}) => ({seq, type, payload}))
    });
  }
  assert.deepEqual(outcomes[0], outcomes[1]);
  assert.deepEqual(outcomes[0].staleErrors, ['mission_lease_lost', 'mission_lease_lost', 'mission_lease_lost']);
  assert.equal(outcomes[0].acceptedHandoff, true);
  assert.equal(outcomes[0].checkpoints, 1);
  assert.deepEqual(outcomes[0].events.map(event => event.type), ['accepted']);
});

function runUsageWorker(file, projectId, prefix, count) {
  const source = `
    import {SQLiteMemory} from ${JSON.stringify(new URL('../src/sqlite-memory.js', import.meta.url).href)};
    const memory = new SQLiteMemory(process.argv[1], {busyTimeoutMs: 15000});
    for (let i = 0; i < Number(process.argv[4]); i++) {
      await memory.recordUsage(process.argv[2], 'm', {usage_id: process.argv[3] + i, schema: 1, at: '2026-12-10T12:00:00.000Z', provider: 'local', model: 'test', role: 'worker', status: 'success', input_tokens: 1, output_tokens: 2, total_tokens: 3, estimated_cost_usd: 0.01});
    }
    memory.close();
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, file, projectId, prefix, String(count)], {stdio: 'ignore'});
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`SQLite usage worker exited ${code}`)));
  });
}

sqliteTest('SQLite prototype matches basic project and mission memory behavior across reopen', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  const project = await memory.initProject('sample', {summary: 'basic parity'});
  const mission = await memory.startMission('sample', 'run-1', {goal: 'persist'});
  assert.equal(project.project_id, 'sample');
  assert.equal((await memory.getProject('sample')).summary, 'basic parity');
  assert.equal((await memory.getMission('sample', 'run-1')).goal, 'persist');
  await memory.updateMission('sample', 'run-1', {summary: 'updated'});
  await memory.appendEvent('sample', 'run-1', 'started', {source: 'test'});
  assert.equal(mission.status, 'active');
  assert.equal(memory.db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.equal(memory.db.prepare('PRAGMA user_version').get().user_version, 8);
  memory.close();

  const reopened = new SQLiteMemory(file);
  assert.equal((await reopened.getMission('sample', 'run-1')).summary, 'updated');
  const journal = await reopened.readJournal('sample', 'run-1');
  assert.equal(journal.events[0].type, 'started');
  assert.deepEqual(Object.keys(journal).sort(), ['events', 'invalid_lines', 'last_seq']);
  assert.equal(reopened.db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
  reopened.close();
});

sqliteTest('SQLite prototype implements mission checkpoint, agent output, context, and provider status APIs atomically', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file, {maxCheckpoints: 2, maxStoredOutputChars: 8});
  assertMemoryStore(memory);
  assertMemoryStoreMaintenance(memory);
  await memory.startMission('p', 'm', {goal: 'portable'});
  await memory.mutateMission('p', 'm', current => ({...current, summary: 'mutated'}));
  const agent = {id: 'a1', role: 'executor', provider: 'local', model: 'test'};
  const result = await memory.recordAgentResult('p', 'm', agent, '0123456789');
  assert.equal(result.last_output, '01234567');
  const cp1 = await memory.recordCheckpoint('p', 'm', {status: 'active', decisions: ['one']});
  const cp2 = await memory.recordCheckpoint('p', 'm', {decisions: ['two']});
  const cp3 = await memory.checkpoint('p', 'm', {summary: 'checkpointed'});
  assert.equal(cp3.sequence, cp2.sequence + 1);
  assert.equal(memory.db.prepare('SELECT COUNT(*) AS n FROM checkpoints').get().n, 2);
  assert.equal((await memory.getMission('p', 'm')).summary, 'checkpointed');
  assert.match(await memory.contextBundle('p', 'm'), /portable/);
  assert.equal((await memory.contextBundleDetailed('p', 'm')).sections.length > 0, true);
  assert.equal(await memory.recordHandoff('p', 'm', {from: 'executor'}), true);
  await memory.updateProviderStatus('provider', current => ({...current, healthy: true}));
  assert.equal((await memory.getProviderStatus()).providers.provider.healthy, true);
  await assert.rejects(memory.updateProviderStatus('provider', async current => ({...current, healthy: false})), /synchronous object/);
  assert.equal((await memory.getProviderStatus()).providers.provider.healthy, true);
  await assert.rejects(memory.mutateMission('p', 'missing', current => current), {code: 'mission_not_found'});
  await assert.rejects(memory.mutateMission('p', 'm', async current => current), /synchronous object/);
  await assert.rejects(memory.checkpoint('p', 'm', async () => ({})), /must be synchronous/);
  memory.close();
});

sqliteTest('SQLite backup and restore recover process death immediately before publication', async t => {
  const {DatabaseSync} = await import('node:sqlite');
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('pre-publish-crash', 'm', {goal: 'recover before link publication'});
  await memory.appendEvent('pre-publish-crash', 'm', 'preserve-before-publish');
  const dir = path.dirname(file);
  const backupFile = path.join(dir, 'before-publish-backup.sqlite');
  const unownedStage = path.join(dir, '.dz23-sqlite-copy-unowned-before-publish');
  await fs.mkdir(unownedStage);

  assert.equal(await runSQLiteCopyCrash(file, backupFile, 'backup:before-link'), 86);
  await assert.rejects(fs.lstat(backupFile), {code: 'ENOENT'});
  const backupStages = (await fs.readdir(dir)).filter(name => name.startsWith('.dz23-sqlite-copy-') && name !== '.dz23-sqlite-copy-locks' && name !== path.basename(unownedStage));
  assert.equal(backupStages.length, 1);
  const backupStage = path.join(dir, backupStages[0]);
  const backupStageEntries = await fs.readdir(backupStage);
  assert.equal(backupStageEntries.filter(name => name === 'dz23-owner.json').length, 1);
  const stagedBackupName = backupStageEntries.find(name => name.endsWith('.sqlite'));
  assert.ok(stagedBackupName, 'crashed backup left a staged database before publication');
  assert.ok((await fs.stat(path.join(backupStage, stagedBackupName))).size > 0);
  const stagedBackup = new DatabaseSync(path.join(backupStage, stagedBackupName), {readOnly: true});
  assert.deepEqual(stagedBackup.prepare('PRAGMA integrity_check').all().map(row => row.integrity_check), ['ok']);
  assert.equal(JSON.parse(stagedBackup.prepare('SELECT data FROM events WHERE project_id = ? AND mission_id = ?').get('pre-publish-crash', 'm').data).type, 'preserve-before-publish');
  stagedBackup.close();

  const backup = await memory.backupTo(backupFile);
  assert.equal(backup.verified, true);
  const restoredFile = path.join(dir, 'before-publish-restored.sqlite');
  assert.equal(await runSQLiteCopyCrash(backupFile, restoredFile, 'restore:before-link'), 86);
  await assert.rejects(fs.lstat(restoredFile), {code: 'ENOENT'});
  const restoreStages = (await fs.readdir(dir)).filter(name => name.startsWith('.dz23-sqlite-copy-') && name !== '.dz23-sqlite-copy-locks' && name !== path.basename(unownedStage));
  assert.equal(restoreStages.length, 1);
  const restoreStage = path.join(dir, restoreStages[0]);
  const restoreStageEntries = await fs.readdir(restoreStage);
  assert.equal(restoreStageEntries.filter(name => name === 'dz23-owner.json').length, 1);
  const stagedRestoreName = restoreStageEntries.find(name => name.endsWith('.sqlite'));
  assert.ok(stagedRestoreName, 'crashed restore left a staged database before publication');
  assert.ok((await fs.stat(path.join(restoreStage, stagedRestoreName))).size > 0);
  const stagedRestore = new DatabaseSync(path.join(restoreStage, stagedRestoreName), {readOnly: true});
  assert.deepEqual(stagedRestore.prepare('PRAGMA integrity_check').all().map(row => row.integrity_check), ['ok']);
  assert.equal(JSON.parse(stagedRestore.prepare('SELECT data FROM events WHERE project_id = ? AND mission_id = ?').get('pre-publish-crash', 'm').data).type, 'preserve-before-publish');
  stagedRestore.close();

  const restoredCopy = await SQLiteMemory.restoreBackupTo(backupFile, restoredFile);
  assert.equal(restoredCopy.verified, true);
  const restored = new SQLiteMemory(restoredFile);
  assert.deepEqual((await restored.readJournal('pre-publish-crash', 'm')).events.map(event => event.type), ['preserve-before-publish']);
  restored.close();
  assert.deepEqual((await fs.readdir(dir)).filter(name => name.startsWith('.dz23-sqlite-copy-') && name !== '.dz23-sqlite-copy-locks'), [path.basename(unownedStage)]);
  memory.close();
});

sqliteTest('SQLite integrity inspection and repair preserve corrupt bytes and restore a valid checkpoint', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('p', 'm', {goal: 'inspect'});
  await memory.checkpoint('p', 'm', {summary: 'valid snapshot'});
  assert.deepEqual(await inspectMemory(memory), {state_dir_exists: true, projects_scanned: 1, missions_scanned: 1, issues: []});

  memory.db.exec('PRAGMA ignore_check_constraints = ON');
  memory.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run('{invalid-json', 'p', 'm');
  memory.db.exec('PRAGMA ignore_check_constraints = OFF');
  const beforeInspection = memory.db.prepare('SELECT total_changes() AS n').get().n;
  const report = await inspectMemory(memory);
  const afterInspection = memory.db.prepare('SELECT total_changes() AS n').get().n;
  assert.equal(afterInspection, beforeInspection);
  assert.ok(report.issues.some(issue => issue.type === 'sqlite_integrity'));
  const issue = report.issues.find(item => item.type === 'corrupt_mission_state' && item.detail === 'invalid_json');
  assert.equal(issue.repairable, true);
  const dryRun = await repairMemory(memory, report);
  assert.equal(dryRun.actions[0].status, 'planned');
  assert.equal(memory.db.prepare('SELECT data FROM missions WHERE project_id = ? AND mission_id = ?').get('p', 'm').data, '{invalid-json');
  const repair = await repairMemory(memory, report, {apply: true});
  assert.equal(repair.applied, true);
  assert.equal(repair.actions[0].status, 'restored');
  assert.equal(repair.actions[0].archive_preserved, true);
  assert.equal((await memory.getMission('p', 'm')).summary, 'valid snapshot');
  assert.equal(memory.db.prepare('SELECT original_data FROM recovery_archive WHERE project_id = ? AND mission_id = ?').get('p', 'm').original_data, '{invalid-json');
  const restoredEvent = (await memory.readJournal('p', 'm')).events.at(-1);
  assert.equal(restoredEvent.type, 'memory_restored');
  assert.equal(restoredEvent.schema, SCHEMA_VERSIONS.event);
  assert.ok(restoredEvent.id);
  assert.ok(restoredEvent.ts);
  memory.close();
});

sqliteTest('SQLite repair rolls back archive, state, and event together on archive failure', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('p', 'm');
  await memory.checkpoint('p', 'm', {summary: 'snapshot'});
  memory.db.exec("PRAGMA ignore_check_constraints = ON; UPDATE missions SET data = '{bad' WHERE project_id = 'p' AND mission_id = 'm'; PRAGMA ignore_check_constraints = OFF;");
  const report = await inspectMemory(memory);
  memory.db.exec("CREATE TRIGGER fail_recovery_archive BEFORE INSERT ON recovery_archive BEGIN SELECT RAISE(ABORT, 'archive failure'); END");
  await assert.rejects(repairMemory(memory, report, {apply: true}), /archive failure/);
  assert.equal(memory.db.prepare('SELECT data FROM missions WHERE project_id = ? AND mission_id = ?').get('p', 'm').data, '{bad');
  assert.equal(memory.db.prepare('SELECT COUNT(*) AS n FROM recovery_archive').get().n, 0);
  assert.equal(memory.db.prepare("SELECT COUNT(*) AS n FROM events WHERE data LIKE '%memory_restored%'").get().n, 0);
  memory.close();
});

sqliteTest('SQLite integrity repair never downgrades a mission from a future schema', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('p', 'm');
  await memory.checkpoint('p', 'm', {summary: 'older snapshot'});
  memory.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run(JSON.stringify({schema: 999, project_id: 'p', mission_id: 'm'}), 'p', 'm');
  const report = await inspectMemory(memory);
  const issue = report.issues.find(item => item.type === 'corrupt_mission_state');
  assert.equal(issue.repairable, false);
  const result = await repairMemory(memory, report, {apply: true});
  assert.equal(result.actions.length, 0);
  assert.equal(JSON.parse(memory.db.prepare('SELECT data FROM missions WHERE project_id = ? AND mission_id = ?').get('p', 'm').data).schema, 999);
  memory.close();
});

sqliteTest('SQLite transactions roll back and foreign keys reject orphan missions', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  assert.throws(() => memory.transaction(() => {
    memory.db.prepare('INSERT INTO projects(project_id, data) VALUES (?, ?)').run('transient', '{}');
    throw new Error('rollback');
  }), /rollback/);
  assert.equal(await memory.getProject('transient'), null);
  assert.throws(() => memory.db.prepare('INSERT INTO missions(project_id, mission_id, data) VALUES (?, ?, ?)').run('missing', 'm', '{}'), /FOREIGN KEY/);
  memory.close();
});

sqliteTest('SQLite full-disk simulation rolls back earlier writes in the same transaction', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('p', 'm', {goal: 'before'});
  const beforePages = memory.db.prepare('PRAGMA page_count').get().page_count;
  memory.db.exec(`PRAGMA max_page_count = ${beforePages + 1}`);
  let fullError;
  let missionWriteAttempted = false;
  assert.throws(() => memory.transaction(() => {
    const project = JSON.parse(memory.db.prepare('SELECT data FROM projects WHERE project_id = ?').get('p').data);
    project.disk_full_probe = 'written-before-failure';
    memory.db.prepare('UPDATE projects SET data = ? WHERE project_id = ?').run(JSON.stringify(project), 'p');
    const mission = JSON.parse(memory.db.prepare('SELECT data FROM missions WHERE project_id = ? AND mission_id = ?').get('p', 'm').data);
    mission.goal = 'x'.repeat(256 * 1024);
    missionWriteAttempted = true;
    memory.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run(JSON.stringify(mission), 'p', 'm');
  }), error => { fullError = error; return missionWriteAttempted && (error.errcode === 13 || /full/i.test(error.message)); });
  assert.equal(missionWriteAttempted, true);
  assert.equal(fullError.rollbackError, undefined);
  assert.equal(Object.hasOwn(JSON.parse(memory.db.prepare('SELECT data FROM projects WHERE project_id = ?').get('p').data), 'disk_full_probe'), false);
  assert.equal((await memory.getMission('p', 'm')).goal, 'before');
  assert.deepEqual(memory.db.prepare('PRAGMA integrity_check').all().map(row => row.integrity_check), ['ok']);
  memory.db.exec('PRAGMA max_page_count = 1073741823');
  memory.close();
});

sqliteTest('SQLite recovers the last committed state after writer process termination mid-transaction', async t => {
  const file = await fixture(t);
  const initialized = new SQLiteMemory(file);
  await initialized.startMission('p', 'm', {goal: 'committed'});
  initialized.close();
  const moduleUrl = new URL('../src/sqlite-memory.js', import.meta.url).href;
  const source = `import {SQLiteMemory} from ${JSON.stringify(moduleUrl)};
    const memory = new SQLiteMemory(process.argv[1]);
    memory.db.exec('BEGIN IMMEDIATE');
    memory.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run(JSON.stringify({project_id:'p', mission_id:'m', goal:'uncommitted'}), 'p', 'm');
    process.stdout.write('transaction-open\\n');
    setInterval(() => {}, 1000);`;
  const worker = spawn(process.execPath, ['--input-type=module', '-e', source, file], {stdio: ['ignore', 'pipe', 'pipe']});
  t.after(() => { if (worker.exitCode === null && worker.signalCode === null) worker.kill(); });
  await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => { worker.kill(); reject(new Error('SQLite crash worker did not open its transaction')); }, 10_000);
    worker.stdout.setEncoding('utf8');
    worker.stdout.on('data', chunk => {
      output += chunk;
      if (output.includes('transaction-open')) { clearTimeout(timer); resolve(); }
    });
    worker.once('error', error => { clearTimeout(timer); reject(error); });
    worker.once('exit', code => {
      if (!output.includes('transaction-open')) { clearTimeout(timer); reject(new Error(`SQLite crash worker exited before opening transaction: ${code}`)); }
    });
  });
  const stopped = new Promise(resolve => worker.once('exit', resolve));
  worker.kill();
  await stopped;
  const recovered = new SQLiteMemory(file);
  assert.equal((await recovered.getMission('p', 'm')).goal, 'committed');
  assert.deepEqual(recovered.db.prepare('PRAGMA integrity_check').all().map(row => row.integrity_check), ['ok']);
  recovered.close();
});

sqliteTest('SQLite backup snapshots WAL state, refuses overwrite, and restores into a verified new file', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('p', 'm', {goal: 'snapshot'});
  await memory.appendEvent('p', 'm', 'before_backup');
  await memory.recordUsage('p', 'm', usageRecord('before-backup'));
  assert.equal(memory.db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');

  const backupFile = path.join(path.dirname(file), 'memory-backup.sqlite');
  const backup = await memory.backupTo(backupFile);
  assert.equal(backup.verified, true);
  assert.equal(backup.schema_version, 8);
  assert.deepEqual(backup.integrity_check, ['ok']);
  assert.equal(backup.foreign_key_violations, 0);
  assert.match(backup.sha256, /^[a-f0-9]{64}$/);
  await memory.appendEvent('p', 'm', 'after_backup');
  await assert.rejects(memory.backupTo(backupFile), {code: 'EEXIST'});

  const restoredFile = path.join(path.dirname(file), 'memory-restored.sqlite');
  const restore = await SQLiteMemory.restoreBackupTo(backupFile, restoredFile);
  assert.equal(restore.verified, true);
  assert.equal(restore.schema_version, 8);
  assert.equal(restore.validation.inspection_issues, 0);
  const restored = new SQLiteMemory(restoredFile);
  assert.equal((await restored.getMission('p', 'm')).goal, 'snapshot');
  assert.deepEqual((await restored.readJournal('p', 'm')).events.map(event => event.type), ['before_backup']);
  assert.equal((await restored.usageRecords('p', 'm')).length, 1);
  await assert.rejects(SQLiteMemory.restoreBackupTo(backupFile, restoredFile), {code: 'EEXIST'});
  assert.equal((await memory.readJournal('p', 'm')).events.at(-1).type, 'after_backup');
  restored.close();
  memory.close();
});

sqliteTest('SQLite backup and restore recover orphaned staging after process death at publication', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('crash', 'm', {goal: 'published'});
  await memory.appendEvent('crash', 'm', 'before_crash');
  const dir = path.dirname(file);
  const backupFile = path.join(dir, 'crash-backup.sqlite');
  const unrelatedEmptyStage = path.join(dir, '.dz23-sqlite-copy-unowned');
  await fs.mkdir(unrelatedEmptyStage);

  assert.equal(await runSQLiteCopyCrash(file, backupFile, 'backup'), 86);
  const backup = new SQLiteMemory(backupFile);
  assert.deepEqual((await backup.readJournal('crash', 'm')).events.map(event => event.type), ['before_crash']);
  backup.close();
  const backupStaging = (await fs.readdir(dir)).filter(name => name.startsWith('.dz23-sqlite-copy-') && name !== '.dz23-sqlite-copy-locks');
  assert.equal(backupStaging.length, 2);

  const restoredFile = path.join(dir, 'crash-restored.sqlite');
  assert.equal(await runSQLiteCopyCrash(backupFile, restoredFile, 'restore'), 86);
  const restored = new SQLiteMemory(restoredFile);
  assert.deepEqual((await restored.readJournal('crash', 'm')).events.map(event => event.type), ['before_crash']);
  restored.close();
  const restoreStaging = (await fs.readdir(dir)).filter(name => name.startsWith('.dz23-sqlite-copy-') && name !== '.dz23-sqlite-copy-locks');
  assert.equal(restoreStaging.length, 2);

  const secondBackup = path.join(dir, 'second-backup.sqlite');
  const result = await memory.backupTo(secondBackup);
  assert.equal(result.verified, true);
  assert.deepEqual((await fs.readdir(dir)).filter(name => name.startsWith('.dz23-sqlite-copy-') && name !== '.dz23-sqlite-copy-locks'),
    ['.dz23-sqlite-copy-unowned']);
  assert.equal((await fs.stat(unrelatedEmptyStage)).isDirectory(), true);
  assert.equal((await fs.readdir(dir)).filter(name => name === '.dz23-sqlite-copy-locks').length, 1);
  assert.equal((await fs.stat(backupFile)).isFile(), true);
  assert.equal((await fs.stat(restoredFile)).isFile(), true);
  memory.close();
});

sqliteTest('SQLite restore refuses future schema databases without creating a destination', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('p', 'm');
  memory.db.exec('PRAGMA user_version = 99');
  memory.close();
  const restoredFile = path.join(path.dirname(file), 'future-restored.sqlite');
  await assert.rejects(SQLiteMemory.restoreBackupTo(file, restoredFile), /Unsupported SQLite memory schema version: 99/);
  await assert.rejects(fs.stat(restoredFile), {code: 'ENOENT'});
});

sqliteTest('SQLite backup and restore refuse incomplete schemas and semantically corrupt records', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('p', 'm');
  const badSchemaBackup = path.join(path.dirname(file), 'bad-schema.sqlite');
  memory.db.exec('DROP TABLE provider_status');
  await assert.rejects(memory.backupTo(badSchemaBackup), /missing required tables: provider_status/);
  await assert.rejects(fs.stat(badSchemaBackup), {code: 'ENOENT'});
  memory.close();

  const corruptFile = path.join(path.dirname(file), 'semantically-corrupt.sqlite');
  const corrupt = new SQLiteMemory(corruptFile);
  await corrupt.startMission('p', 'm');
  corrupt.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run('null', 'p', 'm');
  corrupt.close();
  const restoredFile = path.join(path.dirname(file), 'corrupt-restored.sqlite');
  await assert.rejects(SQLiteMemory.restoreBackupTo(corruptFile, restoredFile), /semantic validation failed with 1 issue/);
  await assert.rejects(fs.stat(restoredFile), {code: 'ENOENT'});
});

sqliteTest('SQLite v1 databases migrate transactionally to v8 without losing projects, missions, or events', async t => {
  const file = await fixture(t);
  const original = new SQLiteMemory(file);
  await original.startMission('p', 'm', {goal: 'preserve'});
  await original.appendEvent('p', 'm', 'before-migration');
  original.close();

  const {DatabaseSync} = await import('node:sqlite');
  const legacy = new DatabaseSync(file);
  legacy.exec('BEGIN IMMEDIATE; DROP TABLE system_provider_reconciliations; DROP TABLE system_provider_attempt_events; DROP INDEX budget_reservations_mission; DROP INDEX budget_reservations_project; DROP INDEX budget_reservations_day; DROP TABLE budget_reservations; DROP TABLE recovery_archive; DROP TABLE checkpoints; DROP TABLE provider_status; DROP INDEX usage_records_recent; DROP TABLE usage_records; DROP TABLE usage_daily; PRAGMA user_version = 1; COMMIT;');
  legacy.close();

  const migrated = new SQLiteMemory(file);
  assert.equal(migrated.db.prepare('PRAGMA user_version').get().user_version, 8);
  assert.equal((await migrated.getMission('p', 'm')).goal, 'preserve');
  assert.equal((await migrated.readJournal('p', 'm')).events[0].type, 'before-migration');
  assert.equal((await migrated.getDailyUsage('2026-12-10')), null);
  migrated.close();
});

sqliteTest('two processes can migrate the same v1 database concurrently without losing legacy or new records', async t => {
  const file = await fixture(t);
  const original = new SQLiteMemory(file);
  await original.startMission('p', 'm', {goal: 'preserve across concurrent migration'});
  await original.appendEvent('p', 'm', 'before-migration');
  original.close();

  const {DatabaseSync} = await import('node:sqlite');
  const legacy = new DatabaseSync(file);
  legacy.exec(`BEGIN IMMEDIATE;
    DROP TABLE system_provider_reconciliations;
    DROP TABLE system_provider_attempt_events;
    DROP INDEX budget_reservations_mission;
    DROP INDEX budget_reservations_project;
    DROP INDEX budget_reservations_day;
    DROP TABLE budget_reservations;
    DROP TABLE recovery_archive;
    DROP TABLE checkpoints;
    DROP TABLE provider_status;
    DROP INDEX usage_records_recent;
    DROP TABLE usage_records;
    DROP TABLE usage_daily;
    PRAGMA user_version = 1;
    COMMIT;`);
  legacy.close();

  const startFile = `${file}.start-concurrent-migrators`;
  const workers = [runConcurrentMigrator(file, startFile, 'one'), runConcurrentMigrator(file, startFile, 'two')];
  t.after(() => workers.forEach(worker => worker.terminate()));
  await Promise.all(workers.map(worker => worker.ready));
  await fs.writeFile(startFile, 'start');
  const results = await Promise.all(workers.map(worker => worker.exit));
  assert.ok(results.every(result => result.stdout.includes('DONE 8')));

  const migrated = new SQLiteMemory(file);
  assert.equal(migrated.db.prepare('PRAGMA user_version').get().user_version, 8);
  assert.equal((await migrated.getMission('p', 'm')).goal, 'preserve across concurrent migration');
  const events = (await migrated.readJournal('p', 'm', 10)).events;
  assert.deepEqual(events.map(event => event.type), [
    'before-migration', 'concurrent-migrator-complete', 'concurrent-migrator-complete'
  ]);
  assert.deepEqual(events.slice(1).map(event => event.payload.worker_id).sort(), ['one', 'two']);
  assert.deepEqual((await migrated.inspectIntegrity()).issues, []);
  migrated.close();
});

sqliteTest('SQLite schema migration waits at BEGIN IMMEDIATE for an active legacy writer transaction', async t => {
  const file = await fixture(t);
  const original = new SQLiteMemory(file);
  await original.startMission('p', 'm', {goal: 'preserve legacy transaction data'});
  const transactionProject = {...await original.getProject('p'), project_id: 'legacy-transaction', summary: 'committed before schema migration'};
  original.close();

  const {DatabaseSync} = await import('node:sqlite');
  const legacy = new DatabaseSync(file);
  legacy.exec(`BEGIN IMMEDIATE;
    DROP TABLE system_provider_reconciliations;
    DROP TABLE system_provider_attempt_events;
    DROP INDEX budget_reservations_mission;
    DROP INDEX budget_reservations_project;
    DROP INDEX budget_reservations_day;
    DROP TABLE budget_reservations;
    DROP TABLE recovery_archive;
    DROP TABLE checkpoints;
    DROP TABLE provider_status;
    DROP INDEX usage_records_recent;
    DROP TABLE usage_records;
    DROP TABLE usage_daily;
    PRAGMA user_version = 1;
    COMMIT;`);
  legacy.close();

  const releaseFile = `${file}.release-active-legacy-transaction`;
  const writer = runLegacyTransactionWriter(file, releaseFile, transactionProject);
  let migrator;
  let writerReleased = false;
  t.after(() => { writer.terminate(); migrator?.terminate(); });
  try {
    await writer.ready;
    migrator = runActiveTransactionMigrator(file);
    await migrator.attempting;
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.equal(migrator.isRunning(), true, 'migration remains blocked while the legacy writer holds its transaction');
    assert.equal(migrator.hasAcquiredLock(), false, 'migration has not acquired BEGIN IMMEDIATE before the legacy writer commits');
    await writer.release();
    writerReleased = true;
    const [writerResult, migrationResult] = await Promise.all([writer.exit, migrator.exit]);
    assert.match(writerResult.stdout, /COMMITTED/);
    assert.match(migrationResult.stdout, /MIGRATED 8/);
  } finally {
    if (!writerReleased) await writer.release().catch(() => {});
    await writer.exit.catch(() => {});
    await migrator?.exit.catch(() => {});
  }

  const migrated = new SQLiteMemory(file);
  assert.equal(migrated.db.prepare('PRAGMA user_version').get().user_version, 8);
  assert.equal((await migrated.getProject('legacy-transaction')).summary, 'committed before schema migration');
  assert.deepEqual((await migrated.inspectIntegrity()).issues, []);
  migrated.close();
});

sqliteTest('SQLite v7 reconciliation migration removes the one-review-per-attempt constraint and preserves records', async t => {
  const file = await fixture(t);
  const initialized = new SQLiteMemory(file);
  initialized.close();
  const {DatabaseSync} = await import('node:sqlite');
  const opening = makeUnresolvedSystemProviderReconciliation({action_id: 'opening-review', attempt_id: 'attempt-1',
    provider_call_id: 'call-1', reservation_id: 'reservation-1', expected_event_digest: 'a'.repeat(64),
    evidence_kind: 'provider_console', evidence_digest: 'b'.repeat(64)}, 'token:operator', '2026-12-12T12:00:00.000Z');
  const legacy = new DatabaseSync(file);
  legacy.exec(`DROP TABLE system_provider_reconciliations;
    CREATE TABLE system_provider_reconciliations (
      action_id TEXT PRIMARY KEY,
      attempt_id TEXT NOT NULL UNIQUE,
      data TEXT NOT NULL CHECK (json_valid(data))
    ) STRICT;
    PRAGMA user_version = 7;`);
  legacy.prepare('INSERT INTO system_provider_reconciliations(action_id, attempt_id, data) VALUES (?, ?, ?)')
    .run(opening.action_id, opening.attempt_id, JSON.stringify(opening));
  legacy.close();

  const migrated = new SQLiteMemory(file);
  assert.equal(migrated.db.prepare('PRAGMA user_version').get().user_version, 8);
  assert.equal(migrated.db.prepare('SELECT COUNT(*) AS n FROM system_provider_reconciliations').get().n, 1);
  assert.deepEqual(JSON.parse(migrated.db.prepare('SELECT data FROM system_provider_reconciliations WHERE action_id = ?').get(opening.action_id).data), opening);
  const migratedHistory = migrated.db.prepare('SELECT data FROM system_provider_reconciliations ORDER BY rowid').all().map(row => JSON.parse(row.data));
  assert.equal(migratedHistory[0].evidence_digest, opening.evidence_digest);
  assert.equal(validateSystemProviderReconciliationHistory(migratedHistory, {integrity: true}).size, 1);
  migrated.db.prepare('INSERT INTO system_provider_reconciliations(action_id, attempt_id, data) VALUES (?, ?, ?)')
    .run('terminal-review', 'attempt-1', '{"schema":2,"decision":"confirmed_not_applied"}');
  assert.equal(migrated.db.prepare('SELECT COUNT(*) AS n FROM system_provider_reconciliations WHERE attempt_id = ?').get('attempt-1').n, 2);
  migrated.close();
});

sqliteTest('SQLite migration process death from every source schema and version boundary rolls back cleanly and can be retried', async t => {
  const {DatabaseSync} = await import('node:sqlite');
  const tablesByVersion = {
    1: ['events', 'missions', 'projects'],
    2: ['events', 'missions', 'projects', 'usage_daily', 'usage_records'],
    3: ['checkpoints', 'events', 'missions', 'projects', 'provider_status', 'usage_daily', 'usage_records'],
    4: ['checkpoints', 'events', 'missions', 'projects', 'provider_status', 'recovery_archive', 'usage_daily', 'usage_records'],
    5: ['budget_reservations', 'checkpoints', 'events', 'missions', 'projects', 'provider_status', 'recovery_archive', 'usage_daily', 'usage_records'],
    6: ['budget_reservations', 'checkpoints', 'events', 'missions', 'projects', 'provider_status', 'recovery_archive', 'system_provider_attempt_events', 'usage_daily', 'usage_records']
  };
  const indexesByVersion = {
    1: ['events_mission_sequence'],
    2: ['events_mission_sequence', 'usage_records_recent'],
    3: ['events_mission_sequence', 'usage_records_recent'],
    4: ['events_mission_sequence', 'recovery_archive_mission', 'usage_records_recent'],
    5: ['budget_reservations_day', 'budget_reservations_mission', 'budget_reservations_project', 'events_mission_sequence', 'recovery_archive_mission', 'usage_records_recent'],
    6: ['budget_reservations_day', 'budget_reservations_mission', 'budget_reservations_project', 'events_mission_sequence', 'recovery_archive_mission', 'system_provider_attempt_events_attempt_sequence', 'usage_records_recent']
  };
  for (const sourceVersion of [1, 2, 3, 4, 5, 6]) {
    for (let targetVersion = sourceVersion + 1; targetVersion <= 8; targetVersion++) {
      const file = await fixture(t);
      const original = new SQLiteMemory(file);
      await original.startMission('p', 'm', {goal: 'survive migration process death'});
      await original.appendEvent('p', 'm', 'before-migration');
      original.close();

      const legacy = new DatabaseSync(file);
      if (sourceVersion === 1) {
        legacy.exec('BEGIN IMMEDIATE; DROP TABLE system_provider_reconciliations; DROP TABLE system_provider_attempt_events; DROP INDEX budget_reservations_mission; DROP INDEX budget_reservations_project; DROP INDEX budget_reservations_day; DROP TABLE budget_reservations; DROP TABLE recovery_archive; DROP TABLE checkpoints; DROP TABLE provider_status; DROP INDEX usage_records_recent; DROP TABLE usage_records; DROP TABLE usage_daily; PRAGMA user_version = 1; COMMIT;');
      } else if (sourceVersion === 2) {
        legacy.exec('BEGIN IMMEDIATE; DROP TABLE system_provider_reconciliations; DROP TABLE system_provider_attempt_events; DROP INDEX budget_reservations_mission; DROP INDEX budget_reservations_project; DROP INDEX budget_reservations_day; DROP TABLE budget_reservations; DROP TABLE recovery_archive; DROP TABLE checkpoints; DROP TABLE provider_status; PRAGMA user_version = 2; COMMIT;');
      } else if (sourceVersion === 3) {
        legacy.exec('BEGIN IMMEDIATE; DROP TABLE system_provider_reconciliations; DROP TABLE system_provider_attempt_events; DROP INDEX budget_reservations_mission; DROP INDEX budget_reservations_project; DROP INDEX budget_reservations_day; DROP TABLE budget_reservations; DROP TABLE recovery_archive; PRAGMA user_version = 3; COMMIT;');
      } else if (sourceVersion === 4) {
        legacy.exec('BEGIN IMMEDIATE; DROP TABLE system_provider_reconciliations; DROP TABLE system_provider_attempt_events; DROP INDEX budget_reservations_mission; DROP INDEX budget_reservations_project; DROP INDEX budget_reservations_day; DROP TABLE budget_reservations; PRAGMA user_version = 4; COMMIT;');
      } else if (sourceVersion === 5) {
        legacy.exec('BEGIN IMMEDIATE; DROP TABLE system_provider_reconciliations; DROP TABLE system_provider_attempt_events; PRAGMA user_version = 5; COMMIT;');
      } else {
        legacy.exec('BEGIN IMMEDIATE; DROP TABLE system_provider_reconciliations; PRAGMA user_version = 6; COMMIT;');
      }
      legacy.close();

      const crashed = await runMigrationCrash(file, targetVersion);
      assert.equal(crashed.code, 86, `migration ${sourceVersion}->8 did not stop after version ${targetVersion}: ${crashed.stderr}`);
      const rolledBack = new DatabaseSync(file);
      assert.equal(rolledBack.prepare('PRAGMA user_version').get().user_version, sourceVersion);
      const actualTables = rolledBack.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row => row.name);
      assert.deepEqual(actualTables, tablesByVersion[sourceVersion]);
      const actualIndexes = rolledBack.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row => row.name);
      assert.deepEqual(actualIndexes, indexesByVersion[sourceVersion]);
      rolledBack.close();

      const recovered = new SQLiteMemory(file);
      assert.equal(recovered.db.prepare('PRAGMA user_version').get().user_version, 8);
      assert.equal((await recovered.getMission('p', 'm')).goal, 'survive migration process death');
      assert.equal((await recovered.readJournal('p', 'm')).events[0].type, 'before-migration');
      recovered.close();
    }
  }
});

sqliteTest('SQLite v2 to v4 migration rolls back partial DDL and can be retried', async t => {
  const file = await fixture(t);
  const original = new SQLiteMemory(file);
  await original.startMission('p', 'm', {goal: 'preserve'});
  original.close();

  const {DatabaseSync} = await import('node:sqlite');
  const interrupted = new DatabaseSync(file);
  interrupted.exec('BEGIN IMMEDIATE; DROP TABLE system_provider_reconciliations; DROP TABLE system_provider_attempt_events; DROP INDEX budget_reservations_mission; DROP INDEX budget_reservations_project; DROP INDEX budget_reservations_day; DROP TABLE budget_reservations; DROP TABLE recovery_archive; DROP TABLE checkpoints; PRAGMA user_version = 2; COMMIT;');
  interrupted.close();

  assert.throws(() => new SQLiteMemory(file), /provider_status already exists/);
  const afterFailure = new DatabaseSync(file);
  assert.equal(afterFailure.prepare('PRAGMA user_version').get().user_version, 2);
  assert.equal(afterFailure.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='checkpoints'").get().n, 0);
  assert.equal(afterFailure.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='provider_status'").get().n, 1);
  afterFailure.exec('DROP TABLE provider_status');
  afterFailure.close();

  const retried = new SQLiteMemory(file);
  assert.equal(retried.db.prepare('PRAGMA user_version').get().user_version, 8);
  assert.equal((await retried.getMission('p', 'm')).goal, 'preserve');
  retried.close();
});

sqliteTest('SQLite v4 migration rebuilds the indexed reservation ledger from durable daily mirrors', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  const item = {id: 'legacy-reservation', day: '2026-12-11', scope: 'mission', project_id: 'p', mission_id: 'm',
    calls: 1, tokens: 10, cost: 0.1, status: 'reserved'};
  await memory.startMission('p', 'm');
  memory.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?)').run(item.day, JSON.stringify({schema: 3, day: item.day, _budget_reservations: {[item.id]: item}}));
  memory.close();

  const legacy = new (await import('node:sqlite')).DatabaseSync(file);
  legacy.exec('DROP TABLE system_provider_reconciliations; DROP TABLE system_provider_attempt_events; DROP INDEX budget_reservations_mission; DROP INDEX budget_reservations_project; DROP INDEX budget_reservations_day; DROP TABLE budget_reservations; PRAGMA user_version = 4');
  legacy.close();
  const migrated = new SQLiteMemory(file);
  assert.equal(migrated.db.prepare('PRAGMA user_version').get().user_version, 8);
  assert.deepEqual({...migrated.db.prepare('SELECT reservation_id, day FROM budget_reservations').get()}, {reservation_id: item.id, day: item.day});
  assert.equal(migrated.db.prepare('SELECT COUNT(*) AS count FROM budget_reservations WHERE project_id = ? AND mission_id = ?').get('p', 'm').count, 1);
  assert.equal(migrated.inspectIntegrity().issues.some(issue => issue.type === 'corrupt_budget_reservation'), false);
  migrated.close();
});

sqliteTest('SQLite usage accounting is atomic, shared per day and idempotent', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('p1', 'm');
  await memory.startMission('p2', 'm');
  const first = usageRecord('usage-1');
  const initial = await memory.recordUsage('p1', 'm', first);
  assert.deepEqual(await memory.recordUsage('p1', 'm', first), initial);
  assert.equal((await memory.getMission('p1', 'm')).usage.calls, 1);
  assert.equal((await memory.getProject('p1')).usage_totals.calls, 1);
  assert.equal((await memory.usageRecords('p1', 'm')).length, 1);
  assert.equal(Object.hasOwn((await memory.usageRecords('p1', 'm'))[0], 'usage_id'), false);
  await assert.rejects(memory.recordUsage('p1', 'm', usageRecord('usage-1', {output_tokens: 99})), error => error.code === 'idempotency_conflict');
  await memory.recordUsage('p2', 'm', usageRecord('usage-2', {status: 'failed', estimated_cost_usd: null}));
  await memory.recordSystemUsage(usageRecord('system-1'));
  const storedDaily = memory.dailyUsageStored('2026-12-10');
  assert.equal(storedDaily._usage_attribution.p1.m.calls, 1);
  assert.equal(storedDaily._usage_attribution.p2.m.calls, 1);
  assert.deepEqual(storedDaily._usage_receipt_attribution['usage-1'], {project_id: 'p1', mission_id: 'm'});
  assert.equal(Object.hasOwn(await memory.getDailyUsage('2026-12-10'), '_usage_attribution'), false);
  assert.equal((await memory.getProject('p2')).usage_totals.failed_calls, 1);
  assert.equal((await memory.getDailyUsage('2026-12-10')).calls, 3);
  assert.equal((await memory.getDailyUsage('2026-12-10')).failed_calls, 1);
  await assert.rejects(memory.recordUsage('missing', 'm', usageRecord('missing-mission')), error => error.code === 'mission_not_found');
  assert.equal((await memory.getDailyUsage('2026-12-10')).calls, 3);
  memory.close();
  const reopened = new SQLiteMemory(file);
  assert.equal((await reopened.recordUsage('p1', 'm', first)).calls, 3);
  assert.equal((await reopened.getMission('p1', 'm')).usage.calls, 1);
  reopened.close();
});

sqliteTest('SQLite authorized-erasure primitives remove scoped missions/projects and preserve other and system usage', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  for (const [project, mission] of [['p1', 'm1'], ['p1', 'm2'], ['p2', 'm1']]) {
    await memory.initProject(project);
    await memory.startMission(project, mission);
    await memory.appendEvent(project, mission, 'fixture', {project, mission});
    await memory.recordUsage(project, mission, usageRecord(`${project}-${mission}`));
  }
  await memory.recordSystemUsage(usageRecord('system-erasure'));

  const missionResult = memory.eraseMission('p1', 'm1');
  assert.equal(missionResult.erased, true);
  assert.equal(await memory.getMission('p1', 'm1'), null);
  assert.equal((await memory.readJournal('p1', 'm2')).events.length, 1);
  assert.equal((await memory.getProject('p1')).usage_totals.calls, 1);
  assert.equal((await memory.getDailyUsage('2026-12-10')).calls, 3);
  assert.equal(Object.hasOwn(memory.dailyUsageStored('2026-12-10')._usage_receipts, 'p1-m1'), false);

  const projectResult = memory.eraseProject('p1');
  assert.equal(projectResult.erased, true);
  assert.equal(await memory.getProject('p1'), null);
  assert.deepEqual(await memory.listProjects(), ['p2']);
  assert.equal((await memory.getDailyUsage('2026-12-10')).calls, 2);
  assert.equal((await memory.getProject('p2')).usage_totals.calls, 1);
  assert.equal(Object.hasOwn(memory.dailyUsageStored('2026-12-10')._usage_receipts, 'system-erasure'), true);
  assert.equal(memory.db.prepare('SELECT COUNT(*) AS count FROM events WHERE project_id = ?').get('p1').count, 0);
  memory.close();
});

sqliteTest('SQLite usageRecords returns the newest bounded slice in chronological order', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('p', 'm');
  for (let i = 1; i <= 4; i++) await memory.recordUsage('p', 'm', usageRecord(`limit-${i}`, {input_tokens: i, at: `2026-12-10T12:00:0${i}.000Z`}));
  assert.deepEqual((await memory.usageRecords('p', 'm', 2)).map(item => item.input_tokens), [3, 4]);
  assert.deepEqual((await memory.usageRecords('p', 'm', 1)).map(item => item.input_tokens), [4]);
  memory.close();
});

sqliteTest('SQLite usage transaction rolls back every projection when the daily aggregate write fails', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  await memory.startMission('p', 'm');
  memory.db.exec("CREATE TRIGGER fail_daily BEFORE INSERT ON usage_daily BEGIN SELECT RAISE(ABORT, 'injected daily failure'); END;");
  await assert.rejects(memory.recordUsage('p', 'm', usageRecord('rollback')), /injected daily failure/);
  assert.equal((await memory.getMission('p', 'm')).usage.calls, 0);
  assert.equal((await memory.getProject('p')).usage_totals.calls, 0);
  assert.equal((await memory.usageRecords('p', 'm')).length, 0);
  assert.equal(await memory.getDailyUsage('2026-12-10'), null);
  assert.equal(memory.db.prepare('SELECT COUNT(*) AS n FROM usage_daily').get().n, 0);
  memory.close();
});

sqliteTest('SQLite usage history retains the same newest bytes as filesystem JSONL', async t => {
  const file = await fixture(t);
  const sqlite = new SQLiteMemory(file, {maxJournalBytes: 500});
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-sqlite-parity-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const filesystem = new ProjectMemory(root, {maxJournalBytes: 500});
  await sqlite.startMission('p', 'm');
  await filesystem.startMission('p', 'm');
  for (let i = 0; i < 5; i++) {
    const record = usageRecord(`retention-${i}`, {payload: 'x'.repeat(160)});
    await sqlite.recordUsage('p', 'm', record);
    await filesystem.recordUsage('p', 'm', record);
  }
  assert.deepEqual(await sqlite.usageRecords('p', 'm'), await filesystem.usageRecords('p', 'm'));
  sqlite.close();
});

sqliteTest('SQLite byte retention matches exact-boundary and oversized-newest filesystem cases', async t => {
  const file = await fixture(t);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-sqlite-retention-edge-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const oversized = usageRecord('oversized', {payload: 'z'.repeat(700)});
  const persisted = {...oversized};
  delete persisted.usage_id;
  const limit = Buffer.byteLength(`${JSON.stringify(persisted)}\n`);
  const sqlite = new SQLiteMemory(file, {maxJournalBytes: limit});
  const filesystem = new ProjectMemory(root, {maxJournalBytes: limit});
  await sqlite.startMission('p', 'm');
  await filesystem.startMission('p', 'm');
  await sqlite.recordUsage('p', 'm', oversized);
  await filesystem.recordUsage('p', 'm', oversized);
  assert.deepEqual(await sqlite.usageRecords('p', 'm'), await filesystem.usageRecords('p', 'm'));
  assert.equal((await sqlite.usageRecords('p', 'm')).length, 1);
  sqlite.maxJournalBytes = 600;
  filesystem.maxJournalBytes = 600;
  await sqlite.startMission('p', 'big');
  await filesystem.startMission('p', 'big');
  const tooLargeNewest = usageRecord('too-large-newest', {payload: 'z'.repeat(700)});
  await sqlite.recordUsage('p', 'big', tooLargeNewest);
  await filesystem.recordUsage('p', 'big', tooLargeNewest);
  assert.deepEqual(await sqlite.usageRecords('p', 'big'), await filesystem.usageRecords('p', 'big'));
  assert.deepEqual(await sqlite.usageRecords('p', 'big'), []);
  sqlite.close();
});

sqliteTest('SQLite deduplicates receipts carried inside an imported filesystem daily aggregate', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  const record = usageRecord('imported-usage');
  const fingerprintRecord = {...record};
  delete fingerprintRecord.usage_id;
  const recordHash = crypto.createHash('sha256').update(JSON.stringify(fingerprintRecord)).digest('hex');
  const imported = {schema: 2, day: '2026-12-10', calls: 1, failed_calls: 0, input_tokens: 10, output_tokens: 5,
    total_tokens: 15, cost_usd: 0.001, unknown_cost_calls: 0, _usage_receipts: {'imported-usage': recordHash}, _usage_receipt_order: ['imported-usage']};
  memory.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?)').run('2026-12-10', JSON.stringify(imported));
  assert.equal((await memory.recordSystemUsage(record)).calls, 1);
  assert.equal(Object.hasOwn(await memory.getDailyUsage('2026-12-10'), '_usage_receipts'), false);
  memory.close();
});

sqliteTest('SQLite usage idempotency safely handles a prototype-shaped identifier', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  const record = usageRecord('__proto__');
  assert.equal((await memory.recordSystemUsage(record)).calls, 1);
  assert.equal((await memory.recordSystemUsage(record)).calls, 1);
  memory.close();
});

sqliteTest('SQLite v1 to v2 migration failure rolls back created tables and keeps the v1 version', async t => {
  const file = await fixture(t);
  const original = new SQLiteMemory(file);
  original.close();
  const {DatabaseSync} = await import('node:sqlite');
  const legacy = new DatabaseSync(file);
  legacy.exec('DROP TABLE usage_daily; PRAGMA user_version = 1;');
  legacy.close();
  assert.throws(() => new SQLiteMemory(file), /already exists/);
  const reopened = new DatabaseSync(file);
  assert.equal(reopened.prepare('PRAGMA user_version').get().user_version, 1);
  assert.equal(reopened.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'usage_daily'").get().n, 0);
  assert.equal(reopened.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'usage_records'").get().n, 1);
  reopened.close();
});

sqliteTest('multiple SQLite processes record usage without losing mission or daily totals', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file, {busyTimeoutMs: 15000});
  await memory.startMission('p', 'm');
  memory.close();
  await Promise.all([runUsageWorker(file, 'p', 'a-', 10), runUsageWorker(file, 'p', 'b-', 10)]);
  const reopened = new SQLiteMemory(file);
  assert.equal((await reopened.getMission('p', 'm')).usage.calls, 20);
  assert.equal((await reopened.getProject('p')).usage_totals.calls, 20);
  assert.equal((await reopened.getDailyUsage('2026-12-10')).calls, 20);
  assert.equal((await reopened.usageRecords('p', 'm', 100)).length, 20);
  reopened.close();
});

sqliteTest('SQLite usage writes refuse to downgrade a future daily schema', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  memory.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?)').run('2026-12-10', JSON.stringify({schema: 999, calls: 50, future_data: true}));
  await assert.rejects(memory.recordSystemUsage(usageRecord('future')), error => error.details?.kind === 'future_schema');
  assert.equal(JSON.parse(memory.db.prepare('SELECT data FROM usage_daily WHERE day = ?').get('2026-12-10').data).future_data, true);
  memory.close();
});

sqliteTest('SQLite refuses future database schema versions without modifying them', async t => {
  const file = await fixture(t);
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA user_version = 99');
  db.close();
  assert.throws(() => new SQLiteMemory(file), /Unsupported SQLite memory schema version: 99/);
  const reopened = new DatabaseSync(file);
  assert.equal(reopened.prepare('PRAGMA user_version').get().user_version, 99);
  reopened.close();
});

sqliteTest('case-insensitive identifier aliases match filesystem validation', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file, {caseInsensitive: true});
  await memory.startMission('Project', 'Mission');
  await assert.rejects(memory.startMission('project', 'other'), error => error.code === 'invalid_request');
  await assert.rejects(memory.startMission('Project', 'mission'), error => error.code === 'invalid_request');
  await assert.rejects(memory.getMission('PROJECT', 'Mission'), error => error.code === 'invalid_request');
  memory.close();
});

sqliteTest('two processes can initialize a new schema concurrently', async t => {
  const file = await fixture(t);
  await Promise.all([runFreshWorker(file), runFreshWorker(file)]);
  const reopened = new SQLiteMemory(file);
  const journal = await reopened.readJournal('fresh', 'm', 10);
  assert.equal(journal.events.length, 2);
  assert.deepEqual(journal.events.map(event => event.seq), [1, 2]);
  reopened.close();
});

sqliteTest('separate processes can append events without sequence collisions', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file, {busyTimeoutMs: 15000});
  await memory.startMission('p', 'm');
  memory.close();
  await Promise.all([runWorker(file, 20), runWorker(file, 20)]);
  const reopened = new SQLiteMemory(file);
  const events = (await reopened.readJournal('p', 'm', 100)).events;
  assert.equal(events.length, 40);
  assert.deepEqual(events.map(event => event.seq), Array.from({length: 40}, (_, index) => index + 1));
  reopened.close();
});

sqliteTest('an open v7 writer remains compatible across the v8 reconciliation migration', async t => {
  const file = await fixture(t);
  const {DatabaseSync} = await import('node:sqlite');
  const current = new SQLiteMemory(file);
  current.close();

  const legacy = new DatabaseSync(file);
  legacy.exec(`BEGIN IMMEDIATE;
    DROP TABLE system_provider_reconciliations;
    CREATE TABLE system_provider_reconciliations (
      action_id TEXT PRIMARY KEY,
      attempt_id TEXT NOT NULL UNIQUE,
      data TEXT NOT NULL CHECK (json_valid(data))
    ) STRICT;
    PRAGMA user_version = 7;
    COMMIT;`);
  legacy.close();

  const oldProcess = runLegacyV7Writer(file);
  t.after(() => oldProcess.terminate());
  let upgraded;
  try {
    await oldProcess.ready;
    upgraded = new SQLiteMemory(file);
    assert.equal(upgraded.db.prepare('PRAGMA user_version').get().user_version, 8);
    upgraded.db.prepare('INSERT INTO system_provider_reconciliations(action_id, attempt_id, data) VALUES (?, ?, ?)')
      .run('new-v8-action', 'legacy-writer-attempt', '{"schema":2,"decision":"confirmed_not_applied"}');
    await oldProcess.release();
    await oldProcess.exit;

    const rows = upgraded.db.prepare('SELECT action_id, attempt_id FROM system_provider_reconciliations WHERE attempt_id = ? ORDER BY action_id')
      .all('legacy-writer-attempt').map(row => ({...row}));
    assert.deepEqual(rows, [
      {action_id: 'legacy-writer-action', attempt_id: 'legacy-writer-attempt'},
      {action_id: 'new-v8-action', attempt_id: 'legacy-writer-attempt'}
    ]);
  } finally {
    try { await oldProcess.release(); }
    catch { oldProcess.terminate(); }
    await oldProcess.exit.catch(() => {});
    upgraded?.close();
  }
});
