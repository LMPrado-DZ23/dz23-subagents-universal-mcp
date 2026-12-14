import test from 'node:test';
import assert from 'node:assert/strict';
import {entry, stack} from './helpers-410.js';
import {delegateStructured} from '../src/tool-extensions.js';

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
  assert.match(requests[1].prompt, /^Keep the original objective\nJSON only$/);
  assert.doesNotMatch(requests[1].prompt, /undefined/);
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
  const s = await stack(t, {registry, cfg: {rotation: ['p1:m', 'p2:m', 'p3:m'], escalationTarget: 'p3:m', escalationTaskTypes: []},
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
  const s = await stack(t, {registry, cfg: {rotation: ['p1:m', 'p2:m', 'p3:m'], escalationTarget: 'p3:m', escalationTaskTypes: ['security']},
    caller: async () => ({content: 'not json'})});

  const result = await s.tool('delegate', {project_id: 'p', mission_id: 'structured-primary-used', prompt: 'return JSON', task_type: 'security', output_schema: schema});

  assert.equal(result.error.code, 'response_invalid');
  assert.deepEqual(s.calls.map(call => call.target), ['p3:m', 'p3:m']);
  const events = await s.memory.recentEvents('p', 'structured-primary-used', 20);
  assert.equal(events.filter(event => event.type === 'delegation_escalation_started').length, 1);
});

test('provider failover and structured retries share a hard three-dispatch ceiling', async t => {
  const outputs = ['failure', 'not json', 'failure'];
  const s = await stack(t, {registry, cfg: {rotation: ['p1:m', 'p2:m', 'p3:m'], escalationTarget: 'p3:m', escalationTaskTypes: [], delegateDeadlineMs: 60_000},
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

  assert.equal(result.error.code, 'provider_dispatch_limit_exceeded');
  assert.equal(s.calls.length, 3);
  assert.deepEqual(s.calls.map(call => call.target), ['p1:m', 'p3:m', 'p2:m']);
});
