import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {appendAudit} from './audit-log.js';
import {activeLeasesForScope, clearExpiredLeasesForScope, withMissionLeaseGuard} from './coordination.js';
import {ToolError} from './errors.js';
import {scrubAutomaticMemoryBackups} from './memory-erasure-backups.js';
import {clearMemoryErasureGuard, listRecoverableMemoryErasureGuards} from './memory-erasure-guard.js';

/** Revalidate the durable marker after acquiring the same lease lock used by confirm/claim. */
export async function recoverConfirmedMemoryErasureOperation(memory, configuredBackupDirectory, operation) {
  let recovered = false;
  await withMissionLeaseGuard({stateDir: memory.root}, operation.project_id, async () => {
      let marker;
      try {
        const stat = await fs.lstat(operation.filename);
        if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Memory erasure recovery marker is not a regular file');
        marker = JSON.parse(await fs.readFile(operation.filename, 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return;
        throw error;
      }
      if (marker.schema !== 2 || marker.operation_id !== operation.operation_id || marker.project_id !== operation.project_id ||
          marker.mission_id !== operation.mission_id || marker.backup_directory !== operation.backup_directory) return;
      const activeLeases = await activeLeasesForScope({stateDir: memory.root}, operation.project_id, operation.mission_id);
      if (activeLeases.length) throw new ToolError('memory_erasure_active_work', 'A mission lease is active; release it manually before erasure recovery');
      const missions = operation.mission_id === undefined ? await memory.listMissions(operation.project_id) : [operation.mission_id];
      for (const missionId of missions) {
        const state = await memory.getMission(operation.project_id, missionId);
        if (['queued', 'running', 'iteration_completed', 'paused'].includes(state?.loop_state?.status)) {
          throw new ToolError('memory_erasure_active_work', 'A mission is active; cancel it manually before erasure recovery');
        }
      }
      await clearExpiredLeasesForScope({stateDir: memory.root}, operation.project_id, operation.mission_id);
      const expected = operation.backup_directory;
      const configured = configuredBackupDirectory ? path.resolve(configuredBackupDirectory) : null;
      if (expected !== configured) {
        throw Object.assign(new Error('Memory erasure recovery requires the backup directory used by the confirmed operation'), {
          code: 'memory_erasure_recovery_configuration_mismatch'
        });
      }
      const backups = expected ? await scrubAutomaticMemoryBackups(expected, {projectId: operation.project_id,
        ...(operation.mission_id === undefined ? {} : {missionId: operation.mission_id})}) : null;
      const result = operation.mission_id === undefined
        ? await memory.eraseProject(operation.project_id)
        : await memory.eraseMission(operation.project_id, operation.mission_id);
      const targetDigest = crypto.createHash('sha256').update(`${operation.project_id}\0${operation.mission_id ?? '*'}`).digest('hex').slice(0, 24);
      await appendAudit(memory.root, {event: 'memory.erasure.completed', operation_id: operation.operation_id,
        scope: operation.mission_id === undefined ? 'project' : 'mission', target_digest: targetDigest,
        recovered_after_restart: true, removed_entries: result.removed_entries, receipts_removed: result.receipts_removed,
        automatic_backups_rewritten: backups?.files_rewritten || 0});
      await clearMemoryErasureGuard(operation.filename);
      recovered = true;
  });
  return recovered;
}

/** Roll forward confirmed erasures before the server accepts requests or starts snapshots. */
export async function recoverConfirmedMemoryErasures(memory, configuredBackupDirectory = null) {
  const pending = await listRecoverableMemoryErasureGuards(memory);
  let recovered = 0;
  for (const operation of pending) {
    if (await recoverConfirmedMemoryErasureOperation(memory, configuredBackupDirectory, operation)) recovered++;
  }
  return {recovered};
}
