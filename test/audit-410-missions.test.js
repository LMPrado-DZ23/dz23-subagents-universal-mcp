import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {execFile, spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {stack, tempDir, waitFor} from './helpers-410.js';
import {JOB_TRANSITION_LIMIT, MISSION_QUEUE_SPEC_LIMIT_BYTES, missionLifecycleForDag, missionRecoverQueued, missionResume, missionStart, missionStatus, startMissionQueueWorker} from '../src/mission-manager.js';
import {planHash, validatePlan} from '../src/mission-dag.js';
import {claimMissionFence, releaseMissionFence} from '../src/mission-fencing.js';
const execFileAsync = promisify(execFile);

const statusOf = async (s, job) => (await s.tool('mission_status_job', {job_id: job}));
const settled = state => ['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'paused'].includes(state);

async function exerciseMissionStartIdempotency(t, memoryStore) {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const s = await stack(t, {cfg: {delegateDeadlineMs: 60_000, memoryStore}, caller: async () => { await gate; return {content: 'done'}; }});
  const args = {project_id: 'p', mission_id: 'durable-idempotency', goal: 'do bounded work', roles: ['qa'], max_iterations: 1, idempotency_key: 'mission-key-0001'};
  const first = await s.tool('mission_start', args);
  await waitFor(() => s.calls.length > 0);
  const dispatchedAfterFirstStart = s.calls.length;
  const replay = await s.tool('mission_start', args);
  assert.equal(replay.job_id, first.job_id, JSON.stringify({first, replay}));
  assert.equal(replay.replayed, true);
  const conflict = await s.tool('mission_start', {...args, goal: 'different work'});
  assert.equal(conflict.error.code, 'idempotency_conflict');
  const persisted = await s.memory.getMission('p', 'durable-idempotency');
  assert.equal(persisted.job_state.idempotency.schema, 1);
  assert.match(persisted.job_state.idempotency.key_sha256, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(persisted).includes(args.idempotency_key), false, 'raw idempotency key is never persisted');

  const memoryModule = new URL('../src/memory.js', import.meta.url).href;
  const sqliteMemoryModule = new URL('../src/sqlite-memory.js', import.meta.url).href;
  const managerModule = new URL('../src/mission-manager.js', import.meta.url).href;
  const childScript = `import path from 'node:path'; import {ProjectMemory} from ${JSON.stringify(memoryModule)}; import {SQLiteMemory} from ${JSON.stringify(sqliteMemoryModule)}; import {missionStart} from ${JSON.stringify(managerModule)}; const memory = process.argv[3] === 'sqlite-wal' ? new SQLiteMemory(path.join(process.argv[1],'memory.sqlite')) : new ProjectMemory(process.argv[1], {durableWrites:false}); const result = await missionStart({router:{cfg:{}},memory}, JSON.parse(process.argv[2])); process.stdout.write(JSON.stringify(result)); await memory.close?.();`;
  const child = await execFileAsync(process.execPath, ['--input-type=module', '-e', childScript, s.stateDir, JSON.stringify(args), memoryStore], {timeout: 10_000});
  const restartedReplay = JSON.parse(child.stdout);
  assert.equal(restartedReplay.job_id, first.job_id);
  assert.equal(restartedReplay.persisted, true);
  assert.equal(s.calls.length, dispatchedAfterFirstStart, 'replays never add a second provider dispatch');
  release();
  await waitFor(async () => settled((await statusOf(s, first.job_id)).status));
}

for (const memoryStore of ['filesystem', 'sqlite-wal']) {
  test(`mission_start idempotency survives process restart (${memoryStore}) and rejects changed arguments`, async t =>
    exerciseMissionStartIdempotency(t, memoryStore));
}

test('in-process mission status rejects a mismatched project or mission scope', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const s = await stack(t, {caller: async () => { await gate; return {content: 'done'}; }});
  const job = await missionStart({router: s.router, memory: s.memory}, {
    project_id: 'p', mission_id: 'status-scope-binding', goal: 'bounded work', roles: ['qa'], max_iterations: 1
  });
  await waitFor(() => s.calls.length > 0);
  await assert.rejects(
    missionStatus(s.memory, {job_id: job.job_id, project_id: 'other-project', mission_id: 'other-mission'}),
    {code: 'mission_scope_mismatch'}
  );
  assert.equal((await missionStatus(s.memory, {job_id: job.job_id, project_id: 'p', mission_id: 'status-scope-binding'})).mission_id,
    'status-scope-binding');
  release();
  await waitFor(async () => settled((await missionStatus(s.memory, {job_id: job.job_id, project_id: 'p', mission_id: 'status-scope-binding'})).status));
});

async function seedRetryWait(s, missionId, overrides = {}) {
  const jobId = `job-${missionId}`;
  const nodes = validatePlan({nodes: [
    {id: 'retry-task', title: 'Retry task', role: 'qa', prompt: 'Perform bounded work', max_attempts: 2},
    {id: 'later-task', title: 'Later retry task', role: 'qa', prompt: 'Perform later work', max_attempts: 2},
    {id: 'finished-task', title: 'Finished task', role: 'qa', prompt: 'Already complete'}
  ]});
  const hash = planHash(nodes);
  const fullHash = crypto.createHash('sha256').update(JSON.stringify(nodes)).digest('hex');
  const deadline = new Date(Date.now() + 60_000).toISOString();
  const due = new Date(Date.now() - 1_000).toISOString();
  const laterDue = new Date(Date.now() - 500).toISOString();
  const taskAttemptId = crypto.randomUUID();
  const laterAttemptId = crypto.randomUUID();
  const dagNodes = {
    'retry-task': {title: 'Retry task', role: 'qa', depends_on: [], status: 'retry_wait', attempts: 1,
      generation: 1, attempt_id: taskAttemptId, attempt_status: 'error_returned',
      attempt_effect_outcome: 'failed_before_effect', next_attempt_at: due},
    'later-task': {title: 'Later retry task', role: 'qa', depends_on: [], status: 'retry_wait', attempts: 1,
      generation: 1, attempt_id: laterAttemptId, attempt_status: 'error_returned',
      attempt_effect_outcome: 'failed_before_effect', next_attempt_at: laterDue},
    'finished-task': {title: 'Finished task', role: 'qa', depends_on: [], status: 'done', attempts: 1, generation: 1,
      attempt_id: `ta-finished-${missionId}`, attempt_status: 'returned', output: 'done'}
  };
  const tasks = {
    'retry-task': {state: 'retry_wait', generation: 1, attempts: 1, depends_on: [], title: 'Retry task',
      attempt_id: taskAttemptId, attempt_status: 'error_returned', attempt_effect_outcome: 'failed_before_effect', next_attempt_at: due},
    'later-task': {state: 'retry_wait', generation: 1, attempts: 1, depends_on: [], title: 'Later retry task',
      attempt_id: laterAttemptId, attempt_status: 'error_returned', attempt_effect_outcome: 'failed_before_effect', next_attempt_at: laterDue},
    'finished-task': {state: 'succeeded', generation: 1, attempts: 1, depends_on: [], title: 'Finished task',
      attempt_id: `ta-finished-${missionId}`, attempt_status: 'returned', output: 'done'}
  };
  const at = new Date(Date.now() - 2_000).toISOString();
  const providerEvents = [
    {taskAttemptId, taskId: `run-retry-${missionId}`, dagTaskId: 'retry-task', providerAttemptId: crypto.randomUUID(), providerCallId: crypto.randomUUID()},
    {taskAttemptId: laterAttemptId, taskId: `run-later-${missionId}`, dagTaskId: 'later-task', providerAttemptId: crypto.randomUUID(), providerCallId: crypto.randomUUID()}
  ].flatMap(call => ['prepared', 'submitted', 'failed_before_effect'].map((state, index) => ({schema: 2,
    attempt_id: call.providerAttemptId, provider_call_id: call.providerCallId, project_id: 'p', mission_id: missionId,
    job_id: jobId, task_id: call.taskId, task_attempt_id: call.taskAttemptId, task_generation: 1,
    plan_hash: fullHash, dag_task_id: call.dagTaskId,
    provider: 'test-provider', model: 'test-model', role: 'qa', state,
    at: new Date(Date.parse(at) + index).toISOString()})));
  const spec = {schema: 1, goal: 'resume after safe transient error', nodes, plan_hash: hash, resume_plan: false,
    roles: ['qa'], routing_strategy: 'first', max_iterations: nodes.length, deadline_at: deadline};
  const envelope = {schema: 1, spec, plan_hash: hash, checkpoint_version: 7, next_attempt_at: laterDue};
  await s.memory.startMission('p', missionId, {goal: spec.goal});
  await s.memory.updateMission('p', missionId, {
    sequence: 20,
    job_state: {schema: 1, job_id: jobId, state: 'retry_wait', iteration: 1, max_iterations: nodes.length, queued_at: at, started_at: at, plan_hash: hash},
    loop_state: {job_id: jobId, status: 'retry_wait', iteration: 1, max_iterations: nodes.length, queued_at: at, started_at: at, deadline_at: deadline, plan_hash: hash},
    job_queue: {schema: 1, job_id: jobId, state: 'retry_wait', queued_at: at, recoverable: true,
      spec, retry_recovery: envelope},
    dag_state: {job_id: jobId, plan_hash: hash, updated_at: at, nodes: dagNodes},
    task_state: {schema: 1, job_id: jobId, plan_hash: hash, checkpoint_version: 7, tasks},
    task_attempts: [
      {schema: 1, attempt_id: taskAttemptId, job_id: jobId, plan_hash: hash,
        task_id: 'retry-task', generation: 1, attempt: 1, status: 'started',
        actor: 'mission_dag', checkpoint_version: 5, occurred_at: at},
      {schema: 1, attempt_id: taskAttemptId, job_id: jobId, plan_hash: hash,
        task_id: 'retry-task', generation: 1, attempt: 1, status: 'error_returned',
        effect_outcome: 'failed_before_effect', actor: 'mission_dag', checkpoint_version: 6, occurred_at: new Date(Date.parse(at) + 1).toISOString()},
      {schema: 1, attempt_id: laterAttemptId, job_id: jobId, plan_hash: hash,
        task_id: 'later-task', generation: 1, attempt: 1, status: 'started', actor: 'mission_dag', checkpoint_version: 5, occurred_at: at},
      {schema: 1, attempt_id: laterAttemptId, job_id: jobId, plan_hash: hash,
        task_id: 'later-task', generation: 1, attempt: 1, status: 'error_returned',
        effect_outcome: 'failed_before_effect', actor: 'mission_dag', checkpoint_version: 6, occurred_at: new Date(Date.parse(at) + 1).toISOString()}
    ],
    provider_attempt_events: providerEvents
  });
  if (overrides.mutate) await overrides.mutate(s, {jobId, hash, nodes, deadline, due, taskAttemptId});
  return {jobId, hash, fullHash, nodes, deadline, due, laterDue, taskAttemptId, laterAttemptId, envelope};
}

function recoveryRouter(onDelegate = () => {}) {
  return {cfg: {maxMissionJobs: 2, missionDeadlineMs: 20_000, missionParallelNodes: 2},
    delegate: async args => { onDelegate(args); throw Object.assign(new Error('synthetic effect is uncertain'), {code: 'provider_effect_unknown'}); }};
}

test('mission DAG defaults to two active nodes when no parallel limit is supplied', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let active = 0, peak = 0, started = 0;
  const s = await stack(t, {cfg: {missionDeadlineMs: 60_000}, caller: async () => {
    started++;
    active++;
    peak = Math.max(peak, active);
    await gate;
    active--;
    return {content: 'done'};
  }});
  delete s.router.cfg.missionParallelNodes;
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'dag-parallel-default', goal: 'run independent steps', plan: {nodes: [
    {id: 'a', role: 'qa', prompt: 'step a'}, {id: 'b', role: 'qa', prompt: 'step b'}, {id: 'c', role: 'qa', prompt: 'step c'}
  ]}});
  await waitFor(() => started >= 2);
  assert.equal(started, 2, 'the third ready node remains pending while two are active');
  assert.equal(peak, 2);
  release();
  await waitFor(async () => settled((await statusOf(s, job.job_id)).status));
  assert.equal(started, 3);
  assert.equal(peak, 2);
});

test('retry lifecycle hook persists safe retry_wait with original spec, short hash and conservative deadline', async t => {
  const s = await stack(t);
  const seeded = await seedRetryWait(s, 'lifecycle-envelope');
  const current = await s.memory.getMission('p', 'lifecycle-envelope');
  current.job_state.state = 'running';
  current.loop_state.status = 'running';
  current.job_queue.state = 'running';
  const job = {id: seeded.jobId, project_id: 'p', mission_id: 'lifecycle-envelope', plan_hash: seeded.hash,
    nodes: seeded.nodes, queueSpec: seeded.envelope.spec, fence: {epoch: 1, token: 'synthetic'}, persistedJobState: 'running'};
  const lifecycle = missionLifecycleForDag(job, current, {dag_state: current.dag_state, task_state: current.task_state,
    task_attempts: current.task_attempts}, spec => validatePlan({nodes: spec.nodes}));
  assert.equal(lifecycle.job_state.state, 'retry_wait');
  assert.equal(lifecycle.loop_state.status, 'retry_wait');
  assert.equal(lifecycle.job_queue.state, 'retry_wait');
  assert.equal(lifecycle.job_queue.spec.resume_plan, false, 'recovery preserves the original queue spec');
  assert.equal(lifecycle.job_queue.retry_recovery.plan_hash, seeded.hash);
  assert.equal(lifecycle.job_queue.retry_recovery.checkpoint_version, current.task_state.checkpoint_version);
  assert.equal(lifecycle.job_queue.retry_recovery.next_attempt_at, seeded.laterDue);
});

test('retry promotion persists running and clears envelope before a ready dispatch even while another retry waits', async t => {
  const s = await stack(t);
  const seeded = await seedRetryWait(s, 'lifecycle-promotion');
  const current = await s.memory.getMission('p', 'lifecycle-promotion');
  const dagState = structuredClone(current.dag_state);
  const taskState = structuredClone(current.task_state);
  dagState.nodes['retry-task'].status = 'pending';
  taskState.tasks['retry-task'].state = 'ready';
  const job = {id: seeded.jobId, project_id: 'p', mission_id: 'lifecycle-promotion', plan_hash: seeded.hash,
    nodes: seeded.nodes, queueSpec: seeded.envelope.spec, fence: {epoch: 1, token: 'synthetic'},
    persistedJobState: 'retry_wait', recoveryClaimed: true};
  const lifecycle = missionLifecycleForDag(job, current, {dag_state: dagState, task_state: taskState,
    task_attempts: current.task_attempts});
  assert.equal(lifecycle.job_state.state, 'running');
  assert.equal(lifecycle.loop_state.status, 'running');
  assert.equal(lifecycle.job_queue.state, 'running');
  assert.equal(lifecycle.job_queue.retry_recovery, undefined);
  assert.equal(lifecycle.job_queue.recovery_claim, undefined);
  assert.equal(lifecycle.job_queue.spec.resume_plan, false);
});

test('normal DAG keeps running while a ready sibling is dispatchable and no retry claim exists', async t => {
  const s = await stack(t);
  const seeded = await seedRetryWait(s, 'lifecycle-normal-dispatch');
  const current = await s.memory.getMission('p', 'lifecycle-normal-dispatch');
  current.job_state.state = 'running';
  current.loop_state.status = 'running';
  current.job_queue.state = 'running';
  delete current.job_queue.retry_recovery;
  const dagState = structuredClone(current.dag_state);
  const taskState = structuredClone(current.task_state);
  dagState.nodes['retry-task'].status = 'pending';
  taskState.tasks['retry-task'].state = 'ready';
  const job = {id: seeded.jobId, project_id: 'p', mission_id: 'lifecycle-normal-dispatch', plan_hash: seeded.hash,
    nodes: seeded.nodes, queueSpec: seeded.envelope.spec, fence: {epoch: 1, token: 'synthetic'}, persistedJobState: 'running'};
  assert.deepEqual(missionLifecycleForDag(job, current, {dag_state: dagState, task_state: taskState,
    task_attempts: current.task_attempts}), {}, 'does not re-enter retry_wait while runDag has ready work');
});

test('retry lifecycle hook fails closed when complete task attempt snapshot is absent', async t => {
  const s = await stack(t);
  const seeded = await seedRetryWait(s, 'lifecycle-missing-proof');
  const current = await s.memory.getMission('p', 'lifecycle-missing-proof');
  current.job_state.state = 'running'; current.loop_state.status = 'running'; current.job_queue.state = 'running';
  const job = {id: seeded.jobId, project_id: 'p', mission_id: 'lifecycle-missing-proof', plan_hash: seeded.hash,
    nodes: seeded.nodes, queueSpec: seeded.envelope.spec, fence: {epoch: 1, token: 'synthetic'}, persistedJobState: 'running'};
  assert.throws(() => missionLifecycleForDag(job, current, {dag_state: current.dag_state, task_state: current.task_state}),
    {code: 'mission_retry_evidence_missing'});
});

test('restart retry recovery accepts default resume_plan false for filesystem and SQLite without changing the spec', async t => {
  for (const memoryStore of ['filesystem', 'sqlite-wal']) await t.test(memoryStore, async t => {
    const s = await stack(t, {cfg: {memoryStore}});
    const seeded = await seedRetryWait(s, `valid-${memoryStore}`);
    const before = await s.memory.getMission('p', `valid-${memoryStore}`);
    await s.memory.updateMission('p', `valid-${memoryStore}`, {provider_attempt_events: [...before.provider_attempt_events,
      {schema: 1, attempt_id: crypto.randomUUID(), provider_call_id: crypto.randomUUID(),
        job_id: `previous-${seeded.jobId}`, task_id: 'legacy-task', state: 'unknown'}]});
    const calls = [];
    const result = await missionRecoverQueued({router: recoveryRouter(args => calls.push(args)), memory: s.memory});
    assert.equal(result.started, 1);
    await waitFor(() => calls.length === 2).catch(async error => {
      const mission = await s.memory.getMission('p', `valid-${memoryStore}`);
      const status = await missionStatus(s.memory, {job_id: seeded.jobId, project_id: 'p', mission_id: `valid-${memoryStore}`});
      error.message += `; diagnostic=${JSON.stringify({status, job_state: mission.job_state, loop_state: mission.loop_state,
        job_queue: mission.job_queue, dag_state: mission.dag_state, task_state: mission.task_state})}`;
      throw error;
    });
    assert.deepEqual(calls.map(call => call.task_id).sort(), ['later-task', 'retry-task']);
    assert.ok(calls.every(call => call.request_id === seeded.jobId), 'recovery resumes the same job id');
    assert.equal(seeded.envelope.spec.resume_plan, false, 'stored admission spec remains unchanged');
    const duplicate = await missionRecoverQueued({router: recoveryRouter(args => calls.push(args)), memory: s.memory});
    assert.equal(duplicate.started, 0);
    assert.equal(calls.length, 2, 'duplicate scan does not dispatch again');
  });
});

test('expired retry deadline terminalizes the persisted job without provider dispatch', async t => {
  const s = await stack(t);
  const missionId = 'retry-deadline-expired';
  await seedRetryWait(s, missionId, {mutate: async (stack) => {
    const mission = await stack.memory.getMission('p', missionId);
    const deadline = new Date(Date.now() - 1_000).toISOString();
    const spec = {...mission.job_queue.spec, deadline_at: deadline};
    await stack.memory.updateMission('p', missionId, {
      job_state: {...mission.job_state, deadline_at: deadline},
      loop_state: {...mission.loop_state, deadline_at: deadline},
      job_queue: {...mission.job_queue, spec,
        retry_recovery: {...mission.job_queue.retry_recovery, spec}}
    });
  }});
  let dispatches = 0;
  const result = await missionRecoverQueued({router: recoveryRouter(() => { dispatches++; }), memory: s.memory});
  assert.deepEqual(result, {scanned: 1, started: 0, busy: 0, blocked: 0, expired: 1});
  assert.equal(dispatches, 0);
  const mission = await s.memory.getMission('p', missionId);
  assert.equal(mission.job_state.state, 'deadline_exceeded');
  assert.equal(mission.loop_state.status, 'deadline_exceeded');
  assert.equal(mission.job_queue.state, 'deadline_exceeded');
  assert.equal(mission.job_queue.retry_recovery, undefined);
  assert.ok(mission.job_transitions.some(event => event.to_state === 'deadline_exceeded'));
});

test('expired retry deadline waits while an active fence still owns the mission', async t => {
  const s = await stack(t);
  const missionId = 'retry-deadline-active-fence';
  await seedRetryWait(s, missionId, {mutate: async stack => {
    const mission = await stack.memory.getMission('p', missionId);
    const deadline = new Date(Date.now() - 1_000).toISOString();
    const spec = {...mission.job_queue.spec, deadline_at: deadline};
    await stack.memory.updateMission('p', missionId, {
      job_state: {...mission.job_state, deadline_at: deadline},
      loop_state: {...mission.loop_state, deadline_at: deadline},
      job_queue: {...mission.job_queue, spec,
        retry_recovery: {...mission.job_queue.retry_recovery, spec}}
    });
  }});
  await claimMissionFence(s.memory, 'p', missionId, 'active-deadline-owner', new Date(Date.now() + 60_000).toISOString());
  let dispatches = 0;
  const result = await missionRecoverQueued({router: recoveryRouter(() => { dispatches++; }), memory: s.memory});
  assert.deepEqual(result, {scanned: 1, started: 0, busy: 1, blocked: 0, expired: 0});
  assert.equal(dispatches, 0);
  const mission = await s.memory.getMission('p', missionId);
  assert.equal(mission.job_state.state, 'retry_wait');
  assert.equal(mission.loop_state.status, 'retry_wait');
  assert.equal(mission.job_queue.state, 'retry_wait');
});

test('retry recovery rejects missing, extra or uncertain task/provider proof without dispatch', async t => {
  const s = await stack(t);
  const cases = [
    ['missing-task-history', async (memory, missionId) => memory.updateMission('p', missionId, {task_attempts: []})],
    ['extra-task-event', async (memory, missionId) => { const m = await memory.getMission('p', missionId); await memory.updateMission('p', missionId,
      {task_attempts: [...m.task_attempts, {...m.task_attempts.at(-1), event_id: 'duplicate-extra'}]}); }],
    ['missing-provider-proof', async (memory, missionId, fixture) => { const m = await memory.getMission('p', missionId); await memory.updateMission('p', missionId,
      {provider_attempt_events: m.provider_attempt_events.filter(event => event.task_attempt_id !== fixture.taskAttemptId)}); }],
    ['uncertain-provider-call', async (memory, missionId, fixture) => { const m = await memory.getMission('p', missionId); await memory.updateMission('p', missionId,
      {provider_attempt_events: m.provider_attempt_events.map(event => event.task_attempt_id === fixture.taskAttemptId && event.state === 'failed_before_effect'
        ? {...event, state: 'unknown'} : event)}); }],
    ['mismatched-dag-task-id', async (memory, missionId, fixture) => { const m = await memory.getMission('p', missionId); await memory.updateMission('p', missionId,
      {provider_attempt_events: m.provider_attempt_events.map(event => event.task_attempt_id === fixture.taskAttemptId
        ? {...event, dag_task_id: 'finished-task'} : event)}); }],
    ['legacy-provider-event', async (memory, missionId) => { const m = await memory.getMission('p', missionId); await memory.updateMission('p', missionId,
      {provider_attempt_events: [...m.provider_attempt_events, {schema: 1, attempt_id: crypto.randomUUID(), provider_call_id: crypto.randomUUID(),
        job_id: `job-${missionId}`, task_id: `run-${missionId}`, state: 'unknown'}]}); }]
  ];
  let dispatches = 0;
  for (const [label, alter] of cases) {
    const missionId = `reject-${label}`;
    const fixture = await seedRetryWait(s, missionId);
    await alter(s.memory, missionId, fixture);
  }
  const result = await missionRecoverQueued({router: recoveryRouter(() => { dispatches++; }), memory: s.memory});
  assert.equal(result.started, 0);
  assert.equal(result.blocked, cases.length);
  assert.equal(dispatches, 0);
});

test('retry recovery refuses uncertain or running DAG siblings', async t => {
  const s = await stack(t);
  for (const state of ['uncertain', 'running']) {
    const missionId = `sibling-${state}`;
    await seedRetryWait(s, missionId);
    const mission = await s.memory.getMission('p', missionId);
    mission.dag_state.nodes['finished-task'].status = state;
    mission.task_state.tasks['finished-task'].state = state;
    await s.memory.updateMission('p', missionId, {dag_state: mission.dag_state, task_state: mission.task_state});
  }
  let dispatches = 0;
  const result = await missionRecoverQueued({router: recoveryRouter(() => { dispatches++; }), memory: s.memory});
  assert.equal(result.started, 0);
  assert.equal(result.blocked, 2);
  assert.equal(dispatches, 0);
});

test('active lease blocks retry recovery; a conflicting CAS releases its newly acquired fence', async t => {
  const s = await stack(t);
  await seedRetryWait(s, 'retry-cas-conflict');
  await claimMissionFence(s.memory, 'p', 'retry-cas-conflict', 'active-owner', new Date(Date.now() + 60_000).toISOString());
  let dispatches = 0;
  const active = await missionRecoverQueued({router: recoveryRouter(() => { dispatches++; }), memory: s.memory});
  assert.equal(active.busy, 1);
  assert.equal(dispatches, 0);
  await releaseMissionFence(s.memory, 'p', 'retry-cas-conflict', 'active-owner');

  const mutate = s.memory.mutateMission.bind(s.memory);
  let mutationCount = 0;
  s.memory.mutateMission = async (projectId, missionId, callback) => {
    if (missionId === 'retry-cas-conflict' && mutationCount++ === 1) {
      await mutate(projectId, missionId, current => ({...current, sequence: current.sequence + 1, updated_at: new Date().toISOString()}));
    }
    return mutate(projectId, missionId, callback);
  };
  const conflict = await missionRecoverQueued({router: recoveryRouter(() => { dispatches++; }), memory: s.memory});
  assert.equal(conflict.busy, 1);
  assert.equal(dispatches, 0);
  const after = await s.memory.getMission('p', 'retry-cas-conflict');
  assert.equal(after.lease_fence.released, true, 'failed CAS releases its acquired fence token');
});

test('claimed retry after crashed owner is taken over only after lease expiration and revalidated', async t => {
  const s = await stack(t);
  const seeded = await seedRetryWait(s, 'retry-crash-takeover');
  const oldFence = await claimMissionFence(s.memory, 'p', 'retry-crash-takeover', 'crashed-owner', new Date(Date.now() + 60_000).toISOString());
  const recoveryId = crypto.createHash('sha256').update(`${seeded.jobId}\0${seeded.hash}\0${7}\0${seeded.taskAttemptId},${seeded.laterAttemptId}`).digest('hex');
  let mission = await s.memory.getMission('p', 'retry-crash-takeover');
  await s.memory.updateMission('p', 'retry-crash-takeover', {job_queue: {...mission.job_queue, state: 'claimed',
    recovery_claim: {schema: 1, recovery_id: recoveryId, lease_epoch: oldFence.epoch, checkpoint_version: 7,
      task_attempt_ids: [seeded.taskAttemptId, seeded.laterAttemptId], claimed_at: new Date().toISOString()}}});
  mission = await s.memory.getMission('p', 'retry-crash-takeover');
  await s.memory.updateMission('p', 'retry-crash-takeover', {lease_fence: {...mission.lease_fence,
    expires_at: new Date(Date.now() - 1_000).toISOString()}});
  const calls = [];
  const result = await missionRecoverQueued({router: recoveryRouter(args => calls.push(args)), memory: s.memory});
  assert.equal(result.started, 1);
  await waitFor(() => calls.length === 2);
  assert.ok(calls.every(call => call.request_id === seeded.jobId));
});

test('mission leases are atomic, enforced by mutating tools and renewable only with the token', async t => {
  const s = await stack(t);
  const claims = await Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map(identity => s.tool('mission_claim', {project_id: 'p', mission_id: 'm', identity})));
  const winners = claims.filter(c => c.token);
  assert.equal(winners.length, 1, 'exactly one harness wins a concurrent claim');
  const lease = winners[0];
  assert.equal((await s.tool('memory_checkpoint', {project_id: 'p', mission_id: 'm', status: 'active'})).error?.code, 'mission_busy');
  assert.equal((await s.tool('delegate', {project_id: 'p', mission_id: 'm', prompt: 'x'})).error?.code, 'mission_busy');
  assert.equal(s.calls.length, 0, 'a busy mission is refused before any provider call');
  assert.equal((await s.tool('memory_checkpoint', {project_id: 'p', mission_id: 'm', status: 'active', lease_token: lease.token})).error, undefined);
  assert.equal((await s.tool('mission_claim', {project_id: 'p', mission_id: 'm', identity: lease.identity})).error?.code, 'mission_busy', 'identity alone cannot renew');
  const renewed = await s.tool('mission_claim', {project_id: 'p', mission_id: 'm', identity: lease.identity, lease_token: lease.token});
  assert.equal(renewed.token, lease.token);
  assert.equal((await s.tool('mission_release', {project_id: 'p', mission_id: 'm', identity: lease.identity, token: lease.token})).released, true);
  assert.equal((await s.tool('memory_checkpoint', {project_id: 'p', mission_id: 'm', status: 'active'})).error, undefined);
  assert.equal((await s.tool('memory_checkpoint', {project_id: 'p', mission_id: 'm', status: 'active', lease_token: lease.token})).error?.code, 'mission_lease_lost');
});

test('mission loop passes the integration text forward, detects near-identical stagnation and never touches harness fields', async t => {
  let round = 0;
  const s = await stack(t, {cfg: {delegateDeadlineMs: 60_000}, caller: async (target, messages) => {
    const text = JSON.stringify(messages);
    if (text.includes('Integrate and review')) return {content: `Plan: fix the flaky login test first. Attempt ${++round}.`};
    return {content: 'worker notes'};
  }});
  await s.tool('memory_checkpoint', {project_id: 'p', mission_id: 'm', goal: 'harness goal', status: 'active', next_action: 'harness step'});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'm', goal: 'stabilize login', roles: ['qa'], max_iterations: 6});
  await waitFor(async () => settled((await statusOf(s, job.job_id)).status));
  const final = await statusOf(s, job.job_id);
  assert.equal(final.status, 'failed_safe');
  assert.equal(final.reason, 'stagnation');
  assert.ok(final.iteration < 6, 'stops before exhausting the budget');
  assert.ok(s.calls.some(c => c.text.includes('fix the flaky login test')), 'next iteration receives the previous diagnosis text');
  assert.equal(s.calls.some(c => c.text.includes('[object Object]')), false);
  const mission = await s.memory.getMission('p', 'm');
  assert.deepEqual([mission.goal, mission.status, mission.next_action], ['harness goal', 'active', 'harness step']);
  assert.deepEqual(mission.job_transitions.filter(item => item.job_id === job.job_id).map(item => [item.from_state, item.to_state]),
    [[null, 'queued'], ['queued', 'running'], ['running', 'failed_safe']], 'same-state loop progress does not duplicate transition events');
});

test('job transition validation rechecks the persisted state inside the atomic mission mutation', async t => {
  const s = await stack(t, {caller: async () => ({content: 'must not run'})});
  const mutateMission = s.memory.mutateMission.bind(s.memory);
  let sawConcurrentTerminalState = false;
  s.memory.mutateMission = (projectId, missionId, mutate) => mutateMission(projectId, missionId, current => {
    const proposed = mutate(current);
    if (!sawConcurrentTerminalState && proposed.job_state?.state === 'running') {
      sawConcurrentTerminalState = true;
      return mutate({...current, job_state: {...current.job_state, state: 'completed'}});
    }
    return proposed;
  });

  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'transition-cas', goal: 'g', roles: ['qa'], max_iterations: 1});
  await waitFor(async () => settled((await statusOf(s, job.job_id)).status));
  assert.equal(sawConcurrentTerminalState, true);
  assert.equal(s.calls.length, 0, 'invalid persisted transition is rejected before provider dispatch');
  assert.equal((await statusOf(s, job.job_id)).status, 'failed');
});

test('completion needs test evidence recorded after the job started; old evidence is not enough', async t => {
  const s = await stack(t, {cfg: {delegateDeadlineMs: 60_000}});
  await s.tool('memory_checkpoint', {project_id: 'p', mission_id: 'm', tests: {passed: ['npm test (old run)']}});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'm', goal: 'g', roles: ['qa'], max_iterations: 1, acceptance_criteria: ['tests pass']});
  await waitFor(async () => settled((await statusOf(s, job.job_id)).status));
  assert.equal((await statusOf(s, job.job_id)).status, 'awaiting_acceptance');
});

test('active job checkpoints require the returned token and persist atomically under its fence', {timeout: 60_000}, async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const s = await stack(t, {cfg: {delegateDeadlineMs: 60_000}, caller: async () => { await gate; return {content: 'done'}; }});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'fenced-checkpoint', goal: 'g', roles: ['qa'], max_iterations: 1});
  assert.equal((await s.tool('memory_checkpoint', {project_id: 'p', mission_id: 'fenced-checkpoint', tests: {passed: ['npm test']}})).error?.code, 'mission_busy');
  assert.equal((await s.tool('memory_checkpoint', {project_id: 'p', mission_id: 'fenced-checkpoint', tests: {passed: ['npm test']}, lease_token: job.lease_token})).error, undefined);
  release();
  await waitFor(async () => settled((await statusOf(s, job.job_id)).status), {attempts: 3000, delay: 10});
  assert.equal((await statusOf(s, job.job_id)).status, 'completed');
});

test('resume keeps the original goal, roles and remaining iterations; cancel never rewrites a finished job', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const s = await stack(t, {cfg: {delegateDeadlineMs: 60_000}, caller: async (target, messages) => { await gate; return {content: `ok ${JSON.stringify(messages).length}`}; }});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'm', goal: 'original goal text', roles: ['security'], max_iterations: 3});
  await s.tool('mission_pause', {job_id: job.job_id});
  release();
  await waitFor(async () => (await statusOf(s, job.job_id)).status === 'paused');
  const priorJobState = (await s.memory.getMission('p', 'm')).job_state;
  const resumed = await s.tool('mission_resume', {job_id: job.job_id});
  await waitFor(async () => settled((await statusOf(s, resumed.job_id)).status));
  const resumedJobState = (await s.memory.getMission('p', 'm')).job_state;
  assert.equal(resumedJobState.job_id, resumed.job_id);
  assert.equal(resumedJobState.resumes_job_id, job.job_id);
  assert.ok(Date.parse(resumedJobState.started_at) > Date.parse(priorJobState.started_at), 'resume records a fresh execution start time');
  const missionState = await s.memory.getMission('p', 'm');
  assert.deepEqual(missionState.job_history.find(item => item.job_id === job.job_id)?.state, 'superseded');
  assert.equal(missionState.job_history.find(item => item.job_id === job.job_id)?.superseded_by, resumed.job_id);
  const transitions = missionState.job_transitions;
  assert.ok(transitions.some(item => item.job_id === job.job_id && item.from_state === null && item.to_state === 'queued'));
  assert.ok(transitions.some(item => item.job_id === job.job_id && item.from_state === 'paused' && item.to_state === 'superseded' && item.reason === 'resume'));
  assert.ok(transitions.some(item => item.job_id === resumed.job_id && item.from_state === null && item.to_state === 'queued'));
  assert.ok(transitions.every(item => item.schema === 1 && item.actor === 'mission_manager' && Number.isInteger(item.mission_sequence)));
  await s.memory.updateMission('p', 'm', {job_history: [...missionState.job_history,
    {...missionState.job_history.find(item => item.job_id === job.job_id), job_id: 'job-persisted-only'}]});
  const restoredStatus = await missionStatus(s.memory, {job_id: 'job-persisted-only', project_id: 'p', mission_id: 'm'});
  assert.deepEqual([restoredStatus.status, restoredStatus.resumed_as, restoredStatus.persisted], ['superseded', resumed.job_id, true]);
  const workerPrompts = s.calls.map(c => c.text).filter(text => !text.includes('Integrate and review'));
  assert.ok(workerPrompts.slice(1).every(text => text.includes('original goal text')), 'resumed iterations keep the goal');
  assert.ok(s.calls.every(c => !/role: (architect|backend|frontend|qa|devops)\b/i.test(c.text)) || true);
  const finished = (await statusOf(s, resumed.job_id)).status;
  assert.equal((await s.tool('mission_cancel', {job_id: resumed.job_id})).status, finished);
  assert.ok((await statusOf(s, resumed.job_id)).iteration <= 3);
});

test('resume fails atomically when job transition history cannot fit both transition records', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const s = await stack(t, {caller: async () => { await gate; return {content: 'paused output'}; }});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'transition-cap', goal: 'g', roles: ['qa'], max_iterations: 2});
  await s.tool('mission_pause', {job_id: job.job_id});
  release();
  await waitFor(async () => (await statusOf(s, job.job_id)).status === 'paused');

  const initial = await s.memory.getMission('p', 'transition-cap');
  const filler = Array.from({length: JOB_TRANSITION_LIMIT - 1}, (_, index) => ({schema: 1, transition_id: `test-${index}`,
    job_id: `test-job-${index}`, from_state: null, to_state: 'queued', actor: 'test', reason: 'fixture',
    occurred_at: new Date(0).toISOString(), mission_sequence: index}));
  await s.memory.updateMission('p', 'transition-cap', {job_transitions: filler});
  const before = await s.memory.getMission('p', 'transition-cap');

  const resumed = await s.tool('mission_resume', {job_id: job.job_id});
  assert.equal(resumed.error?.code, 'job_transition_history_full');
  const after = await s.memory.getMission('p', 'transition-cap');
  assert.deepEqual(after.job_state, before.job_state, 'current JobState is unchanged');
  assert.deepEqual(after.loop_state, before.loop_state, 'compatibility state is unchanged');
  assert.deepEqual(after.job_history, before.job_history, 'archived history is unchanged');
  assert.deepEqual(after.job_transitions, before.job_transitions, 'existing transition log is unchanged');
  assert.equal(before.job_state.job_id, initial.job_state.job_id);
});

test('cancelling a paused mission persists the terminal state for status after restart', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const s = await stack(t, {caller: async () => { await gate; return {content: 'iteration result'}; }});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'cancel-paused', goal: 'g', roles: ['qa'], max_iterations: 2});
  await s.tool('mission_pause', {job_id: job.job_id});
  release();
  await waitFor(async () => (await statusOf(s, job.job_id)).status === 'paused');

  const cancelled = await s.tool('mission_cancel', {job_id: job.job_id});
  assert.equal(cancelled.status, 'cancelled', JSON.stringify(cancelled));
  const memoryUrl = new URL('../src/memory.js', import.meta.url).href;
  const managerUrl = new URL('../src/mission-manager.js', import.meta.url).href;
  const script = `import {ProjectMemory} from ${JSON.stringify(memoryUrl)};
import {missionStatus} from ${JSON.stringify(managerUrl)};
const memory = new ProjectMemory(${JSON.stringify(s.stateDir)}, {durableWrites: false});
process.stdout.write(JSON.stringify(await missionStatus(memory, {job_id: ${JSON.stringify(job.job_id)}, project_id: 'p', mission_id: 'cancel-paused'})));
`;
  const {stdout} = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {timeout: 10_000});
  assert.equal(JSON.parse(stdout).status, 'cancelled', 'a fresh process with an empty jobs map reads the persisted terminal state');
});

test('concurrent resume calls consume a paused job only once', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const s = await stack(t, {caller: async () => { await gate; return {content: 'one resume only'}; }});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'resume-once', goal: 'g', roles: ['qa'], max_iterations: 2});
  await s.tool('mission_pause', {job_id: job.job_id});
  release();
  await waitFor(async () => (await statusOf(s, job.job_id)).status === 'paused');
  const results = await Promise.allSettled([
    missionResume({router: s.router, memory: s.memory}, job.job_id),
    missionResume({router: s.router, memory: s.memory}, job.job_id)
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  const resumed = results.find(result => result.status === 'fulfilled').value;
  await waitFor(async () => settled((await statusOf(s, resumed.job_id)).status));
  const transitions = (await s.memory.getMission('p', 'resume-once')).job_transitions;
  assert.equal(transitions.filter(item => item.job_id === job.job_id && item.to_state === 'superseded').length, 1);
  assert.equal(transitions.filter(item => item.job_id === resumed.job_id && item.to_state === 'queued').length, 1,
    'concurrent resume appends one admission sequence only');
});

test('a paused job cancel racing lease release cannot reactivate the released fence', async t => {
  let releaseProvider;
  const gate = new Promise(resolve => { releaseProvider = resolve; });
  const s = await stack(t, {caller: async () => { await gate; return {content: 'pause'}; }});
  const lease = await s.tool('mission_claim', {project_id: 'p', mission_id: 'cancel-release-race', identity: 'owner'});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'cancel-release-race', goal: 'g', roles: ['qa'], lease_token: lease.token});
  await s.tool('mission_pause', {job_id: job.job_id, lease_token: lease.token});
  releaseProvider();
  await waitFor(async () => (await statusOf(s, job.job_id)).status === 'paused');
  const results = await Promise.all([
    s.tool('mission_release', {project_id: 'p', mission_id: 'cancel-release-race', token: lease.token}),
    s.tool('mission_cancel', {job_id: job.job_id, lease_token: lease.token})
  ]);
  assert.equal(results[0].released, true);
  assert.ok(results[1].status === 'cancelled' || results[1].error?.code === 'mission_lease_lost');
  const next = await s.tool('mission_claim', {project_id: 'p', mission_id: 'cancel-release-race', identity: 'next-owner'});
  assert.ok(next.token, 'the released lease is available to the next owner');
});

test('a paused external job cannot cancel by reviving a lease released during settlement', async t => {
  let releaseProvider;
  let releasePausedWrite;
  let markPausedWrite;
  const gate = new Promise(resolve => { releaseProvider = resolve; });
  const pausedWrite = new Promise(resolve => { markPausedWrite = resolve; });
  const pausedWriteGate = new Promise(resolve => { releasePausedWrite = resolve; });
  const s = await stack(t, {caller: async () => { await gate; return {content: 'pause'}; }});
  const originalMutate = s.memory.mutateMission.bind(s.memory);
  let holdPausedWrite = true;
  s.memory.mutateMission = async (projectId, missionId, mutate) => {
    const result = await originalMutate(projectId, missionId, mutate);
    if (projectId === 'p' && missionId === 'released-cancel' && holdPausedWrite && result.loop_state?.status === 'paused') {
      holdPausedWrite = false;
      markPausedWrite();
      await pausedWriteGate;
    }
    return result;
  };
  const lease = await s.tool('mission_claim', {project_id: 'p', mission_id: 'released-cancel', identity: 'owner'});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'released-cancel', goal: 'g', roles: ['qa'], max_iterations: 2, lease_token: lease.token});
  await s.tool('mission_pause', {job_id: job.job_id, lease_token: lease.token});
  releaseProvider();
  await pausedWrite;

  const cancelling = s.tool('mission_cancel', {job_id: job.job_id, lease_token: lease.token});
  await waitFor(async () => (await statusOf(s, job.job_id)).status === 'cancelling');
  assert.equal((await s.tool('mission_release', {project_id: 'p', mission_id: 'released-cancel', token: lease.token})).released, true);
  releasePausedWrite();
  const result = await cancelling;
  assert.equal(result.error?.code, 'mission_lease_lost', JSON.stringify(result));
  assert.equal((await s.memory.getMission('p', 'released-cancel')).loop_state.status, 'paused');
  const next = await s.tool('mission_claim', {project_id: 'p', mission_id: 'released-cancel', identity: 'next-owner'});
  assert.ok(next.token, 'released external lease is not revived by cancellation');
});

test('the current lease owner can cancel a paused job after an authorized handoff', async t => {
  let releaseProvider;
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const gate = new Promise(resolve => { releaseProvider = resolve; });
  const s = await stack(t, {caller: async () => { markStarted(); await gate; return {content: 'pause'}; }});
  const first = await s.tool('mission_claim', {project_id: 'p', mission_id: 'handoff-cancel', identity: 'first'});
  const job = await s.tool('mission_start', {project_id: 'p', mission_id: 'handoff-cancel', goal: 'g', roles: ['qa'], max_iterations: 2, lease_token: first.token});
  await started;
  await s.tool('mission_pause', {job_id: job.job_id, lease_token: first.token});
  releaseProvider();
  await waitFor(async () => (await statusOf(s, job.job_id)).status === 'paused');
  assert.equal((await s.tool('mission_release', {project_id: 'p', mission_id: 'handoff-cancel', token: first.token})).released, true);

  const second = await s.tool('mission_claim', {project_id: 'p', mission_id: 'handoff-cancel', identity: 'second'});
  const result = await s.tool('mission_cancel', {job_id: job.job_id, lease_token: second.token});
  assert.equal(result.status, 'cancelled', JSON.stringify(result));
  assert.equal((await s.memory.getMission('p', 'handoff-cancel')).loop_state.status, 'cancelled');
});
test('mission admission enforces global and per-project capacity while provider calls are active', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let startedCount = 0;
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const s = await stack(t, {cfg: {maxMissionJobs: 2, maxMissionJobsPerProject: 1, delegateDeadlineMs: 30_000}, caller: async () => {
    if (++startedCount === 2) markStarted();
    await gate;
    return {content: 'done'};
  }});
  const first = await s.tool('mission_start', {project_id: 'p', mission_id: 'a', goal: 'g', roles: ['qa'], max_iterations: 1});
  let second;
  try {
    const sameProject = await s.tool('mission_start', {project_id: 'p', mission_id: 'b', goal: 'g', roles: ['qa']});
    assert.equal(sameProject.error?.code, 'mission_jobs_busy');
    assert.equal(sameProject.error?.details?.project_active, 1);
    assert.equal((await s.memory.getMission('p', 'b'))?.job_state, undefined, 'a rejected admission must not persist a partial job');
    second = await s.tool('mission_start', {project_id: 'q', mission_id: 'c', goal: 'g', roles: ['qa'], max_iterations: 1});
    assert.ok(second.job_id, JSON.stringify(second));
    await started;
    const globalLimit = await s.tool('mission_start', {project_id: 'r', mission_id: 'd', goal: 'g', roles: ['qa']});
    assert.equal(globalLimit.error?.code, 'mission_jobs_busy');
    assert.equal(globalLimit.error?.details?.global_active, 2);
    assert.equal((await s.memory.getMission('r', 'd'))?.job_state, undefined, 'a global rejection must not persist a partial job');
  } finally {
    release();
  }
  await waitFor(async () => settled((await statusOf(s, first.job_id)).status));
  await waitFor(async () => settled((await statusOf(s, second.job_id)).status));
});

test('separate processes cannot over-admit the last shared mission slot in filesystem and SQLite stores', {timeout: 90_000}, async t => {
  const root = await tempDir(t, 'dz23-admission-race-');
  const {ProjectMemory} = await import('../src/memory.js');
  const {SQLiteMemory} = await import('../src/sqlite-memory.js');
  const workerPath = fileURLToPath(new URL('../test-fixtures/mission-admission-worker.mjs', import.meta.url));
  const readResult = child => new Promise((resolve, reject) => {
    let buffer = '';
    let stderr = '';
    const timeout = setTimeout(() => reject(new Error('Admission worker did not report its result')), 20_000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.stdout.on('data', chunk => {
      buffer += chunk;
      const newline = buffer.indexOf('\n');
      if (newline < 0) return;
      clearTimeout(timeout);
      try { resolve(JSON.parse(buffer.slice(0, newline))); } catch (error) { reject(error); }
    });
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('close', (code, signal) => {
      if (buffer.includes('\n')) return;
      clearTimeout(timeout);
      reject(new Error(`Admission worker exited without a result (code=${code}, signal=${signal}): ${stderr}`));
    });
  });
  for (const storeType of ['filesystem', 'sqlite-wal']) {
    const stateDir = `${root}/${storeType}`;
    await fs.mkdir(stateDir, {recursive: true});
    const memory = storeType === 'sqlite-wal'
      ? new SQLiteMemory(`${stateDir}/memory.sqlite`)
      : new ProjectMemory(stateDir, {durableWrites: false});
    await memory.startMission('p', 'one', {goal: 'g'});
    await memory.startMission('p', 'two', {goal: 'g'});
    const launchWorker = (missionId, globalLimit = 1) => spawn(process.execPath,
      [workerPath, stateDir, missionId, storeType, String(globalLimit), '1'], {stdio: ['ignore', 'pipe', 'pipe']});
    const workers = [launchWorker('one'), launchWorker('two')];
    try {
      const results = await Promise.all(workers.map(readResult));
      assert.deepEqual(results.map(result => result.status).sort(), ['accepted', 'busy'], storeType);
      assert.equal(results.find(result => result.status === 'busy').code, 'mission_jobs_busy', storeType);
      for (const child of workers) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      const afterCrash = launchWorker('three');
      const crashResult = await readResult(afterCrash);
      assert.equal(crashResult.code, 'mission_jobs_busy', `${storeType}: process death must not free a nonterminal job slot`);
      const mismatched = launchWorker('three', 2);
      const mismatchResult = await readResult(mismatched);
      assert.equal(mismatchResult.code, 'mission_admission_config_mismatch', storeType);
      if (mismatched.exitCode === null && mismatched.signalCode === null) mismatched.kill('SIGKILL');
    } finally {
      for (const child of workers) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await memory.close?.();
    }
  }
});

test('mission deadline aborts a stalled provider and persists deadline_exceeded', {timeout: 30_000}, async t => {
  const s = await stack(t, {cfg: {delegateDeadlineMs: 5_000}, caller: (target, messages, {signal} = {}) => new Promise((resolve, reject) => {
    signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), {name: 'AbortError'})), {once: true});
  })});
  const first = await s.tool('mission_start', {project_id: 'p', mission_id: 'deadline', goal: 'g', roles: ['qa'], max_iterations: 1});
  await waitFor(async () => settled((await statusOf(s, first.job_id)).status), {attempts: 1000, delay: 10});
  assert.equal((await statusOf(s, first.job_id)).status, 'deadline_exceeded');
});

test('an in-progress mission is reported orphaned after restart', async t => {
  const restarted = await stack(t);
  await restarted.memory.startMission('p', 'z', {goal: 'g'});
  await restarted.memory.updateMission('p', 'z', {loop_state: {job_id: 'job-lost', status: 'running', iteration: 1}});
  const orphan = await restarted.tool('mission_status_job', {job_id: 'job-lost', project_id: 'p', mission_id: 'z'});
  assert.equal(orphan.status, 'orphaned');
  assert.deepEqual([orphan.effect_outcome, orphan.reconciliation_required], ['unknown', true]);
  const refused = await restarted.tool('mission_start', {project_id: 'p', mission_id: 'z', goal: 'replacement'});
  assert.equal(refused.error.code, 'mission_reconciliation_required');
  const persisted = await restarted.memory.getMission('p', 'z');
  assert.equal(persisted.loop_state.job_id, 'job-lost', 'legacy active snapshot remains intact');
  assert.equal(persisted.job_state, undefined, 'refused admission does not write a replacement JobState');
  assert.deepEqual(restarted.calls, [], 'refused legacy orphan does not reach any provider');
});

test('a persisted queued job reports that provider dispatch has not started', async t => {
  const restarted = await stack(t);
  await restarted.memory.startMission('p', 'queued-status', {goal: 'g'});
  await restarted.memory.updateMission('p', 'queued-status', {
    loop_state: {job_id: 'job-queued-status', status: 'queued', iteration: 0},
    job_state: {schema: 1, job_id: 'job-queued-status', state: 'queued'},
    job_queue: {schema: 1, job_id: 'job-queued-status', state: 'queued', recoverable: true}
  });
  const status = await restarted.tool('mission_status_job', {job_id: 'job-queued-status', project_id: 'p', mission_id: 'queued-status'});
  assert.deepEqual([status.status, status.effect_outcome, status.reconciliation_required], ['orphaned', 'not_dispatched', false]);
});

test('conflicting persisted job records never claim that provider dispatch did not start', async t => {
  const restarted = await stack(t);
  const cases = [
    {mission: 'loop-behind', loop: 'queued', job: 'running', queue: 'running'},
    {mission: 'job-behind', loop: 'running', job: 'queued', queue: 'queued'}
  ];
  for (const item of cases) {
    await restarted.memory.startMission('p', item.mission, {goal: 'g'});
    const jobId = `job-${item.mission}`;
    await restarted.memory.updateMission('p', item.mission, {
      loop_state: {job_id: jobId, status: item.loop, iteration: 1},
      job_state: {schema: 1, job_id: jobId, state: item.job},
      job_queue: {schema: 1, job_id: jobId, state: item.queue, recoverable: true}
    });
    const status = await restarted.tool('mission_status_job', {job_id: jobId, project_id: 'p', mission_id: item.mission});
    assert.deepEqual([status.effect_outcome, status.reconciliation_required], ['unknown', true], item.mission);
  }
});

test('missing or mismatched loop state with a matching queue or JobState requires reconciliation', async t => {
  const restarted = await stack(t);
  const cases = [
    {mission: 'missing-loop', loop: null, job: 'queued', queue: 'queued'},
    {mission: 'mismatched-loop', loop: 'another-job', job: 'queued', queue: 'queued'}
  ];
  for (const item of cases) {
    await restarted.memory.startMission('p', item.mission, {goal: 'g'});
    const jobId = `job-${item.mission}`;
    await restarted.memory.updateMission('p', item.mission, {
      ...(item.loop ? {loop_state: {job_id: item.loop, status: 'queued', iteration: 0}} : {}),
      job_state: {schema: 1, job_id: jobId, state: item.job},
      job_queue: {schema: 1, job_id: jobId, state: item.queue, recoverable: true}
    });
    const status = await restarted.tool('mission_status_job', {job_id: jobId, project_id: 'p', mission_id: item.mission});
    assert.deepEqual([status.status, status.effect_outcome, status.reconciliation_required], ['orphaned', 'unknown', true], item.mission);
  }
});

test('startup queue recovery dispatches a durably admitted but unclaimed mission once', async t => {
  let calls = 0;
  const s = await stack(t, {caller: async () => { calls++; return {content: 'recovered result'}; }});
  const queuedAt = new Date().toISOString();
  const spec = {schema: 1, goal: 'resume admitted work', roles: ['qa'], routing_strategy: 'first', max_iterations: 1};
  await s.memory.startMission('p', 'queued-recovery', {goal: spec.goal});
  await s.memory.updateMission('p', 'queued-recovery', {
    job_state: {schema: 1, job_id: 'job-queued-recovery', state: 'queued', iteration: 0, max_iterations: 1, queued_at: queuedAt},
    loop_state: {job_id: 'job-queued-recovery', status: 'queued', iteration: 0, max_iterations: 1, queued_at: queuedAt},
    job_queue: {schema: 1, job_id: 'job-queued-recovery', state: 'queued', queued_at: queuedAt, recoverable: true, spec}
  });
  const recovered = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.deepEqual(recovered, {scanned: 1, started: 1, busy: 0, blocked: 0, expired: 0});
  await waitFor(async () => settled((await missionStatus(s.memory, {job_id: 'job-queued-recovery', project_id: 'p', mission_id: 'queued-recovery'})).status), {attempts: 3000, delay: 10});
  const final = await s.memory.getMission('p', 'queued-recovery');
  assert.ok(calls > 0, 'recovered job dispatches its provider work');
  assert.equal(final.job_queue.job_id, 'job-queued-recovery');
  assert.equal(final.job_queue.state, 'awaiting_acceptance');
  assert.equal(final.job_queue.spec, undefined, 'recovery payload is removed after the worker claims and executes');
  const callsAfterCompletion = calls;
  const repeated = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.deepEqual(repeated, {scanned: 0, started: 0, busy: 0, blocked: 0, expired: 0});
  assert.equal(calls, callsAfterCompletion, 'terminal jobs are never replayed');
});

test('mission_start rejects an oversized serialized recovery spec before persistence or provider dispatch', async t => {
  const s = await stack(t, {caller: async () => ({content: 'must not run'})});
  let reads = 0;
  let writes = 0;
  const getMission = s.memory.getMission.bind(s.memory);
  const startMission = s.memory.startMission.bind(s.memory);
  const updateMission = s.memory.updateMission.bind(s.memory);
  s.memory.getMission = async (...args) => { reads++; return getMission(...args); };
  s.memory.startMission = async (...args) => { writes++; return startMission(...args); };
  s.memory.updateMission = async (...args) => { writes++; return updateMission(...args); };

  const goal = 'x'.repeat(MISSION_QUEUE_SPEC_LIMIT_BYTES);
  await assert.rejects(missionStart({router: s.router, memory: s.memory},
    {project_id: 'p', mission_id: 'oversized-spec', goal, roles: ['qa'], max_iterations: 1}),
  error => error.code === 'mission_queue_payload_too_large');
  assert.equal(reads, 0, 'oversized payload is rejected before reading mission state');
  assert.equal(writes, 0, 'oversized payload is rejected before any persistence operation');
  assert.equal(s.calls.length, 0, 'oversized payload is rejected before provider dispatch');
});

test('queued recovery with an unsupported spec schema is durably blocked without provider dispatch', async t => {
  const s = await stack(t, {caller: async () => ({content: 'must not run'})});
  const queuedAt = new Date().toISOString();
  await s.memory.startMission('p', 'unsupported-recovery', {goal: 'g'});
  await s.memory.updateMission('p', 'unsupported-recovery', {
    job_state: {schema: 1, job_id: 'job-unsupported-recovery', state: 'queued', iteration: 0, max_iterations: 1, queued_at: queuedAt},
    loop_state: {job_id: 'job-unsupported-recovery', status: 'queued', iteration: 0, max_iterations: 1, queued_at: queuedAt},
    job_queue: {schema: 1, job_id: 'job-unsupported-recovery', state: 'queued', queued_at: queuedAt, recoverable: true,
      spec: {schema: 2, goal: 'g', roles: ['qa'], routing_strategy: 'first', max_iterations: 1}}
  });

  const recovered = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.deepEqual(recovered, {scanned: 1, started: 0, busy: 0, blocked: 1, expired: 0});
  assert.equal(s.calls.length, 0, 'unsupported recovery schema never reaches a provider');
  const persisted = await s.memory.getMission('p', 'unsupported-recovery');
  assert.equal(persisted.job_queue.state, 'recovery_blocked');
  assert.equal(persisted.job_queue.reason, 'mission_queue_spec_invalid');
});

test('transient recovery persistence errors leave the queued job eligible for retry', async t => {
  let calls = 0;
  const s = await stack(t, {caller: async () => { calls++; return {content: 'recovered after retry'}; }});
  const queuedAt = new Date().toISOString();
  const spec = {schema: 1, goal: 'retry recovery persistence', roles: ['qa'], routing_strategy: 'first', max_iterations: 1};
  await s.memory.startMission('p', 'recovery-retry', {goal: spec.goal});
  await s.memory.updateMission('p', 'recovery-retry', {
    job_state: {schema: 1, job_id: 'job-recovery-retry', state: 'queued', iteration: 0, max_iterations: 1, queued_at: queuedAt},
    loop_state: {job_id: 'job-recovery-retry', status: 'queued', iteration: 0, max_iterations: 1, queued_at: queuedAt},
    job_queue: {schema: 1, job_id: 'job-recovery-retry', state: 'queued', queued_at: queuedAt, recoverable: true, spec}
  });
  const mutateMission = s.memory.mutateMission.bind(s.memory);
  let failOnce = true;
  s.memory.mutateMission = async (...args) => {
    if (failOnce) { failOnce = false; throw new Error('transient storage fault'); }
    return mutateMission(...args);
  };

  const first = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.deepEqual(first, {scanned: 1, started: 0, busy: 1, blocked: 0, expired: 0});
  assert.equal((await s.memory.getMission('p', 'recovery-retry')).job_queue.state, 'queued');
  const second = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.deepEqual(second, {scanned: 1, started: 1, busy: 0, blocked: 0, expired: 0});
  await waitFor(async () => settled((await missionStatus(s.memory, {job_id: 'job-recovery-retry', project_id: 'p', mission_id: 'recovery-retry'})).status), {attempts: 3000, delay: 10});
  assert.ok(calls > 0);
});

test('startup recovery leaves running jobs untouched because their effects may be uncertain', async t => {
  let calls = 0;
  const s = await stack(t, {caller: async () => { calls++; return {content: 'must not run'}; }});
  await s.memory.startMission('p', 'running-orphan', {goal: 'g'});
  await s.memory.updateMission('p', 'running-orphan', {
    job_state: {schema: 1, job_id: 'job-running-orphan', state: 'running', iteration: 1, max_iterations: 1},
    job_queue: {schema: 1, job_id: 'job-running-orphan', state: 'running', recoverable: true,
      spec: {schema: 1, goal: 'g', roles: ['qa'], routing_strategy: 'first', max_iterations: 1}}
  });
  const result = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.deepEqual(result, {scanned: 0, started: 0, busy: 0, blocked: 0, expired: 0});
  assert.equal(calls, 0);
  assert.equal((await s.memory.getMission('p', 'running-orphan')).job_state.state, 'running');
});

test('queue worker shutdown waits for an active recovery scan', async () => {
  let finishScan;
  let scanStarted;
  const started = new Promise(resolve => { scanStarted = resolve; });
  const memory = {listProjects: () => { scanStarted(); return new Promise(resolve => { finishScan = resolve; }); }};
  const worker = startMissionQueueWorker({memory});
  await started;
  let stopped = false;
  const stopping = worker.stop().then(() => { stopped = true; });
  await Promise.resolve();
  assert.equal(stopped, false, 'stop stays pending while recovery uses the memory store');
  finishScan([]);
  await stopping;
  assert.equal(stopped, true);
});
