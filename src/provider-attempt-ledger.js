import {ToolError} from './errors.js';
import {assertMissionFence} from './mission-fencing.js';
import {ROLES} from './constants.js';

export const PROVIDER_ATTEMPT_EVENT_LIMIT = 10_000;
const STATES = new Set(['prepared', 'submitted', 'succeeded', 'failed_before_effect', 'unknown']);
const TRANSITIONS = Object.freeze({
  prepared: new Set(['submitted', 'failed_before_effect']),
  submitted: new Set(['succeeded', 'failed_before_effect', 'unknown']),
  succeeded: new Set(),
  failed_before_effect: new Set(),
  unknown: new Set()
});
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const EVENT_KEYS = Object.freeze([
  'schema', 'attempt_id', 'project_id', 'mission_id', 'job_id', 'task_id',
  'provider_call_id', 'provider', 'model', 'role', 'state', 'at'
]);

function invalid(message, details) {
  throw new ToolError('invalid_provider_attempt', message, details);
}

function assertId(value, field) {
  if (typeof value !== 'string' || !ID.test(value)) invalid(`Invalid ${field}`);
}

function assertText(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > 256 || /[\u0000-\u001f\u007f]/.test(value)) {
    invalid(`Invalid ${field}`);
  }
}

function validateMetadata(metadata, projectId, missionId) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || Object.getPrototypeOf(metadata) !== Object.prototype) {
    invalid('Provider attempt metadata must be a plain object');
  }
  const keys = ['attempt_id', 'job_id', 'task_id', 'provider_call_id', 'provider', 'model', 'role'];
  if (Object.keys(metadata).length !== keys.length || keys.some(key => !Object.hasOwn(metadata, key))) {
    invalid('Provider attempt metadata has missing or unsupported fields');
  }
  for (const key of ['attempt_id', 'job_id', 'task_id', 'provider_call_id']) assertId(metadata[key], key);
  assertText(metadata.provider, 'provider');
  assertText(metadata.model, 'model');
  if (!ROLES.includes(metadata.role)) invalid('Invalid role');
  assertId(projectId, 'project_id');
  assertId(missionId, 'mission_id');
}

function validateEvent(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event) || Object.getPrototypeOf(event) !== Object.prototype ||
      Object.keys(event).length !== EVENT_KEYS.length || EVENT_KEYS.some(key => !Object.hasOwn(event, key)) || event.schema !== 1 ||
      !STATES.has(event.state) || !Number.isFinite(Date.parse(event.at)) || new Date(event.at).toISOString() !== event.at) {
    throw new ToolError('memory_integrity', 'Provider attempt ledger contains an invalid event');
  }
  for (const key of ['attempt_id', 'project_id', 'mission_id', 'job_id', 'task_id', 'provider_call_id']) assertId(event[key], key);
  assertText(event.provider, 'provider');
  assertText(event.model, 'model');
  if (!ROLES.includes(event.role)) throw new ToolError('memory_integrity', 'Provider attempt ledger contains an invalid role');
}

function sameMetadata(event, metadata, projectId, missionId) {
  return event.project_id === projectId && event.mission_id === missionId &&
    ['attempt_id', 'job_id', 'task_id', 'provider_call_id', 'provider', 'model', 'role']
      .every(key => event[key] === metadata[key]);
}

/** Append one bounded metadata-only event atomically; validate the active fence when the caller has one. */
export async function appendProviderAttemptEvent(memory, projectId, missionId, metadata, state, {fence} = {}) {
  if (!STATES.has(state)) invalid('Invalid provider attempt state');
  if (fence && (!Number.isSafeInteger(fence.epoch) || typeof fence.token !== 'string' || !fence.token)) {
    throw new ToolError('mission_lease_denied', 'A valid mission fence is required');
  }
  validateMetadata(metadata, projectId, missionId);
  const at = new Date().toISOString();
  const event = {schema: 1, attempt_id: metadata.attempt_id, project_id: projectId, mission_id: missionId,
    job_id: metadata.job_id, task_id: metadata.task_id, provider_call_id: metadata.provider_call_id,
    provider: metadata.provider, model: metadata.model, role: metadata.role, state, at};

  const mission = await memory.mutateMission(projectId, missionId, current => {
    if (fence) assertMissionFence(current, fence);
    const events = current.provider_attempt_events ?? [];
    if (!Array.isArray(events) || events.length > PROVIDER_ATTEMPT_EVENT_LIMIT) {
      throw new ToolError('memory_integrity', 'Provider attempt ledger has an invalid size or shape');
    }
    for (const stored of events) validateEvent(stored);

    const duplicate = events.find(item => item.attempt_id === metadata.attempt_id && item.state === state);
    if (duplicate) {
      if (!sameMetadata(duplicate, metadata, projectId, missionId)) {
        throw new ToolError('provider_attempt_conflict', 'Provider attempt state already exists with different metadata');
      }
      return current;
    }
    if (state === 'prepared') {
      const latestByAttempt = new Map();
      for (const item of events) latestByAttempt.set(item.attempt_id, item);
      if ([...latestByAttempt.values()].some(item => item.task_id === metadata.task_id && item.state !== 'failed_before_effect')) {
        throw new ToolError('provider_effect_unresolved', 'This task already has a prepared, dispatched, successful, or unresolved provider attempt and cannot be dispatched again');
      }
    }
    const prior = [...events].reverse().find(item => item.attempt_id === metadata.attempt_id);
    if (prior && !TRANSITIONS[prior.state].has(state)) {
      throw new ToolError('invalid_provider_attempt_transition', 'Provider attempt transition is not allowed', {from: prior.state, to: state});
    }
    if (!prior && state !== 'prepared') {
      throw new ToolError('invalid_provider_attempt_transition', 'A provider attempt must start in prepared state', {from: null, to: state});
    }
    if (events.length >= PROVIDER_ATTEMPT_EVENT_LIMIT) {
      throw new ToolError('provider_attempt_ledger_full', 'Provider attempt ledger reached its fixed event limit');
    }
    return {...current, provider_attempt_events: [...events, event], sequence: (current.sequence || 0) + 1, updated_at: at};
  });
  const stored = mission.provider_attempt_events?.findLast(item => item.attempt_id === metadata.attempt_id && item.state === state);
  return stored;
}
