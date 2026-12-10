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

/** Check while holding the project's shared write lock, the same lock used by mission_start. */
export async function assertNoErasureGuard(memory, projectId, missionId) {
  for (const scope of missionId === undefined ? [undefined] : [undefined, missionId]) {
    try { await fs.access(guardPath(memory, projectId, scope)); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    throw new ToolError('memory_erasure_in_progress', 'A confirmed memory erasure is in progress; retry after recovery');
  }
}

export function withProjectMemoryLock(memory, projectId, fn) {
  return memory.lockAt(memory.projectDir(projectId), fn);
}

export function withMissionStartGuard(memory, projectId, fn) {
  return withDirLock(path.join(guardDir(memory), 'start-locks', digest(projectId, undefined)), fn);
}

export async function activateMemoryErasureGuard(memory, projectId, missionId) {
  const directory = guardDir(memory);
  await fs.mkdir(directory, {recursive: true, mode: 0o700});
  const filename = guardPath(memory, projectId, missionId);
  await atomicJson(filename, {schema: 1, pid: process.pid, hostname: os.hostname(), process_started_at: PROCESS_STARTED_AT,
    created_at: new Date().toISOString()}, {durable: true});
  return filename;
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
