import {ToolError} from './errors.js';

export const SYSTEM_PROVIDER_ATTEMPT_LIMIT = 100_000;
export const SYSTEM_PROVIDER_ATTEMPT_STATES = Object.freeze(['prepared', 'submitted', 'succeeded', 'failed_before_effect', 'unknown']);
const STATE_SET = new Set(SYSTEM_PROVIDER_ATTEMPT_STATES);
const TRANSITIONS = Object.freeze({
  prepared: new Set(['submitted', 'failed_before_effect']),
  submitted: new Set(['succeeded', 'failed_before_effect', 'unknown']),
  succeeded: new Set(), failed_before_effect: new Set(), unknown: new Set()
});
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const KEYS = Object.freeze(['schema', 'attempt_id', 'provider_call_id', 'reservation_id', 'provider', 'model', 'operation', 'state', 'at']);

function invalid(message, code = 'invalid_system_provider_attempt') {
  throw new ToolError(code, message);
}

export function validateSystemProviderAttemptEvent(event, {integrity = false} = {}) {
  const fail = message => invalid(message, integrity ? 'memory_integrity' : 'invalid_system_provider_attempt');
  if (!event || typeof event !== 'object' || Array.isArray(event) || Object.getPrototypeOf(event) !== Object.prototype ||
      Object.keys(event).length !== KEYS.length || KEYS.some(key => !Object.hasOwn(event, key)) || event.schema !== 1 ||
      !STATE_SET.has(event.state) || !['health_check', 'verify_model'].includes(event.operation) ||
      !Number.isFinite(Date.parse(event.at)) || new Date(event.at).toISOString() !== event.at) {
    fail('System provider attempt event has an invalid shape');
  }
  for (const key of ['attempt_id', 'provider_call_id', 'reservation_id']) {
    if (typeof event[key] !== 'string' || !ID.test(event[key])) fail(`System provider attempt ${key} is invalid`);
  }
  for (const key of ['provider', 'model']) {
    if (typeof event[key] !== 'string' || !event[key].trim() || event[key].length > 256 || /[\u0000-\u001f\u007f]/.test(event[key])) {
      fail(`System provider attempt ${key} is invalid`);
    }
  }
  return event;
}

export function assertSystemProviderAttemptTransition(previous, next, {integrity = false} = {}) {
  validateSystemProviderAttemptEvent(next, {integrity});
  if (!previous) {
    if (next.state !== 'prepared') invalid('System provider attempt must start in prepared state', integrity ? 'memory_integrity' : 'invalid_system_provider_attempt_transition');
    return;
  }
  validateSystemProviderAttemptEvent(previous, {integrity});
  const immutable = ['attempt_id', 'provider_call_id', 'reservation_id', 'provider', 'model', 'operation'];
  if (immutable.some(key => previous[key] !== next[key])) invalid('System provider attempt metadata changed between events', integrity ? 'memory_integrity' : 'system_provider_attempt_conflict');
  if (!TRANSITIONS[previous.state].has(next.state)) invalid('System provider attempt transition is not allowed', integrity ? 'memory_integrity' : 'invalid_system_provider_attempt_transition');
}

export function validateSystemProviderAttemptHistory(events, {integrity = false} = {}) {
  if (!Array.isArray(events) || events.length > SYSTEM_PROVIDER_ATTEMPT_LIMIT) invalid('System provider attempt ledger has an invalid size', 'memory_integrity');
  const latest = new Map();
  for (const event of events) {
    validateSystemProviderAttemptEvent(event, {integrity: true});
    const previous = latest.get(event.attempt_id) || null;
    assertSystemProviderAttemptTransition(previous, event, {integrity: true});
    if (previous && Date.parse(event.at) < Date.parse(previous.at)) invalid('System provider attempt timestamps are out of order', 'memory_integrity');
    latest.set(event.attempt_id, event);
  }
  return latest;
}

export function makeSystemProviderAttemptEvent(metadata, state, at = new Date().toISOString()) {
  const metadataKeys = ['attempt_id', 'provider_call_id', 'reservation_id', 'provider', 'model', 'operation'];
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || Object.getPrototypeOf(metadata) !== Object.prototype ||
      Object.keys(metadata).length !== metadataKeys.length || metadataKeys.some(key => !Object.hasOwn(metadata, key))) {
    invalid('System provider attempt metadata has missing or unsupported fields');
  }
  const event = {schema: 1, attempt_id: metadata.attempt_id, provider_call_id: metadata.provider_call_id,
    reservation_id: metadata.reservation_id, provider: metadata.provider, model: metadata.model,
    operation: metadata.operation, state, at};
  return validateSystemProviderAttemptEvent(event);
}
