import {createHash} from 'node:crypto';
import {ToolError} from './errors.js';
import {validateSystemProviderAttemptHistory, SYSTEM_PROVIDER_ATTEMPT_LIMIT} from './system-provider-attempts.js';

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const HEX = /^[a-f0-9]{64}$/;
const KEYS = ['schema', 'action_id', 'attempt_id', 'provider_call_id', 'reservation_id', 'expected_event_digest',
  'decision', 'actor', 'evidence_kind', 'evidence_digest', 'at'];

function fail(message, integrity = false) {
  throw new ToolError(integrity ? 'memory_integrity' : 'invalid_system_provider_reconciliation', message);
}

export function systemProviderAttemptDigest(event) {
  return createHash('sha256').update(JSON.stringify(event), 'utf8').digest('hex');
}

export function validateSystemProviderReconciliation(record, {integrity = false} = {}) {
  if (!record || typeof record !== 'object' || Array.isArray(record) || Object.getPrototypeOf(record) !== Object.prototype ||
      Object.keys(record).length !== KEYS.length || KEYS.some(key => !Object.hasOwn(record, key)) || record.schema !== 1 ||
      record.decision !== 'unresolved' || !Number.isFinite(Date.parse(record.at)) || new Date(record.at).toISOString() !== record.at ||
      typeof record.actor !== 'string' || !/^token:[A-Za-z0-9._:-]{1,128}$/.test(record.actor) ||
      typeof record.evidence_kind !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(record.evidence_kind) ||
      !HEX.test(record.expected_event_digest || '') || !HEX.test(record.evidence_digest || '') ||
      ['action_id', 'attempt_id', 'provider_call_id', 'reservation_id'].some(key => typeof record[key] !== 'string' || !ID.test(record[key]))) {
    fail('System provider reconciliation record has an invalid shape', integrity);
  }
  return record;
}

export function validateSystemProviderReconciliationHistory(records, {integrity = false} = {}) {
  if (!Array.isArray(records) || records.length > SYSTEM_PROVIDER_ATTEMPT_LIMIT) fail('System provider reconciliation ledger has an invalid size', true);
  const actions = new Map();
  const attempts = new Set();
  for (const record of records) {
    validateSystemProviderReconciliation(record, {integrity: true});
    const prior = actions.get(record.action_id);
    if (prior && JSON.stringify(prior) !== JSON.stringify(record)) fail('System provider reconciliation action id was reused', true);
    if (!prior && attempts.has(record.attempt_id)) fail('System provider attempt has multiple reconciliation records', true);
    actions.set(record.action_id, record);
    attempts.add(record.attempt_id);
  }
  return actions;
}

export function makeUnresolvedSystemProviderReconciliation(input, actor, at = new Date().toISOString()) {
  const record = {schema: 1, action_id: input.action_id, attempt_id: input.attempt_id,
    provider_call_id: input.provider_call_id, reservation_id: input.reservation_id,
    expected_event_digest: input.expected_event_digest, decision: 'unresolved', actor,
    evidence_kind: input.evidence_kind, evidence_digest: input.evidence_digest, at};
  return validateSystemProviderReconciliation(record);
}

export function assertUnresolvedSystemProviderReconciliation(record, events, reservations, existing) {
  validateSystemProviderReconciliationHistory(existing, {integrity: true});
  const duplicate = existing.find(item => item.action_id === record.action_id);
  if (duplicate) {
    const {at: _at, ...left} = duplicate;
    const {at: _newAt, ...right} = record;
    if (JSON.stringify(left) !== JSON.stringify(right)) fail('System provider reconciliation action id conflicts with a prior payload');
    return {duplicate};
  }
  if (existing.some(item => item.attempt_id === record.attempt_id)) fail('System provider attempt already has a reconciliation decision');
  const latest = validateSystemProviderAttemptHistory(events, {integrity: true}).get(record.attempt_id);
  if (!latest || latest.state !== 'unknown' || latest.provider_call_id !== record.provider_call_id || latest.reservation_id !== record.reservation_id ||
      systemProviderAttemptDigest(latest) !== record.expected_event_digest) fail('System provider attempt changed; refresh the inventory and retry with its current digest');
  const reservation = reservations.find(item => item.id === record.reservation_id);
  if (!reservation || reservation.scope !== 'system' || reservation.status !== 'submitted' || reservation.attempt_id !== record.attempt_id ||
      reservation.provider_call_id !== record.provider_call_id || reservation.provider !== latest.provider || reservation.model !== latest.model) {
    fail('System provider reservation is missing or no longer matches the uncertain attempt');
  }
  return {duplicate: null};
}
