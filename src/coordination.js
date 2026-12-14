import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {DEFAULT_LOCK_TIMEOUT_MS, withDirLock} from './locks.js';
import {ID_PATTERN} from './constants.js';
import {assertNoErasureGuardAt} from './memory-erasure-guard.js';
import {assertMissionFence, claimMissionFence, releaseMissionFence} from './mission-fencing.js';

// Leases coordinate cooperating harnesses; they are not authentication. The token proves who
// claimed the lease, so only the holder renews or releases it and passes it to mutating tools.
const ID = new RegExp(ID_PATTERN);
const safe = value => { if (!ID.test(value || '')) throw new ToolError('invalid_request', 'invalid project or mission id'); return value; };
const leaseDir = (root, project) => path.join(root, 'leases', safe(project));
const leaseFile = (root, project, mission) => path.join(leaseDir(root, project), `${safe(mission)}.json`);
const live = lease => lease && Date.parse(lease.expires_at) > Date.now();

async function readLease(file) {
  return fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
}

async function writeAtomic(file, value) {
  const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value));
  await fs.rename(tmp, file);
}

export async function activeLease(cfg, project_id, mission_id) {
  const lease = await readLease(leaseFile(cfg.stateDir, project_id, mission_id));
  return live(lease) ? lease : null;
}

/** Enumerate live leases in the authorized project scope; malformed lease files fail closed. */
export async function activeLeasesForScope(cfg, project_id, mission_id) {
  if (!cfg?.stateDir) return [];
  const dir = leaseDir(cfg.stateDir, project_id);
  let names;
  try { names = await fs.readdir(dir); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const directoryStat = await fs.lstat(dir);
  if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) throw new ToolError('memory_erasure_active_state_unknown', 'Cannot verify mission leases; repair lease state manually before erasure', {kind: 'invalid_lease_directory'});
  const matches = mission_id === undefined ? names.filter(name => name.endsWith('.json')) : [`${safe(mission_id)}.json`];
  const active = [];
  for (const name of matches) {
    const file = path.join(dir, name);
    let record;
    try {
      const stat = await fs.lstat(file);
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('invalid_lease_file');
      record = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw new ToolError('memory_erasure_active_state_unknown', 'Cannot verify mission leases; repair lease state manually before erasure', {kind: error?.code || 'invalid_json'});
    }
    if (!record || typeof record.expires_at !== 'string' || !Number.isFinite(Date.parse(record.expires_at))) {
      throw new ToolError('memory_erasure_active_state_unknown', 'Cannot verify mission leases; repair lease state manually before erasure', {kind: 'invalid_lease'});
    }
    if (live(record)) active.push({mission_id: path.basename(name, '.json')});
  }
  return active;
}

/** Called under withMissionLeaseGuard after the caller verified there are no live leases. */
export async function clearExpiredLeasesForScope(cfg, project_id, mission_id) {
  const dir = leaseDir(cfg.stateDir, project_id);
  let names;
  try { names = await fs.readdir(dir); }
  catch (error) { if (error.code === 'ENOENT') return 0; throw error; }
  const matches = mission_id === undefined ? names.filter(name => name.endsWith('.json')) : [`${safe(mission_id)}.json`];
  let removed = 0;
  for (const name of matches) {
    const file = path.join(dir, name);
    const stat = await fs.lstat(file).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
    if (!stat) continue;
    if (!stat.isFile() || stat.isSymbolicLink()) throw new ToolError('memory_erasure_active_state_unknown', 'Cannot safely erase stale mission lease records', {kind: 'invalid_lease_file'});
    await fs.rm(file, {force: true}); removed++;
  }
  return removed;
}

/** Serialize an erasure confirmation with lease claim/release for this project. */
export async function withMissionLeaseGuard(cfg, project_id, fn) {
  const dir = leaseDir(cfg.stateDir, project_id);
  await fs.mkdir(dir, {recursive: true});
  return withDirLock(dir, fn, {timeoutMs: DEFAULT_LOCK_TIMEOUT_MS});
}

/** Throws mission_busy when another holder has a live lease and the caller did not present its token. */
export async function assertLease(cfg, {project_id = 'default', mission_id, lease_token} = {}, memory) {
  if (!cfg?.stateDir || !mission_id) return;
  const stored = await readLease(leaseFile(cfg.stateDir, project_id, mission_id));
  if (live(stored) && stored.token !== lease_token) throw new ToolError('mission_busy', 'mission is claimed by another harness', {identity: stored.identity, expires_at: stored.expires_at});
  const mission = memory ? await memory.getMission(project_id, mission_id) : null;
  const fence = mission?.lease_fence;
  const fenceLive = fence && fence.released !== true && Number.isFinite(Date.parse(fence.expires_at)) && Date.parse(fence.expires_at) > Date.now();
  if (live(stored) && lease_token === stored.token && memory && !fenceLive) {
    throw new ToolError('mission_fence_uninitialized', 'renew this legacy lease with mission_claim before writing');
  }
  if (fenceLive) {
    if (!lease_token) throw new ToolError('mission_busy', 'mission has an active fencing owner', {expires_at: fence.expires_at});
    assertMissionFence(mission, {epoch: fence.epoch, token: lease_token});
    return {epoch: fence.epoch, token: lease_token};
  }
  if (lease_token && (!stored || stored.token !== lease_token || !live(stored))) {
    throw new ToolError('mission_lease_lost', 'the supplied lease token is absent, expired or superseded');
  }
}

export async function claimMission(cfg, {project_id, mission_id, identity, lease_ms = 300000, lease_token}, memory) {
  if (!memory) throw new TypeError('claimMission requires a MemoryStore for atomic fencing');
  const dir = leaseDir(cfg.stateDir, project_id);
  const file = leaseFile(cfg.stateDir, project_id, mission_id);
  await fs.mkdir(dir, {recursive: true});
  return withDirLock(dir, async () => {
    await assertNoErasureGuardAt(cfg.stateDir, project_id, mission_id);
    const existing = await readLease(file);
    const renewing = live(existing) && lease_token && existing.token === lease_token;
    if (lease_token && !renewing) throw new ToolError('mission_lease_lost', 'an expired or released lease token cannot acquire a new lease');
    if (live(existing) && !renewing) throw new ToolError('mission_busy', 'mission is claimed by another harness', {identity: existing.identity, expires_at: existing.expires_at});
    const now = Date.now();
    const record = {project_id, mission_id, identity: renewing ? existing.identity : identity || 'unknown', token: renewing ? existing.token : crypto.randomUUID(),
      claimed_at: renewing ? existing.claimed_at : new Date(now).toISOString(), expires_at: new Date(now + Math.min(Math.max(lease_ms, 1000), 3_600_000)).toISOString()};
    await writeAtomic(file, record);
    try {
      const fence = await claimMissionFence(memory, project_id, mission_id, record.token, record.expires_at);
      return {...record, epoch: fence.epoch};
    } catch (error) {
      if (existing) await writeAtomic(file, existing);
      else await fs.rm(file, {force: true});
      throw error;
    }
  }, {timeoutMs: DEFAULT_LOCK_TIMEOUT_MS});
}

export async function releaseMission(cfg, {project_id, mission_id, token}, memory) {
  if (!memory) throw new TypeError('releaseMission requires a MemoryStore for atomic fencing');
  const dir = leaseDir(cfg.stateDir, project_id);
  const file = leaseFile(cfg.stateDir, project_id, mission_id);
  await fs.mkdir(dir, {recursive: true});
  return withDirLock(dir, async () => {
    const existing = await readLease(file);
    if (!existing) return {released: false, project_id, mission_id};
    if (existing.token !== token) throw new ToolError('mission_lease_denied', 'only the lease holder can release the mission');
    await releaseMissionFence(memory, project_id, mission_id, token);
    await fs.rm(file, {force: true});
    return {released: true, project_id, mission_id};
  }, {timeoutMs: DEFAULT_LOCK_TIMEOUT_MS});
}

const bullets = items => (items?.length ? items.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n') : '- none');

export async function exportHandoff(memory, {project_id, mission_id}) {
  const state = await memory.getMission(project_id, mission_id);
  if (!state) throw new ToolError('mission_not_found', 'mission was not found');
  const markdown = [
    '# Mission handoff', '', `- Project: ${project_id}`, `- Mission: ${mission_id}`, `- Goal: ${String(state.goal || '').slice(0, 4000)}`,
    `- Status: ${state.status}`, `- Next action: ${String(state.next_action || '').slice(0, 2000)}`, `- Loop state: ${JSON.stringify(state.loop_state || {})}`,
    '', '## Acceptance criteria', bullets(state.acceptance_criteria), '', '## Decisions', bullets(state.decisions),
    '', '## Tests', `- Passed: ${(state.tests?.passed || []).join('; ') || 'none'}`, `- Failed: ${(state.tests?.failed || []).join('; ') || 'none'}`,
    '', '## Next tasks', bullets(state.next_tasks), '', '## Blocked', bullets(state.blocked_tasks), '', '## Known failures', bullets(state.known_failures)
  ].join('\n');
  return {project_id, mission_id, markdown};
}
