import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {ProjectMemory} from './memory.js';
import {assertMemoryStoreMaintenance} from './memory-store.js';
import {withMemoryBackupLock} from './memory-backup-lock.js';
import {recoverAutomaticMemoryBackupErasuresUnlocked} from './memory-erasure-backups.js';
import {assertNoActiveMemoryErasure} from './memory-erasure-guard.js';

const DEFAULT_INTERVAL_MS = 12 * 60 * 60 * 1000;
const MAX_RETRY_INTERVAL_MS = 60 * 60 * 1000;
const MIN_FREE_SPACE_BYTES = 10 * 1024 * 1024;

/** Opt-in verified portable snapshots. Backups are append-only; this module never purges them. */
export function startMemoryBackupScheduler({memory, directory, intervalMs = DEFAULT_INTERVAL_MS, logger = console,
  scheduleTimer = setTimeout, cancelTimer = clearTimeout, metrics = null, clock = Date.now, statFs = fs.statfs, openFile = fs.open}) {
  let lastSuccessAt = null;
  let lastFailureAt = null;
  let schedulerEnabled = false;
  metrics?.gauge('memory_backup_enabled', () => schedulerEnabled ? 1 : 0);
  metrics?.gauge('memory_backup_last_success_timestamp_seconds', () => lastSuccessAt === null ? null : lastSuccessAt / 1000);
  metrics?.gauge('memory_backup_age_seconds', () => lastSuccessAt === null ? null : Math.max(0, (clock() - lastSuccessAt) / 1000));
  metrics?.gauge('memory_backup_last_failure_timestamp_seconds', () => lastFailureAt === null ? null : lastFailureAt / 1000);
  if (!directory) return {enabled: false, stop: async () => {}};
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 60_000 || intervalMs > DEFAULT_INTERVAL_MS) {
    throw new RangeError('Backup interval must be between one minute and twelve hours');
  }
  assertMemoryStoreMaintenance(memory);
  if (typeof memory.root !== 'string' || !path.isAbsolute(memory.root)) {
    throw new TypeError('The automatic backup scheduler requires a MemoryStore with an absolute state root');
  }

  schedulerEnabled = true;
  let stopped = false;
  let timer;
  let running;
  const destination = path.resolve(directory);

  const backupOnce = async () => {
    if (running) return running;
    running = withMemoryBackupLock(destination, async () => {
      await fs.mkdir(destination, {recursive: true, mode: 0o700});
      await recoverAutomaticMemoryBackupErasuresUnlocked(destination);
      await assertNoActiveMemoryErasure(memory);
      const id = `${new Date().toISOString().replaceAll(':', '-')}-${crypto.randomUUID()}`;
      const finalPath = path.join(destination, `memory-${id}.json`);
      const partialPath = path.join(destination, `.memory-${id}.partial`);
      const verifyParent = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-verify-'));
      const verifyRoot = path.join(verifyParent, 'restored');
      try {
        const snapshot = await memory.exportSnapshot();
        const bytes = Buffer.from(JSON.stringify(snapshot));
        const space = await statFs(destination);
        if (space.bavail * space.bsize < bytes.length + MIN_FREE_SPACE_BYTES) {
          throw Object.assign(new Error('Insufficient free space for a verified memory backup'), {code: 'ENOSPC'});
        }
        const handle = await openFile(partialPath, 'wx', 0o600);
        try { await handle.writeFile(bytes); await handle.sync(); }
        finally { await handle.close(); }
        const decoded = JSON.parse(await fs.readFile(partialPath, 'utf8'));
        const verifier = new ProjectMemory(verifyRoot, {durableWrites: true});
        await verifier.importSnapshot(decoded);
        const report = await verifier.inspectIntegrity();
        if (report.issues.length) throw new Error(`Backup integrity verification found ${report.issues.length} issue(s)`);
        await fs.link(partialPath, finalPath);
        return {path: finalPath, bytes: bytes.length, sha256: snapshot.sha256, verified: true};
      } finally {
        await fs.rm(partialPath, {force: true}).catch(() => {});
        await fs.rm(verifyParent, {recursive: true, force: true}).catch(() => {});
      }
    }).then(result => {
      lastSuccessAt = clock();
      return result;
    }, error => {
      lastFailureAt = clock();
      metrics?.increment('memory_backup_failures_total');
      throw error;
    }).finally(() => { running = undefined; });
    return running;
  };

  const run = async () => {
    let nextIntervalMs = intervalMs;
    try {
      const result = await backupOnce();
      logger.info?.('memory_backup_verified', {bytes: result.bytes, sha256: result.sha256});
    } catch (error) {
      nextIntervalMs = Math.min(intervalMs, MAX_RETRY_INTERVAL_MS);
      logger.error?.('memory_backup_failed', {error_name: error?.name, code: error?.code});
    } finally {
      if (!stopped) { timer = scheduleTimer(run, nextIntervalMs); timer.unref?.(); }
    }
  };
  void run();
  return {enabled: true, backupOnce, stop: async (timeoutMs = 5000) => {
    stopped = true;
    schedulerEnabled = false;
    if (timer) cancelTimer(timer);
    if (!running) return;
    let timeout;
    const expired = new Promise(resolve => { timeout = setTimeout(() => resolve(false), timeoutMs); });
    const completed = running.then(() => true, () => true);
    const settled = await Promise.race([completed, expired]);
    clearTimeout(timeout);
    if (!settled) logger.error?.('memory_backup_shutdown_timeout', {timeout_ms: timeoutMs});
  }};
}
