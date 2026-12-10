import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {atomicJson} from './fsutil.js';
import os from 'node:os';
import {processAlive} from './locks.js';
import {withDirLock} from './locks.js';
import {ToolError} from './errors.js';

const PROCESS_STARTED_AT = new Date(Date.now() - Math.round(process.uptime() * 1000)).toISOString();

const guardDir = memory => path.join(memory.root, 'erasures');
const digest = (projectId, missionId) => crypto.createHash('sha256').update(`${projectId}\0${missionId ?? '*'}`).digest('hex');
const guardPath = (memory, projectId, missionId) => path.join(guardDir(memory), `active-${digest(projectId, missionId)}.json`);

export async function assertNoErasureGuardAt(root, projectId, missionId) {
  const directory = path.join(root, 'erasures');
  let names;
  try { names = await fs.readdir(directory); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  const active = names.filter(value => /^active-[a-f0-9]{64}\.json$/.test(value));
  const matching = [undefined, ...(missionId === undefined ? [] : [missionId])]
    .map(scope => `active-${digest(projectId, scope)}.json`);
  if (matching.some(name => active.includes(name))) {
    throw new ToolError('memory_erasure_in_progress', 'A confirmed memory erasure is in progress; retry after recovery');
  }
  if (missionId === undefined) {
    for (const name of active) {
      const filename = path.join(directory, name);
      const stat = await fs.lstat(filename);
      if (stat.isSymbolicLink() || !stat.isFile()) throw new ToolError('memory_erasure_active_state_unknown', 'Cannot verify pending memory erasure markers');
      let marker;
      try { marker = JSON.parse(await fs.readFile(filename, 'utf8')); }
      catch { throw new ToolError('memory_erasure_active_state_unknown', 'Cannot verify pending memory erasure markers'); }
      if (marker.schema === 1 || marker.project_id === projectId) {
        throw new ToolError('memory_erasure_in_progress', 'A confirmed memory erasure is in progress; retry after recovery');
      }
    }
  }
}

/** Check while holding the project's shared write lock, the same lock used by mission_start. */
export function assertNoErasureGuard(memory, projectId, missionId) {
  return assertNoErasureGuardAt(memory.root, projectId, missionId);
}

/** Prevent scheduled snapshots from recreating data after a confirmed erase starts. */
export async function assertNoActiveMemoryErasure(memory) {
  const directory = guardDir(memory);
  let names;
  try { names = await fs.readdir(directory); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (names.some(name => /^active-[a-f0-9]{64}\.json$/.test(name))) {
    throw new ToolError('memory_erasure_in_progress', 'Automatic snapshot skipped while a confirmed memory erasure is pending');
  }
}

export function withProjectMemoryLock(memory, projectId, fn) {
  return memory.lockAt(memory.projectDir(projectId), fn);
}

export function withMissionStartGuard(memory, projectId, fn) {
  return withDirLock(path.join(guardDir(memory), 'start-locks', digest(projectId, undefined)), fn);
}

export async function activateMemoryErasureGuard(memory, projectId, missionId, backupDirectory = null, operationId = crypto.randomUUID()) {
  const directory = guardDir(memory);
  await fs.mkdir(directory, {recursive: true, mode: 0o700});
  const filename = guardPath(memory, projectId, missionId);
  await atomicJson(filename, {schema: 2, project_id: projectId, ...(missionId === undefined ? {} : {mission_id: missionId}),
    operation_id: operationId,
    backup_directory: backupDirectory ? path.resolve(backupDirectory) : null,
    pid: process.pid, hostname: os.hostname(), process_started_at: PROCESS_STARTED_AT,
    created_at: new Date().toISOString()}, {durable: true});
  return filename;
}

/** Return only valid operations whose owner process is known to have stopped. */
export async function listRecoverableMemoryErasureGuards(memory) {
  const directory = guardDir(memory);
  let names;
  try { names = await fs.readdir(directory); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const recovered = [];
  const currentStartedAt = Date.now() - Math.round(process.uptime() * 1000);
  for (const name of names.filter(value => /^active-[a-f0-9]{64}\.json$/.test(value)).sort()) {
    const filename = path.join(directory, name);
    const stat = await fs.lstat(filename);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Memory erasure recovery marker is not a regular file');
    const marker = JSON.parse(await fs.readFile(filename, 'utf8'));
    if (marker.schema !== 2 || typeof marker.project_id !== 'string' ||
        (marker.mission_id !== undefined && typeof marker.mission_id !== 'string') ||
        typeof marker.operation_id !== 'string' || !/^[a-f0-9-]{36}$/.test(marker.operation_id) ||
        (marker.backup_directory !== null && typeof marker.backup_directory !== 'string') ||
        typeof marker.hostname !== 'string' || !Number.isInteger(marker.pid) || !Number.isFinite(Date.parse(marker.process_started_at)) ||
        name !== path.basename(guardPath(memory, marker.project_id, marker.mission_id))) {
      // Old schema markers do not identify the requested target. Leave them to the legacy stale-marker handler.
      if (marker.schema === 1) continue;
      throw new Error('Memory erasure recovery marker is invalid; keep the project blocked and repair it manually');
    }
    await memory.checkIds(marker.project_id, marker.mission_id);
    const stale = marker.hostname === os.hostname() &&
      (Date.parse(marker.process_started_at) < currentStartedAt || processAlive(marker.pid) === false);
    if (stale) recovered.push({filename, project_id: marker.project_id, mission_id: marker.mission_id,
      backup_directory: marker.backup_directory, operation_id: marker.operation_id});
  }
  return recovered;
}

export async function clearMemoryErasureGuard(filename) {
  await fs.rm(filename, {force: true});
}

/** Startup calls this only after both backup and filesystem erasure intents have recovered. */
export async function clearRecoveredMemoryErasureGuards(memory) {
  const directory = guardDir(memory);
  let names;
  try { names = await fs.readdir(directory); }
  catch (error) { if (error.code === 'ENOENT') return 0; throw error; }
  let count = 0;
  for (const name of names.filter(value => /^active-[a-f0-9]{64}\.json$/.test(value))) {
    const filename = path.join(directory, name);
    let marker;
    try { marker = JSON.parse(await fs.readFile(filename, 'utf8')); } catch { continue; }
    if (marker.schema !== 1 || typeof marker.hostname !== 'string' || !Number.isInteger(marker.pid)) continue;
    if (marker.hostname === os.hostname() && Date.parse(marker.process_started_at) < Date.now() - Math.round(process.uptime() * 1000)) {
      await fs.rm(filename, {force: true}); count++; continue;
    }
    if (marker.hostname === os.hostname() && processAlive(marker.pid) === false) {
      await fs.rm(filename, {force: true}); count++;
    }
  }
  return count;
}
