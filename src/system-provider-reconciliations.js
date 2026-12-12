import {createHash} from 'node:crypto';
import {ToolError} from './errors.js';
import {validateSystemProviderAttemptHistory, SYSTEM_PROVIDER_ATTEMPT_LIMIT} from './system-provider-attempts.js';

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const HEX = /^[a-f0-9]{64}$/;
const OPEN_KEYS = ['schema', 'action_id', 'attempt_id', 'provider_call_id', 'reservation_id', 'expected_event_digest',
  'decision', 'actor', 'evidence_kind', 'evidence_digest', 'at'];
const TERMINAL_KEYS = ['schema', 'action_id', 'attempt_id', 'provider_call_id', 'reservation_id', 'expected_event_digest',
  'resolves_action_id', 'expected_open_digest', 'decision', 'actor', 'evidence_kind', 'evidence_digest', 'usage', 'usage_digest', 'at'];
const USAGE_KEYS = ['input_tokens', 'output_tokens', 'total_tokens', 'reported_cost_usd', 'cost_source'];
const TERMINAL_DECISIONS = new Set(['confirmed_not_applied', 'confirmed_applied']);

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalValue(value[key])]));
}

function canonicalJson(value) {
  return JSON.stringify(canonicalValue(value));
}

function fail(message, integrity = false) {
  throw new ToolError(integrity ? 'memory_integrity' : 'invalid_system_provider_reconciliation', message);
}

function recordEqualsIgnoringTimestamp(left, right) {
  const {at: _leftAt, ...leftPayload} = left;
  const {at: _rightAt, ...rightPayload} = right;
  return canonicalJson(leftPayload) === canonicalJson(rightPayload);
}

export function systemProviderAttemptDigest(event) {
  return createHash('sha256').update(JSON.stringify(event), 'utf8').digest('hex');
}

export function systemProviderReconciliationDigest(record) {
  return createHash('sha256').update(canonicalJson(record), 'utf8').digest('hex');
}

export function systemProviderReconciliationUsageId(record) {
  return `system-reconcile-${createHash('sha256').update(record.action_id, 'utf8').digest('hex').slice(0, 48)}`;
}

export function systemProviderReconciliationUsageRecord(record, event) {
  validateSystemProviderReconciliation(record);
  if (record.schema !== 2 || record.decision !== 'confirmed_applied' || !event || event.state !== 'unknown' ||
      event.attempt_id !== record.attempt_id || event.provider_call_id !== record.provider_call_id || event.reservation_id !== record.reservation_id ||
      systemProviderAttemptDigest(event) !== record.expected_event_digest) {
    fail('Applied reconciliation usage requires its matching immutable unknown provider attempt');
  }
  return {usage_id: systemProviderReconciliationUsageId(record), schema: 1, at: record.at, provider: event.provider, model: event.model,
    role: event.operation, status: 'success', input_tokens: record.usage.input_tokens, output_tokens: record.usage.output_tokens,
    total_tokens: record.usage.total_tokens, token_source: 'provider_usage', estimated_cost_usd: record.usage.reported_cost_usd,
    cost_source: record.usage.cost_source};
}

export function systemProviderReconciliationUsageReceipt(record, event) {
  const usageRecord = systemProviderReconciliationUsageRecord(record, event);
  const {usage_id, ...payload} = usageRecord;
  return {usage_id, hash: createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex')};
}

function validateActor(actor) {
  return typeof actor === 'string' && /^token:[A-Za-z0-9._:-]{1,128}$/.test(actor);
}

function validateCommon(record) {
  if (typeof record.actor !== 'string' || !validateActor(record.actor) ||
      typeof record.evidence_kind !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(record.evidence_kind) ||
      !HEX.test(record.expected_event_digest || '') || !HEX.test(record.evidence_digest || '') ||
      ['action_id', 'attempt_id', 'provider_call_id', 'reservation_id'].some(key => typeof record[key] !== 'string' || !ID.test(record[key])) ||
      !Number.isFinite(Date.parse(record.at)) || new Date(record.at).toISOString() !== record.at) {
    fail('System provider reconciliation record has an invalid shape');
  }
}

function validateAppliedUsage(usage) {
  if (!usage || typeof usage !== 'object' || Array.isArray(usage) || Object.getPrototypeOf(usage) !== Object.prototype ||
      Object.keys(usage).length !== USAGE_KEYS.length || USAGE_KEYS.some(key => !Object.hasOwn(usage, key)) ||
      !Number.isSafeInteger(usage.input_tokens) || usage.input_tokens < 0 ||
      !Number.isSafeInteger(usage.output_tokens) || usage.output_tokens < 0 ||
      !Number.isSafeInteger(usage.total_tokens) || usage.total_tokens !== usage.input_tokens + usage.output_tokens ||
      (usage.reported_cost_usd !== null && (!Number.isFinite(usage.reported_cost_usd) || usage.reported_cost_usd < 0 ||
        usage.reported_cost_usd > 1_000_000 || Math.round(usage.reported_cost_usd * 1e8) / 1e8 !== usage.reported_cost_usd)) ||
      (usage.reported_cost_usd === null ? usage.cost_source !== 'unknown' : usage.cost_source !== 'provider_usage')) {
    fail('Applied provider usage must contain observed token counts and reported cost or explicit unknown cost');
  }
}

export function validateSystemProviderReconciliation(record, {integrity = false} = {}) {
  try {
    if (!record || typeof record !== 'object' || Array.isArray(record) || Object.getPrototypeOf(record) !== Object.prototype) {
      fail('System provider reconciliation record has an invalid shape', integrity);
    }
    const expectedKeys = record.schema === 1 ? OPEN_KEYS : record.schema === 2 ? TERMINAL_KEYS : [];
    if (Object.keys(record).length !== expectedKeys.length || expectedKeys.some(key => !Object.hasOwn(record, key))) {
      fail('System provider reconciliation record has an invalid shape', integrity);
    }
    validateCommon(record);
    if (record.schema === 1) {
      if (record.decision !== 'unresolved') fail('Schema 1 reconciliation records must remain unresolved', integrity);
      return record;
    }
    if (!TERMINAL_DECISIONS.has(record.decision) || typeof record.resolves_action_id !== 'string' || !ID.test(record.resolves_action_id) ||
        !HEX.test(record.expected_open_digest || '')) {
      fail('Terminal system provider reconciliation record has an invalid shape', integrity);
    }
    if (record.decision === 'confirmed_applied') {
      validateAppliedUsage(record.usage);
      const expectedUsageDigest = createHash('sha256').update(canonicalJson({evidence_digest: record.evidence_digest, usage: record.usage}), 'utf8').digest('hex');
      if (record.usage_digest !== expectedUsageDigest) fail('Applied usage digest does not match the reviewed evidence reference and usage payload', integrity);
    } else if (record.usage !== null || record.usage_digest !== null) fail('Not-applied reconciliation must not carry provider usage', integrity);
    return record;
  } catch (error) {
    if (!integrity || error.code === 'memory_integrity') throw error;
    fail('System provider reconciliation record has an invalid shape', true);
  }
}

export function validateSystemProviderReconciliationHistory(records, {integrity = false} = {}) {
  if (!Array.isArray(records) || records.length > SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) fail('System provider reconciliation ledger has an invalid size', true);
  const actions = new Map();
  const attempts = new Map();
  for (const record of records) {
    validateSystemProviderReconciliation(record, {integrity: true});
    if (actions.has(record.action_id)) fail('System provider reconciliation action id is duplicated', true);
    const history = attempts.get(record.attempt_id) || [];
    if (history.length === 0) {
      if (record.schema !== 1) fail('Terminal reconciliation has no unresolved opening record', true);
    } else {
      const opened = history[0];
      if (opened.schema !== 1 || history.length !== 1 || record.schema !== 2 || record.resolves_action_id !== opened.action_id ||
          record.expected_open_digest !== systemProviderReconciliationDigest(opened) || record.actor === opened.actor ||
          record.attempt_id !== opened.attempt_id || record.provider_call_id !== opened.provider_call_id ||
          record.reservation_id !== opened.reservation_id || record.expected_event_digest !== opened.expected_event_digest ||
          Date.parse(record.at) < Date.parse(opened.at)) {
        fail('System provider reconciliation history has an invalid or conflicting transition', true);
      }
    }
    history.push(record);
    attempts.set(record.attempt_id, history);
    actions.set(record.action_id, record);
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

export function makeTerminalSystemProviderReconciliation(input, actor, openRecord, at = new Date().toISOString()) {
  const record = {schema: 2, action_id: input.action_id, attempt_id: input.attempt_id,
    provider_call_id: input.provider_call_id, reservation_id: input.reservation_id,
    expected_event_digest: input.expected_event_digest, resolves_action_id: input.resolves_action_id,
    expected_open_digest: input.expected_open_digest, decision: input.decision, actor,
    evidence_kind: input.evidence_kind, evidence_digest: input.evidence_digest,
    usage: input.decision === 'confirmed_applied' ? input.usage : null,
    usage_digest: input.decision === 'confirmed_applied'
      ? createHash('sha256').update(canonicalJson({evidence_digest: input.evidence_digest, usage: input.usage}), 'utf8').digest('hex') : null, at};
  validateSystemProviderReconciliation(record);
  if (!openRecord || openRecord.schema !== 1) fail('Terminal reconciliation requires an existing unresolved review');
  if (input.resolves_action_id !== openRecord.action_id || input.attempt_id !== openRecord.attempt_id ||
      input.provider_call_id !== openRecord.provider_call_id || input.reservation_id !== openRecord.reservation_id ||
      input.expected_event_digest !== openRecord.expected_event_digest || input.expected_open_digest !== systemProviderReconciliationDigest(openRecord) || actor === openRecord.actor) {
    fail('Terminal reconciliation must refer to the supplied unresolved opening record');
  }
  return record;
}

export function assertUnresolvedSystemProviderReconciliation(record, events, reservations, existing) {
  validateSystemProviderReconciliationHistory(existing, {integrity: true});
  const duplicate = existing.find(item => item.action_id === record.action_id);
  if (duplicate) {
    if (!recordEqualsIgnoringTimestamp(duplicate, record)) fail('System provider reconciliation action id conflicts with a prior payload');
    return {duplicate};
  }
  if (existing.some(item => item.attempt_id === record.attempt_id)) fail('System provider attempt already has a reconciliation review');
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

export function assertTerminalSystemProviderReconciliation(record, events, reservations, existing) {
  validateSystemProviderReconciliationHistory(existing, {integrity: true});
  const duplicate = existing.find(item => item.action_id === record.action_id);
  if (duplicate) {
    if (!recordEqualsIgnoringTimestamp(duplicate, record)) fail('System provider reconciliation action id conflicts with a prior payload');
    const latest = validateSystemProviderAttemptHistory(events, {integrity: true}).get(record.attempt_id);
    return {duplicate, latest};
  }
  const opened = existing.find(item => item.action_id === record.resolves_action_id && item.attempt_id === record.attempt_id);
  if (!opened || opened.schema !== 1 || record.expected_open_digest !== systemProviderReconciliationDigest(opened) || opened.actor === record.actor) {
    fail('Terminal reconciliation must be approved by a different authenticated actor than the opener');
  }
  const priorTerminal = existing.find(item => item.attempt_id === record.attempt_id && item.schema === 2);
  if (priorTerminal) fail('System provider attempt already has a terminal reconciliation decision');
  const latest = validateSystemProviderAttemptHistory(events, {integrity: true}).get(record.attempt_id);
  if (!latest || latest.state !== 'unknown' || latest.provider_call_id !== record.provider_call_id || latest.reservation_id !== record.reservation_id ||
      systemProviderAttemptDigest(latest) !== record.expected_event_digest || opened.expected_event_digest !== record.expected_event_digest) {
    fail('System provider attempt changed; refresh the inventory and retry with its current digest');
  }
  const reservation = reservations.find(item => item.id === record.reservation_id);
  if (!reservation || reservation.scope !== 'system' || reservation.status !== 'submitted' || reservation.attempt_id !== record.attempt_id ||
      reservation.provider_call_id !== record.provider_call_id || reservation.provider !== latest.provider || reservation.model !== latest.model) {
    fail('System provider reservation is missing or no longer matches the uncertain attempt');
  }
  return {duplicate: null, opened, latest, reservation};
}

/** Validate committed terminal decisions after their reservation has been released. */
export function assertTerminalSystemProviderReconciliationIntegrity(record, events, reservations, allRecords, usageReceipts = new Map()) {
  validateSystemProviderReconciliationHistory(allRecords, {integrity: true});
  if (record.schema !== 2) fail('Terminal reconciliation integrity requires a terminal record', true);
  const opened = allRecords.find(item => item.action_id === record.resolves_action_id && item.attempt_id === record.attempt_id);
  const latest = validateSystemProviderAttemptHistory(events, {integrity: true}).get(record.attempt_id);
  if (!opened || opened.schema !== 1 || !latest || latest.state !== 'unknown' ||
      opened.expected_event_digest !== record.expected_event_digest || systemProviderAttemptDigest(latest) !== record.expected_event_digest ||
      latest.provider_call_id !== record.provider_call_id || latest.reservation_id !== record.reservation_id ||
      reservations.some(item => item.id === record.reservation_id)) {
    fail('Terminal reconciliation no longer matches its immutable uncertain attempt or released reservation', true);
  }
  const expectedReceipt = record.decision === 'confirmed_applied' ? systemProviderReconciliationUsageReceipt(record, latest) : null;
  if (expectedReceipt && usageReceipts.get(expectedReceipt.usage_id) !== expectedReceipt.hash) {
    fail('Confirmed-applied reconciliation is missing its matching system usage receipt', true);
  }
  if (!expectedReceipt && usageReceipts.has(systemProviderReconciliationUsageId(record))) {
    fail('Confirmed-not-applied reconciliation unexpectedly has a system usage receipt', true);
  }
  return true;
}
