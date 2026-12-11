import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {stack, entry, waitFor} from './helpers-410.js';
import {parseRateLimits, RoutingStats} from '../src/routing-stats.js';
import {validatePlan, planHash, initialDagState, runDag, assertDagTransition, TASK_ATTEMPT_LIMIT} from '../src/mission-dag.js';
import {assertMissionTaskTransition, TASK_TRANSITION_LIMIT} from '../src/mission-task-state.js';
import {assertJobTransition, jobStateForLoopStatus} from '../src/mission-job-state.js';
import {ToolError} from '../src/errors.js';

const registry = {fast: entry('fast'), slow: entry('slow'), paid: entry('paid', 'paid'), local: entry('local', 'local', 'local')};
const settled = s => ['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'paused'].includes(s);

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
  const s = await stack(t);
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
  assert.equal(validatePlan({nodes: [{id: 'a', prompt: 'x'}, {id: 'b', prompt: 'y', depends_on: ['a']}]}).length, 2);
});

test('DAG task state machine accepts runner transitions and rejects terminal reopens', () => {
  for (const [from, to] of [['pending', 'running'], ['pending', 'skipped'], ['running', 'pending'],
    ['running', 'done'], ['running', 'failed'], ['running', 'uncertain'], ['uncertain', 'uncertain'], ['done', 'done']]) {
    assertDagTransition(from, to);
  }
  for (const [from, to] of [['unknown', 'running'], ['pending', 'done'], ['done', 'running'],
    ['failed', 'pending'], ['skipped', 'running'], ['uncertain', 'running']]) {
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
    ['running', 'succeeded'], ['running', 'ready'], ['running', 'uncertain'], ['failed', 'failed']]) {
    assertMissionTaskTransition(from, to);
  }
  for (const [from, to] of [['succeeded', 'running'], ['failed', 'ready'], ['uncertain', 'succeeded'], ['blocked', 'succeeded']]) {
    assert.throws(() => assertMissionTaskTransition(from, to), error => error.code === 'invalid_task_state_transition');
  }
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
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: job.job_id})).status));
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

test('a mission graph runs independent nodes in parallel, passes dependency results and retries failures', async t => {
  let active = 0;
  let peak = 0;
  let flaky = 0;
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
    if (text.includes('Your task (tests)') && flaky++ < 2) throw Object.assign(new Error('prompt is too long'), {status: 413, effectOutcome: 'failed_before_effect'});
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
  assert.equal(status.status, 'awaiting_acceptance');
  assert.deepEqual(status.dag, {nodes: 3, done: 3, running: 0, pending: 0, failed: 0, skipped: 0});
  assert.ok(peak >= 2, 'api and ui ran at the same time');
  const testsPrompt = s.calls.filter(c => c.text.includes('Your task (tests)')).at(-1).text;
  assert.match(testsPrompt, /RESULT-OF-api/);
  assert.match(testsPrompt, /RESULT-OF-ui/);
  const state = await s.memory.getMission('p', 'dag');
  assert.deepEqual([state.dag_state.nodes.tests.status, state.dag_state.nodes.tests.attempts], ['done', 2]);
  assert.deepEqual([state.task_state.schema, state.task_state.tasks.tests.state, state.task_state.tasks.tests.attempts], [1, 'succeeded', 2]);
  assert.ok(state.task_state.checkpoint_version > 0);
  assert.ok(state.task_transitions.some(item => item.task_id === 'api' && item.from_state === 'running' && item.to_state === 'succeeded'));
  assert.ok(state.task_transitions.some(item => item.task_id === 'tests' && item.from_state === 'blocked' && item.to_state === 'ready'));
  assert.ok(state.task_transitions.some(item => item.task_id === 'tests' && item.from_state === 'running' && item.to_state === 'ready' && item.reason === 'attempt_failed_before_limit'));
  assert.deepEqual(state.task_transitions.filter(item => item.task_id === 'api').map(item => [item.from_state, item.to_state]),
    [[null, 'running'], ['running', 'succeeded']], 'parallel progress writes do not duplicate or rewind transitions');
  assert.ok(state.task_transitions.every(item => item.schema === 1 && item.actor === 'mission_dag' && item.plan_hash === state.task_state.plan_hash));
  assert.ok(state.task_transitions.every(item => !Object.hasOwn(item, 'prompt') && !Object.hasOwn(item, 'output') && !Object.hasOwn(item, 'token')));
  const testAttempts = state.task_attempts.filter(item => item.task_id === 'tests');
  assert.deepEqual(testAttempts.map(item => item.status), ['started', 'error_returned', 'started', 'returned']);
  assert.equal(new Set(testAttempts.filter(item => item.status === 'started').map(item => item.attempt_id)).size, 2);
  assert.ok(state.task_attempts.every(item => item.schema === 1 && item.actor === 'mission_dag' &&
    item.plan_hash === state.task_state.plan_hash && !Object.hasOwn(item, 'prompt') && !Object.hasOwn(item, 'output') && !Object.hasOwn(item, 'token')));
  assert.equal(state.task_state.job_id, undefined, 'logical task state is not attached to an execution job');
  assert.equal(state.task_state.plan_hash, state.dag_state.plan_hash);
  assert.deepEqual([state.job_state.schema, state.job_state.job_id, state.job_state.state], [1, job.job_id, 'awaiting_acceptance']);
  assert.equal(state.job_state.plan_hash, state.task_state.plan_hash);
  assert.equal(state.status, 'active', 'harness status untouched');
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
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: job.job_id})).status));
  const failed = await s.tool('mission_status_job', {job_id: job.job_id});
  assert.equal(failed.status, 'failed');
  assert.deepEqual(failed.failed_nodes.map(n => [n.id, n.status]), [['b', 'failed'], ['c', 'skipped']]);
  failB = false;
  calls.length = 0;
  const again = await s.tool('mission_start', {project_id: 'p', mission_id: 'r', goal: 'g', plan, resume_plan: true});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: again.job_id})).status), {attempts: 3000, delay: 10});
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
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: first.job_id})).status));
  assert.equal((await s.memory.getMission('p', 'terminal-task')).task_state.tasks.done.state, 'succeeded');

  const second = await s.tool('mission_start', {project_id: 'p', mission_id: 'terminal-task', goal: 'g', plan});
  await waitFor(async () => settled((await s.tool('mission_status_job', {job_id: second.job_id})).status));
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
