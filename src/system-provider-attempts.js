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

/** Cross-check attempt history against active reservations and retained system usage receipts. */
export function assertSystemProviderAttemptRelations(events, reservations, systemProviderAttemptReceipts, terminalReconciliations = []) {
  const latest = validateSystemProviderAttemptHistory(events, {integrity: true});
  const active = new Map();
  for (const reservation of reservations) {
    if (!reservation || typeof reservation.id !== 'string' || active.has(reservation.id)) {
      invalid('Active system reservations contain duplicate or invalid ids', 'memory_integrity');
    }
    active.set(reservation.id, reservation);
  }
  const receipts = systemProviderAttemptReceipts instanceof Map
    ? systemProviderAttemptReceipts : new Map(Object.entries(systemProviderAttemptReceipts || {}));
  const submittedAttempts = new Set(events.filter(event => event.state === 'submitted').map(event => event.attempt_id));
  const terminallyReconciledUnknowns = new Set(terminalReconciliations.filter(record => record?.schema === 2 &&
    ['confirmed_not_applied', 'confirmed_applied'].includes(record.decision)).map(record => record.attempt_id));
  const latestByReservation = new Map();
  for (const event of latest.values()) {
    if (latestByReservation.has(event.reservation_id)) invalid('Multiple attempts reference one system reservation', 'memory_integrity');
    latestByReservation.set(event.reservation_id, event);
    const reservation = active.get(event.reservation_id);
    if (['prepared', 'submitted', 'unknown'].includes(event.state)) {
      if (event.state === 'unknown' && !reservation && terminallyReconciledUnknowns.has(event.attempt_id)) {
        if (receipts.has(event.reservation_id)) invalid('Terminally reconciled unknown attempt must not have a provider-attempt receipt', 'memory_integrity');
        continue;
      }
      const expectedStatus = event.state === 'prepared' ? 'reserved' : 'submitted';
      if (!reservation || reservation.status !== expectedStatus || reservation.scope !== 'system' ||
          reservation.attempt_id !== event.attempt_id || reservation.provider_call_id !== event.provider_call_id ||
          reservation.provider !== event.provider || reservation.model !== event.model) {
        invalid('Nonterminal system provider attempt disagrees with its active reservation', 'memory_integrity');
      }
      continue;
    }
    if (reservation) invalid('Terminal system provider attempt still has an active reservation', 'memory_integrity');
    const receipt = receipts.get(event.reservation_id);
    const hasReceipt = receipt !== undefined;
    const requiresReceipt = event.state === 'succeeded' || submittedAttempts.has(event.attempt_id);
    if (requiresReceipt && (!hasReceipt || receipt.attempt_id !== event.attempt_id || receipt.provider_call_id !== event.provider_call_id || receipt.state !== event.state) ||
        !requiresReceipt && hasReceipt) {
      invalid('Terminal system provider attempt disagrees with available usage settlement receipts', 'memory_integrity');
    }
  }
  for (const reservation of active.values()) {
    if (!latestByReservation.has(reservation.id)) invalid('Active system reservation has no provider attempt event', 'memory_integrity');
  }
  for (const [reservationId, receipt] of receipts) {
    const event = latestByReservation.get(reservationId);
    if (!event || !['succeeded', 'failed_before_effect'].includes(event.state) || event.attempt_id !== receipt.attempt_id ||
        event.provider_call_id !== receipt.provider_call_id || event.state !== receipt.state) {
      invalid('System provider usage receipt has no matching terminal attempt event', 'memory_integrity');
    }
  }
  return true;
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
