import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {stack, entry, waitFor} from './helpers-410.js';
import {parseRateLimits, RoutingStats} from '../src/routing-stats.js';
import {validatePlan, planHash, fullPlanHash, initialDagState, runDag, assertDagTransition, dagSummary, TASK_ATTEMPT_LIMIT} from '../src/mission-dag.js';
import {assertMissionTaskTransition, taskTransitionReason, TASK_TRANSITION_LIMIT} from '../src/mission-task-state.js';
import {assertJobTransition, jobStateForLoopStatus} from '../src/mission-job-state.js';
import {ToolError} from '../src/errors.js';

const registry = {fast: entry('fast'), slow: entry('slow'), paid: entry('paid', 'paid'), local: entry('local', 'local', 'local')};
const settled = s => ['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'paused'].includes(s);
async function waitForSettledJob(s, jobId, projectId, missionId, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const mission = await s.memory.getMission(projectId, missionId);
    if (mission?.job_state?.job_id === jobId && settled(mission.job_state.state) &&
        mission.job_queue?.job_id === jobId && settled(mission.job_queue.state) && mission.lease_fence?.released === true) return;
    await new Promise(resolve => setTimeout(resolve, Math.min(10, Math.max(0, deadline - Date.now()))));
  }
  throw new Error(`Mission job ${jobId} did not settle within ${timeoutMs}ms`);
}

test('adaptive routing learns the best free model per task type without crossing cost tiers', async t => {
  // Both free-tier models answer; slow takes much longer. The local model refuses (no cooldown for that kind).
  const s = await stack(t, {registry, cfg: {rotation: ['slow:m', 'fast:m', 'local:m'], allowPaid: false}, caller: async target => {
    if (target.name === 'local') throw Object.assign(new Error('prompt is too long'), {status: 413, effectOutcome: 'failed_before_effect'});
    await new Promise(resolve => setTimeout(resolve, target.name === 'slow' ? 1000 : 1));
    return {content: `ok ${target.name}`};
  }});
  const first = await s.tool('routing_explain', {task_type: 'code'});
  assert.deepEqual(first.order, ['local:m', 'slow:m', 'fast:m'], 'local tier first, then rotation order before any observation');
  for (let i = 0; i < 3; i++) await s.tool('delegate', {prompt: `slow ${i}`, task_type: 'code', target: 'slow:m'});
  for (let i = 0; i < 3; i++) await s.tool('delegate', {prompt: `fast ${i}`, task_type: 'code', target: 'fast:m'});
  const learned = await s.tool('routing_explain', {task_type: 'code'});
  assert.equal(learned.order[0], 'local:m', 'the cheaper tier always stays first, whatever its record');
  assert.deepEqual(learned.order.slice(1), ['fast:m', 'slow:m'], 'inside free-tier, the faster model with the same success goes first');
  assert.deepEqual((await s.tool('routing_explain', {task_type: 'review'})).order, ['local:m', 'slow:m', 'fast:m'], 'observations are per task type');
  const out = await s.tool('delegate', {prompt: 'next', task_type: 'code'});
  assert.equal(out.provider, 'fast', 'after local refuses, delegate fails over to the learned best free model');
  const after = await s.tool('routing_explain', {task_type: 'code'});
  assert.equal(after.targets.find(x => x.target === 'local:m').observed.failures.context_length_exceeded, 1);
  const ordered = await stack(t, {registry, cfg: {rotation: ['slow:m', 'fast:m'], policy: 'rotation-order'}});
  ordered.router.stats = s.router.stats;
  assert.deepEqual((await ordered.tool('routing_explain', {task_type: 'code'})).order, ['slow:m', 'fast:m'], 'rotation-order is respected');
  assert.equal((await s.tool('routing_explain', {target: 'paid:m'})).requested.allowed, false, 'paid stays blocked');
});

test('quota headers are parsed and an exhausted target is tried last; stats persist across restarts', async t => {
  const headers = new Headers({'x-ratelimit-remaining-requests': '0', 'x-ratelimit-remaining-tokens': '5000', 'x-ratelimit-reset-requests': '6m0s', 'anthropic-ratelimit-tokens-remaining': '100'});
  const limits = parseRateLimits(headers, Date.parse('2026-09-17T00:00:00Z'));
  assert.deepEqual([limits.requests_remaining, limits.tokens_remaining, limits.reset_at], [0, 100, '2026-09-17T00:06:00.000Z']);
  const s = await stack(t, {registry, cfg: {rotation: ['fast:m', 'slow:m']}, caller: async target => ({content: 'ok', ...(target.name === 'fast' ? {rate_limits: {requests_remaining: 0, reset_at: new Date(Date.now() + 600000).toISOString(), observed_at: new Date().toISOString()}} : {})})});
  await s.tool('delegate', {prompt: 'x'});
  const explained = await s.tool('routing_explain', {});
  assert.deepEqual(explained.order, ['slow:m', 'fast:m']);
  assert.equal(explained.targets.find(x => x.target === 'fast:m').quota.requests_remaining, 0);
  await s.router.stats.flush();
  const file = path.join(s.stateDir, 'providers', 'routing-stats.json');
  const reloaded = new RoutingStats({file});
  await reloaded.load();
  assert.equal(reloaded.entry('fast:m', 'general').calls, 1);
});

test('cost_estimate sizes calls and tokens and reports unknown cost honestly', async t => {
  const s = await stack(t, {cfg: {budget: {prices: {}}}});
  const swarm = await s.tool('cost_estimate', {tool: 'swarm_run', prompt: 'x'.repeat(4000), roles: ['qa', 'security']});
  assert.deepEqual([swarm.calls, swarm.input_tokens_per_call, swarm.max_total_cost_usd], [3, 2500, null]);
  const consensus = await s.tool('cost_estimate', {tool: 'consensus', prompt_chars: 400, models: 2, synthesis: 'model'});
  assert.equal(consensus.calls, 3);
});

test('mission_list and playbook_get serve harnesses that have no MCP resources or prompts', async t => {
  const s = await stack(t);
  await s.tool('memory_checkpoint', {project_id: 'alpha', mission_id: 'm1', status: 'active', next_action: 'ship it', goal: 'release'});
  const list = await s.tool('mission_list', {});
  assert.deepEqual(list.missions.map(m => [m.mission_id, m.status, m.next_action, m.resource_uri]), [['m1', 'active', 'ship it', 'dz23://mission/alpha/m1']]);
  assert.ok((await s.tool('playbook_get', {})).prompts.some(p => p.name === 'audit_project'));
  assert.match((await s.tool('playbook_get', {name: 'fix_bug', arguments: {bug: 'login loop'}})).messages[0].content.text, /login loop/);
  assert.equal((await s.tool('playbook_get', {name: 'fix_bug', arguments: {}})).error.code, 'invalid_request');
});

test('plans are validated: unique ids, existing dependencies and no cycles', () => {
  assert.throws(() => validatePlan({nodes: [{id: 'a', prompt: 'x'}, {id: 'a', prompt: 'y'}]}), /unique/);
  assert.throws(() => validatePlan({nodes: [{id: 'a', prompt: 'x', depends_on: ['zzz']}]}), /existing/);
  assert.throws(() => validatePlan({nodes: [{id: 'a', prompt: 'x', depends_on: ['b']}, {id: 'b', prompt: 'y', depends_on: ['a']}]}), /cycle/);
  assert.throws(() => validatePlan({nodes: [{id: 'schema', prompt: 'x', output_schema: {type: 'unsupported'}}]}), /invalid output_schema/);
  assert.equal(validatePlan({nodes: [{id: 'a', prompt: 'x'}, {id: 'b', prompt: 'y', depends_on: ['a']}]}).length, 2);
});

test('DAG task state machine accepts runner transitions and rejects terminal reopens', () => {
  for (const [from, to] of [['pending', 'running'], ['pending', 'skipped'], ['running', 'pending'],
    ['running', 'done'], ['running', 'failed'], ['running', 'uncertain'], ['running', 'dead_letter'], ['uncertain', 'uncertain'], ['done', 'done']]) {
    assertDagTransition(from, to);
  }
  for (const [from, to] of [['unknown', 'running'], ['pending', 'done'], ['done', 'running'],
    ['failed', 'pending'], ['skipped', 'running'], ['uncertain', 'running'], ['dead_letter', 'running']]) {
    assert.throws(() => assertDagTransition(from, to), error => error.code === 'invalid_task_transition', `${from} -> ${to}`);
  }
});

test('persisted JobState maps loop progress and rejects illegal transitions', () => {
  assert.equal(jobStateForLoopStatus('iteration_completed'), 'running');
  assert.equal(jobStateForLoopStatus('completed'), 'completed');
  assertJobTransition(undefined, 'queued');
  assertJobTransition('queued', 'running');
  assertJobTransition('running', 'running');
  assertJobTransition('running', 'awaiting_acceptance');
  assertJobTransition('paused', 'cancelled');
  assert.throws(() => assertJobTransition('completed', 'running'), error => error.code === 'invalid_job_transition');
  assert.throws(() => jobStateForLoopStatus('unmapped_status'), error => error.code === 'invalid_job_state');
});

test('persisted TaskState transition contract rejects terminal reopens', () => {
  for (const [from, to] of [[undefined, 'blocked'], ['blocked', 'ready'], ['ready', 'running'],
    ['running', 'succeeded'], ['running', 'ready'], ['running', 'uncertain'], ['running', 'dead_letter'], ['failed', 'failed']]) {
    assertMissionTaskTransition(from, to);
  }
  for (const [from, to] of [['succeeded', 'running'], ['failed', 'ready'], ['uncertain', 'succeeded'], ['blocked', 'succeeded']]) {
    assert.throws(() => assertMissionTaskTransition(from, to), error => error.code === 'invalid_task_state_transition');
  }
  assertMissionTaskTransition('running', 'dead_letter');
  assert.equal(taskTransitionReason('running', 'dead_letter'), 'safe_retry_attempts_exhausted');
});

test('TaskState transition history capacity refuses admission before any provider dispatch', async t => {
  let calls = 0;
  const s = await stack(t, {caller: async () => { calls++; return {content: 'must not run'}; }});
  const filler = Array.from({length: TASK_TRANSITION_LIMIT}, (_, index) => ({schema: 1, transition_id: `task-fixture-${index}`,
    job_id: `fixture-job-${index}`, plan_hash: 'fixture', task_id: 'fixture', generation: 1, from_state: null,
    to_state: 'blocked', actor: 'fixture', reason: 'fixture', occurred_at: new Date(0).toISOString(), checkpoint_version: index + 1}));
  await s.memory.startMission('p', 'task-history-cap');
  await s.memory.updateMission('p', 'task-history-cap', {task_transitions: filler});
  const before = await s.memory.getMission('p', 'task-history-cap');
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'task-history-cap', goal: 'g', plan: {nodes: [{id: 'a', prompt: 'A'}]}});
  await waitForSettledJob(s, job.job_id, 'p', 'task-history-cap');
  const status = await s.tool('mission_status_job', {job_id: job.job_id});
  assert.deepEqual([status.status, status.reason], ['failed', 'task_transition_history_full']);
  assert.equal(calls, 0);
  const after = await s.memory.getMission('p', 'task-history-cap');
  assert.equal(after.task_state, undefined);
  assert.equal(after.dag_state, undefined);
  assert.deepEqual(after.task_transitions, before.task_transitions);
});

test('task attempt history capacity refuses admission before any provider dispatch', async t => {
  let calls = 0;
  const s = await stack(t, {caller: async () => { calls++; return {content: 'must not run'}; }});
  const filler = Array.from({length: TASK_ATTEMPT_LIMIT}, (_, index) => ({schema: 1, event_id: `attempt-fixture-${index}`,
    attempt_id: `attempt-${index}`, job_id: `fixture-job-${index}`, plan_hash: 'fixture', task_id: 'fixture',
    generation: 1, attempt: 1, status: 'returned', actor: 'fixture', reason: 'fixture',
    occurred_at: new Date(0).toISOString(), checkpoint_version: index + 1}));
  await s.memory.startMission('p', 'task-attempt-history-cap');
  await s.memory.updateMission('p', 'task-attempt-history-cap', {task_attempts: filler});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'task-attempt-history-cap', goal: 'g', plan: {nodes: [{id: 'a', prompt: 'A'}]}});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: job.job_id})).status));
  const status = await s.tool('mission_status_job', {job_id: job.job_id});
  assert.deepEqual([status.status, status.reason], ['failed', 'task_attempt_history_full']);
  assert.equal(calls, 0);
  const after = await s.memory.getMission('p', 'task-attempt-history-cap');
  assert.equal(after.task_state, undefined);
  assert.deepEqual(after.task_attempts, filler);
});

test('a mission graph runs independent nodes in parallel and passes dependency results', async t => {
  let active = 0;
  let peak = 0;
  const started = new Set();
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000}, caller: async (target, messages) => {
    const text = JSON.stringify(messages);
    const node = /Your task \((\w+)\)/.exec(text)?.[1];
    started.add(node);
    active++; peak = Math.max(peak, active);
    // Barrier instead of a fixed sleep: api and ui each wait (bounded) for the other to start, so a loaded
    // machine cannot make truly parallel nodes look sequential, while sequential execution still leaves peak at 1.
    for (let waited = 0; ['api', 'ui'].includes(node) && !(started.has('api') && started.has('ui')) && waited < 3000; waited += 10) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    active--;
    const id = /Your task \((\w+)\)/.exec(text)[1];
    return {content: `RESULT-OF-${id}`};
  }});
  const plan = {nodes: [
    {id: 'api', title: 'Design API', prompt: 'design the api', role: 'architect'},
    {id: 'ui', title: 'Design UI', prompt: 'design the ui', role: 'frontend'},
    {id: 'tests', title: 'Write tests', prompt: 'write tests', role: 'qa', depends_on: ['api', 'ui']}
  ]};
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'dag', goal: 'ship feature', plan});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: job.job_id})).status));
  const status = await s.tool('mission_status_job', {job_id: job.job_id});
  assert.equal(status.status, 'awaiting_acceptance', JSON.stringify(status));
  assert.deepEqual(status.dag, {nodes: 3, done: 3, running: 0, pending: 0, failed: 0, skipped: 0});
  assert.ok(peak >= 2, 'api and ui ran at the same time');
  const testsPrompt = s.calls.filter(c => c.text.includes('Your task (tests)')).at(-1).text;
  assert.match(testsPrompt, /RESULT-OF-api/);
  assert.match(testsPrompt, /RESULT-OF-ui/);
  const state = await s.memory.getMission('p', 'dag');
  assert.deepEqual([state.dag_state.nodes.tests.status, state.dag_state.nodes.tests.attempts], ['done', 1]);
  assert.deepEqual([state.task_state.schema, state.task_state.tasks.tests.state, state.task_state.tasks.tests.attempts], [1, 'succeeded', 1]);
  assert.ok(state.task_state.checkpoint_version > 0);
  assert.ok(state.task_transitions.some(item => item.task_id === 'api' && item.from_state === 'running' && item.to_state === 'succeeded'));
  assert.ok(state.task_transitions.some(item => item.task_id === 'tests' && item.from_state === 'blocked' && item.to_state === 'ready'));
  assert.ok(!state.task_transitions.some(item => item.task_id === 'tests' && item.to_state === 'retry_wait'));
  assert.deepEqual(state.task_transitions.filter(item => item.task_id === 'api').map(item => [item.from_state, item.to_state]),
    [[null, 'running'], ['running', 'succeeded']], 'parallel progress writes do not duplicate or rewind transitions');
  assert.ok(state.task_transitions.every(item => item.schema === 1 && item.actor === 'mission_dag' && item.plan_hash === state.task_state.plan_hash));
  assert.ok(state.task_transitions.every(item => !Object.hasOwn(item, 'prompt') && !Object.hasOwn(item, 'output') && !Object.hasOwn(item, 'token')));
  const testAttempts = state.task_attempts.filter(item => item.task_id === 'tests');
  assert.deepEqual(testAttempts.map(item => item.status), ['started', 'returned']);
  assert.equal(new Set(testAttempts.filter(item => item.status === 'started').map(item => item.attempt_id)).size, 1);
  assert.ok(state.task_attempts.every(item => item.schema === 1 && item.actor === 'mission_dag' &&
    item.plan_hash === state.task_state.plan_hash && !Object.hasOwn(item, 'prompt') && !Object.hasOwn(item, 'output') && !Object.hasOwn(item, 'token')));
  assert.equal(state.task_state.job_id, undefined, 'logical task state is not attached to an execution job');
  assert.equal(state.task_state.plan_hash, state.dag_state.plan_hash);
  assert.deepEqual([state.job_state.schema, state.job_state.job_id, state.job_state.state], [1, job.job_id, 'awaiting_acceptance']);
  assert.equal(state.job_state.plan_hash, state.task_state.plan_hash);
  assert.equal(state.status, 'active', 'harness status untouched');
});

test('DAG nodes validate structured outputs and escalate once after two invalid responses', async t => {
  const outputs = ['not json', '{"ok":"yes"}', '{"ok":true}'];
  const s = await stack(t, {registry, cfg: {missionDeadlineMs: 300_000, rotation: ['fast:m', 'slow:m'], escalationTarget: 'slow:m', escalationTaskTypes: [],
    escalationCapabilities: {'fast:m': {general: 10}, 'slow:m': {general: 20}}},
    caller: async () => ({content: outputs.shift() ?? '{"ok":"changed"}'})});
  const outputSchema = {type: 'object', required: ['ok'], properties: {ok: {type: 'boolean'}}};
  const plan = {nodes: [{id: 'structured', prompt: 'Return the requested structured result', output_schema: outputSchema}]};
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'dag-structured', goal: 'structured output', plan});
  await waitForSettledJob(s, job.job_id, 'p', 'dag-structured');

  const mission = await s.memory.getMission('p', 'dag-structured');
  const task = mission.task_state.tasks.structured;
  const events = await s.memory.recentEvents('p', 'dag-structured', 40);
  assert.equal(mission.job_state.state, 'awaiting_acceptance', JSON.stringify({task, calls: s.calls, events: events.map(event => ({type: event.type, payload: event.payload}))}));
  assert.deepEqual(mission.dag_state.nodes.structured.structured_output, {ok: true});
  assert.deepEqual(task.structured_output, {ok: true});
  assert.equal(task.provider_dispatches, 3);
  assert.equal(task.escalation_claimed, true);
  assert.deepEqual(s.calls.map(call => call.target), ['fast:m', 'fast:m', 'slow:m']);
  assert.match(s.calls[0].text, /OUTPUT SCHEMA[\s\S]*"required":\["ok"\]/);
  assert.deepEqual(initialDagState(validatePlan(plan), mission.task_state, mission.task_state.plan_hash).structured.structured_output, {ok: true},
    'validated structured output survives a plan resume');
  const escalation = events.filter(event => event.type === 'delegation_escalation_started');
  assert.equal(escalation.length, 1);
  assert.equal(escalation[0].payload.trigger, 'structured_output_invalid_twice');

  const callsBeforeResume = s.calls.length;
  const resumed = await s.tool('mission_start', {project_id: 'p', mission_id: 'dag-structured', goal: 'structured output', plan, resume_plan: true});
  await waitForSettledJob(s, resumed.job_id, 'p', 'dag-structured');
  assert.equal(s.calls.length, callsBeforeResume, 'persisted successful output_schema node is not dispatched again on resume');
  const afterResume = await s.memory.getMission('p', 'dag-structured');
  assert.deepEqual(initialDagState(validatePlan(plan), afterResume.task_state, afterResume.task_state.plan_hash).structured.structured_output, {ok: true});

  const changedPlan = {nodes: [{...plan.nodes[0], output_schema: {type: 'object', required: ['ok'], properties: {ok: {type: 'string'}}}}]};
  const callsBeforeSchemaChange = s.calls.length;
  const changed = await s.tool('mission_start', {project_id: 'p', mission_id: 'dag-structured', goal: 'structured output', plan: changedPlan, resume_plan: true});
  await waitForSettledJob(s, changed.job_id, 'p', 'dag-structured');
  assert.equal(s.calls.length, callsBeforeSchemaChange + 1, 'changing the output schema changes the plan and re-runs the node');
  const afterSchemaChange = await s.memory.getMission('p', 'dag-structured');
  assert.deepEqual(afterSchemaChange.task_state.tasks.structured.structured_output, {ok: 'changed'});
});

test('DAG retries only classified transient errors with trusted no-effect proof', async t => {
  const s = await stack(t);
  await s.memory.startMission('p', 'non-retryable-dag', {goal: 'g'});
  const nodes = validatePlan({nodes: [{id: 'task', prompt: 'do work', max_attempts: 3}]});
  const hash = planHash(nodes);
  const controller = new AbortController();
  let calls = 0;
  const job = {id: 'non-retryable-job', project_id: 'p', mission_id: 'non-retryable-dag', goal: 'g', nodes,
    plan_hash: hash, dag: initialDagState(nodes, null, hash), controller, pauseRequested: false};
  const result = await runDag(job, {memory: s.memory, router: {cfg: {retryBaseDelayMs: 50, retryAfterCapMs: 500},
    delegate: async () => { calls++; throw new ToolError('budget_exceeded', 'budget denied'); }},
  stopError: () => new ToolError('cancelled', 'cancelled')});
  assert.equal(result.status, 'failed');
  assert.equal(calls, 1, 'budget and policy failures are never retried');
  assert.equal((await s.memory.getMission('p', 'non-retryable-dag')).task_state.tasks.task.state, 'failed');
});

test('DAG persists a one-use escalation claim before dispatch and carries it into resumed state', async t => {
  const s = await stack(t);
  await s.memory.startMission('p', 'escalation-claim', {goal: 'g'});
  const nodes = validatePlan({nodes: [{id: 'task', prompt: 'run once'}]});
  const hash = planHash(nodes);
  const job = {id: 'escalation-claim-job', project_id: 'p', mission_id: 'escalation-claim', goal: 'g', nodes,
    plan_hash: hash, dag: initialDagState(nodes, null, hash), controller: new AbortController(), pauseRequested: false};
  let claimed;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async ({claimEscalation}) => {
    assert.equal(await claimEscalation({}), true);
    claimed = (await s.memory.getMission('p', 'escalation-claim')).task_state.tasks.task.escalation_claimed;
    assert.equal(await claimEscalation({}), false, 'the same generation cannot reclaim the one-use escalation');
    return {content: 'complete'};
  }}, stopError: () => new ToolError('cancelled', 'cancelled')});
  assert.equal(result.status, 'nodes_completed');
  assert.equal(claimed, true, 'claim is persisted before delegate returns');
  const mission = await s.memory.getMission('p', 'escalation-claim');
  assert.equal(initialDagState(nodes, mission.task_state, hash).task.escalation_claimed, true);
});

test('DAG cumulatively caps provider dispatches at three across task retries and restores the counter', async t => {
  const s = await stack(t);
  await s.memory.startMission('p', 'provider-dispatch-limit', {goal: 'g'});
  const nodes = validatePlan({nodes: [{id: 'task', prompt: 'bounded dispatches', max_attempts: 3}]});
  const hash = planHash(nodes);
  const job = {id: 'provider-dispatch-limit-job', project_id: 'p', mission_id: 'provider-dispatch-limit', goal: 'g', nodes,
    plan_hash: hash, dag: initialDagState(nodes, null, hash), controller: new AbortController(), pauseRequested: false};
  let dispatches = 0;
  let fourthDenied = false;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {retryBaseDelayMs: 1, retryAfterCapMs: 1}, delegate: async ({claimProviderDispatch}) => {
    assert.equal(await claimProviderDispatch({}), true);
    dispatches++;
    if (dispatches === 3) fourthDenied = !(await claimProviderDispatch({}));
    throw new ToolError('all_providers_failed', 'transient no-effect failure', {attempts: [
      {provider: 'p', model: 'm', kind: 'provider_unavailable', retryable: true, effect_outcome: 'failed_before_effect'}
    ]});
  }}, stopError: () => new ToolError('cancelled', 'cancelled')});
  const mission = await s.memory.getMission('p', 'provider-dispatch-limit');
  assert.equal(result.status, 'failed');
  assert.equal(dispatches, 3);
  assert.equal(fourthDenied, true);
  assert.equal(mission.task_state.tasks.task.provider_dispatches, 3);
  assert.equal(initialDagState(nodes, mission.task_state, hash).task.provider_dispatches, 3);
});

test('DAG dead-letters safe transient exhaustion without another provider dispatch', async t => {
  const s = await stack(t);
  await s.memory.startMission('p', 'safe-exhausted-dag', {goal: 'g'});
  const nodes = validatePlan({nodes: [{id: 'task', prompt: 'retry safely to exhaustion', max_attempts: 2},
    {id: 'dependent', prompt: 'wait for task', depends_on: ['task']}]});
  const hash = planHash(nodes);
  const job = {id: 'safe-exhausted-job', project_id: 'p', mission_id: 'safe-exhausted-dag', goal: 'g', nodes,
    plan_hash: hash, dag: initialDagState(nodes, null, hash), controller: new AbortController(), pauseRequested: false};
  let calls = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {retryBaseDelayMs: 50, retryAfterCapMs: 500},
    delegate: async () => {
      calls++;
      throw new ToolError('all_providers_failed', 'transient failure', {attempts: [
        {provider: 'p1', model: 'm', kind: 'provider_unavailable', retryable: true, effect_outcome: 'failed_before_effect'}
      ]});
    }}, stopError: () => new ToolError('cancelled', 'cancelled')});
  const state = await s.memory.getMission('p', 'safe-exhausted-dag');
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.failed_nodes.map(item => [item.id, item.status]), [['task', 'dead_letter'], ['dependent', 'skipped']]);
  assert.equal(calls, 2, 'safe transient failure is retried only to the configured attempt limit');
  assert.equal(state.dag_state.nodes.task.status, 'dead_letter');
  assert.equal(state.task_state.tasks.task.state, 'dead_letter');
  assert.equal(state.task_state.tasks.dependent.state, 'skipped');
  assert.equal(state.task_transitions.find(item => item.task_id === 'task' && item.to_state === 'dead_letter').reason,
    'safe_retry_attempts_exhausted');
  assert.equal(state.task_attempts.find(item => item.task_id === 'task' && item.status === 'error_returned').effect_outcome,
    'failed_before_effect');
  assert.equal(dagSummary(job.dag).dead_letter, 1);
  assert.ok(!Object.hasOwn(state.task_state.tasks.task, 'prompt'));
});

test('DAG refuses DLQ for budget-denied or unproven provider failures at the attempt limit', async t => {
  const cases = [
    ['budget-denial', new ToolError('all_providers_failed', 'budget denied', {budget_denials: [{provider: 'p1'}], attempts: [
      {retryable: true, effect_outcome: 'failed_before_effect'}
    ]})],
    ['missing-no-effect-proof', new ToolError('all_providers_failed', 'provider outcome lacks proof', {attempts: [
      {retryable: true}
    ]})]
  ];
  for (const [caseId, failure] of cases) await t.test(caseId, async t => {
    const s = await stack(t);
    await s.memory.startMission('p', `unsafe-dlq-${caseId}`, {goal: 'g'});
    const nodes = validatePlan({nodes: [{id: 'task', prompt: 'do not DLQ without proof', max_attempts: 1}]});
    const hash = planHash(nodes);
    const job = {id: `unsafe-dlq-job-${caseId}`, project_id: 'p', mission_id: `unsafe-dlq-${caseId}`, goal: 'g', nodes,
      plan_hash: hash, dag: initialDagState(nodes, null, hash), controller: new AbortController(), pauseRequested: false};
    let calls = 0;
    const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => { calls++; throw failure; }},
      stopError: () => new ToolError('cancelled', 'cancelled')});
    const persisted = await s.memory.getMission('p', `unsafe-dlq-${caseId}`);
    assert.equal(result.status, 'failed');
    assert.equal(calls, 1);
    assert.equal(persisted.task_state.tasks.task.state, 'failed');
    assert.notEqual(persisted.task_state.tasks.task.state, 'dead_letter');
  });
});

test('DAG atomically persists retry lifecycle after draining and before retry dispatch', async t => {
  const s = await stack(t);
  await s.memory.startMission('p', 'retry-lifecycle-callback', {goal: 'g'});
  const nodes = validatePlan({nodes: [{id: 'task', prompt: 'retry safely', max_attempts: 2}]});
  const hash = planHash(nodes);
  const job = {id: 'retry-lifecycle-job', project_id: 'p', mission_id: 'retry-lifecycle-callback', goal: 'g', nodes,
    plan_hash: hash, dag: initialDagState(nodes, null, hash), controller: new AbortController(), pauseRequested: false};
  const lifecycleWrites = [];
  let calls = 0;
  job.persistLifecycle = (current, dagPatch) => {
    const task = dagPatch.task_state.tasks.task;
    const record = {state: task.state, attempt_id: task.attempt_id, ...(task.next_attempt_at ? {retry_deadline: task.next_attempt_at} : {}),
      checkpoint_version: dagPatch.task_state.checkpoint_version, dispatches: calls,
      latest_task_attempt_status: dagPatch.task_attempts?.at(-1)?.status,
      provider_event_count: dagPatch.provider_attempt_events?.length ?? 0};
    lifecycleWrites.push(record);
    return {lifecycle_checkpoint: record};
  };
  const result = await runDag(job, {memory: s.memory, router: {cfg: {retryBaseDelayMs: 1_000, retryAfterCapMs: 1_000, maxRetries: 0}, random: () => 0,
    delegate: async () => {
      calls++;
      if (calls === 1) throw new ToolError('all_providers_failed', 'safe failure', {attempts: [
        {provider: 'p1', model: 'm', kind: 'provider_unavailable', retryable: true, effect_outcome: 'failed_before_effect'}
      ]});
      const persisted = await s.memory.getMission('p', 'retry-lifecycle-callback');
      assert.equal(persisted.task_state.tasks.task.state, 'running', 'retry admission is committed before the provider dispatch');
      return {content: 'done'};
    }}, stopError: () => new ToolError('cancelled', 'cancelled')});
  const retryWaitWrites = lifecycleWrites.filter(record => record.state === 'retry_wait');
  const readyWrite = lifecycleWrites.find(record => record.state === 'ready');
  assert.equal(result.status, 'nodes_completed', JSON.stringify({result, lifecycleWrites, state: await s.memory.getMission('p', 'retry-lifecycle-callback')}));
  assert.equal(calls, 2);
  assert.equal(retryWaitWrites.length, 2, 'retry_wait is persisted on task result and once more after the runner drains');
  assert.ok(readyWrite && readyWrite.dispatches === 1, 'retry promotion persistence precedes dispatch');
  assert.equal(readyWrite.retry_deadline, undefined, 'promotion persists a ready task with the retry envelope cleared');
  assert.equal(retryWaitWrites[1].latest_task_attempt_status, 'error_returned', 'lifecycle callback receives the merged task attempt history');
  const persisted = await s.memory.getMission('p', 'retry-lifecycle-callback');
  assert.deepEqual(persisted.lifecycle_checkpoint, lifecycleWrites.at(-1), 'callback fields commit atomically with the DAG checkpoint');
});

test('DAG persists a bounded not-before retry and records its trusted no-effect outcome', async t => {
  for (const memoryStore of ['filesystem', 'sqlite-wal']) await t.test(memoryStore, async t => {
  const s = await stack(t, {cfg: {memoryStore}});
  await s.memory.startMission('p', 'safe-dag-retry', {goal: 'g'});
  const nodes = validatePlan({nodes: [{id: 'task', prompt: 'do work', max_attempts: 2}]});
  const hash = planHash(nodes);
  const controller = new AbortController();
  const job = {id: 'safe-dag-retry-job', project_id: 'p', mission_id: 'safe-dag-retry', goal: 'g', nodes,
    plan_hash: hash, dag: initialDagState(nodes, null, hash), controller, pauseRequested: false};
  const mutateMission = s.memory.mutateMission.bind(s.memory);
  let retrySnapshot;
  s.memory.mutateMission = (projectId, missionId, mutate) => mutateMission(projectId, missionId, current => {
    const next = mutate(current);
    const task = next.task_state?.tasks?.task;
    if (task?.state === 'retry_wait') retrySnapshot = {...task};
    return next;
  });
  let calls = 0;
  const dispatchTimes = [];
  const result = await runDag(job, {memory: s.memory, router: {cfg: {retryBaseDelayMs: 80, retryAfterCapMs: 1000}, random: () => 0,
    delegate: async () => {
      dispatchTimes.push(Date.now());
      if (++calls === 1) throw new ToolError('all_providers_failed', 'provider unavailable', {attempts: [
        {provider: 'p1', model: 'm', kind: 'provider_unavailable', retryable: true, effect_outcome: 'failed_before_effect'}
      ]});
      return {content: 'completed'};
    }}, stopError: () => new ToolError('cancelled', 'cancelled')});
  const state = await s.memory.getMission('p', 'safe-dag-retry');
  assert.equal(result.status, 'nodes_completed');
  assert.equal(calls, 2);
  assert.equal(retrySnapshot.state, 'retry_wait');
  assert.ok(Date.parse(retrySnapshot.next_attempt_at) > dispatchTimes[0]);
  assert.ok(dispatchTimes[1] >= Date.parse(retrySnapshot.next_attempt_at));
  assert.ok(state.task_transitions.some(item => item.task_id === 'task' && item.from_state === 'running' && item.to_state === 'retry_wait'));
  assert.ok(state.task_transitions.some(item => item.task_id === 'task' && item.from_state === 'retry_wait' && item.to_state === 'ready'));
  assert.equal(state.task_attempts.find(item => item.status === 'error_returned').effect_outcome, 'failed_before_effect');
  });
});

test('DAG restores a persisted retry_wait deadline and dispatches only after it expires', async t => {
  const s = await stack(t);
  await s.memory.startMission('p', 'retry-wait-resume', {goal: 'g'});
  const nodes = validatePlan({nodes: [{id: 'task', prompt: 'wait before retry', max_attempts: 2}]});
  const hash = planHash(nodes);
  const nextAttempt = new Date(Date.now() + 120).toISOString();
  const previousTaskState = {schema: 1, plan_hash: hash, checkpoint_version: 3, tasks: {task: {
    state: 'retry_wait', attempts: 1, generation: 1, next_attempt_at: nextAttempt,
    attempt_id: 'retry-attempt-1', attempt_status: 'error_returned',
    attempt_effect_outcome: 'failed_before_effect', error: 'all_providers_failed'
  }}};
  await s.memory.updateMission('p', 'retry-wait-resume', {task_state: previousTaskState});
  const state = initialDagState(nodes, previousTaskState, hash);
  assert.deepEqual([state.task.status, state.task.attempts, state.task.next_attempt_at], ['retry_wait', 1, nextAttempt]);
  const controller = new AbortController();
  const job = {id: 'retry-wait-resume-job', project_id: 'p', mission_id: 'retry-wait-resume', goal: 'g', nodes,
    plan_hash: hash, dag: state, controller, pauseRequested: false, previousTaskState, taskCheckpointVersion: 3};
  let calls = 0;
  let dispatchedAt;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => {
    dispatchedAt = Date.now();
    return {content: `attempt ${++calls}`};
  }},
    stopError: () => new ToolError('cancelled', 'cancelled')});
  assert.equal(result.status, 'nodes_completed');
  assert.equal(calls, 1);
  assert.ok(dispatchedAt >= Date.parse(nextAttempt), 'dispatch must occur at or after the persisted not-before deadline');
  assert.ok((await s.memory.getMission('p', 'retry-wait-resume')).task_transitions.some(item =>
    item.from_state === 'retry_wait' && item.to_state === 'ready'));
  const invalid = initialDagState(nodes, {schema: 1, plan_hash: hash, tasks: {task: {
    state: 'retry_wait', attempts: 1, generation: 1
  }}}, hash);
  assert.equal(invalid.task.status, 'failed', 'a retry state without a valid not-before timestamp fails closed');
  const capped = initialDagState(nodes, {schema: 1, plan_hash: hash, tasks: {task: {
    state: 'retry_wait', attempts: 2, generation: 1, attempt_id: 'retry-attempt-2', attempt_status: 'error_returned',
    attempt_effect_outcome: 'failed_before_effect', next_attempt_at: nextAttempt
  }}}, hash);
  assert.equal(capped.task.status, 'failed', 'a persisted retry at the configured attempt limit fails closed');
});

test('real router failures with trusted no-effect proof flow into DAG retry_wait', async t => {
  let calls = 0;
  const s = await stack(t, {cfg: {retryBaseDelayMs: 60, retryAfterCapMs: 1000, maxRetries: 0}, caller: async () => {
    if (++calls <= 2) throw Object.assign(new Error('temporary provider outage'),
      {kind: 'provider_unavailable', status: 503, effectOutcome: 'failed_before_effect'});
    return {content: 'done'};
  }});
  s.router.markFailure = () => undefined;
  const started = await s.tool('mission_start', {project_id: 'p', mission_id: 'router-safe-dag-retry', goal: 'execute safely',
    plan: {nodes: [{id: 'task', prompt: 'retry only after a safe transient result', max_attempts: 2}]}});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: started.job_id})).status));
  const state = await s.memory.getMission('p', 'router-safe-dag-retry');
  assert.equal((await s.tool('mission_status_job', {job_id: started.job_id})).status, 'awaiting_acceptance');
  assert.equal(calls, 3, 'two failed provider targets produce one safe DAG retry');
  assert.ok(state.task_transitions.some(item => item.from_state === 'running' && item.to_state === 'retry_wait'));
  assert.ok(state.task_attempts.find(item => item.status === 'error_returned')?.effect_outcome === 'failed_before_effect');
});

test('Router and DAG correlate every provider call across failover and logical task retries', async t => {
  let calls = 0;
  const s = await stack(t, {registry, cfg: {rotation: ['fast:m', 'slow:m'], maxRetries: 0, retryBaseDelayMs: 1,
    retryAfterCapMs: 20, missionDeadlineMs: 300_000}, caller: async () => {
    calls++;
    if (calls <= 3) throw Object.assign(new Error('temporary provider outage'),
      {kind: 'provider_unavailable', status: 503, effectOutcome: 'failed_before_effect'});
    return {content: 'done'};
  }});
  s.router.markFailure = () => undefined;
  const started = await s.tool('mission_start', {project_id: 'p', mission_id: 'correlated-dag-retry', goal: 'execute safely',
    plan: {nodes: [{id: 'task', prompt: 'retry and fail over safely', max_attempts: 2}]}});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: started.job_id})).status));
  const state = await s.memory.getMission('p', 'correlated-dag-retry');
  assert.ok(Array.isArray(state.provider_attempt_events), JSON.stringify({job: await s.tool('mission_status_job', {job_id: started.job_id}), task_state: state.task_state}));
  const prepared = state.provider_attempt_events.filter(event => event.state === 'prepared');
  assert.equal((await s.tool('mission_status_job', {job_id: started.job_id})).status, 'failed');
  assert.equal(calls, 3, 'the per-task provider dispatch cap prevents a fourth call across DAG retries');
  assert.equal(prepared.length, 4, 'the fourth prepared record is refused before provider dispatch');
  assert.equal(new Set(prepared.map(event => event.attempt_id)).size, 4, 'provider-call attempt IDs remain independent and unique');
  assert.equal(state.task_state.tasks.task.provider_dispatches, 3);
  assert.ok(prepared.every(event => event.attempt_id !== event.task_attempt_id && event.provider_call_id !== event.task_attempt_id));
  assert.ok(prepared.every(event => event.schema === 2 && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(event.task_attempt_id)));
  assert.ok(prepared.every(event => event.plan_hash === fullPlanHash(validatePlan({nodes: [{id: 'task', prompt: 'retry and fail over safely', max_attempts: 2}]})) &&
    /^[0-9a-f]{64}$/.test(event.plan_hash) && event.task_generation === 1 && event.dag_task_id === 'task'));
  assert.equal(prepared[0].task_attempt_id, prepared[1].task_attempt_id, 'failover calls share the first logical attempt');
  assert.equal(prepared[2].task_attempt_id, prepared[3].task_attempt_id, 'the refused fourth dispatch belongs to the second logical attempt');
  assert.notEqual(prepared[0].task_attempt_id, prepared[2].task_attempt_id, 'DAG retry receives a new logical task attempt ID');
  for (const providerAttempt of prepared) {
    const lifecycle = state.provider_attempt_events.filter(event => event.attempt_id === providerAttempt.attempt_id);
    assert.ok(lifecycle.every(event => event.schema === 2 && event.task_attempt_id === providerAttempt.task_attempt_id &&
      event.task_generation === providerAttempt.task_generation && event.plan_hash === providerAttempt.plan_hash &&
      event.dag_task_id === providerAttempt.dag_task_id));
  }
});

test('invalid retry timing configuration fails the task closed without a second attempt', async t => {
  const s = await stack(t);
  await s.memory.startMission('p', 'invalid-retry-config', {goal: 'g'});
  const nodes = validatePlan({nodes: [{id: 'task', prompt: 'do work', max_attempts: 2}]});
  const hash = planHash(nodes);
  const job = {id: 'invalid-retry-config-job', project_id: 'p', mission_id: 'invalid-retry-config', goal: 'g', nodes,
    plan_hash: hash, dag: initialDagState(nodes, null, hash), controller: new AbortController(), pauseRequested: false};
  let calls = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {retryBaseDelayMs: Number.NaN, retryAfterCapMs: 500},
    delegate: async () => { calls++; throw new ToolError('all_providers_failed', 'provider unavailable', {attempts: [
      {retryable: true, effect_outcome: 'failed_before_effect'}
    ]}); }}, stopError: () => new ToolError('cancelled', 'cancelled')});
  assert.equal(result.status, 'failed');
  assert.equal(calls, 1);
});

test('cancelling a DAG during retry_wait prevents the next provider dispatch', async t => {
  const s = await stack(t);
  await s.memory.startMission('p', 'cancel-retry-wait', {goal: 'g'});
  const nodes = validatePlan({nodes: [{id: 'task', prompt: 'do work', max_attempts: 2}]});
  const hash = planHash(nodes);
  const controller = new AbortController();
  const job = {id: 'cancel-retry-wait-job', project_id: 'p', mission_id: 'cancel-retry-wait', goal: 'g', nodes,
    plan_hash: hash, dag: initialDagState(nodes, null, hash), controller, pauseRequested: false};
  const mutateMission = s.memory.mutateMission.bind(s.memory);
  s.memory.mutateMission = (projectId, missionId, mutate) => mutateMission(projectId, missionId, current => {
    const next = mutate(current);
    if (next.task_state?.tasks?.task?.state === 'retry_wait') queueMicrotask(() => controller.abort(new Error('test cancellation')));
    return next;
  });
  let calls = 0;
  await assert.rejects(runDag(job, {memory: s.memory, router: {cfg: {retryBaseDelayMs: 500, retryAfterCapMs: 1000},
    delegate: async () => { calls++; throw new ToolError('all_providers_failed', 'provider unavailable', {attempts: [
      {retryable: true, effect_outcome: 'failed_before_effect'}
    ]}); }}, stopError: () => new ToolError('cancelled', 'cancelled')}), {code: 'cancelled'});
  assert.equal(calls, 1);
  assert.equal((await s.memory.getMission('p', 'cancel-retry-wait')).task_state.tasks.task.state, 'cancelled');
});

test('resume_plan preserves failed tasks and dependents instead of silently redriving them', async t => {
  let failB = true;
  const calls = [];
  const caller = async (target, messages) => {
    const id = /Your task \((\w+)\)/.exec(JSON.stringify(messages))[1];
    calls.push(id);
    if (id === 'b' && failB) throw Object.assign(new Error('bad request'), {status: 400, effectOutcome: 'failed_before_effect'});
    return {content: `done ${id}`};
  };
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000}, caller});
  const plan = {nodes: [{id: 'a', prompt: 'A'}, {id: 'b', prompt: 'B', max_attempts: 1}, {id: 'c', prompt: 'C', depends_on: ['a', 'b']}]};
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'r', goal: 'g', plan});
  assert.ok(job.job_id, 'initial plan must be admitted before polling its status');
  await waitForSettledJob(s, job.job_id, 'p', 'r');
  const failed = await s.tool('mission_status_job', {job_id: job.job_id});
  assert.equal(failed.status, 'failed');
  assert.deepEqual(failed.failed_nodes.map(n => [n.id, n.status]), [['b', 'failed'], ['c', 'skipped']]);
  failB = false;
  calls.length = 0;
  const again = await s.tool('mission_start', {project_id: 'p', mission_id: 'r', goal: 'g', plan, resume_plan: true});
  assert.ok(again.job_id, 'resume_plan must be admitted before polling its status');
  await waitForSettledJob(s, again.job_id, 'p', 'r');
  assert.equal((await s.tool('mission_status_job', {job_id: again.job_id})).status, 'failed');
  assert.deepEqual(calls, [], 'a failed or dependent task requires explicit redrive authorization');
  assert.equal((await s.memory.getMission('p', 'r')).task_state.tasks.a.state, 'succeeded');
  assert.equal((await s.memory.getMission('p', 'r')).task_state.tasks.a.generation, 1);
  assert.equal((await s.memory.getMission('p', 'r')).task_state.tasks.b.state, 'failed');
  assert.equal((await s.memory.getMission('p', 'r')).task_state.tasks.b.generation, 1, 'generation changes only through an explicit redrive operation');
  assert.equal((await s.memory.getMission('p', 'r')).task_state.tasks.c.state, 'skipped');
  assert.equal((await s.tool('mission_start', {goal: 'g', plan: {nodes: [{id: 'x', prompt: 'p', depends_on: ['x']}]}})).error.code, 'invalid_plan');
  await fs.access(s.stateDir);
});

test('a fresh job cannot reopen succeeded tasks from the same plan without explicit redrive', async t => {
  let calls = 0;
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000}, caller: async () => ({content: `result ${++calls}`})});
  const plan = {nodes: [{id: 'done', prompt: 'finish once'}]};
  const first = await s.tool('mission_start', {project_id: 'p', mission_id: 'terminal-task', goal: 'g', plan});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: first.job_id})).status), {attempts: 3000});
  assert.equal((await s.memory.getMission('p', 'terminal-task')).task_state.tasks.done.state, 'succeeded');

  const second = await s.tool('mission_start', {project_id: 'p', mission_id: 'terminal-task', goal: 'g', plan});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: second.job_id})).status), {attempts: 3000});
  const refused = await s.tool('mission_status_job', {job_id: second.job_id});
  assert.deepEqual([refused.status, refused.reason], ['failed', 'invalid_task_state_transition']);
  assert.equal(calls, 1, 'terminal succeeded task is not dispatched again');
  const mission = await s.memory.getMission('p', 'terminal-task');
  assert.equal(mission.task_state.tasks.done.state, 'succeeded');
});

test('legacy DAG snapshots migrate into plan-scoped TaskState on resume', async t => {
  const calls = [];
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000}, caller: async (target, messages) => {
    const text = JSON.stringify(messages);
    const id = /Your task \((\w+)\)/.exec(text)[1];
    calls.push(id);
    return {content: `done ${id}`};
  }});
  const plan = {nodes: [{id: 'a', prompt: 'A'}, {id: 'b', prompt: 'B', depends_on: ['a']}]};
  const normalized = validatePlan(plan);
  await s.memory.startMission('p', 'legacy-dag', {goal: 'g'});
  await s.memory.updateMission('p', 'legacy-dag', {dag_state: {job_id: 'legacy-job', plan_hash: planHash(normalized),
    nodes: {a: {title: 'a', status: 'done', attempts: 1, output: 'legacy result'}}}});

  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'legacy-dag', goal: 'g', plan, resume_plan: true});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: job.job_id})).status));
  const state = await s.memory.getMission('p', 'legacy-dag');
  assert.deepEqual(calls, ['b']);
  assert.equal(state.task_state.tasks.a.state, 'succeeded');
  assert.equal(state.task_state.tasks.a.output, 'legacy result');
  assert.equal(state.task_state.tasks.b.state, 'succeeded');
  assert.equal(state.task_state.job_id, undefined);
});

test('legacy running tasks migrate to uncertain and are never redispatched automatically', async t => {
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000}, caller: async () => { throw new Error('uncertain task must not dispatch'); }});
  const plan = {nodes: [{id: 'submitted', prompt: 'possibly submitted'}]};
  const normalized = validatePlan(plan);
  await s.memory.startMission('p', 'legacy-running', {goal: 'g'});
  await s.memory.updateMission('p', 'legacy-running', {dag_state: {job_id: 'old-job', plan_hash: planHash(normalized),
    nodes: {submitted: {title: 'submitted', status: 'running', attempts: 1, started_at: new Date().toISOString()}}}});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'legacy-running', goal: 'g', plan, resume_plan: true});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: job.job_id})).status));
  const state = await s.memory.getMission('p', 'legacy-running');
  assert.equal((await s.tool('mission_status_job', {job_id: job.job_id})).status, 'failed');
  assert.deepEqual(s.calls, []);
  assert.equal(state.task_state.tasks.submitted.state, 'uncertain');
  assert.equal(state.task_state.tasks.submitted.error, 'effect_outcome_unknown');
});

test('a persisted TaskState running task resumes as uncertain without redispatch', async t => {
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000}, caller: async () => { throw new Error('uncertain task must not dispatch'); }});
  const plan = {nodes: [{id: 'submitted', prompt: 'possibly submitted'}]};
  const normalized = validatePlan(plan);
  await s.memory.startMission('p', 'task-state-running', {goal: 'g'});
  await s.memory.updateMission('p', 'task-state-running', {task_state: {schema: 1, plan_hash: planHash(normalized),
    tasks: {submitted: {state: 'running', attempts: 1, generation: 1}}}});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'task-state-running', goal: 'g', plan, resume_plan: true});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: job.job_id})).status));
  const state = await s.memory.getMission('p', 'task-state-running');
  assert.equal((await s.tool('mission_status_job', {job_id: job.job_id})).status, 'failed');
  assert.deepEqual(s.calls, []);
  assert.equal(state.task_state.tasks.submitted.state, 'uncertain');
  assert.equal(state.task_state.tasks.submitted.error, 'effect_outcome_unknown');
  assert.equal(state.task_state.tasks.submitted.generation, 1);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) for (const resume_plan of [false, true]) test(
  `a changed plan cannot overwrite an uncertain task checkpoint on ${memoryStore} (resume_plan=${resume_plan})`, async t => {
  let calls = 0;
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000, ...(memoryStore === 'sqlite-wal' ? {memoryStore} : {})},
    caller: async () => { calls++; throw new Error('connection reset after dispatch'); }});
  const plan = {nodes: [{id: 'effect', prompt: 'possibly applied', max_attempts: 1}]};
  const first = await s.tool('mission_start', {project_id: 'p', mission_id: 'uncertain-plan-change', goal: 'g', plan});
  await waitForSettledJob(s, first.job_id, 'p', 'uncertain-plan-change');
  const before = await s.memory.getMission('p', 'uncertain-plan-change');
  assert.equal(before.task_state.tasks.effect.state, 'uncertain');
  assert.equal(calls, 1);

  const changedPlan = {nodes: [{id: 'effect', prompt: 'same task under a revised plan', max_attempts: 1}]};
  const second = await s.tool('mission_start', {project_id: 'p', mission_id: 'uncertain-plan-change', goal: 'g', plan: changedPlan, resume_plan});
  let secondStatus;
  if (second.job_id) {
    await waitForSettledJob(s, second.job_id, 'p', 'uncertain-plan-change');
    secondStatus = await s.tool('mission_status_job', {job_id: second.job_id});
  } else {
    assert.equal(second.error?.code, 'mission_reconciliation_required', JSON.stringify(second));
    secondStatus = {status: 'failed', reason: second.error.code};
  }
  const after = await s.memory.getMission('p', 'uncertain-plan-change');
  assert.deepEqual([secondStatus.status, secondStatus.reason], ['failed', 'mission_reconciliation_required']);
  assert.equal(calls, 1, 'the unresolved provider effect is never dispatched again');
  assert.equal(after.task_state.plan_hash, before.task_state.plan_hash, 'new plan cannot replace the uncertain checkpoint');
  assert.equal(after.task_state.tasks.effect.state, 'uncertain');
  assert.equal(after.task_state.tasks.effect.attempt_id, before.task_state.tasks.effect.attempt_id);
  assert.deepEqual(after.provider_attempt_events, before.provider_attempt_events);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(
  `a changed plan is blocked by unresolved DAG provider events when task checkpoints are missing on ${memoryStore}`, async t => {
    let calls = 0;
    const s = await stack(t, {cfg: {missionDeadlineMs: 300_000, ...(memoryStore === 'sqlite-wal' ? {memoryStore} : {})},
      caller: async () => { calls++; throw new Error('connection reset after dispatch'); }});
    const plan = {nodes: [{id: 'effect', prompt: 'possibly applied', max_attempts: 1}]};
    const first = await s.tool('mission_start', {project_id: 'p', mission_id: 'uncertain-event-only', goal: 'g', plan});
    await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: first.job_id})).status));
    const before = await s.memory.getMission('p', 'uncertain-event-only');
    assert.equal(before.task_state.tasks.effect.state, 'uncertain');
    await s.memory.mutateMission('p', 'uncertain-event-only', current => {
      const withoutDagCheckpoint = {...current};
      delete withoutDagCheckpoint.task_state;
      delete withoutDagCheckpoint.dag_state;
      return withoutDagCheckpoint;
    });
    const eventsOnly = await s.memory.getMission('p', 'uncertain-event-only');
    assert.equal(eventsOnly.task_state, undefined);
    assert.equal(eventsOnly.dag_state, undefined);
    assert.equal(eventsOnly.provider_attempt_events.at(-1).state, 'unknown');

    const changedPlan = {nodes: [{id: 'replacement', prompt: 'replacement plan', max_attempts: 1}]};
    const second = await s.tool('mission_start', {project_id: 'p', mission_id: 'uncertain-event-only', goal: 'g', plan: changedPlan});
    let secondStatus;
    if (second.job_id) {
      await waitForSettledJob(s, second.job_id, 'p', 'uncertain-event-only');
      secondStatus = await s.tool('mission_status_job', {job_id: second.job_id});
    } else {
      assert.equal(second.error?.code, 'mission_reconciliation_required', JSON.stringify(second));
      secondStatus = {status: 'failed', reason: second.error.code};
    }
    const after = await s.memory.getMission('p', 'uncertain-event-only');
    assert.deepEqual([secondStatus.status, secondStatus.reason], ['failed', 'mission_reconciliation_required']);
    assert.equal(calls, 1);
    assert.equal(after.task_state, undefined);
    assert.equal(after.dag_state, undefined);
    assert.deepEqual(after.provider_attempt_events, eventsOnly.provider_attempt_events);
  });

test('cancel does not wait forever for a provider that ignores abort and late output cannot overwrite uncertain state', async t => {
  let markStarted;
  let resolveProvider;
  const started = new Promise(resolve => { markStarted = resolve; });
  const s = await stack(t);
  await s.memory.startMission('p', 'uncooperative-provider', {goal: 'g'});
  const nodes = validatePlan({nodes: [{id: 'call', prompt: 'unknown outcome'}]});
  const hash = planHash(nodes);
  const controller = new AbortController();
  const job = {id: 'job-never-settles', project_id: 'p', mission_id: 'uncooperative-provider', goal: 'g', nodes,
    plan_hash: hash, dag: initialDagState(nodes, null, hash), controller, pauseRequested: false};
  const execution = runDag(job, {memory: s.memory, router: {delegate: () => {
    markStarted();
    return new Promise(resolve => { resolveProvider = resolve; });
  }}, stopError: () => new ToolError('cancelled', 'cancelled')});
  await started;
  controller.abort();
  await assert.rejects(execution, error => error.code === 'cancelled');
  assert.equal((await s.memory.getMission('p', 'uncooperative-provider')).task_state.tasks.call.state, 'uncertain');
  resolveProvider({content: 'late provider result'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await s.memory.getMission('p', 'uncooperative-provider')).task_state.tasks.call.state, 'uncertain');
});

test('cancelling an in-flight DAG dispatch records its effect as uncertain', async t => {
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000}, caller: (target, messages, {signal} = {}) => new Promise((resolve, reject) => {
    markStarted();
    signal?.addEventListener('abort', () => reject(new Error('provider request interrupted')), {once: true});
  })});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'cancel-in-flight', goal: 'g',
    plan: {nodes: [{id: 'write', prompt: 'possibly effectful dispatch'}]}});
  await started;
  await s.tool('mission_cancel', {job_id: job.job_id});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: job.job_id})).status));
  const state = await s.memory.getMission('p', 'cancel-in-flight');
  assert.equal((await s.tool('mission_status_job', {job_id: job.job_id})).status, 'cancelled');
  assert.equal(state.task_state.tasks.write.state, 'uncertain');
  assert.equal(state.task_state.tasks.write.error, 'effect_outcome_unknown');
  assert.deepEqual(state.provider_attempt_events.map(item => item.state), ['prepared', 'submitted', 'unknown']);
});
