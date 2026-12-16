/**
 * Versioned validation primitives for the V3.2 AgentRuntime task/result envelope.
 * This module is intentionally not connected to mission dispatch, process launch,
 * provider selection, or any CLI adapter. Validation does not authorize execution.
 */
import {ValidationError} from './schema.js';

export const AGENT_RUNTIME_CONTRACT_VERSION = 'dz23.agent-runtime.v1';
export const AGENT_RUNTIME_REQUEST_KIND = 'task_request';
export const AGENT_RUNTIME_RESULT_KIND = 'task_result';
export const AGENT_RUNTIME_TASK_STATES = Object.freeze([
  'queued', 'claimed', 'running', 'paused', 'cancel_requested', 'cancelled',
  'succeeded', 'failed', 'blocked', 'orphaned', 'unknown_effects'
]);
export const AGENT_RUNTIME_CAPABILITY_MODES = Object.freeze(['none', 'read', 'write', 'execute']);
export const AGENT_RUNTIME_VALUE_STATES = Object.freeze(['known', 'unknown']);

const CORRELATION_FIELDS = Object.freeze([
  'correlation_id', 'project_id', 'mission_id', 'task_id', 'job_id', 'attempt_id'
]);
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SHA1_OR_SHA256 = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
const SHA256 = /^[a-f0-9]{64}$/i;
const ISO_DEADLINE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const SECRET_FIELD = /(?:secret|password|passwd|credential|api[_-]?key|access[_-]?key|private[_-]?key|authorization|cookie|auth|token|session[_-]?key)/i;
const SECRET_VALUE = /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:bearer\s+\S+|sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b|\b(?:password|passwd|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret)\s*[:=]\s*\S+)/i;
const NON_SECRET_TOKEN_FIELDS = new Set(['max_tokens', 'input_tokens', 'output_tokens', 'total_tokens']);

// The payload contract is JSON data, not arbitrary JavaScript objects. Inspect descriptors
// before reading values so accessors are rejected without invoking user code.
function captureJson(value, field = 'value', ancestors = new Set(), depth = 0) {
  if (depth > 24) fail(field, 'exceeds maximum nesting depth');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(field, 'must contain finite JSON numbers');
    return value;
  }
  if (typeof value !== 'object') fail(field, 'must contain only JSON data values');
  if (ancestors.has(value)) fail(field, 'must not contain cycles');
  ancestors.add(value);
  let copy;
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) fail(field, 'must use standard JSON array prototypes');
    const keys = Reflect.ownKeys(value);
    if (keys.some(key => typeof key === 'symbol')) fail(field, 'must not contain symbol properties');
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, 'length');
    if (!lengthDescriptor || !('value' in lengthDescriptor) || !Number.isSafeInteger(lengthDescriptor.value) || lengthDescriptor.value > 256) fail(field, 'contains an invalid or oversized array');
    const expected = new Set(['length', ...Array.from({length: lengthDescriptor.value}, (_, i) => String(i))]);
    if (keys.length !== expected.size || keys.some(key => !expected.has(key))) fail(field, 'arrays must be dense and contain no extra properties');
    copy = [];
    for (let i = 0; i < lengthDescriptor.value; i++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
      if (!descriptor?.enumerable || !('value' in descriptor)) fail(`${field}[${i}]`, 'must be an enumerable data property');
      copy.push(captureJson(descriptor.value, `${field}[${i}]`, ancestors, depth + 1));
    }
  } else {
    if (Object.getPrototypeOf(value) !== Object.prototype) fail(field, 'must use the standard JSON object prototype');
    const keys = Reflect.ownKeys(value);
    if (keys.some(key => typeof key === 'symbol')) fail(field, 'must not contain symbol properties');
    copy = {};
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor.enumerable || !('value' in descriptor)) fail(`${field}.${safeKey(key)}`, 'must be an enumerable data property');
      Object.defineProperty(copy, key, {
        value: captureJson(descriptor.value, `${field}.${safeKey(key)}`, ancestors, depth + 1),
        enumerable: true,
        configurable: true,
        writable: true
      });
    }
  }
  ancestors.delete(value);
  return copy;
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function normalizeNow(now) {
  if (now instanceof Date) {
    const time = now.getTime();
    if (!Number.isFinite(time)) fail('now', 'must be a valid Date or finite number');
    return time;
  }
  if (typeof now !== 'number' || !Number.isFinite(now)) fail('now', 'must be a valid Date or finite number');
  return now;
}

function validIsoUtc(value) {
  if (!ISO_DEADLINE.test(value) || !Number.isFinite(Date.parse(value))) return false;
  return new Date(Date.parse(value)).toISOString().slice(0, 19) === value.slice(0, 19);
}

function fail(field, reason) {
  throw new ValidationError(field, reason);
}

function exactObject(value, field, required, optional = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) fail(field, 'must be an object');
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail(`${field}.${safeKey(key)}`, 'is not allowed');
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key) || value[key] === undefined) fail(`${field}.${key}`, 'is required');
  }
  return value;
}

function safeKey(key) {
  return String(key).slice(0, 64).replace(/[^A-Za-z0-9_.-]/g, '?');
}

function string(value, field, {max = 2048, min = 1} = {}) {
  if (typeof value !== 'string') fail(field, 'must be a string');
  if (value.length < min || !value.trim()) fail(field, 'must not be empty');
  if (value.length > max) fail(field, `must be at most ${max} characters`);
  if (SECRET_VALUE.test(value)) fail(field, 'must not contain secret-like material');
  return value;
}

function identifier(value, field) {
  string(value, field, {max: 128});
  if (!IDENTIFIER.test(value)) fail(field, 'has an invalid identifier format');
  return value;
}

function scanSecretFields(value, field = 'value', depth = 0) {
  if (depth > 12) fail(field, 'exceeds maximum nesting depth');
  if (Array.isArray(value)) {
    if (value.length > 256) fail(field, 'contains too many items');
    value.forEach((item, index) => scanSecretFields(item, `${field}[${index}]`, depth + 1));
    return;
  }
  if (value === null || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_FIELD.test(key) && !NON_SECRET_TOKEN_FIELDS.has(key.toLowerCase())) fail(`${field}.${safeKey(key)}`, 'secret-bearing fields are not allowed');
    scanSecretFields(child, `${field}.${safeKey(key)}`, depth + 1);
  }
}

function correlation(value, field) {
  exactObject(value, field, CORRELATION_FIELDS);
  for (const name of CORRELATION_FIELDS) identifier(value[name], `${field}.${name}`);
}

function principal(value) {
  exactObject(value, 'principal', ['principal_id', 'principal_type']);
  identifier(value.principal_id, 'principal.principal_id');
  if (!['user', 'service', 'harness'].includes(value.principal_type)) fail('principal.principal_type', 'has an unsupported value');
}

function workspaceRef(value) {
  exactObject(value, 'workspace_ref', ['workspace_id', 'workspace_type'], ['revision']);
  identifier(value.workspace_id, 'workspace_ref.workspace_id');
  if (!['checkout', 'worktree', 'snapshot', 'external'].includes(value.workspace_type)) fail('workspace_ref.workspace_type', 'has an unsupported value');
  if (value.revision !== undefined) string(value.revision, 'workspace_ref.revision', {max: 128});
}

function budget(value, field = 'budget') {
  exactObject(value, field, ['max_duration_ms', 'max_cost'], ['max_tokens']);
  if (!Number.isSafeInteger(value.max_duration_ms) || value.max_duration_ms < 1 || value.max_duration_ms > 86_400_000) fail(`${field}.max_duration_ms`, 'must be an integer from 1 to 86400000');
  if (value.max_tokens !== undefined && (!Number.isSafeInteger(value.max_tokens) || value.max_tokens < 1 || value.max_tokens > 100_000_000)) fail(`${field}.max_tokens`, 'must be an integer from 1 to 100000000');
  exactObject(value.max_cost, `${field}.max_cost`, ['state'], ['amount', 'currency']);
  if (!AGENT_RUNTIME_VALUE_STATES.includes(value.max_cost.state)) fail(`${field}.max_cost.state`, 'must be known or unknown');
  if (value.max_cost.state === 'known') {
    if (!Object.hasOwn(value.max_cost, 'amount')) fail(`${field}.max_cost.amount`, 'is required');
    if (!Object.hasOwn(value.max_cost, 'currency')) fail(`${field}.max_cost.currency`, 'is required');
    if (!Number.isFinite(value.max_cost.amount) || value.max_cost.amount < 0) fail(`${field}.max_cost.amount`, 'must be a non-negative finite number');
    if (!/^[A-Z]{3}$/.test(string(value.max_cost.currency, `${field}.max_cost.currency`, {max: 3}))) fail(`${field}.max_cost.currency`, 'must be a three-letter uppercase currency code');
  } else if (Object.hasOwn(value.max_cost, 'amount') || Object.hasOwn(value.max_cost, 'currency')) {
    fail(`${field}.max_cost`, 'unknown cost must not include amount or currency');
  }
}

function provenance(value) {
  exactObject(value, 'provenance', ['runtime_id', 'runtime_version', 'source'], ['model_id', 'adapter_id']);
  for (const key of ['runtime_id', 'source']) identifier(value[key], `provenance.${key}`);
  string(value.runtime_version, 'provenance.runtime_version', {max: 128});
  for (const key of ['model_id', 'adapter_id']) if (value[key] !== undefined) identifier(value[key], `provenance.${key}`);
}

function validateCommon(value, {now}) {
  exactObject(value, 'request', [...CORRELATION_FIELDS, 'contract_version', 'kind', 'principal', 'workspace_ref', 'base_sha', 'policy_ref', 'deadline', 'idempotency_key', 'capabilities', 'budget', 'provenance', 'task']);
  if (value.contract_version !== AGENT_RUNTIME_CONTRACT_VERSION) fail('contract_version', 'is unsupported');
  for (const key of CORRELATION_FIELDS) identifier(value[key], key);
  principal(value.principal);
  workspaceRef(value.workspace_ref);
  string(value.base_sha, 'base_sha', {max: 64});
  if (!SHA1_OR_SHA256.test(value.base_sha)) fail('base_sha', 'must be a 40-character SHA-1 or 64-character SHA-256 hex digest');
  identifier(value.policy_ref, 'policy_ref');
  const deadline = string(value.deadline, 'deadline', {max: 24});
  if (!validIsoUtc(deadline)) fail('deadline', 'must be an ISO-8601 UTC timestamp');
  if (Date.parse(deadline) <= now) fail('deadline', 'has expired');
  if (value.budget?.max_duration_ms > Date.parse(deadline) - now) fail('budget.max_duration_ms', 'must not exceed the remaining deadline; the effective limit is the minimum of both');
  identifier(value.idempotency_key, 'idempotency_key');
  if (!Array.isArray(value.capabilities) || value.capabilities.length < 1 || value.capabilities.length > 16) fail('capabilities', 'must contain 1 to 16 entries');
  const seen = new Set();
  value.capabilities.forEach((capability, index) => {
    const field = `capabilities[${index}]`;
    exactObject(capability, field, ['name', 'mode']);
    identifier(capability.name, `${field}.name`);
    if (!AGENT_RUNTIME_CAPABILITY_MODES.includes(capability.mode)) fail(`${field}.mode`, 'has an unsupported capability mode');
    if (seen.has(capability.name)) fail(`${field}.name`, 'must be unique');
    seen.add(capability.name);
  });
  budget(value.budget);
  provenance(value.provenance);
}

/**
 * Validate and return an immutable JSON snapshot of a task request. Capabilities are
 * requests only; policy_ref is a reference, not authorization. A separate trusted policy
 * enforcement layer must authorize them. Secret scanning
 * is heuristic and cannot detect every credential format or opaque secret value.
 * `now` is injectable for deterministic validation.
 */
export function validateAgentRuntimeRequest(value, {now = Date.now()} = {}) {
  const captured = captureJson(value, 'request');
  const timestamp = normalizeNow(now);
  scanSecretFields(captured, 'request');
  validateCommon(captured, {now: timestamp});
  if (captured.kind !== AGENT_RUNTIME_REQUEST_KIND) fail('kind', 'must identify a task request');
  string(captured.task, 'task', {max: 32_000});
  return deepFreeze(captured);
}

function validateKnownUnknown(value, field, knownFields, validator) {
  exactObject(value, field, ['state'], knownFields);
  if (!AGENT_RUNTIME_VALUE_STATES.includes(value.state)) fail(`${field}.state`, 'must be known or unknown');
  const present = knownFields.filter(key => Object.hasOwn(value, key));
  if (value.state === 'unknown') {
    if (present.length) fail(field, 'unknown values must not include known-value fields');
  } else {
    if (!present.length) fail(field, 'known values must include at least one value');
    validator(value, field);
  }
}

function validateUsage(value, field) {
  const fields = ['input_tokens', 'output_tokens', 'total_tokens'];
  validateKnownUnknown(value, field, fields, (usage, at) => {
    for (const key of fields) if (usage[key] !== undefined && (!Number.isSafeInteger(usage[key]) || usage[key] < 0)) fail(`${at}.${key}`, 'must be a non-negative safe integer');
  });
}

function validateCost(value, field) {
  if (value && typeof value === 'object' && !Array.isArray(value) && value.state === 'known') {
    if (!Object.hasOwn(value, 'amount')) fail(`${field}.amount`, 'is required');
    if (!Object.hasOwn(value, 'currency')) fail(`${field}.currency`, 'is required');
  }
  validateKnownUnknown(value, field, ['amount', 'currency'], (cost, at) => {
    if (!Number.isFinite(cost.amount) || cost.amount < 0) fail(`${at}.amount`, 'must be a non-negative finite number');
    if (!/^[A-Z]{3}$/.test(string(cost.currency, `${at}.currency`, {max: 3}))) fail(`${at}.currency`, 'must be a three-letter uppercase currency code');
  });
}

function validateArtifact(value, field) {
  exactObject(value, field, ['artifact_id', 'sha256', 'media_type'], ['name', 'size_bytes']);
  identifier(value.artifact_id, `${field}.artifact_id`);
  // This checks syntax only. ArtifactStore must hash the stored bytes and bind that
  // digest atomically to the artifact ID; this envelope does not verify content.
  if (typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) fail(`${field}.sha256`, 'must be a 64-character SHA-256 hex digest');
  string(value.media_type, `${field}.media_type`, {max: 128});
  if (value.name !== undefined) string(value.name, `${field}.name`, {max: 255});
  if (value.size_bytes !== undefined && (!Number.isSafeInteger(value.size_bytes) || value.size_bytes < 0)) fail(`${field}.size_bytes`, 'must be a non-negative safe integer');
}

/** Validate a task result envelope; validation does not attest that reported work occurred. */
export function validateAgentRuntimeResult(value, {now = Date.now()} = {}) {
  const captured = captureJson(value, 'result');
  const nowMillis = normalizeNow(now);
  scanSecretFields(captured, 'result');
  value = captured;
  exactObject(value, 'result', [...CORRELATION_FIELDS, 'contract_version', 'kind', 'principal', 'workspace_ref', 'base_sha', 'policy_ref', 'state', 'events', 'usage', 'cost', 'artifacts', 'diff', 'tests', 'limitations', 'provenance'], ['exit_code']);
  if (value.contract_version !== AGENT_RUNTIME_CONTRACT_VERSION) fail('contract_version', 'is unsupported');
  if (value.kind !== AGENT_RUNTIME_RESULT_KIND) fail('kind', 'must identify a task result');
  for (const key of CORRELATION_FIELDS) identifier(value[key], key);
  principal(value.principal);
  workspaceRef(value.workspace_ref);
  if (typeof value.base_sha !== 'string' || !SHA1_OR_SHA256.test(value.base_sha)) fail('base_sha', 'must be a 40-character SHA-1 or 64-character SHA-256 hex digest');
  identifier(value.policy_ref, 'policy_ref');
  if (!AGENT_RUNTIME_TASK_STATES.includes(value.state)) fail('state', 'has an unsupported task state');
  if (value.exit_code !== undefined && (!Number.isSafeInteger(value.exit_code) || value.exit_code < -255 || value.exit_code > 255)) fail('exit_code', 'must be an integer from -255 to 255');
  if (value.state === 'succeeded' && value.exit_code !== undefined && value.exit_code !== 0) {
    fail('exit_code', 'must be zero when the runtime task state is succeeded');
  }
  if (!Array.isArray(value.events) || value.events.length > 256) fail('events', 'must be an array with at most 256 entries');
  value.events.forEach((event, index) => {
    const field = `events[${index}]`;
    exactObject(event, field, ['event_id', 'type', 'timestamp'], ['summary']);
    identifier(event.event_id, `${field}.event_id`);
    identifier(event.type, `${field}.type`);
    const eventTimestamp = string(event.timestamp, `${field}.timestamp`, {max: 24});
    if (!validIsoUtc(eventTimestamp) || Date.parse(eventTimestamp) > nowMillis) fail(`${field}.timestamp`, 'must be a valid UTC timestamp no later than now');
    if (event.summary !== undefined) string(event.summary, `${field}.summary`, {max: 4096});
  });
  validateUsage(value.usage, 'usage');
  validateCost(value.cost, 'cost');
  if (!Array.isArray(value.artifacts) || value.artifacts.length > 128) fail('artifacts', 'must be an array with at most 128 entries');
  value.artifacts.forEach((artifact, index) => validateArtifact(artifact, `artifacts[${index}]`));
  if (value.diff !== null) string(value.diff, 'diff', {max: 1_000_000, min: 0});
  exactObject(value.tests, 'tests', ['state'], ['passed', 'failed', 'skipped', 'summary']);
  if (!['passed', 'failed', 'not_run', 'unknown'].includes(value.tests.state)) fail('tests.state', 'has an unsupported test state');
  for (const key of ['passed', 'failed', 'skipped']) if (value.tests[key] !== undefined && (!Number.isSafeInteger(value.tests[key]) || value.tests[key] < 0)) fail(`tests.${key}`, 'must be a non-negative safe integer');
  if (value.tests.summary !== undefined) string(value.tests.summary, 'tests.summary', {max: 4096});
  if (!Array.isArray(value.limitations) || value.limitations.length > 128) fail('limitations', 'must be an array with at most 128 entries');
  value.limitations.forEach((item, index) => string(item, `limitations[${index}]`, {max: 4096}));
  provenance(value.provenance);
  return deepFreeze(value);
}

/** Frozen reference lists for consumers building UI/schema descriptions. */
export const AGENT_RUNTIME_CORRELATION_FIELDS = CORRELATION_FIELDS;
