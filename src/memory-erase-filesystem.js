import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {atomicJson} from './fsutil.js';
import {withUsageTransactions} from './usage-transactions.js';
import {decodePortableFilesystemSnapshot} from './memory-snapshot-filesystem.js';
import {eraseFromPortableMemorySnapshot} from './memory-erasure-snapshot.js';
import {emptyUsage} from './usage.js';

const intentDir = memory => path.join(memory.root, 'erasures');
const addTotals = (target, value) => { for (const key of Object.keys(target)) target[key] += value[key] || 0; };

async function readTree(directory, prefix, output) {
  let children;
  try { children = await fs.readdir(directory, {withFileTypes: true}); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const child of children.sort((a, b) => a.name.localeCompare(b.name))) {
    if (child.name === '.lock') continue;
    const filename = path.join(directory, child.name);
    const stat = await fs.lstat(filename);
    if (stat.isSymbolicLink()) throw new Error('Erasure refused a symbolic link in the target data tree');
    const relative = `${prefix}/${child.name}`;
    if (stat.isDirectory()) await readTree(filename, relative, output);
    else if (stat.isFile()) output.set(relative, await fs.readFile(filename, 'utf8'));
    else throw new Error('Erasure refused a non-regular file in the target data tree');
  }
}

async function assertSnapshotStillCurrent(memory, snapshotEntries, projectId) {
  const expectedProject = new Map(snapshotEntries.filter(entry => entry.path.startsWith(`projects/${projectId}/`)).map(entry => [entry.path, entry.content]));
  const currentProject = new Map();
  await readTree(memory.projectDir(projectId), `projects/${projectId}`, currentProject);
  if (expectedProject.size !== currentProject.size || [...expectedProject].some(([name, content]) => currentProject.get(name) !== content)) {
    throw Object.assign(new Error('Memory changed after erasure preview; create a new preview'), {code: 'memory_erasure_stale_preview'});
  }
  const expectedDaily = new Map(snapshotEntries.filter(entry => entry.path.startsWith('usage/daily/') && entry.path.endsWith('.json')).map(entry => [entry.path, entry.content]));
  const currentDaily = new Map();
  let names;
  try { names = await fs.readdir(memory.usageDir()); }
  catch (error) { if (error.code === 'ENOENT') names = []; else throw error; }
  for (const name of names.filter(name => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))) {
    const filename = path.join(memory.usageDir(), name);
    const stat = await fs.lstat(filename);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Erasure refused a non-regular daily usage file');
    currentDaily.set(`usage/daily/${name}`, await fs.readFile(filename, 'utf8'));
  }
  if (expectedDaily.size !== currentDaily.size || [...expectedDaily].some(([name, content]) => currentDaily.get(name) !== content)) {
    throw Object.assign(new Error('Daily usage changed after erasure preview; create a new preview'), {code: 'memory_erasure_stale_preview'});
  }
}

async function finishIntent(memory, file, intent, transactions) {
  const target = intent.mission_id === undefined
    ? memory.projectDir(intent.project_id)
    : memory.missionDir(intent.project_id, intent.mission_id);
  if (intent.writes.length) {
    const commit = tx => tx.commit(intent.id, intent.writes.map(write => ({path: write.path, contents: write.contents})));
    if (transactions) await commit(transactions);
    else await withUsageTransactions(memory, commit);
  }
  try {
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Erasure target is not a regular directory');
    if (intent.mission_id === undefined) {
      // The project lock lives inside projectDir; remove its contents while locked,
      // then the caller removes the now-empty directory after the lock is released.
      for (const child of await fs.readdir(target)) {
        if (child !== '.lock') await fs.rm(path.join(target, child), {recursive: true, force: false});
      }
    } else await fs.rm(target, {recursive: true, force: false});
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await fs.rm(file, {force: true});
  return intent.result;
}

async function eraseFilesystemMemoryAttempt(memory, {projectId, missionId} = {}) {
  await memory.checkIds(projectId, missionId);
  const snapshot = await memory.exportSnapshot();
  const sourceEntries = decodePortableFilesystemSnapshot(snapshot);
  const transformed = eraseFromPortableMemorySnapshot(snapshot, {projectId, missionId});
  if (!transformed.changed) return {erased: false, scope: missionId === undefined ? 'project' : 'mission', removed_entries: 0, removed_missions: 0, receipts_removed: 0, usage_removed: emptyUsage()};
  const nextEntries = new Map(decodePortableFilesystemSnapshot(transformed.snapshot).map(entry => [entry.path, entry.content]));
  const originalEntries = new Map(sourceEntries.map(entry => [entry.path, entry.content]));
  const writes = [];
  for (const [name, contents] of nextEntries) {
    const isDaily = name.startsWith('usage/daily/') && name.endsWith('.json');
    const isProjectSummary = missionId !== undefined && name === `projects/${projectId}/project.json`;
    if ((isDaily || isProjectSummary) && originalEntries.get(name) !== contents) writes.push({path: name, contents});
  }
  const result = {erased: true, scope: missionId === undefined ? 'project' : 'mission', removed_entries: transformed.removed_entries,
    removed_missions: transformed.removed_missions,
    receipts_removed: transformed.receipts_removed, usage_removed: transformed.usage_removed};
  const id = crypto.randomUUID();
  const dir = intentDir(memory);
  await fs.mkdir(dir, {recursive: true, mode: 0o700});
  const file = path.join(dir, `pending-${id}.json`);
  const intent = {schema: 1, id, project_id: projectId, ...(missionId === undefined ? {} : {mission_id: missionId}), writes, result};
  const completed = await withUsageTransactions(memory, async transactions => memory.lockAt(memory.projectDir(projectId), async () => {
    await assertSnapshotStillCurrent(memory, sourceEntries, projectId);
    await atomicJson(file, intent, {durable: memory.durable});
    try { return await finishIntent(memory, file, intent, transactions); }
    catch (error) {
      throw Object.assign(new Error('Erasure is pending recovery; do not treat it as complete'), {
        code: 'memory_erasure_partial', details: {kind: 'filesystem_erasure_pending', scope: intent.mission_id === undefined ? 'project' : 'mission'}
      });
    }
  }));
  if (missionId === undefined) await fs.rmdir(memory.projectDir(projectId)).catch(() => {});
  return completed;
}

/** Rebuild a fresh snapshot after bounded conflicts; confirmed operations stay guarded if writes keep racing. */
export async function eraseFilesystemMemory(memory, target = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await eraseFilesystemMemoryAttempt(memory, target); }
    catch (error) {
      if (error?.code !== 'memory_erasure_stale_preview') throw error;
      if (attempt === 2) throw Object.assign(new Error('Confirmed erasure is still pending because memory kept changing; keep the project blocked and retry recovery'), {
        code: 'memory_erasure_partial', details: {kind: 'memory_changed_repeatedly'}
      });
    }
  }
}

export async function recoverFilesystemMemoryErasures(memory, {projectId, missionId} = {}) {
  const directory = intentDir(memory);
  const names = (await fs.readdir(directory).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error)))
    .filter(name => /^pending-[a-f0-9-]{36}\.json$/.test(name)).sort();
  const recovered = [];
  for (const name of names) {
    const file = path.join(directory, name);
    const intent = JSON.parse(await fs.readFile(file, 'utf8'));
    if (intent.schema !== 1 || intent.id !== name.slice(8, -5) || !Array.isArray(intent.writes) ||
        projectId && intent.project_id !== projectId || missionId && intent.mission_id !== missionId) continue;
    const result = await withUsageTransactions(memory, transactions => memory.lockAt(memory.projectDir(intent.project_id), async () => {
      await finishIntent(memory, file, intent, transactions);
      return intent.result;
    }));
    if (intent.mission_id === undefined) await fs.rmdir(memory.projectDir(intent.project_id)).catch(() => {});
    recovered.push(result);
  }
  return recovered;
}
