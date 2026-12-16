import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_RUNTIME_CONTRACT_VERSION,
  AGENT_RUNTIME_REQUEST_KIND,
  AGENT_RUNTIME_RESULT_KIND,
  validateAgentRuntimeRequest,
  validateAgentRuntimeResult
} from '../src/agent-runtime-contract.js';

const NOW = Date.parse('2026-12-15T12:00:00.000Z');

function request(overrides = {}) {
  return {
    contract_version: AGENT_RUNTIME_CONTRACT_VERSION,
    kind: AGENT_RUNTIME_REQUEST_KIND,
    correlation_id: 'corr-1',
    project_id: 'project-1',
    mission_id: 'mission-1',
    task_id: 'task-1',
    job_id: 'job-1',
    attempt_id: 'attempt-1',
    principal: {principal_id: 'user-1', principal_type: 'user'},
    workspace_ref: {workspace_id: 'workspace-1', workspace_type: 'worktree', revision: 'branch-a'},
    base_sha: 'a'.repeat(40),
    policy_ref: 'policy-readonly-v1',
    deadline: '2026-12-15T12:05:00.000Z',
    idempotency_key: 'idem-1',
    capabilities: [{name: 'workspace', mode: 'read'}, {name: 'tests', mode: 'execute'}],
    budget: {max_duration_ms: 30_000, max_tokens: 10_000, max_cost: {state: 'known', amount: 0, currency: 'USD'}},
    provenance: {runtime_id: 'gemini-cli', runtime_version: '1.2.3', source: 'local-discovery', model_id: 'gemini-test'},
    task: 'Review the changed module',
    ...overrides
  };
}

function result(overrides = {}) {
  return {
    contract_version: AGENT_RUNTIME_CONTRACT_VERSION,
    kind: AGENT_RUNTIME_RESULT_KIND,
    correlation_id: 'corr-1',
    project_id: 'project-1',
    mission_id: 'mission-1',
    task_id: 'task-1',
    job_id: 'job-1',
    attempt_id: 'attempt-1',
    principal: {principal_id: 'user-1', principal_type: 'user'},
    workspace_ref: {workspace_id: 'workspace-1', workspace_type: 'worktree'},
    base_sha: 'b'.repeat(64),
    policy_ref: 'policy-readonly-v1',
    state: 'succeeded',
    exit_code: 0,
    events: [{event_id: 'event-1', type: 'completed', timestamp: '2026-12-15T11:59:00.000Z', summary: 'Task completed'}],
    usage: {state: 'known', input_tokens: 20, output_tokens: 15, total_tokens: 35},
    cost: {state: 'unknown'},
    artifacts: [{artifact_id: 'artifact-1', sha256: 'c'.repeat(64), media_type: 'text/plain', name: 'report.txt', size_bytes: 10}],
    diff: null,
    tests: {state: 'not_run', summary: 'No tests requested'},
    limitations: ['This result envelope does not prove runtime isolation.'],
    provenance: {runtime_id: 'gemini-cli', runtime_version: '1.2.3', source: 'local-discovery'},
    ...overrides
  };
}

function rejectsWithoutValue(fn, value) {
  assert.throws(fn, error => {
    assert.equal(error.name, 'ValidationError');
    assert.ok(!error.message.includes(value), 'validation message must not echo submitted sensitive data');
    return true;
  });
}

test('valid task request validates without mutating caller data', () => {
  const input = request();
  const validated = validateAgentRuntimeRequest(input, {now: NOW});
  assert.deepEqual(validated, input);
  assert.notEqual(validated, input);
  assert.ok(Object.isFrozen(validated));
  assert.ok(Object.isFrozen(validated.capabilities));
  assert.throws(() => { validated.task = 'mutated'; }, TypeError);
});

test('valid result envelope accepts unknown cost without fabricated values', () => {
  assert.deepEqual(validateAgentRuntimeResult(result(), {now: NOW}), result());
});

test('request rejects missing correlation IDs, malformed identifiers, unknown fields, and invalid capabilities', () => {
  const missing = request();
  delete missing.job_id;
  assert.throws(() => validateAgentRuntimeRequest(missing, {now: NOW}), /job_id is required/);
  assert.throws(() => validateAgentRuntimeRequest(request({task_id: '../escape'}), {now: NOW}), /task_id has an invalid identifier format/);
  assert.throws(() => validateAgentRuntimeRequest(request({undocumented: true}), {now: NOW}), /undocumented is not allowed/);
  assert.throws(() => validateAgentRuntimeRequest(request({capabilities: [{name: 'workspace', mode: 'admin'}]}), {now: NOW}), /unsupported capability mode/);
  assert.throws(() => validateAgentRuntimeRequest(request({capabilities: [{name: 'workspace', mode: 'allow'}]}), {now: NOW}), /unsupported capability mode/);
});

test('strict JSON capture rejects accessors without invoking getters', () => {
  let getterCalls = 0;
  const input = request();
  Object.defineProperty(input, 'task', {enumerable: true, get() { getterCalls++; return 'safe'; }});
  assert.throws(() => validateAgentRuntimeRequest(input, {now: NOW}), /enumerable data property/);
  assert.equal(getterCalls, 0);

  const nested = request();
  Object.defineProperty(nested.principal, 'principal_id', {enumerable: true, get() { getterCalls++; return 'user-1'; }});
  assert.throws(() => validateAgentRuntimeRequest(nested, {now: NOW}), /enumerable data property/);
  assert.equal(getterCalls, 0);
});

test('strict JSON capture rejects symbols, non-enumerables, custom prototypes, and cycles', () => {
  const withSymbol = request();
  withSymbol[Symbol('hidden')] = 'value';
  assert.throws(() => validateAgentRuntimeRequest(withSymbol, {now: NOW}), /symbol properties/);

  const nonEnumerable = request();
  Object.defineProperty(nonEnumerable, 'hidden', {value: 'value', enumerable: false});
  assert.throws(() => validateAgentRuntimeRequest(nonEnumerable, {now: NOW}), /enumerable data property/);

  const custom = Object.assign(Object.create({inherited: true}), request());
  assert.throws(() => validateAgentRuntimeRequest(custom, {now: NOW}), /standard JSON object prototype/);

  const cyclic = request();
  cyclic.self = cyclic;
  assert.throws(() => validateAgentRuntimeRequest(cyclic, {now: NOW}), /cycles/);
});

test('request rejects expired and malformed deadlines', () => {
  assert.throws(() => validateAgentRuntimeRequest(request({deadline: '2026-12-15T11:59:59.000Z'}), {now: NOW}), /deadline has expired/);
  assert.throws(() => validateAgentRuntimeRequest(request({deadline: 'tomorrow'}), {now: NOW}), /ISO-8601 UTC timestamp/);
  assert.throws(() => validateAgentRuntimeRequest(request({deadline: '2026-02-31T12:00:00Z'}), {now: NOW}), /ISO-8601 UTC timestamp/);
});

test('request validates now and requires duration budget to fit the remaining deadline', () => {
  for (const invalidNow of [NaN, Infinity, '2026-12-15T12:00:00Z', new Date('invalid')]) {
    assert.throws(() => validateAgentRuntimeRequest(request(), {now: invalidNow}), /now must be a valid Date or finite number/);
  }
  assert.throws(() => validateAgentRuntimeRequest(request(), {now: NaN}), /now must be a valid Date or finite number/);
  assert.throws(() => validateAgentRuntimeRequest(request({budget: {...request().budget, max_duration_ms: 301_000}}), {now: NOW}), /must not exceed the remaining deadline/);
  assert.doesNotThrow(() => validateAgentRuntimeRequest(request({budget: {...request().budget, max_duration_ms: 300_000}}), {now: NOW}));
  assert.doesNotThrow(() => validateAgentRuntimeRequest(request(), {now: new Date(NOW)}));
});

test('request rejects secret-bearing fields and secret-like values without echoing them', () => {
  const secret = ['ghp', '012345678901234567890123456789012345'].join('_');
  rejectsWithoutValue(() => validateAgentRuntimeRequest(request({api_key: secret}), {now: NOW}), secret);
  rejectsWithoutValue(() => validateAgentRuntimeRequest(request({task: `use ${secret}`}), {now: NOW}), secret);
  rejectsWithoutValue(() => validateAgentRuntimeRequest(request({apiKey: 'opaque-value'}), {now: NOW}), 'opaque-value');
  rejectsWithoutValue(() => validateAgentRuntimeRequest(request({bearerToken: 'opaque-value'}), {now: NOW}), 'opaque-value');
  rejectsWithoutValue(() => validateAgentRuntimeRequest(request({task: 'Authorization: Bearer opaque-token-value'}), {now: NOW}), 'opaque-token-value');
});

test('result rejects malformed artifact hashes and unknown fields', () => {
  assert.throws(() => validateAgentRuntimeResult(result({artifacts: [{artifact_id: 'a', sha256: 'not-a-hash', media_type: 'text/plain'}]}), {now: NOW}), /64-character SHA-256/);
  assert.throws(() => validateAgentRuntimeResult(result({extra: 'field'}), {now: NOW}), /extra is not allowed/);
});

test('succeeded runtime state requires zero exit code while reporting failed tests remains valid', () => {
  assert.throws(() => validateAgentRuntimeResult(result({exit_code: 1}), {now: NOW}), /exit_code must be zero when the runtime task state is succeeded/);
  const completedWithFailedTests = result({tests: {state: 'failed', passed: 1, failed: 1}, exit_code: 0});
  assert.deepEqual(validateAgentRuntimeResult(completedWithFailedTests, {now: NOW}), completedWithFailedTests);
});

test('unknown usage and cost cannot claim known values; known cost requires amount and currency', () => {
  assert.throws(() => validateAgentRuntimeResult(result({cost: {state: 'unknown', amount: 0}}), {now: NOW}), /unknown values must not include known-value fields/);
  assert.throws(() => validateAgentRuntimeResult(result({cost: {state: 'known', amount: 1}}), {now: NOW}), /currency is required/);
  assert.throws(() => validateAgentRuntimeResult(result({usage: {state: 'unknown', input_tokens: 1}}), {now: NOW}), /unknown values must not include known-value fields/);
});

test('result rejects secrets in event summaries without echoing values', () => {
  const secret = ['sk', 'abcdefghijklmnopQRSTUV123456'].join('-');
  rejectsWithoutValue(() => validateAgentRuntimeResult(result({events: [{event_id: 'event-1', type: 'completed', timestamp: '2026-12-15T11:59:00.000Z', summary: secret}]}), {now: NOW}), secret);
});
