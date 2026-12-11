import crypto from 'node:crypto';
import {ToolError} from './errors.js';

const tokenHash = token => crypto.createHash('sha256').update(String(token || '')).digest('hex');

/** Atomically advances the mission's durable fencing epoch through MemoryStore.mutateMission. */
export async function claimMissionFence(memory, projectId, missionId, token, expiresAt) {
  if (!token) throw new ToolError('mission_lease_denied', 'a lease token is required');
  if (!await memory.getMission(projectId, missionId)) await memory.startMission(projectId, missionId);
  const hash = tokenHash(token);
  return memory.mutateMission(projectId, missionId, current => {
    const previous = current.lease_fence || {epoch: 0};
    const live = Number.isFinite(Date.parse(previous.expires_at)) && Date.parse(previous.expires_at) > Date.now();
    if (live && previous.token_hash !== hash) {
      throw new ToolError('mission_busy', 'mission has a different active fencing owner', {expires_at: previous.expires_at});
    }
    const renewing = live && previous.token_hash === hash;
    const epoch = renewing ? previous.epoch : (Number(previous.epoch) || 0) + 1;
    return {...current, lease_fence: {epoch, token_hash: hash, expires_at: expiresAt},
      sequence: (current.sequence || 0) + 1, updated_at: new Date().toISOString()};
  }).then(mission => ({epoch: mission.lease_fence.epoch, expires_at: mission.lease_fence.expires_at}));
}

/** Revoke writes from a released owner while retaining the epoch against reuse. */
export async function releaseMissionFence(memory, projectId, missionId, token) {
  const hash = tokenHash(token);
  return memory.mutateMission(projectId, missionId, current => {
    const fence = current.lease_fence;
    if (!fence || fence.token_hash !== hash) throw new ToolError('mission_lease_denied', 'only the fencing owner can release the mission');
    if (fence.released === true) return current;
    return {...current, lease_fence: {...fence, released: true, expires_at: new Date(0).toISOString()},
      sequence: (current.sequence || 0) + 1, updated_at: new Date().toISOString()};
  });
}

/** Rejects stale writers inside the same MemoryStore mutation lock/transaction as their write. */
export function assertMissionFence(current, {epoch, token}) {
  const fence = current.lease_fence;
  if (!fence || fence.epoch !== epoch || fence.token_hash !== tokenHash(token) || fence.released === true ||
      !Number.isFinite(Date.parse(fence.expires_at)) || Date.parse(fence.expires_at) <= Date.now()) {
    throw new ToolError('mission_lease_lost', 'mission lease expired or was superseded; stale write rejected');
  }
}

export function missionFenceForToken(current, token) {
  const fence = current?.lease_fence;
  if (!fence || fence.released === true || !Number.isFinite(Date.parse(fence.expires_at)) || Date.parse(fence.expires_at) <= Date.now()) return undefined;
  assertMissionFence(current, {epoch: fence.epoch, token});
  return {epoch: fence.epoch, token};
}

export function updateMissionFenced(memory, projectId, missionId, patch, owner) {
  return memory.mutateMission(projectId, missionId, current => {
    assertMissionFence(current, owner);
    return {...current, ...patch, sequence: (current.sequence || 0) + 1, updated_at: new Date().toISOString()};
  });
}

/** Persist a fenced mission update and release its owner in the same store transaction. */
export function updateMissionFencedAndRelease(memory, projectId, missionId, patch, owner) {
  return memory.mutateMission(projectId, missionId, current => {
    assertMissionFence(current, owner);
    const fence = current.lease_fence;
    return {...current, ...patch,
      lease_fence: {...fence, released: true, expires_at: new Date(0).toISOString()},
      sequence: (current.sequence || 0) + 1, updated_at: new Date().toISOString()};
  });
}
