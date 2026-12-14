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
const MIN_FREE_SPACE_BYTES = 10 * 1024 * 1024;

/** Opt-in verified portable snapshots. Backups are append-only; this module never purges them. */
export function startMemoryBackupScheduler({memory, directory, intervalMs = DEFAULT_INTERVAL_MS, logger = console,
  scheduleTimer = setTimeout, cancelTimer = clearTimeout}) {
  if (!directory) return {enabled: false, stop: async () => {}};
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 60_000 || intervalMs > DEFAULT_INTERVAL_MS) {
    throw new RangeError('Backup interval must be between one minute and twelve hours');
  }
  assertMemoryStoreMaintenance(memory);
  if (typeof memory.root !== 'string' || !path.isAbsolute(memory.root)) {
    throw new TypeError('The automatic backup scheduler requires a MemoryStore with an absolute state root');
  }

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
        const space = await fs.statfs(destination);
        if (space.bavail * space.bsize < bytes.length + MIN_FREE_SPACE_BYTES) {
          throw Object.assign(new Error('Insufficient free space for a verified memory backup'), {code: 'ENOSPC'});
        }
        const handle = await fs.open(partialPath, 'wx', 0o600);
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
    }).finally(() => { running = undefined; });
    return running;
  };

  const run = async () => {
    try {
      const result = await backupOnce();
      logger.info?.('memory_backup_verified', {bytes: result.bytes, sha256: result.sha256});
    } catch (error) {
      logger.error?.('memory_backup_failed', {error_name: error?.name, code: error?.code});
    } finally {
      if (!stopped) { timer = scheduleTimer(run, intervalMs); timer.unref?.(); }
    }
  };
  void run();
  return {enabled: true, backupOnce, stop: async (timeoutMs = 5000) => {
    stopped = true;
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
