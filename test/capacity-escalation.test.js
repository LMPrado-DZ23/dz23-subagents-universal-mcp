import test from 'node:test';
import assert from 'node:assert/strict';
import {entry, stack} from './helpers-410.js';

const registry = {p1: entry('p1'), p2: entry('p2'), p3: entry('p3')};
const rotation = ['p1:m', 'p2:m', 'p3:m'];

test('declared higher task capability permits escalation and records its basis', async t => {
  const s = await stack(t, {registry, cfg: {rotation, escalationTarget: 'p3:m', escalationTaskTypes: ['security'],
    escalationCapabilities: {'p1:m': {security: 2}, 'p3:m': {security: 3}}}});
  const result = await s.router.delegate({project_id: 'p', mission_id: 'cap-higher', role: 'security', prompt: 'review'});
  assert.equal(result.provider, 'p3');
  const event = (await s.memory.recentEvents('p', 'cap-higher', 20)).find(item => item.type === 'delegation_escalation_started');
  assert.deepEqual([event.payload.baseline_target, event.payload.baseline_rank, event.payload.escalation_rank,
    event.payload.capability_source, event.payload.trigger], ['p1:m', 2, 3, 'operator_declared', 'operator_task_type_policy']);
});

for (const [label, targetRank, reason] of [
  ['equal', 2, 'capability_equal'], ['lower', 1, 'capability_lower'], ['missing target rank', undefined, 'escalation_capability_missing']
]) {
  test(`capacity escalation fails closed for ${label} capability`, async t => {
    const profiles = {'p1:m': {security: 2}, 'p3:m': {}};
    if (targetRank !== undefined) profiles['p3:m'].security = targetRank;
    const s = await stack(t, {registry, cfg: {rotation, escalationTarget: 'p3:m', escalationTaskTypes: ['security'], escalationCapabilities: profiles}});
    await assert.rejects(s.router.delegate({project_id: 'p', mission_id: `cap-${label.replaceAll(' ', '-')}`, role: 'security', prompt: 'review'}),
      error => error.code === 'escalation_capability_insufficient' && error.details.reason === reason);
    assert.deepEqual(s.calls, []);
    const events = await s.memory.recentEvents('p', `cap-${label.replaceAll(' ', '-')}`, 20);
    assert.equal(events.filter(item => item.type === 'delegation_escalation_rejected').length, 1);
    assert.equal(events.find(item => item.type === 'delegation_escalation_rejected').payload.reason, reason);
  });
}

test('provider-failure fallback uses its own trigger and records the declared comparison', async t => {
  const s = await stack(t, {registry, cfg: {rotation, escalationTarget: 'p3:m', escalationTaskTypes: [],
    escalationCapabilities: {'p1:m': {general: 4}, 'p3:m': {general: 9}}},
    caller: async target => {
      if (target.name === 'p1') { const error = new Error('temporary provider failure'); error.kind = 'provider_unavailable'; error.effectOutcome = 'failed_before_effect'; throw error; }
      return {content: 'recovered'};
    }});
  const result = await s.router.delegate({project_id: 'p', mission_id: 'cap-failure-fallback', prompt: 'work'});
  assert.equal(result.provider, 'p3');
  assert.deepEqual(s.calls.map(call => call.target), ['p1:m', 'p3:m']);
  const event = (await s.memory.recentEvents('p', 'cap-failure-fallback', 20)).find(item => item.type === 'delegation_escalation_started');
  assert.deepEqual([event.payload.trigger, event.payload.baseline_rank, event.payload.escalation_rank, event.payload.capability_source],
    ['first_provider_failure', 4, 9, 'operator_declared']);
});

test('provider failure fallback remains separate and budget denial prevents escalation dispatch', async t => {
  const s = await stack(t, {registry, cfg: {rotation, escalationTarget: 'p3:m', escalationTaskTypes: [],
    escalationCapabilities: {'p1:m': {general: 1}, 'p3:m': {general: 2}},
    budget: {missionCalls: 1, prices: {'p1:*': {input_per_million_usd: 0, output_per_million_usd: 0},
      'p2:*': {input_per_million_usd: 0, output_per_million_usd: 0}, 'p3:*': {input_per_million_usd: 0, output_per_million_usd: 0}}}},
    caller: async target => {
      if (target.name === 'p1') { const error = new Error('temporary provider failure'); error.kind = 'provider_unavailable'; error.effectOutcome = 'failed_before_effect'; throw error; }
      return {content: 'unexpected dispatch'};
    }});
  const failure = await s.router.delegate({project_id: 'p', mission_id: 'cap-budget', prompt: 'work'}).then(() => null, error => error);
  assert.equal(failure?.code, 'budget_exceeded');
  assert.deepEqual(s.calls.map(call => call.target), ['p1:m']);
  const events = await s.memory.recentEvents('p', 'cap-budget', 30);
  assert.equal(events.filter(item => item.type === 'delegation_escalation_rejected').length, 0);
  assert.equal(failure.code, 'budget_exceeded');
});
