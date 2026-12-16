import test from 'node:test';
import assert from 'node:assert/strict';
import {entry, stack} from './helpers-410.js';
import {assertOutputSchemaDefinition, delegateStructured, parseStructured} from '../src/tool-extensions.js';

const schema = {type: 'object', required: ['ok'], properties: {ok: {type: 'boolean'}}};
const registry = {p1: entry('p1'), p2: entry('p2'), p3: entry('p3')};

test('structured repair preserves a goal-only internal assignment without creating an undefined prompt', async () => {
  const input = {goal: 'Keep the original objective'};
  const requests = [];
  await delegateStructured({input, outputSchema: schema, retryInstruction: '\nJSON only', escalationTarget: '',
    call: async request => {
      requests.push(request);
      return {provider: 'p1', model: 'm', content: requests.length === 1 ? 'invalid' : '{"ok":true}'};
    }});

  assert.equal(input.goal, 'Keep the original objective');
  assert.match(requests[0].goal, /^Keep the original objective\n\nReturn only JSON conforming to the output schema below/);
  assert.match(requests[1].goal, /OUTPUT SCHEMA[\s\S]*JSON only/);
  assert.doesNotMatch(requests[1].goal, /undefined/);
  assert.equal(input.prompt, undefined, 'the caller input is not mutated');
});

test('unsupported or malformed output schemas fail before a provider call', async () => {
  for (const invalid of [{type: 'bogus'}, {type: 'array'}, {type: 'object', properties: {x: {type: 'object', required: 'x'}}},
    {type: 'string', title: 'unsupported'}, {type: 'string', enum: [42]},
    {type: 'object', required: ['missing'], properties: {}}, {type: 'string', enum: [`AIza${'A'.repeat(35)}`]}]) {
    assert.throws(() => assertOutputSchemaDefinition(invalid), error => error.code === 'invalid_request');
    assert.throws(() => parseStructured('{"anything":true}', invalid), error => error.code === 'invalid_request');
    let calls = 0;
    await assert.rejects(delegateStructured({input: {prompt: 'q'}, outputSchema: invalid, call: async () => { calls++; return {content: '{}'}; }}),
      error => error.code === 'invalid_request');
    assert.equal(calls, 0);
  }
});

test('output schemas with personal data are blocked in auto privacy before dispatch', async () => {
  const outputSchema = {type: 'string', enum: ['private.person@example.com']};
  let calls = 0;
  await assert.rejects(delegateStructured({input: {prompt: 'q'}, outputSchema,
    call: async () => { calls++; return {provider: 'p1', model: 'm', content: 'private.person@example.com'}; }}),
  error => error.code === 'invalid_request');
  assert.equal(calls, 0);

  const result = await delegateStructured({input: {prompt: 'q'}, outputSchema, privacy: 'allow_cloud',
    call: async () => ({provider: 'p1', model: 'm', content: '"private.person@example.com"'})});
  assert.equal(result.structured_output, 'private.person@example.com');
});

test('structured output payloads over the persistence cap are rejected', () => {
  const schema = {type: 'string'};
  assert.throws(() => parseStructured(JSON.stringify('x'.repeat(16_385)), schema), error => error.code === 'response_invalid');
});

test('structured handling propagates an unknown provider effect without another dispatch', async () => {
  const unknown = Object.assign(new Error('effect uncertain'), {code: 'provider_effect_unknown'});
  let calls = 0;

  await assert.rejects(delegateStructured({input: {prompt: 'return JSON'}, outputSchema: schema, retryInstruction: '\nJSON only',
    escalationTarget: 'p3:m', call: async () => { calls++; throw unknown; }}), error => error === unknown);

  assert.equal(calls, 1);
});

test('two invalid structured responses trigger one configured escalation within the three-dispatch task cap', async t => {
  const outputs = ['not json', '{"ok":"yes"}', '{"ok":true}'];
  const signals = [];
  const s = await stack(t, {registry, cfg: {rotation: ['p1:m', 'p2:m', 'p3:m'], escalationTarget: 'p3:m', escalationTaskTypes: [], escalationCapabilities: {'p1:m': {general: 1}, 'p3:m': {general: 2}}},
    caller: async (_target, _messages, options) => { signals.push(options.signal); return {content: outputs.shift()}; }});

  const result = await s.tool('delegate', {project_id: 'p', mission_id: 'structured-escalation', prompt: 'return JSON', output_schema: schema});

  assert.deepEqual(result.structured_output, {ok: true});
  assert.deepEqual(s.calls.map(call => call.target), ['p1:m', 'p1:m', 'p3:m']);
  assert.equal(signals.length, 3);
  assert.ok(signals.every(signal => signal === signals[0]), 'all structured stages must share the single tool-call deadline signal');
  const events = await s.memory.recentEvents('p', 'structured-escalation', 30);
  const escalations = events.filter(event => event.type === 'delegation_escalation_started');
  assert.equal(escalations.length, 1);
  assert.equal(escalations[0].payload.trigger, 'structured_output_invalid_twice');
});

test('without a configured escalation target, two invalid structured responses stop without a third call', async t => {
  const s = await stack(t, {caller: async () => ({content: 'not json'})});

  const result = await s.tool('delegate', {project_id: 'p', mission_id: 'structured-no-escalation', prompt: 'return JSON', output_schema: schema});

  assert.equal(result.error.code, 'response_invalid');
  assert.equal(s.calls.length, 2);
});

test('a structured repair retry to the configured high-risk primary does not claim a second escalation', async t => {
  const s = await stack(t, {registry, cfg: {rotation: ['p1:m', 'p2:m', 'p3:m'], escalationTarget: 'p3:m', escalationTaskTypes: ['security'], escalationCapabilities: {'p1:m': {general: 1, security: 1}, 'p3:m': {general: 2, security: 2}}},
    caller: async () => ({content: 'not json'})});

  const result = await s.tool('delegate', {project_id: 'p', mission_id: 'structured-primary-used', prompt: 'return JSON', task_type: 'security', output_schema: schema});

  assert.equal(result.error.code, 'response_invalid');
  assert.deepEqual(s.calls.map(call => call.target), ['p3:m', 'p3:m']);
  const events = await s.memory.recentEvents('p', 'structured-primary-used', 20);
  assert.equal(events.filter(event => event.type === 'delegation_escalation_started').length, 1);
});

test('provider failover and structured retries share a hard three-dispatch ceiling', async t => {
  const outputs = ['failure', 'not json', 'failure'];
  const s = await stack(t, {registry, cfg: {rotation: ['p1:m', 'p2:m', 'p3:m'], escalationTarget: 'p3:m', escalationTaskTypes: [], escalationCapabilities: {'p1:m': {general: 1}, 'p3:m': {general: 2}}, delegateDeadlineMs: 60_000},
    caller: async target => {
      const output = outputs.shift();
      if (output === 'failure') {
        const error = new Error('temporary unavailable');
        error.kind = 'provider_unavailable';
        error.effectOutcome = 'failed_before_effect';
        throw error;
      }
      return {content: output};
    }});

  const result = await s.tool('delegate', {project_id: 'p', mission_id: 'structured-dispatch-cap', prompt: 'return JSON', output_schema: schema});

  assert.equal(result.error.code, 'all_providers_failed', 'three no-effect provider failures exhaust the configured candidates before any fourth dispatch is attempted');
  assert.equal(s.calls.length, 3);
  assert.deepEqual(s.calls.map(call => call.target), ['p1:m', 'p3:m', 'p2:m']);
});
