import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {ToolError} from './errors.js';
import {atomicJson, readTextFile, relativePath} from './fsutil.js';
import {inspectLock, lockSummary, removeStaleLock} from './locks.js';
import {readJournalTail, readJournal} from './journal.js';
import {isPlainObject} from './schema.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {migrateMission} from './memory-schema.js';
import {assertFilesystemBudgetLedgerConsistent, assertFilesystemSystemProviderAttemptsConsistent, listFilesystemBudgetReservationIds, listFilesystemBudgetReservations} from './memory-budget-reservations.js';
import {validateMissionTaskRedriveState} from './mission-task-reconciliation.js';

const CHECKPOINT = /^\d{6,}\.json$/;

async function latestValidCheckpoint(dir, projectId, missionId) {
  let names;
  try { names = (await fs.readdir(dir)).filter(name => CHECKPOINT.test(name)).sort((a, b) => Number(b.slice(0, -5)) - Number(a.slice(0, -5))); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  for (const name of names) {
    const text = await readTextFile(path.join(dir, name));
    if (text === null || text === undefined) continue;
    let value;
    try { value = JSON.parse(text); } catch { continue; }
    if (!isPlainObject(value)) continue;
    const checkpointSchema = value.checkpoint_schema;
    if (!Number.isInteger(checkpointSchema) || checkpointSchema < 1 || checkpointSchema > SCHEMA_VERSIONS.checkpoint) continue;
    try {
      const mission = migrateMission(value);
      if (mission.project_id !== projectId || mission.mission_id !== missionId) continue;
      return {name, value: mission};
    } catch { /* try an older checkpoint when the snapshot has an unsupported shape/version */ }
  }
  return null;
}

async function temporaryFiles(dir) {
  try { return (await fs.readdir(dir)).filter(name => name.endsWith('.tmp')).length; }
  catch (error) { if (error.code === 'ENOENT') return 0; throw error; }
}

/** Read-only scan. Never modifies the state directory. */
export async function inspectFilesystemMemory(memory, {projectId} = {}) {
  const issues = [];
  const rel = file => relativePath(memory.root, file);
  await memory.lockAt(path.join(memory.root, 'usage', 'transactions'), async () => {
    try { await assertFilesystemBudgetLedgerConsistent(memory); }
    catch (error) {
      if (!(error instanceof ToolError)) throw error;
      issues.push({type: 'corrupt_budget_reservation', file: rel(path.join(memory.usageDir(), 'budget-reservations.json')),
        repairable: false, detail: error.details?.kind || error.message, action: 'manual: reconcile the global ledger against daily mirrors before admitting more usage'});
    }
    try { await assertFilesystemSystemProviderAttemptsConsistent(memory); }
    catch (error) {
      if (!(error instanceof ToolError)) throw error;
      issues.push({type: 'corrupt_system_provider_attempt_ledger', file: rel(path.join(memory.root, 'usage', 'system-provider-attempts.json')),
        repairable: false, detail: error.details?.kind || error.message, action: 'manual: preserve the ledger and reconcile its event history before new system calls'});
    }
  });
  const lockDirs = [memory.usageDir(), memory.providersDir()];
  const projects = projectId ? [projectId] : await memory.listProjects();
  let activeReservationIds = new Set();
  let activeProviderAttemptIds = new Set();
  try { activeReservationIds = new Set(await listFilesystemBudgetReservationIds(memory)); }
  catch (error) {
    if (!(error instanceof ToolError)) throw error;
    issues.push({type: 'corrupt_budget_reservation', repairable: false, detail: error.details?.kind || error.code,
      action: 'manual: reconcile budget reservation indexes before trusting task reconciliation history'});
  }
  try {
    for (const project of projects) {
      let offset = 0;
      let total = 0;
      do {
        const page = await listFilesystemBudgetReservations(memory, project, {limit: 200, offset});
        for (const item of page.items) if (['reserved', 'submitted'].includes(item.status) && item.attempt_id) activeProviderAttemptIds.add(item.attempt_id);
        total = page.total;
        offset += page.items.length;
        if (!page.items.length && offset < total) throw new ToolError('memory_integrity', 'Budget reservation pagination did not advance');
      } while (offset < total);
    }
  } catch (error) {
    if (!(error instanceof ToolError)) throw error;
    issues.push({type: 'budget_reservation_inventory_unavailable', file: rel(path.join(memory.root, 'usage', 'budget-reservations.json')),
      repairable: false, detail: error.details?.kind || error.code,
      action: 'manual: repair and verify the active reservation index before trusting provider-attempt integrity'});
  }
  let missionsScanned = 0;
  for (const project of projects) {
    lockDirs.push(memory.projectDir(project));
    try { await memory.getProject(project); } catch (error) {
      if (!(error instanceof ToolError)) throw error;
      issues.push({type: 'corrupt_project', project, file: rel(memory.projectFile(project)), repairable: false, detail: error.details?.kind, action: 'manual: restore project.json from a backup'});
    }
    const tmpProject = await temporaryFiles(memory.projectDir(project));
    if (tmpProject) issues.push({type: 'temporary_files', project, count: tmpProject, repairable: false, action: 'manual: inspect and remove *.tmp after confirming no writer is active'});
    for (const mission of await memory.listMissions(project)) {
      missionsScanned++;
      try { validateMissionTaskRedriveState(await memory.getMission(project, mission), {integrity: true, activeReservationIds, activeProviderAttemptIds}); } catch (error) {
        if (!(error instanceof ToolError)) throw error;
        // Only unreadable records are restorable; a newer schema is valid data from a newer version.
        const restorable = ['corrupt_json', 'corrupt_shape'].includes(error.details?.kind);
        const checkpoint = restorable ? await latestValidCheckpoint(memory.checkpointDir(project, mission), project, mission) : null;
        issues.push({type: 'corrupt_mission_state', project, mission, file: rel(memory.missionFile(project, mission)), detail: error.details?.kind,
          repairable: Boolean(checkpoint),
          ...(checkpoint ? {checkpoint: checkpoint.name} : {action: restorable ? 'manual: no valid checkpoint available' : 'manual: written by a newer version; upgrade instead of restoring'})});
      }
      const tail = await readJournalTail(memory.journalFile(project, mission));
      if (tail.trailingIncomplete) issues.push({type: 'journal_incomplete_line', project, mission, file: rel(memory.journalFile(project, mission)), repairable: true});
      const journal = await readJournal(memory.journalFile(project, mission), 1);
      if (journal.invalid_lines) issues.push({type: 'journal_invalid_lines', project, mission, count: journal.invalid_lines, repairable: false, action: 'informational: invalid lines are preserved and skipped'});
      const tmpMission = await temporaryFiles(memory.missionDir(project, mission));
      if (tmpMission) issues.push({type: 'temporary_files', project, mission, count: tmpMission, repairable: false, action: 'manual: inspect and remove *.tmp after confirming no writer is active'});
    }
  }
  for (const dir of lockDirs) {
    const inspection = await inspectLock(path.join(dir, '.lock'), {staleMs: memory.lockStaleMs});
    if (inspection.exists) issues.push({type: inspection.removable ? 'stale_lock' : 'lock_present', lock: rel(path.join(dir, '.lock')), repairable: inspection.removable, ...lockSummary(inspection)});
  }
  let stateDirExists = true;
  try { await fs.stat(memory.root); } catch (error) {
    if (error.code === 'ENOENT') stateDirExists = false;
    else throw error;
  }
  return {state_dir_exists: stateDirExists, projects_scanned: projects.length, missions_scanned: missionsScanned, issues};
}

/**
 * Apply only safe repairs: remove provably orphaned locks, restore a corrupt state.json from
 * its newest valid checkpoint (the corrupt file is renamed, never deleted), and close an
 * incomplete journal line. Without `apply` it only reports the planned actions.
 */
export async function inspectMemory(memory, options = {}) {
  if (typeof memory?.inspectIntegrity === 'function') return memory.inspectIntegrity(options);
  return inspectFilesystemMemory(memory, options);
}

export async function repairFilesystemMemory(memory, report, {apply = false} = {}) {
  const order = {stale_lock: 0, corrupt_mission_state: 1, journal_incomplete_line: 2};
  const repairable = report.issues.filter(issue => issue.repairable).sort((a, b) => order[a.type] - order[b.type]);
  const actions = [];
  for (const issue of repairable) {
    if (!apply) { actions.push({type: issue.type, target: issue.lock || issue.file, status: 'planned'}); continue; }
    if (issue.type === 'stale_lock') {
      const lockPath = path.join(memory.root, ...issue.lock.split('/'));
      const inspection = await inspectLock(lockPath, {staleMs: memory.lockStaleMs});
      const removed = inspection.exists && inspection.removable && await removeStaleLock(lockPath, inspection);
      actions.push({type: issue.type, target: issue.lock, status: removed ? 'removed' : 'skipped', reason: inspection.reason});
    } else if (issue.type === 'corrupt_mission_state') {
      const restored = await memory.withLock(issue.project, async () => {
        const file = memory.missionFile(issue.project, issue.mission);
        try {
          const current = await memory.readRecord(file, migrateMission);
          return {skipped: current ? 'state_no_longer_corrupt' : 'state_missing'};
        } catch (error) {
          if (!(error instanceof ToolError)) throw error;
          if (error.details?.kind === 'unsupported_schema') return {skipped: 'state_schema_changed'};
          if (!['corrupt_json', 'corrupt_shape'].includes(error.details?.kind)) throw error;
        }
        const checkpoint = await latestValidCheckpoint(memory.checkpointDir(issue.project, issue.mission), issue.project, issue.mission);
        if (!checkpoint) return {skipped: 'no_valid_checkpoint'};
        const preserved = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID()}`;
        // Preserve a copy first. If the atomic replacement fails, the original corrupt record
        // remains at its active path and a later repair attempt can safely retry.
        await fs.copyFile(file, preserved, constants.COPYFILE_EXCL);
        await atomicJson(file, {...checkpoint.value, restored_from_checkpoint: checkpoint.name, restored_at: new Date().toISOString()});
        return {checkpoint: checkpoint.name, preserved: relativePath(memory.root, preserved)};
      });
      if (restored.skipped) {
        actions.push({type: issue.type, target: issue.file, status: 'skipped', reason: restored.skipped});
        continue;
      }
      if (restored) await memory.appendEvent(issue.project, issue.mission, 'memory_restored', {reason: 'corrupt_state', checkpoint: restored.checkpoint});
      actions.push({type: issue.type, target: issue.file, status: 'restored', ...restored});
    } else if (issue.type === 'journal_incomplete_line') {
      await memory.appendEvent(issue.project, issue.mission, 'memory_repair_checked', {reason: 'journal_incomplete_line'});
      actions.push({type: issue.type, target: issue.file, status: 'closed'});
    }
  }
  return {applied: apply, actions, unrepairable: report.issues.filter(issue => !issue.repairable)};
}

export async function repairMemory(memory, report, options = {}) {
  if (typeof memory?.repairIntegrity === 'function') return memory.repairIntegrity(report, options);
  return repairFilesystemMemory(memory, report, options);
}
