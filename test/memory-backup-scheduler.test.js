import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {Metrics} from '../src/metrics.js';
import {startMemoryBackupScheduler} from '../src/memory-backup-scheduler.js';
import {activateMemoryErasureGuard, clearMemoryErasureGuard} from '../src/memory-erasure-guard.js';

const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const sqliteBuiltinReady = nodeMajor > 23 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13);

test('opt-in scheduler writes a verified restorable snapshot and does not purge history', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-scheduler-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('backup-project', {summary: 'retained'});
  const scheduler = startMemoryBackupScheduler({memory, directory: path.join(root, 'backups'), intervalMs: 60_000,
    logger: {info() {}, error(error, fields) { throw new Error(`unexpected scheduler failure: ${JSON.stringify(fields)}`); }}});
  try {
    const result = await scheduler.backupOnce();
    assert.equal(result.verified, true);
    const files = await fs.readdir(path.join(root, 'backups'));
    assert.deepEqual(files, [path.basename(result.path)]);
    const restored = new ProjectMemory(path.join(root, 'manual-restore'));
    await restored.importSnapshot(JSON.parse(await fs.readFile(result.path, 'utf8')));
    assert.equal((await restored.getProject('backup-project')).summary, 'retained');
    await scheduler.backupOnce();
    assert.equal((await fs.readdir(path.join(root, 'backups'))).length, 2);
  } finally { await scheduler.stop(); }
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

test('scheduled backup retries after one transient failure and restores the later recovery point', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-retry-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('retry-project', {summary: 'before failure'});
  const exportSnapshot = memory.exportSnapshot.bind(memory);
  let attempts = 0;
  memory.exportSnapshot = async () => {
    attempts++;
    if (attempts === 1) throw Object.assign(new Error('synthetic transient read failure'), {code: 'EIO'});
    return exportSnapshot();
  };

  const timers = [];
  const failed = Promise.withResolvers();
  const firstRetryScheduled = Promise.withResolvers();
  const recovered = Promise.withResolvers();
  const secondRetryScheduled = Promise.withResolvers();
  const errors = [];
  const scheduler = startMemoryBackupScheduler({memory, directory: path.join(root, 'backups'), intervalMs: 12 * 60 * 60 * 1000,
    scheduleTimer(callback, delay) {
      const timer = {callback, delay, unref() {}};
      timers.push(timer);
      if (timers.length === 1) firstRetryScheduled.resolve(timer);
      if (timers.length === 2) secondRetryScheduled.resolve(timer);
      return timer;
    },
    cancelTimer(timer) { timer.cancelled = true; },
    logger: {
      info(event, fields) { if (event === 'memory_backup_verified') recovered.resolve(fields); },
      error(event, fields) { errors.push({event, fields}); failed.resolve({event, fields}); }
    }
  });

  let nextTimer;
  try {
    const [failure, retryTimer] = await Promise.all([failed.promise, firstRetryScheduled.promise]);
    assert.equal(failure.event, 'memory_backup_failed');
    assert.equal(failure.fields.code, 'EIO');
    assert.equal(retryTimer.delay, 12 * 60 * 60 * 1000);
    await memory.initProject('retry-project', {summary: 'after failure'});
    await retryTimer.callback();
    const [verified, scheduledTimer] = await Promise.all([recovered.promise, secondRetryScheduled.promise]);
    nextTimer = scheduledTimer;
    assert.equal(verified.bytes > 0, true);
    assert.equal(typeof verified.sha256, 'string');
    assert.equal(nextTimer.delay, 12 * 60 * 60 * 1000);
    assert.equal(attempts, 2);
    assert.equal(errors.length, 1);

    const [backupName] = await fs.readdir(path.join(root, 'backups'));
    const restored = new ProjectMemory(path.join(root, 'restore'));
    await restored.importSnapshot(JSON.parse(await fs.readFile(path.join(root, 'backups', backupName), 'utf8')));
    assert.equal((await restored.getProject('retry-project')).summary, 'after failure');
    assert.equal((await restored.inspectIntegrity()).issues.length, 0);
  } finally {
    await scheduler.stop();
  }
  assert.equal(nextTimer.cancelled, true);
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
