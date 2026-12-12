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
const EVENT_V1_KEYS = Object.freeze([
  'schema', 'attempt_id', 'project_id', 'mission_id', 'job_id', 'task_id',
  'provider_call_id', 'provider', 'model', 'role', 'state', 'at'
]);
const EVENT_V2_KEYS = Object.freeze([...EVENT_V1_KEYS, 'task_attempt_id', 'task_generation', 'plan_hash', 'dag_task_id']);
const TASK_ATTEMPT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;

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
  const baseKeys = ['attempt_id', 'job_id', 'task_id', 'provider_call_id', 'provider', 'model', 'role'];
  const correlationKeys = ['task_attempt_id', 'task_generation', 'plan_hash', 'dag_task_id'];
  const hasCorrelation = correlationKeys.some(key => Object.hasOwn(metadata, key));
  const keys = hasCorrelation ? [...baseKeys, ...correlationKeys] : baseKeys;
  if (Object.keys(metadata).length !== keys.length || keys.some(key => !Object.hasOwn(metadata, key))) {
    invalid('Provider attempt metadata has missing or unsupported fields');
  }
  for (const key of ['attempt_id', 'job_id', 'task_id', 'provider_call_id']) assertId(metadata[key], key);
  assertText(metadata.provider, 'provider');
  assertText(metadata.model, 'model');
  if (!ROLES.includes(metadata.role)) invalid('Invalid role');
  if (hasCorrelation && (!TASK_ATTEMPT_UUID.test(metadata.task_attempt_id || '') ||
      !Number.isSafeInteger(metadata.task_generation) || metadata.task_generation < 1 || !SHA256.test(metadata.plan_hash || '') ||
      typeof metadata.dag_task_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(metadata.dag_task_id))) {
    invalid('Invalid DAG task correlation metadata');
  }
  assertId(projectId, 'project_id');
  assertId(missionId, 'mission_id');
}

function validateEvent(event) {
  const expectedKeys = event?.schema === 1 ? EVENT_V1_KEYS : event?.schema === 2 ? EVENT_V2_KEYS : null;
  if (!event || typeof event !== 'object' || Array.isArray(event) || Object.getPrototypeOf(event) !== Object.prototype ||
      !expectedKeys || Object.keys(event).length !== expectedKeys.length || expectedKeys.some(key => !Object.hasOwn(event, key)) ||
      !STATES.has(event.state) || !Number.isFinite(Date.parse(event.at)) || new Date(event.at).toISOString() !== event.at) {
    throw new ToolError('memory_integrity', 'Provider attempt ledger contains an invalid event');
  }
  for (const key of ['attempt_id', 'project_id', 'mission_id', 'job_id', 'task_id', 'provider_call_id']) assertId(event[key], key);
  assertText(event.provider, 'provider');
  assertText(event.model, 'model');
  if (!ROLES.includes(event.role)) throw new ToolError('memory_integrity', 'Provider attempt ledger contains an invalid role');
  if (event.schema === 2 && (!TASK_ATTEMPT_UUID.test(event.task_attempt_id || '') ||
      !Number.isSafeInteger(event.task_generation) || event.task_generation < 1 || !SHA256.test(event.plan_hash || '') ||
      typeof event.dag_task_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(event.dag_task_id))) {
    throw new ToolError('memory_integrity', 'Provider attempt ledger contains invalid DAG task correlation');
  }
}

function sameMetadata(event, metadata, projectId, missionId) {
  return event.project_id === projectId && event.mission_id === missionId &&
    ['attempt_id', 'job_id', 'task_id', 'provider_call_id', 'provider', 'model', 'role', 'task_attempt_id', 'task_generation', 'plan_hash', 'dag_task_id']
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
  const correlated = Object.hasOwn(metadata, 'task_attempt_id');
  const event = {schema: correlated ? 2 : 1, attempt_id: metadata.attempt_id, project_id: projectId, mission_id: missionId,
    job_id: metadata.job_id, task_id: metadata.task_id, provider_call_id: metadata.provider_call_id,
    ...(correlated ? {task_attempt_id: metadata.task_attempt_id, task_generation: metadata.task_generation,
      plan_hash: metadata.plan_hash, dag_task_id: metadata.dag_task_id} : {}),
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
    if (prior && !sameMetadata(prior, metadata, projectId, missionId)) {
      throw new ToolError('provider_attempt_conflict', 'Provider attempt transition conflicts with its original metadata');
    }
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
