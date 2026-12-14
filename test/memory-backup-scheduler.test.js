import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {ProjectMemory} from '../src/memory.js';
import {Metrics} from '../src/metrics.js';
import {startMemoryBackupScheduler} from '../src/memory-backup-scheduler.js';
import {activateMemoryErasureGuard, clearMemoryErasureGuard} from '../src/memory-erasure-guard.js';

const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const sqliteBuiltinReady = nodeMajor > 23 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13);

function runBackupProcess(source, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, ...args], {stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => child.kill(), 30_000);
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', error => { clearTimeout(timeout); reject(error); });
    child.on('close', status => {
      clearTimeout(timeout);
      resolve({status, stdout, stderr});
    });
  });
}

test('opt-in scheduler writes a verified restorable snapshot and does not purge history', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-scheduler-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('backup-project', {summary: 'retained'});
  const backupDir = path.join(root, 'backups');
  await fs.mkdir(backupDir, {recursive: true});
  const orphanPartial = '.memory-2026-12-14T12-00-00.000Z-12345678-1234-4234-8234-123456789abc.partial';
  await fs.writeFile(path.join(backupDir, orphanPartial), 'interrupted snapshot bytes');
  const scheduler = startMemoryBackupScheduler({memory, directory: backupDir, intervalMs: 60_000,
    logger: {info() {}, error(error, fields) { throw new Error(`unexpected scheduler failure: ${JSON.stringify(fields)}`); }}});
  try {
    const result = await scheduler.backupOnce();
    assert.equal(result.verified, true);
    const files = await fs.readdir(backupDir);
    assert.deepEqual(files, [path.basename(result.path)]);
    const restored = new ProjectMemory(path.join(root, 'manual-restore'));
    await restored.importSnapshot(JSON.parse(await fs.readFile(result.path, 'utf8')));
    assert.equal((await restored.getProject('backup-project')).summary, 'retained');
    await scheduler.backupOnce();
    assert.equal((await fs.readdir(backupDir)).length, 2);
  } finally { await scheduler.stop(); }
});

test('scheduler restart removes an automatic snapshot partial left by process death', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-partial-crash-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const stateDir = path.join(root, 'state');
  const backupDir = path.join(root, 'backups');
  const memory = new ProjectMemory(stateDir);
  await memory.initProject('crash-partial-project', {summary: 'snapshot payload after process death'});
  const memoryModule = new URL('../src/memory.js', import.meta.url).href;
  const schedulerModule = new URL('../src/memory-backup-scheduler.js', import.meta.url).href;
  const childSource = `
    import fs from 'node:fs/promises';
    import {ProjectMemory} from ${JSON.stringify(memoryModule)};
    import {startMemoryBackupScheduler} from ${JSON.stringify(schedulerModule)};
    const [stateDir, backupDir] = process.argv.slice(1);
    const memory = new ProjectMemory(stateDir);
    startMemoryBackupScheduler({memory, directory: backupDir, intervalMs: 60000,
      openFile: async (...args) => {
        const handle = await fs.open(...args);
        return {writeFile: async bytes => { await handle.writeFile(bytes); process.exit(86); }};
      }, logger: {info() {}, error() { process.exit(87); }}});
    setTimeout(() => process.exit(88), 20000);
  `;
  const crashed = await runBackupProcess(childSource, [stateDir, backupDir]);
  assert.equal(crashed.status, 86, crashed.stderr);
  const partialsBeforeRestart = (await fs.readdir(backupDir)).filter(name => name.endsWith('.partial'));
  assert.equal(partialsBeforeRestart.length, 1);
  assert.match(await fs.readFile(path.join(backupDir, partialsBeforeRestart[0]), 'utf8'), /snapshot payload after process death/);

  const ownerFile = path.join(backupDir, '.lock', 'owner.json');
  const owner = JSON.parse(await fs.readFile(ownerFile, 'utf8'));
  owner.updated_at = new Date(Date.now() - 31_000).toISOString();
  await fs.writeFile(ownerFile, JSON.stringify(owner));

  const restarted = startMemoryBackupScheduler({memory, directory: backupDir, intervalMs: 60_000,
    logger: {info() {}, error(_event, fields) { throw new Error(`unexpected scheduler failure: ${JSON.stringify(fields)}`); }}});
  try {
    const result = await restarted.backupOnce();
    assert.equal(result.verified, true);
    assert.deepEqual((await fs.readdir(backupDir)).filter(name => name.endsWith('.partial')), []);
    const backups = (await fs.readdir(backupDir)).filter(name => name.endsWith('.json'));
    assert.equal(backups.length, 1);
    const restored = new ProjectMemory(path.join(root, 'restored'));
    await restored.importSnapshot(JSON.parse(await fs.readFile(path.join(backupDir, backups[0]), 'utf8')));
    assert.equal((await restored.getProject('crash-partial-project')).summary, 'snapshot payload after process death');
  } finally { await restarted.stop(); }
});

test('opt-in scheduler writes a verified portable snapshot from the SQLite MemoryStore', async t => {
  if (!sqliteBuiltinReady) {
    t.skip('node:sqlite requires --experimental-sqlite on Node 22.5-22.12 and 23.0-23.3');
    return;
  }
  const {SQLiteMemory} = await import('../src/sqlite-memory.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-scheduler-sqlite-'));
  t.after(() => fs.rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 50}));
  const stateDir = path.join(root, 'state');
  await fs.mkdir(stateDir, {recursive: true});
  const memory = new SQLiteMemory(path.join(stateDir, 'memory.sqlite'));
  await memory.initProject('sqlite-backup-project', {summary: 'retained'});
  const scheduler = startMemoryBackupScheduler({memory, directory: path.join(root, 'backups'), intervalMs: 60_000,
    logger: {info() {}, error(error, fields) { throw new Error(`unexpected scheduler failure: ${JSON.stringify(fields)}`); }}});
  try {
    const result = await scheduler.backupOnce();
    assert.equal(result.verified, true);
    const restored = new ProjectMemory(path.join(root, 'manual-restore'));
    await restored.importSnapshot(JSON.parse(await fs.readFile(result.path, 'utf8')));
    assert.equal((await restored.getProject('sqlite-backup-project')).summary, 'retained');
  } finally {
    await scheduler.stop();
    memory.close();
  }
});

test('scheduler is disabled without a directory and bounds its interval', () => {
  assert.equal(startMemoryBackupScheduler({memory: {}, directory: null}).enabled, false);
  assert.throws(() => startMemoryBackupScheduler({memory: {}, directory: 'unused', intervalMs: 12 * 60 * 60 * 1000 + 1}), /between one minute and twelve hours/);
  assert.throws(() => startMemoryBackupScheduler({memory: {exportSnapshot() {}}, directory: 'unused'}), /maintenance contract v2 rejected adapter/);
});

test('scheduled backup metrics quantify recovery-point age across a missed cadence and recovery', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-retry-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('retry-project', {summary: 'before failure'});
  const exportSnapshot = memory.exportSnapshot.bind(memory);
  let attempts = 0;
  let failNext = false;
  memory.exportSnapshot = async () => {
    attempts++;
    if (failNext) {
      failNext = false;
      throw Object.assign(new Error('synthetic transient read failure'), {code: 'EIO'});
    }
    return exportSnapshot();
  };

  const intervalMs = 12 * 60 * 60 * 1000;
  const retryIntervalMs = 60 * 60 * 1000;
  let now = Date.UTC(2026, 0, 1);
  const metrics = new Metrics({clock: () => now});
  const timers = [];
  const initialBackup = Promise.withResolvers();
  const failureLogged = Promise.withResolvers();
  const firstTimerScheduled = Promise.withResolvers();
  const recovered = Promise.withResolvers();
  const secondTimerScheduled = Promise.withResolvers();
  const thirdTimerScheduled = Promise.withResolvers();
  const errors = [];
  const scheduler = startMemoryBackupScheduler({memory, directory: path.join(root, 'backups'), intervalMs,
    clock: () => now, metrics,
    scheduleTimer(callback, delay) {
      const timer = {callback, delay, unref() {}};
      timers.push(timer);
      if (timers.length === 1) firstTimerScheduled.resolve(timer);
      if (timers.length === 2) secondTimerScheduled.resolve(timer);
      if (timers.length === 3) thirdTimerScheduled.resolve(timer);
      return timer;
    },
    cancelTimer(timer) { timer.cancelled = true; },
    logger: {
      info(event, fields) {
        if (event !== 'memory_backup_verified') return;
        if (attempts === 1) initialBackup.resolve(fields);
        else recovered.resolve(fields);
      },
      error(event, fields) { errors.push({event, fields}); failureLogged.resolve({event, fields}); }
    }
  });

  let recoveryTimer;
  try {
    const initial = await initialBackup.promise;
    assert.equal(initial.bytes > 0, true);
    const [firstTimer] = await Promise.all([firstTimerScheduled.promise]);
    assert.equal(timers.length, 1);
    assert.equal(timers[0].delay, intervalMs);
    assert.equal(metrics.snapshot().gauges.memory_backup_last_success_timestamp_seconds, now / 1000);

    failNext = true;
    now += intervalMs;
    await firstTimer.callback();
    const [failure, retryTimer] = await Promise.all([failureLogged.promise, secondTimerScheduled.promise]);
    assert.equal(failure.event, 'memory_backup_failed');
    assert.equal(failure.fields.code, 'EIO');
    assert.equal(retryTimer.delay, retryIntervalMs);
    const failedSnapshot = metrics.snapshot();
    assert.equal(failedSnapshot.gauges.memory_backup_last_success_timestamp_seconds, (now - intervalMs) / 1000);
    assert.equal(failedSnapshot.gauges.memory_backup_age_seconds, intervalMs / 1000);
    assert.equal(failedSnapshot.gauges.memory_backup_last_failure_timestamp_seconds, now / 1000);
    assert.equal(failedSnapshot.counters.memory_backup_failures_total, 1);

    await memory.initProject('retry-project', {summary: 'after missed cadence'});
    now += retryIntervalMs;
    assert.equal(metrics.snapshot().gauges.memory_backup_age_seconds, (intervalMs + retryIntervalMs) / 1000);
    await retryTimer.callback();
    const [verified, scheduledTimer] = await Promise.all([recovered.promise, thirdTimerScheduled.promise]);
    recoveryTimer = scheduledTimer;
    assert.equal(verified.bytes > 0, true);
    assert.equal(typeof verified.sha256, 'string');
    assert.equal(recoveryTimer.delay, intervalMs);
    assert.equal(attempts, 3);
    assert.equal(errors.length, 1);
    const recoveredSnapshot = metrics.snapshot();
    assert.equal(recoveredSnapshot.gauges.memory_backup_last_success_timestamp_seconds, now / 1000);
    assert.equal(recoveredSnapshot.gauges.memory_backup_age_seconds, 0);
    assert.equal(recoveredSnapshot.counters.memory_backup_failures_total, 1);

    const backupNames = (await fs.readdir(path.join(root, 'backups'))).filter(name => name.endsWith('.json')).sort();
    assert.equal(backupNames.length, 2);
    const restored = new ProjectMemory(path.join(root, 'restore'));
    await restored.importSnapshot(JSON.parse(await fs.readFile(path.join(root, 'backups', backupNames.at(-1)), 'utf8')));
    assert.equal((await restored.getProject('retry-project')).summary, 'after missed cadence');
    assert.equal((await restored.inspectIntegrity()).issues.length, 0);

    now += 11 * 60 * 60 * 1000;
    await memory.initProject('retry-project', {summary: `write at modeled disaster ${now}`});
    const rpoAgeSeconds = metrics.snapshot().gauges.memory_backup_age_seconds;
    assert.equal(rpoAgeSeconds, 11 * 60 * 60);
    assert.equal(rpoAgeSeconds <= 24 * 60 * 60, true, 'latest verified recovery point remains within the delegated 24-hour target');
    const disasterRestore = new ProjectMemory(path.join(root, 'restore-at-modeled-disaster'));
    await disasterRestore.importSnapshot(JSON.parse(await fs.readFile(path.join(root, 'backups', backupNames.at(-1)), 'utf8')));
    assert.equal((await disasterRestore.getProject('retry-project')).summary, 'after missed cadence');
    assert.notEqual((await disasterRestore.getProject('retry-project')).summary, `write at modeled disaster ${now}`,
      'writes after the last verified point are the measured recoverable-data-loss window');
    assert.equal((await disasterRestore.inspectIntegrity()).issues.length, 0);
  } finally {
    await scheduler.stop();
  }
  assert.equal(recoveryTimer.cancelled, true);
});

test('scheduler restart after a modeled 24-hour outage writes a verified recovery point in a new process', async t => {
  if (!sqliteBuiltinReady) {
    t.skip('node:sqlite requires --experimental-sqlite on Node 22.5-22.12 and 23.0-23.3');
    return;
  }
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-restart-rpo-'));
  t.after(() => fs.rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 50}));
  const memoryModule = new URL('../src/memory.js', import.meta.url).href;
  const sqliteModule = new URL('../src/sqlite-memory.js', import.meta.url).href;
  const schedulerModule = new URL('../src/memory-backup-scheduler.js', import.meta.url).href;
  const metricsModule = new URL('../src/metrics.js', import.meta.url).href;
  const childSource = `
    import path from 'node:path';
    import {ProjectMemory} from ${JSON.stringify(memoryModule)};
    import {SQLiteMemory} from ${JSON.stringify(sqliteModule)};
    import {startMemoryBackupScheduler} from ${JSON.stringify(schedulerModule)};
    import {Metrics} from ${JSON.stringify(metricsModule)};
    const [stateDir, backupDir, adapter, nowValue] = process.argv.slice(1);
    const modeledNow = Number(nowValue);
    const metrics = new Metrics();
    const memory = adapter === 'sqlite-wal' ? new SQLiteMemory(path.join(stateDir, 'memory.sqlite')) : new ProjectMemory(stateDir);
    let scheduler;
    const timeout = setTimeout(() => { console.error('initial backup timed out'); process.exitCode = 2; memory.close?.(); }, 30000);
    scheduler = startMemoryBackupScheduler({memory, directory: backupDir, intervalMs: 60000, clock: () => modeledNow, metrics, logger: {
      info(event, fields) {
        if (event !== 'memory_backup_verified') return;
        clearTimeout(timeout);
        void scheduler.stop().then(() => {
          memory.close?.();
          console.log(JSON.stringify({event, ...fields, modeled_now_ms: modeledNow,
            backup_age_seconds: metrics.snapshot().gauges.memory_backup_age_seconds,
            last_success_timestamp_seconds: metrics.snapshot().gauges.memory_backup_last_success_timestamp_seconds}));
        });
      },
      error(event, fields) { clearTimeout(timeout); console.error(JSON.stringify({event, ...fields})); process.exitCode = 1; memory.close?.(); }
    }});
  `;

  for (const adapter of ['filesystem', 'sqlite-wal']) {
    const stateDir = path.join(root, adapter, 'state');
    const backupDir = path.join(root, adapter, 'backups');
    await fs.mkdir(stateDir, {recursive: true});
    const sourceMemory = adapter === 'sqlite-wal'
      ? new (await import('../src/sqlite-memory.js')).SQLiteMemory(path.join(stateDir, 'memory.sqlite'))
      : new ProjectMemory(stateDir);
    await sourceMemory.initProject('outage-project', {summary: 'before modeled outage'});
    sourceMemory.close?.();

    const t0 = 1_800_000_000_000;
    const first = await runBackupProcess(childSource, [stateDir, backupDir, adapter, String(t0)]);
    assert.equal(first.status, 0, `${first.stderr}\n${first.stdout}`);
    const firstResult = JSON.parse(first.stdout.trim());
    assert.equal(firstResult.event, 'memory_backup_verified');
    assert.equal(firstResult.bytes > 0, true);
    assert.match(firstResult.sha256, /^[a-f0-9]{64}$/);
    assert.equal(firstResult.modeled_now_ms, t0);
    assert.equal(firstResult.last_success_timestamp_seconds, t0 / 1000);
    assert.equal(firstResult.backup_age_seconds, 0);
    const firstPaths = (await fs.readdir(backupDir)).filter(name => name.endsWith('.json'));
    assert.equal(firstPaths.length, 1);
    const firstPath = path.join(backupDir, firstPaths[0]);

    const duringOutage = adapter === 'sqlite-wal'
      ? new (await import('../src/sqlite-memory.js')).SQLiteMemory(path.join(stateDir, 'memory.sqlite'))
      : new ProjectMemory(stateDir);
    await duringOutage.initProject('outage-write', {summary: 'written while scheduler process was absent'});
    duringOutage.close?.();

    const restarted = await runBackupProcess(childSource, [stateDir, backupDir, adapter, String(t0 + 24 * 60 * 60 * 1000)]);
    assert.equal(restarted.status, 0, `${restarted.stderr}\n${restarted.stdout}`);
    const restartResult = JSON.parse(restarted.stdout.trim());
    assert.equal(restartResult.event, 'memory_backup_verified');
    assert.equal(restartResult.bytes > 0, true);
    assert.match(restartResult.sha256, /^[a-f0-9]{64}$/);
    assert.equal(restartResult.modeled_now_ms, t0 + 24 * 60 * 60 * 1000);
    assert.equal(restartResult.last_success_timestamp_seconds, (t0 + 24 * 60 * 60 * 1000) / 1000);
    assert.equal(restartResult.backup_age_seconds, 0);
    const backupPaths = (await fs.readdir(backupDir)).filter(name => name.endsWith('.json'));
    assert.equal(backupPaths.length, 2);
    const restartPath = backupPaths.map(name => path.join(backupDir, name)).find(name => name !== firstPath);
    assert.ok(restartPath);

    const restored = new ProjectMemory(path.join(root, adapter, 'restored'));
    await restored.importSnapshot(JSON.parse(await fs.readFile(restartPath, 'utf8')));
    assert.equal((await restored.getProject('outage-write')).summary, 'written while scheduler process was absent');
    assert.equal((await restored.inspectIntegrity()).issues.length, 0);
  }
});

test('automatic backup fails closed before publication when capacity is insufficient and recovers on retry', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-enospc-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('capacity-project', {summary: 'before retry'});
  let capacityAvailable = false;
  const timers = [];
  const failed = Promise.withResolvers();
  const retryScheduled = Promise.withResolvers();
  const backupVerified = Promise.withResolvers();
  const nextRetryScheduled = Promise.withResolvers();
  const errors = [];
  const metrics = new Metrics();
  const scheduler = startMemoryBackupScheduler({memory, directory: path.join(root, 'backups'), intervalMs: 60_000,
    metrics,
    statFs: async () => ({bavail: capacityAvailable ? 64 * 1024 * 1024 : 0, bsize: 1}),
    scheduleTimer(callback, delay) {
      const timer = {callback, delay, unref() {}};
      timers.push(timer);
      if (timers.length === 1) retryScheduled.resolve(timer);
      if (timers.length === 2) nextRetryScheduled.resolve(timer);
      return timer;
    },
    cancelTimer(timer) { timer.cancelled = true; },
    logger: {
      info(event, fields) { if (event === 'memory_backup_verified') backupVerified.resolve(fields); },
      error(event, fields) { errors.push({event, fields}); failed.resolve({event, fields}); }
    }
  });

  let nextTimer;
  try {
    const [failure, retryTimer] = await Promise.all([failed.promise, retryScheduled.promise]);
    assert.equal(failure.event, 'memory_backup_failed');
    assert.equal(failure.fields.code, 'ENOSPC');
    assert.equal(retryTimer.delay, 60_000);
    assert.deepEqual(await fs.readdir(path.join(root, 'backups')), []);
    assert.equal(metrics.snapshot().counters.memory_backup_failures_total, 1);
    assert.equal(metrics.snapshot().gauges.memory_backup_last_success_timestamp_seconds, null);
    assert.equal(errors.length, 1);

    await memory.initProject('capacity-project', {summary: 'after capacity recovery'});
    capacityAvailable = true;
    await retryTimer.callback();
    const [verified, scheduledTimer] = await Promise.all([backupVerified.promise, nextRetryScheduled.promise]);
    nextTimer = scheduledTimer;
    assert.equal(verified.bytes > 0, true);
    assert.equal(typeof verified.sha256, 'string');
    assert.equal(nextTimer.delay, 60_000);
    assert.equal((await fs.readdir(path.join(root, 'backups'))).filter(name => name.endsWith('.json')).length, 1);
    assert.equal(metrics.snapshot().counters.memory_backup_failures_total, 1);

    const [backupName] = (await fs.readdir(path.join(root, 'backups'))).filter(name => name.endsWith('.json'));
    const restored = new ProjectMemory(path.join(root, 'restore'));
    await restored.importSnapshot(JSON.parse(await fs.readFile(path.join(root, 'backups', backupName), 'utf8')));
    assert.equal((await restored.getProject('capacity-project')).summary, 'after capacity recovery');
    assert.deepEqual((await restored.inspectIntegrity()).issues, []);
  } finally {
    await scheduler.stop();
  }
  assert.equal(nextTimer?.cancelled, true);
});

test('automatic backup removes a partially written snapshot after ENOSPC and restores on retry', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-write-enospc-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('write-capacity-project', {summary: 'before write failure'});
  let failPartialWrite = true;
  let openCalls = 0;
  const timers = [];
  const failureLogged = Promise.withResolvers();
  const firstTimerScheduled = Promise.withResolvers();
  const backupVerified = Promise.withResolvers();
  const secondTimerScheduled = Promise.withResolvers();
  const errors = [];
  const metrics = new Metrics();
  const scheduler = startMemoryBackupScheduler({memory, directory: path.join(root, 'backups'), intervalMs: 60_000, metrics,
    statFs: async () => ({bavail: 64 * 1024 * 1024, bsize: 1}),
    openFile: async (...args) => {
      openCalls++;
      const handle = await fs.open(...args);
      if (!failPartialWrite) return handle;
      return {
        async writeFile(bytes) {
          await handle.writeFile(bytes.subarray(0, Math.max(1, Math.floor(bytes.length / 4))));
          failPartialWrite = false;
          throw Object.assign(new Error('synthetic disk full after a partial snapshot write'), {code: 'ENOSPC'});
        },
        sync: () => handle.sync(),
        close: () => handle.close()
      };
    },
    scheduleTimer(callback, delay) {
      const timer = {callback, delay, unref() {}};
      timers.push(timer);
      if (timers.length === 1) firstTimerScheduled.resolve(timer);
      if (timers.length === 2) secondTimerScheduled.resolve(timer);
      return timer;
    },
    cancelTimer(timer) { timer.cancelled = true; },
    logger: {
      info(event, fields) { if (event === 'memory_backup_verified') backupVerified.resolve(fields); },
      error(event, fields) { errors.push({event, fields}); failureLogged.resolve({event, fields}); }
    }
  });

  let retryTimer;
  let nextTimer;
  try {
    const [failure] = await Promise.all([failureLogged.promise, firstTimerScheduled.promise]);
    retryTimer = timers[0];
    assert.equal(failure.event, 'memory_backup_failed');
    assert.equal(failure.fields.code, 'ENOSPC');
    assert.equal(retryTimer.delay, 60_000);
    assert.deepEqual(await fs.readdir(path.join(root, 'backups')), []);
    assert.equal(metrics.snapshot().counters.memory_backup_failures_total, 1);
    assert.equal(metrics.snapshot().gauges.memory_backup_last_success_timestamp_seconds, null);

    await memory.initProject('write-capacity-project', {summary: 'after write retry'});
    await retryTimer.callback();
    const [verified, scheduledNextTimer] = await Promise.all([backupVerified.promise, secondTimerScheduled.promise]);
    nextTimer = scheduledNextTimer;
    assert.equal(verified.bytes > 0, true);
    assert.equal(typeof verified.sha256, 'string');
    assert.equal(nextTimer.delay, 60_000);
    assert.equal(openCalls, 2);
    assert.equal(errors.length, 1);
    const backupNames = (await fs.readdir(path.join(root, 'backups'))).filter(name => name.endsWith('.json'));
    assert.equal(backupNames.length, 1);
    assert.deepEqual((await fs.readdir(path.join(root, 'backups'))).filter(name => name.endsWith('.partial')), []);
    const restored = new ProjectMemory(path.join(root, 'restore'));
    await restored.importSnapshot(JSON.parse(await fs.readFile(path.join(root, 'backups', backupNames[0]), 'utf8')));
    assert.equal((await restored.getProject('write-capacity-project')).summary, 'after write retry');
    assert.deepEqual((await restored.inspectIntegrity()).issues, []);
  } finally {
    await scheduler.stop();
  }
  assert.equal(nextTimer?.cancelled, true);
});

test('backup metrics distinguish disabled, verified age, and failed attempts', async t => {
  const disabledMetrics = new Metrics({clock: () => 10_000});
  const disabled = startMemoryBackupScheduler({memory: {}, directory: null, metrics: disabledMetrics});
  assert.equal(disabledMetrics.snapshot().gauges.memory_backup_enabled, 0);
  assert.equal(disabledMetrics.snapshot().gauges.memory_backup_last_success_timestamp_seconds, null);
  assert.equal(disabledMetrics.snapshot().gauges.memory_backup_age_seconds, null);

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-metrics-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('metrics-project');
  let now = 10_000;
  const metrics = new Metrics({clock: () => now});
  const scheduler = startMemoryBackupScheduler({memory, directory: path.join(root, 'backups'), metrics, clock: () => now,
    scheduleTimer: () => ({unref() {}}), cancelTimer() {}, logger: {info() {}, error() {}}});
  try {
    assert.equal(scheduler.enabled, true);
    await scheduler.backupOnce();
    let snapshot = metrics.snapshot();
    assert.equal(snapshot.gauges.memory_backup_enabled, 1);
    assert.equal(snapshot.gauges.memory_backup_last_success_timestamp_seconds, 10);
    assert.equal(snapshot.gauges.memory_backup_age_seconds, 0);
    assert.equal(snapshot.counters.memory_backup_failures_total || 0, 0);

    now = 25_000;
    assert.equal(metrics.snapshot().gauges.memory_backup_age_seconds, 15);
    memory.exportSnapshot = async () => { throw Object.assign(new Error('synthetic backup failure'), {code: 'EIO'}); };
    now = 27_000;
    await assert.rejects(scheduler.backupOnce(), error => error.code === 'EIO');
    snapshot = metrics.snapshot();
    assert.equal(snapshot.counters.memory_backup_failures_total, 1);
    assert.equal(snapshot.gauges.memory_backup_last_failure_timestamp_seconds, 27);
    assert.equal(snapshot.gauges.memory_backup_last_success_timestamp_seconds, 10);
    assert.equal(snapshot.gauges.memory_backup_age_seconds, 17);
  } finally {
    await scheduler.stop();
  }
  assert.equal(metrics.snapshot().gauges.memory_backup_enabled, 0);
});

test('automatic snapshots fail closed while a confirmed memory erasure is active', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-erasure-guard-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('guarded-project');
  const marker = await activateMemoryErasureGuard(memory, 'guarded-project');
  const scheduler = startMemoryBackupScheduler({memory, directory: path.join(root, 'backups'), intervalMs: 60_000,
    logger: {info() {}, error() {}}});
  try {
    await assert.rejects(scheduler.backupOnce(), error => error.code === 'memory_erasure_in_progress');
    assert.deepEqual(await fs.readdir(path.join(root, 'backups')), []);
  } finally {
    await scheduler.stop();
    await clearMemoryErasureGuard(marker);
  }
});

test('shutdown stops future runs and bounds waiting for a stalled backup', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-stop-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  let release;
  const started = Promise.withResolvers();
  memory.exportSnapshot = () => { started.resolve(); return new Promise(resolve => { release = resolve; }); };
  const errors = [];
  const scheduler = startMemoryBackupScheduler({memory, directory: path.join(root, 'backups'), intervalMs: 60_000,
    logger: {error(event) { errors.push(event); }}});
  const activeBackup = scheduler.backupOnce();
  await started.promise;
  await scheduler.stop(10);
  assert.deepEqual(errors, ['memory_backup_shutdown_timeout']);
  release(await new ProjectMemory(path.join(root, 'empty')).exportSnapshot());
  await activeBackup;
});
