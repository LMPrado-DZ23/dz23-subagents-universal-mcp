import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {fullPlanHash, validatePlan} from '../src/mission-dag.js';
import {authorizeMissionDlqRedrive, previewMissionDlqRedrive, redriveMissionDlqTask} from '../src/mission-dlq-redrive.js';
import {validateMissionTaskReconciliationHistory, validateMissionTaskRedriveSpec, validateMissionTaskRedriveState} from '../src/mission-task-reconciliation.js';
import {assertNoActiveMissionReservations, closePreparedRedriveProviderAttempts, prepareMissionTaskRedriveDag,
  validatePreDispatchMissionTaskRedriveRecovery} from '../src/mission-task-redrive-recovery.js';
import {ProviderError} from '../src/provider-errors.js';
import {ToolError} from '../src/errors.js';
import {stack, waitFor} from './helpers-410.js';
import {recoverQueuedMissions} from '../src/mission-recovery.js';

const actor = {authenticated: true, identity: 'token:operator-c', scopes: new Set(['mission:reconcile', 'mission:reconcile:redrive']), projectIds: new Set(['p'])};
const uuid = () => crypto.randomUUID();
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const sqliteAvailable = nodeMajor > 23 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13);

test('queued recovery does not block a queue after its scan snapshot changes', async t => {
  for (const failure of ['plan hash mismatch', 'blocking validation error']) await t.test(failure, async () => {
    const jobId = `queued-${failure.replaceAll(' ', '-')}`;
    const spec = {plan_hash: failure === 'plan hash mismatch' ? 'wrong-hash' : 'valid-hash'};
    const mission = {sequence: 7, job_state: {job_id: jobId, state: 'queued'},
      job_queue: {job_id: jobId, state: 'queued', recoverable: true, spec}};
    let persisted = structuredClone(mission);
    const memory = {
      listProjects: async () => ['p'],
      listMissions: async () => ['m'],
      getMission: async () => structuredClone(persisted),
      mutateMission: async (_projectId, _missionId, mutate) => {
        // Simulate another writer advancing the job after recovery scanned it.
        persisted = {...persisted, sequence: persisted.sequence + 1,
          job_state: {...persisted.job_state, state: 'running'},
          job_queue: {...persisted.job_queue, state: 'running'}};
        persisted = mutate(structuredClone(persisted));
        return structuredClone(persisted);
      }
    };
    const validateMissionQueueSpec = failure === 'plan hash mismatch'
      ? () => validatePlan({nodes: [{id: 'task', prompt: 'valid recovery test'}]})
      : () => { throw new ToolError('invalid_plan', 'invalid plan'); };
    const result = await recoverQueuedMissions({memory}, {jobs: new Map(), ACTIVE: new Set(['running', 'queued']),
      launch: async () => assert.fail('launch must not run for invalid recovery data'), validateMissionQueueSpec});

    assert.equal(persisted.sequence, 8);
    assert.equal(persisted.job_state.state, 'running');
    assert.equal(persisted.job_queue.state, 'running');
    assert.equal(result.blocked, 0);
    assert.equal(result.busy, 1);
  });
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`queued recovery preserves a concurrent running transition in the ${memoryStore} store`, {
  skip: memoryStore === 'sqlite-wal' && !sqliteAvailable && 'node:sqlite requires Node 22.13+ or 24+'
}, async t => {
  const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  const missionId = `stale-recovery-${memoryStore}`;
  const jobId = `job-${missionId}`;
  const queuedAt = new Date().toISOString();
  await s.memory.startMission('p', missionId, {goal: 'exercise atomic stale recovery on the selected store'});
  await s.memory.updateMission('p', missionId, {
    job_state: {schema: 1, job_id: jobId, state: 'queued', iteration: 0, max_iterations: 1, queued_at: queuedAt},
    loop_state: {job_id: jobId, status: 'queued', iteration: 0, max_iterations: 1, queued_at: queuedAt},
    job_queue: {schema: 1, job_id: jobId, state: 'queued', queued_at: queuedAt, recoverable: true,
      spec: {schema: 2, goal: 'g', roles: ['qa'], routing_strategy: 'first', max_iterations: 1}}
  });

  const getMission = s.memory.getMission.bind(s.memory);
  let interleaved = false;
  let concurrentSequence;
  s.memory.getMission = async (...args) => {
    const scannedSnapshot = await getMission(...args);
    if (!interleaved && args[0] === 'p' && args[1] === missionId) {
      interleaved = true;
      // Advance through the actual configured store after the scan read but before recovery's mutateMission CAS.
      const advanced = await s.memory.updateMission('p', missionId, {
        job_state: {...scannedSnapshot.job_state, state: 'running'},
        loop_state: {...scannedSnapshot.loop_state, status: 'running'},
        job_queue: {...scannedSnapshot.job_queue, state: 'running'}
      });
      concurrentSequence = advanced.sequence;
      return scannedSnapshot;
    }
    return scannedSnapshot;
  };

  const result = await recoverQueuedMissions({memory: s.memory}, {jobs: new Map(), ACTIVE: new Set(['running', 'queued']),
    launch: async () => assert.fail('invalid recovery data must not launch a job'),
    validateMissionQueueSpec: () => { throw new ToolError('mission_queue_spec_invalid', 'fixture requests recovery blocking'); }});

  assert.equal(interleaved, true, 'the store advanced after its read and before recovery received the stale snapshot');
  assert.deepEqual(result, {scanned: 1, started: 0, busy: 1, blocked: 0, expired: 0});
  assert.deepEqual(s.calls, [], 'recovery does not call a provider');
  const persisted = await getMission('p', missionId);
  assert.equal(persisted.job_state.state, 'running');
  assert.equal(persisted.loop_state.status, 'running');
  assert.equal(persisted.job_queue.state, 'running');
  assert.equal(persisted.sequence, concurrentSequence, 'the stale recovery decision made no additional mission write');
});

function fixture() {
  const nodes = validatePlan({nodes: [{id: 'task', prompt: 'original prompt', max_attempts: 2}]});
  const planHash = fullPlanHash(nodes);
  const jobId = 'original-job';
  const attemptIds = [uuid(), uuid()];
  const providerEvents = [];
  for (const [index, taskAttemptId] of attemptIds.entries()) {
    const providerAttemptId = uuid();
    const providerCallId = uuid();
    for (const state of ['prepared', 'submitted', 'failed_before_effect']) providerEvents.push({schema: 2, attempt_id: providerAttemptId,
      project_id: 'p', mission_id: 'm', job_id: jobId, task_id: `run-${index}`, provider_call_id: providerCallId,
      task_attempt_id: taskAttemptId, task_generation: 1, plan_hash: planHash, dag_task_id: 'task', provider: `provider-${index}`,
      model: 'model', role: 'worker', state, at: new Date(Date.UTC(2026, 0, 1, 0, 0, providerEvents.length)).toISOString()});
  }
  const taskAttempts = attemptIds.flatMap((attempt_id, index) => [
    {schema: 1, event_id: uuid(), attempt_id, job_id: jobId, plan_hash: planHash.slice(0, 16), task_id: 'task', generation: 1,
      attempt: index + 1, status: 'started', actor: 'mission_dag', reason: 'started', occurred_at: new Date().toISOString(), checkpoint_version: index * 2 + 1},
    {schema: 1, event_id: uuid(), attempt_id, job_id: jobId, plan_hash: planHash.slice(0, 16), task_id: 'task', generation: 1,
      attempt: index + 1, status: 'error_returned', effect_outcome: 'failed_before_effect', actor: 'mission_dag', reason: 'error_returned',
      occurred_at: new Date().toISOString(), checkpoint_version: index * 2 + 2}
  ]);
  const node = {status: 'dead_letter', generation: 1, attempts: 2, max_attempts: 2, depends_on: [], attempt_id: attemptIds.at(-1),
    attempt_status: 'error_returned', attempt_effect_outcome: 'failed_before_effect'};
  const task = {state: 'dead_letter', generation: 1, attempts: 2, max_attempts: 2, depends_on: [], title: 'task', attempt_id: attemptIds.at(-1),
    attempt_status: 'error_returned', attempt_effect_outcome: 'failed_before_effect'};
  const transition = {schema: 1, transition_id: uuid(), job_id: jobId, plan_hash: planHash, task_id: 'task', generation: 1,
    from_state: 'running', to_state: 'dead_letter', actor: 'mission_dag', reason: 'safe_retry_attempts_exhausted', occurred_at: new Date().toISOString(), checkpoint_version: 5};
  const mission = {project_id: 'p', mission_id: 'm', goal: 'g', sequence: 9,
    dag_state: {job_id: jobId, plan_hash: planHash.slice(0, 16), nodes: {task: node}}, task_state: {plan_hash: planHash.slice(0, 16), tasks: {task}},
    task_transitions: [transition], task_attempts: taskAttempts, provider_attempt_events: providerEvents, task_reconciliations: []};
  const input = {project_id: 'p', mission_id: 'm', task_id: 'task', task_attempt_id: task.attempt_id, task_generation: 1,
    plan_hash: planHash, expected_sequence: mission.sequence, nodes};
  return {mission, input, nodes, attemptIds};
}

test('dead-letter preview and authorization bind every retry call, attempt, plan and sequence', async () => {
  const {mission, input, nodes, attemptIds} = fixture();
  const memory = {getMission: async () => mission, listBudgetReservations: async () => ({items: [], total: 0})};
  const preview = await previewMissionDlqRedrive(memory, input, actor);
  assert.equal(preview.provider_calls.length, 2);
  assert.deepEqual(new Set(preview.provider_calls.map(call => call.attempt_id)), new Set(mission.provider_attempt_events.map(event => event.attempt_id)));
  const redrive = {project_id: 'p', mission_id: 'm', action_id: 'dlq-one', source_state: 'dead_letter',
    expected_task_digest: preview.source_task_digest, task_id: 'task', task_attempt_id: input.task_attempt_id, task_generation: 1,
    next_generation: 2, plan_hash: input.plan_hash, expected_sequence: input.expected_sequence,
    expected_call_set_digest: preview.call_set_digest, actor: actor.identity, reason: 'Retry after safe terminal failures',
    evidence_kind: 'provider_ledger', evidence_digest: 'a'.repeat(64)};
  validateMissionTaskRedriveSpec(redrive);
  const record = authorizeMissionDlqRedrive({...mission, sequence: mission.sequence + 1}, redrive, 'redrive-job', nodes);
  validateMissionTaskReconciliationHistory([record]);
  validateMissionTaskRedriveState({...mission, task_reconciliations: [record], job_state: {job_id: 'redrive-job'}});
  const mismatchedLedger = structuredClone(mission);
  mismatchedLedger.task_reconciliations = [record];
  mismatchedLedger.job_state = {job_id: 'redrive-job'};
  mismatchedLedger.provider_attempt_events[0].provider_call_id = uuid();
  assert.throws(() => validateMissionTaskRedriveState(mismatchedLedger), /not linked to complete safe-failure events/);
  const omittedLedgerEvent = structuredClone(mission);
  omittedLedgerEvent.task_reconciliations = [record];
  omittedLedgerEvent.job_state = {job_id: 'redrive-job'};
  omittedLedgerEvent.provider_attempt_events.push({...omittedLedgerEvent.provider_attempt_events[0], attempt_id: uuid(),
    provider_call_id: uuid(), state: 'unknown'});
  assert.throws(() => validateMissionTaskRedriveState(omittedLedgerEvent), /not linked to complete safe-failure events/);
  assert.throws(() => validateMissionTaskReconciliationHistory([record], {activeProviderAttemptIds: new Set(record.provider_attempt_ids)}), /invalid shape/);
  assert.equal(record.schema, 4);
  assert.equal(record.next_generation, 2);
  const dag = {task: {...mission.dag_state.nodes.task}};
  prepareMissionTaskRedriveDag(nodes, dag, redrive);
  assert.equal(dag.task.status, 'pending');
  assert.equal(dag.task.generation, 2);
  const recoveredDag = {task: {...mission.dag_state.nodes.task, status: 'uncertain', generation: 2}};
  prepareMissionTaskRedriveDag(nodes, recoveredDag, redrive, {recovered: true});
  assert.equal(recoveredDag.task.status, 'pending');
  assert.equal(recoveredDag.task.generation, 2);
});

test('dead-letter redrive rejects unknown provider effects, active reservations and changed sequence', async () => {
  const unknown = fixture();
  unknown.mission.provider_attempt_events.at(-1).state = 'unknown';
  await assert.rejects(() => previewMissionDlqRedrive({getMission: async () => unknown.mission}, unknown.input, actor), /Provider lifecycle/);
  const malformed = fixture();
  malformed.mission.task_attempts[0].status = 'error_returned';
  await assert.rejects(() => previewMissionDlqRedrive({getMission: async () => malformed.mission}, malformed.input, actor), /attempt sequence/);
  const active = fixture();
  const memory = {getMission: async () => active.mission, listBudgetReservations: async () => ({items: [{scope: 'mission', mission_id: 'm',
    attempt_id: active.mission.provider_attempt_events[0].attempt_id, status: 'reserved'}], total: 1})};
  await assert.rejects(() => previewMissionDlqRedrive(memory, active.input, actor), /active budget reservation/);
  const stale = fixture();
  stale.mission.sequence++;
  await assert.rejects(() => previewMissionDlqRedrive({getMission: async () => stale.mission}, stale.input, actor), /Mission changed/);
});

test('dead-letter recovery blocks a reservation without a prepared ledger event', async () => {
  const memory = {listBudgetReservations: async () => ({items: [{scope: 'mission', project_id: 'p', mission_id: 'm', status: 'reserved'}], total: 1})};
  await assert.rejects(() => assertNoActiveMissionReservations(memory, 'p', 'm'), /active budget reservation/);
  await assertNoActiveMissionReservations({listBudgetReservations: async () => ({items: [], total: 0})}, 'p', 'm');
  await assert.rejects(() => assertNoActiveMissionReservations({listBudgetReservations: async () => {throw new Error('unavailable');}}, 'p', 'm'),
    /inventory is unavailable/);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`recovery closes a pre-budget prepared call and resumes DLQ redrive on ${memoryStore}`, async t => {
  const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  const {mission, input, nodes} = fixture();
  const preview = await previewMissionDlqRedrive({getMission: async () => mission, listBudgetReservations: async () => ({items: [], total: 0})}, input, actor);
  const redrive = {project_id: 'p', mission_id: 'm', action_id: `recovery-${memoryStore}`, source_state: 'dead_letter',
    expected_task_digest: preview.source_task_digest, task_id: 'task', task_attempt_id: input.task_attempt_id, task_generation: 1,
    next_generation: 2, plan_hash: input.plan_hash, expected_sequence: input.expected_sequence,
    expected_call_set_digest: preview.call_set_digest, actor: actor.identity, reason: 'Recover a pre-budget crash',
    evidence_kind: 'provider_ledger', evidence_digest: 'f'.repeat(64)};
  const jobId = `recovery-job-${memoryStore}`;
  const auth = authorizeMissionDlqRedrive({...mission, sequence: mission.sequence + 1}, redrive, jobId, nodes);
  const attemptId = uuid();
  const at = new Date().toISOString();
  const recovered = {...structuredClone(mission), sequence: 1, task_reconciliations: [auth],
    job_state: {schema: 1, job_id: jobId, state: 'running'}, loop_state: {job_id: jobId, status: 'running'},
    job_queue: {schema: 1, job_id: jobId, state: 'running', queued_at: at, recoverable: true, spec: {redrive}},
    job_history: [], lease_fence: {epoch: 3, token_hash: 'a'.repeat(64), released: true, expires_at: new Date(0).toISOString()},
    task_state: {...structuredClone(mission.task_state), tasks: {task: {...structuredClone(mission.task_state.tasks.task), state: 'running', generation: 2,
      attempts: 1, attempt_id: attemptId, attempt_status: 'started'}}},
    dag_state: {...structuredClone(mission.dag_state), job_id: jobId,
      nodes: {task: {...structuredClone(mission.dag_state.nodes.task), status: 'running', generation: 2, attempts: 1, attempt_id: attemptId}}},
    task_attempts: [...mission.task_attempts, {schema: 1, event_id: uuid(), attempt_id: attemptId, job_id: jobId, plan_hash: input.plan_hash.slice(0, 16),
      task_id: 'task', generation: 2, attempt: 1, status: 'started', actor: 'mission_dag', reason: 'started', occurred_at: at, checkpoint_version: 10}],
    task_transitions: [...mission.task_transitions, {schema: 1, transition_id: uuid(), job_id: jobId, plan_hash: input.plan_hash.slice(0, 16),
      task_id: 'task', generation: 2, from_state: 'dead_letter', to_state: 'running', actor: 'mission_dag', reason: 'operator_redrive',
      redrive_action_id: redrive.action_id, occurred_at: at, checkpoint_version: 10}],
    provider_attempt_events: [...mission.provider_attempt_events, {schema: 2, attempt_id: uuid(), project_id: 'p', mission_id: 'm', job_id: jobId,
      task_id: 'provider-run', provider_call_id: uuid(), provider: 'provider', model: 'model', role: 'worker', task_attempt_id: attemptId,
      task_generation: 2, plan_hash: input.plan_hash, dag_task_id: 'task', state: 'prepared', at}]};
  await s.memory.startMission('p', 'm', {goal: 'g'});
  await s.memory.mutateMission('p', 'm', current => ({...current, ...recovered}));
  let resumed;
  const result = await recoverQueuedMissions({memory: s.memory, router: {cfg: {missionDeadlineMs: 300_000}}}, {jobs: new Map(), ACTIVE: new Set(['running', 'queued']),
    launch: async (_deps, job) => { resumed = job; return {job_id: job.id}; }, validateMissionQueueSpec: () => nodes});
  assert.equal(result.started, 1, JSON.stringify({result, mission: await s.memory.getMission('p', 'm')}));
  assert.equal(resumed.redriveRecovered, true);
  const after = await s.memory.getMission('p', 'm');
  assert.equal(after.provider_attempt_events.at(-1).state, 'failed_before_effect');
});

test('dead-letter operation returns the same job on action replay and blocks conflicting reuse', async () => {
  const {mission, input} = fixture();
  const memory = {getMission: async () => mission, listBudgetReservations: async () => ({items: [], total: 0})};
  const preview = await previewMissionDlqRedrive(memory, input, actor);
  const args = {...input, action_id: 'dlq-replay', expected_task_digest: preview.source_task_digest,
    expected_call_set_digest: preview.call_set_digest, reason: 'Retry after safe terminal failures', evidence_kind: 'provider_ledger', evidence_digest: 'b'.repeat(64)};
  let called = 0;
  let captured;
  const startMission = async request => { called++; captured = request.redrive; assert.equal(request.redrive.source_state, 'dead_letter'); return {job_id: 'next-job'}; };
  assert.equal((await redriveMissionDlqTask(memory, args, actor, startMission)).job_id, 'next-job');
  const auth = authorizeMissionDlqRedrive({...mission, sequence: mission.sequence + 1}, captured, 'next-job', input.nodes);
  mission.task_reconciliations.push(auth);
  const replay = await redriveMissionDlqTask(memory, args, actor, startMission);
  assert.equal(replay.replayed, true);
  assert.equal(replay.job_id, 'next-job');
  assert.equal(called, 1);
  await assert.rejects(() => redriveMissionDlqTask(memory, {...args, reason: 'different'}, actor, startMission), /different data/);
});

test('dead-letter schema 4 pre-dispatch recovery accepts only a new fenced attempt before provider dispatch', async () => {
  const {mission, input, nodes} = fixture();
  const memory = {getMission: async () => mission, listBudgetReservations: async () => ({items: [], total: 0})};
  const preview = await previewMissionDlqRedrive(memory, input, actor);
  const redrive = {project_id: 'p', mission_id: 'm', action_id: 'dlq-crash', source_state: 'dead_letter',
    expected_task_digest: preview.source_task_digest, task_id: 'task', task_attempt_id: input.task_attempt_id, task_generation: 1,
    next_generation: 2, plan_hash: input.plan_hash, expected_sequence: input.expected_sequence,
    expected_call_set_digest: preview.call_set_digest, actor: actor.identity, reason: 'Recover before provider dispatch',
    evidence_kind: 'provider_ledger', evidence_digest: 'e'.repeat(64)};
  const jobId = 'dlq-recovered-job';
  const auth = authorizeMissionDlqRedrive({...mission, sequence: mission.sequence + 1}, redrive, jobId, nodes);
  const recovered = structuredClone(mission);
  const at = new Date().toISOString();
  const newAttemptId = uuid();
  recovered.task_reconciliations = [auth];
  recovered.job_state = {schema: 1, job_id: jobId, state: 'running'};
  recovered.loop_state = {job_id: jobId, status: 'running'};
  recovered.job_queue = {schema: 1, job_id: jobId, state: 'running', spec: {redrive}, recoverable: true};
  recovered.job_history = [];
  recovered.lease_fence = {epoch: 3, token_hash: 'a'.repeat(64), released: true, expires_at: new Date(0).toISOString()};
  recovered.task_state.tasks.task = {...recovered.task_state.tasks.task, state: 'running', generation: 2, attempts: 1, attempt_id: newAttemptId, attempt_status: 'started'};
  recovered.task_attempts.push({schema: 1, event_id: uuid(), attempt_id: newAttemptId, job_id: jobId, plan_hash: input.plan_hash.slice(0, 16),
    task_id: 'task', generation: 2, attempt: 1, status: 'started', actor: 'mission_dag', reason: 'started', occurred_at: at, checkpoint_version: 10});
  recovered.task_transitions.push({schema: 1, transition_id: uuid(), job_id: jobId, plan_hash: input.plan_hash.slice(0, 16), task_id: 'task',
    generation: 2, from_state: 'dead_letter', to_state: 'running', actor: 'mission_dag', reason: 'operator_redrive', redrive_action_id: redrive.action_id,
    occurred_at: at, checkpoint_version: 10});
  recovered.dag_state.job_id = jobId;
  recovered.dag_state.nodes.task = {...recovered.dag_state.nodes.task, status: 'running', generation: 2, attempts: 1, attempt_id: newAttemptId};
  const pendingProviderAttempt = {schema: 2, attempt_id: uuid(), project_id: 'p', mission_id: 'm', job_id: jobId, task_id: 'provider-run',
    provider_call_id: uuid(), provider: 'provider', model: 'model', role: 'worker', task_attempt_id: newAttemptId, task_generation: 2,
    plan_hash: input.plan_hash, dag_task_id: 'task', state: 'prepared', at};
  recovered.provider_attempt_events.push(pendingProviderAttempt);
  assert.equal(validatePreDispatchMissionTaskRedriveRecovery(recovered, redrive, jobId, nodes), auth);
  assert.throws(() => validatePreDispatchMissionTaskRedriveRecovery({...recovered,
    provider_attempt_events: [...recovered.provider_attempt_events, {...pendingProviderAttempt, state: 'submitted', at: new Date(Date.now() + 1000).toISOString()}]}, redrive, jobId, nodes), /provider_dispatch/);
  const token = 'redrive-fence-token';
  recovered.lease_fence = {epoch: 4, token_hash: crypto.createHash('sha256').update(token).digest('hex'), released: false,
    expires_at: new Date(Date.now() + 60_000).toISOString()};
  let persisted = structuredClone(recovered);
  const recoveryMemory = {mutateMission: async (_project, _mission, update) => (persisted = await update(persisted))};
  await closePreparedRedriveProviderAttempts(recoveryMemory, recovered, jobId, {epoch: 4, token});
  assert.equal(persisted.provider_attempt_events.at(-1).state, 'failed_before_effect');
  const dag = {task: {...recovered.dag_state.nodes.task, status: 'uncertain'}};
  prepareMissionTaskRedriveDag(nodes, dag, redrive, {recovered: true});
  assert.equal(dag.task.status, 'pending');
  assert.equal(dag.task.generation, 2);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`dead-letter redrive is admitted through MCP with durable schema 4 on ${memoryStore}`, async t => {
  let providerCalls = 0;
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000, maxRetries: 0, retryBaseDelayMs: 1, retryAfterCapMs: 10,
    ...(memoryStore === 'sqlite-wal' ? {memoryStore} : {})}, caller: async target => {
    providerCalls++;
    throw new ProviderError({kind: 'provider_unavailable', provider: target.name, model: target.model, status: 503, effectOutcome: 'failed_before_effect'});
  }});
  const admit = s.router.budget.admit.bind(s.router.budget);
  s.router.budget.admit = async args => {
    const current = await s.memory.getMission(args.project_id, args.mission_id);
    assert.ok(current?.provider_attempt_events?.some(event => event.attempt_id === args.attempt_id && event.state === 'prepared'),
      'prepared ledger marker must be durable before budget reservation admission');
    return admit(args);
  };
  let tick = 0;
  s.router.clock = () => Date.now() + tick++ * 60_000;
  const missionId = `dlq-mcp-${memoryStore}`;
  const plan = {nodes: [{id: 'task', prompt: 'safe transient task', max_attempts: 2}]};
  const planHash = fullPlanHash(validatePlan(plan));
  const started = await s.tool('mission_start', {project_id: 'p', mission_id: missionId, goal: 'g', plan});
  await waitFor(async () => {
    const current = await s.memory.getMission('p', missionId);
    return current?.job_state?.job_id === started.job_id && current.job_state.state === 'failed' && current.lease_fence?.released === true;
  });
  const mission = await s.memory.getMission('p', missionId);
  const task = mission.task_state.tasks.task;
  assert.equal(task.state, 'dead_letter', JSON.stringify(task));
  assert.equal(providerCalls, 3, 'one explicit new generation gets a fresh dispatch budget and succeeds on its first call');
  const preview = await s.tool('mission_task_dlq_redrive_preview', {project_id: 'p', mission_id: missionId, task_id: 'task',
    task_attempt_id: task.attempt_id, task_generation: task.generation, plan_hash: planHash, expected_sequence: mission.sequence, nodes: plan.nodes},
  {authenticated: true, identity: 'token:operator-a', scopes: new Set(['mission:reconcile', 'memory:read']), projectIds: new Set(['p'])});
  assert.equal(preview.error, undefined, JSON.stringify({preview, mission}));
  assert.equal(typeof preview.source_task_digest, 'string', JSON.stringify(preview));
  const redriveArgs = {project_id: 'p', mission_id: missionId, action_id: 'dlq-mcp-once',
    expected_task_digest: preview.source_task_digest, task_id: 'task', task_attempt_id: task.attempt_id, task_generation: task.generation,
    plan_hash: planHash, expected_sequence: mission.sequence, expected_call_set_digest: preview.call_set_digest, nodes: plan.nodes,
    reason: 'Retry using persistent safe-failure evidence', evidence_kind: 'provider_ledger', evidence_digest: 'c'.repeat(64)};
  const redriveContext = {authenticated: true, identity: 'token:operator-c', scopes: new Set(['mission:reconcile', 'mission:reconcile:redrive', 'mission:control', 'memory:write', 'delegate:execute']), projectIds: new Set(['p'])};
  const [queued, replay] = await Promise.all([
    s.tool('mission_task_dlq_redrive', redriveArgs, redriveContext),
    s.tool('mission_task_dlq_redrive', redriveArgs, redriveContext)
  ]);
  assert.equal(queued.error, undefined, JSON.stringify(queued));
  assert.equal(replay.error, undefined, JSON.stringify(replay));
  assert.ok(queued.job_id, JSON.stringify(queued));
  assert.equal(replay.job_id, queued.job_id);
  await waitFor(async () => {
    const current = await s.memory.getMission('p', missionId);
    return current?.task_reconciliations?.some(record => record.schema === 4 && record.action_id === 'dlq-mcp-once') === true ||
      (current?.job_state?.job_id === queued.job_id && ['failed', 'completed', 'awaiting_acceptance'].includes(current.job_state.state));
  });
  const after = await s.memory.getMission('p', missionId);
  const auth = after.task_reconciliations.find(record => record.schema === 4 && record.action_id === 'dlq-mcp-once');
  assert.ok(auth, JSON.stringify({queued, job_state: after.job_state, job_queue: after.job_queue, reconciliation: after.task_reconciliations}));
  assert.equal(auth.redrive_job_id, queued.job_id);
  assert.equal(auth.next_generation, task.generation + 1);
  assert.equal(after.job_queue.job_id, queued.job_id);
  assert.equal(after.job_queue.spec.redrive.source_state, 'dead_letter');
  assert.equal(after.job_queue.spec.redrive.expected_task_digest, preview.source_task_digest);
});
