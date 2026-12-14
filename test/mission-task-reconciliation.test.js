import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {claimMissionFence, releaseMissionFence} from '../src/mission-fencing.js';
import {stack, waitFor} from './helpers-410.js';
import {fullPlanHash, planHash, validatePlan} from '../src/mission-dag.js';
import {authorizeMissionTaskRedrive, validateMissionTaskReconciliationHistory, validateMissionTaskRedriveState} from '../src/mission-task-reconciliation.js';
import {missionRecoverQueued} from '../src/mission-manager.js';
import {validatePreDispatchMissionTaskRedriveRecovery} from '../src/mission-task-redrive-recovery.js';

const principal = {authenticated: true, identity: 'token:operator-a', scopes: new Set(['mission:reconcile', 'memory:read', 'memory:write']), projectIds: new Set(['p'])};
const approver = {authenticated: true, identity: 'token:operator-b', scopes: new Set(['mission:reconcile', 'mission:reconcile:approve', 'memory:write']), projectIds: new Set(['p'])};
const redriver = {authenticated: true, identity: 'token:operator-c', scopes: new Set(['mission:reconcile', 'mission:reconcile:redrive', 'mission:control', 'memory:write', 'delegate:execute']), projectIds: new Set(['p'])};

function stableDigest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])))).digest('hex');
}

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`reconciliation preview correlates an actual uncertain DAG run on ${memoryStore}`, async t => {
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000, ...(memoryStore === 'sqlite-wal' ? {memoryStore} : {})},
    caller: async () => { throw new Error('connection reset after dispatch'); }});
  const plan = {nodes: [{id: 'effect', prompt: 'possibly applied', max_attempts: 1}]};
  const started = await s.tool('mission_start', {project_id: 'p', mission_id: `actual-${memoryStore}`, goal: 'g', plan});
  await waitFor(async () => {
    const current = await s.memory.getMission('p', `actual-${memoryStore}`);
    return current?.job_state?.job_id === started.job_id && ['failed', 'cancelled'].includes(current.job_state.state) &&
      current.job_queue?.job_id === started.job_id && ['failed', 'cancelled'].includes(current.job_queue.state) &&
      current.lease_fence?.released === true;
  });
  const mission = await s.memory.getMission('p', `actual-${memoryStore}`);
  const task = mission.task_state.tasks.effect;
  assert.equal(task.state, 'uncertain');
  assert.equal(mission.task_state.plan_hash.length, 16, 'TaskState currently stores the legacy truncated plan key');
  assert.equal(mission.provider_attempt_events.at(-1).plan_hash.length, 64, 'provider events bind the complete plan digest');
  const preview = await s.tool('mission_task_reconciliation_preview', {project_id: 'p', mission_id: `actual-${memoryStore}`,
    task_id: 'effect', task_attempt_id: task.attempt_id, task_generation: task.generation,
    plan_hash: fullPlanHash(validatePlan(plan)), expected_sequence: mission.sequence}, principal);
  assert.equal(preview.error, undefined, JSON.stringify(preview));
  assert.equal(preview.call_set_digest.length, 64);
  assert.equal(preview.provider_calls.at(-1).state, 'unknown');
  const open = await s.tool('mission_task_reconciliation_open', {project_id: 'p', mission_id: `actual-${memoryStore}`,
    action_id: 'actual-open', task_id: 'effect', task_attempt_id: task.attempt_id, task_generation: task.generation,
    plan_hash: fullPlanHash(validatePlan(plan)), expected_sequence: mission.sequence,
    expected_call_set_digest: preview.call_set_digest, reason: 'Provider outcome requires review', evidence_kind: 'provider_status',
    evidence_digest: 'b'.repeat(64)}, principal);
  assert.equal(open.error, undefined, JSON.stringify(open));
  const afterOpen = await s.memory.getMission('p', `actual-${memoryStore}`);
  const refreshed = await s.tool('mission_task_reconciliation_preview', {project_id: 'p', mission_id: `actual-${memoryStore}`,
    task_id: 'effect', task_attempt_id: task.attempt_id, task_generation: task.generation,
    plan_hash: fullPlanHash(validatePlan(plan)), expected_sequence: afterOpen.sequence}, principal);
  const decision = await s.tool('mission_task_reconciliation_decide', {project_id: 'p', mission_id: `actual-${memoryStore}`,
    action_id: 'actual-decision', task_id: 'effect', task_attempt_id: task.attempt_id, task_generation: task.generation,
    plan_hash: fullPlanHash(validatePlan(plan)), expected_sequence: afterOpen.sequence, decision: 'confirmed_not_applied',
    expected_call_set_digest: refreshed.call_set_digest, resolves_action_id: open.record.action_id,
    expected_open_digest: refreshed.open_record_digest, reason: 'Provider confirmed non-application',
    evidence_kind: 'provider_status', evidence_digest: 'c'.repeat(64)}, approver);
  assert.equal(decision.error, undefined, JSON.stringify(decision));
  assert.ok(decision.record, JSON.stringify(decision));
  assert.equal(decision.record.decision, 'confirmed_not_applied');
  assert.equal((await s.memory.getMission('p', `actual-${memoryStore}`)).task_state.tasks.effect.state, 'uncertain');
  assert.equal((await s.memory.listBudgetReservations('p')).total, 0, 'terminal decision releases only the old active reservation');
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`confirmed non-application admits a distinct fenced redrive generation on ${memoryStore}`, async t => {
  let providerCalls = 0;
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000, maxRetries: 0, ...(memoryStore === 'sqlite-wal' ? {memoryStore} : {})}, caller: async () => {
    if (providerCalls++ === 0) throw new Error('connection reset after dispatch');
    return {content: `verified result ${providerCalls}`};
  }});
  const missionId = `redrive-${memoryStore}`;
  const plan = {nodes: [{id: 'effect', prompt: 'possibly applied', max_attempts: 1},
    {id: 'after', prompt: 'dependent work', depends_on: ['effect'], max_attempts: 1}]};
  const planHash = fullPlanHash(validatePlan(plan));
  const started = await s.tool('mission_start', {project_id: 'p', mission_id: missionId, goal: 'g', plan});
  await waitFor(async () => {
    const current = await s.memory.getMission('p', missionId);
    return current?.job_state?.state === 'failed' && current.lease_fence?.released === true;
  });
  const mission = await s.memory.getMission('p', missionId);
  const oldTask = mission.task_state.tasks.effect;
  assert.equal(oldTask.state, 'uncertain');
  assert.equal(mission.task_state.tasks.after.state, 'blocked');
  assert.equal(providerCalls, 1, 'dependent node did not dispatch before the uncertain prerequisite was resolved');
  const beforeOpen = await s.memory.getMission('p', missionId);
  const preview = await s.tool('mission_task_reconciliation_preview', {project_id: 'p', mission_id: missionId, task_id: 'effect',
    task_attempt_id: oldTask.attempt_id, task_generation: oldTask.generation, plan_hash: planHash, expected_sequence: beforeOpen.sequence}, principal);
  const opened = await s.tool('mission_task_reconciliation_open', {project_id: 'p', mission_id: missionId, action_id: 'redrive-open',
    task_id: 'effect', task_attempt_id: oldTask.attempt_id, task_generation: oldTask.generation, plan_hash: planHash,
    expected_sequence: beforeOpen.sequence, expected_call_set_digest: preview.call_set_digest, reason: 'Review provider effect status',
    evidence_kind: 'ticket', evidence_digest: 'a'.repeat(64)}, principal);
  assert.equal(opened.error, undefined, JSON.stringify(opened));
  const beforeDecision = await s.memory.getMission('p', missionId);
  const decisionPreview = await s.tool('mission_task_reconciliation_preview', {project_id: 'p', mission_id: missionId, task_id: 'effect',
    task_attempt_id: oldTask.attempt_id, task_generation: oldTask.generation, plan_hash: planHash, expected_sequence: beforeDecision.sequence}, principal);
  const decision = await s.tool('mission_task_reconciliation_decide', {project_id: 'p', mission_id: missionId, action_id: 'redrive-confirmed',
    resolves_action_id: opened.record.action_id, expected_open_digest: decisionPreview.open_record_digest, decision: 'confirmed_not_applied',
    task_id: 'effect', task_attempt_id: oldTask.attempt_id, task_generation: oldTask.generation, plan_hash: planHash,
    expected_sequence: beforeDecision.sequence, expected_call_set_digest: decisionPreview.call_set_digest,
    reason: 'Provider confirmed the prior call was not applied', evidence_kind: 'provider_status', evidence_digest: 'b'.repeat(64)}, approver);
  assert.equal(decision.error, undefined, JSON.stringify(decision));
  const terminal = await s.memory.getMission('p', missionId);
  const queued = await s.tool('mission_task_reconciliation_redrive', {project_id: 'p', mission_id: missionId,
    action_id: 'redrive-authorized', resolves_terminal_action_id: decision.record.action_id, expected_terminal_digest: stableDigest(decision.record),
    task_id: 'effect', task_attempt_id: oldTask.attempt_id, task_generation: oldTask.generation, plan_hash: planHash,
    expected_sequence: terminal.sequence, expected_call_set_digest: decisionPreview.call_set_digest, nodes: plan.nodes,
    reason: 'Retry after independently confirmed non-application', evidence_kind: 'provider_status', evidence_digest: 'c'.repeat(64)}, redriver);
  assert.equal(queued.error, undefined, JSON.stringify(queued));
  assert.equal(queued.replayed, false);
  const jobId = queued.job_id;
  await waitFor(async () => ['failed', 'cancelled', 'awaiting_acceptance', 'completed'].includes(
    (await s.tool('mission_status_job', {job_id: jobId, project_id: 'p', mission_id: missionId})).status));
  const after = await s.memory.getMission('p', missionId);
  const nextTask = after.task_state.tasks.effect;
  assert.equal(nextTask.state, 'succeeded');
  assert.equal(nextTask.generation, oldTask.generation + 1);
  assert.notEqual(nextTask.attempt_id, oldTask.attempt_id);
  assert.equal(after.task_state.tasks.after.state, 'succeeded', 'dependency resumes only after the redriven predecessor succeeds');
  assert.equal(after.task_reconciliations.filter(record => record.schema === 3).length, 1);
  assert.ok(after.task_transitions.some(event => event.redrive_action_id === 'redrive-authorized' && event.from_state === 'uncertain' && event.to_state === 'running'));
  assert.equal(providerCalls, 3, 'new target and its dependent each receive a fresh provider call');
  assert.deepEqual((await s.memory.inspectIntegrity({projectId: 'p'})).issues, []);
  const snapshot = await s.memory.exportSnapshot();
  const restored = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  await restored.memory.importSnapshot(snapshot);
  assert.equal((await restored.memory.getMission('p', missionId)).task_reconciliations.at(-1).decision, 'redrive_authorized');
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`repeated pre-dispatch redrive crashes recover only after the old fence expires on ${memoryStore}`, async t => {
  let providerCalls = 0;
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000, ...(memoryStore === 'sqlite-wal' ? {memoryStore} : {})}, caller: async () => {
    if (providerCalls++ === 0) throw new Error('connection reset after dispatch');
    return {content: `recovered result ${providerCalls}`};
  }});
  const missionId = `redrive-crash-${memoryStore}`;
  const plan = {nodes: [{id: 'effect', prompt: 'possibly applied', max_attempts: 1},
    {id: 'after', prompt: 'dependent work', depends_on: ['effect'], max_attempts: 1}]};
  const nodes = validatePlan(plan);
  const fullHash = fullPlanHash(nodes);
  const started = await s.tool('mission_start', {project_id: 'p', mission_id: missionId, goal: 'g', plan});
  await waitFor(async () => {
    const current = await s.memory.getMission('p', missionId);
    return current?.job_state?.state === 'failed' && current.lease_fence?.released === true;
  });
  let mission = await s.memory.getMission('p', missionId);
  const oldTask = mission.task_state.tasks.effect;
  const firstPreview = await s.tool('mission_task_reconciliation_preview', {project_id: 'p', mission_id: missionId,
    task_id: 'effect', task_attempt_id: oldTask.attempt_id, task_generation: oldTask.generation,
    plan_hash: fullHash, expected_sequence: mission.sequence}, principal);
  const opened = await s.tool('mission_task_reconciliation_open', {project_id: 'p', mission_id: missionId, action_id: 'crash-open',
    task_id: 'effect', task_attempt_id: oldTask.attempt_id, task_generation: oldTask.generation, plan_hash: fullHash,
    expected_sequence: mission.sequence, expected_call_set_digest: firstPreview.call_set_digest, reason: 'Review before redrive crash recovery',
    evidence_kind: 'ticket', evidence_digest: 'd'.repeat(64)}, principal);
  mission = await s.memory.getMission('p', missionId);
  const decisionPreview = await s.tool('mission_task_reconciliation_preview', {project_id: 'p', mission_id: missionId,
    task_id: 'effect', task_attempt_id: oldTask.attempt_id, task_generation: oldTask.generation,
    plan_hash: fullHash, expected_sequence: mission.sequence}, principal);
  const decision = await s.tool('mission_task_reconciliation_decide', {project_id: 'p', mission_id: missionId,
    action_id: 'crash-confirmed', resolves_action_id: opened.record.action_id, expected_open_digest: decisionPreview.open_record_digest,
    decision: 'confirmed_not_applied', task_id: 'effect', task_attempt_id: oldTask.attempt_id, task_generation: oldTask.generation,
    plan_hash: fullHash, expected_sequence: mission.sequence, expected_call_set_digest: decisionPreview.call_set_digest,
    reason: 'Provider confirmed the prior call was not applied', evidence_kind: 'provider_status', evidence_digest: 'e'.repeat(64)}, approver);
  assert.equal(decision.error, undefined, JSON.stringify(decision));
  mission = await s.memory.getMission('p', missionId);
  const jobId = `recovered-${memoryStore}`;
  const redrive = {project_id: 'p', mission_id: missionId, action_id: 'crash-redrive', resolves_terminal_action_id: decision.record.action_id,
    expected_terminal_digest: stableDigest(decision.record), task_id: 'effect', task_attempt_id: oldTask.attempt_id, task_generation: oldTask.generation,
    next_generation: oldTask.generation + 1, plan_hash: fullHash, expected_sequence: mission.sequence,
    expected_call_set_digest: decisionPreview.call_set_digest, actor: redriver.identity, reason: 'Recover pre-dispatch crash safely',
    evidence_kind: 'provider_status', evidence_digest: 'f'.repeat(64)};
  const auth = authorizeMissionTaskRedrive(mission, redrive, jobId, nodes);
  const crashedAttempts = [crypto.randomUUID(), crypto.randomUUID()];
  const at = new Date().toISOString();
  const shortHash = planHash(nodes);
  const spec = {schema: 1, goal: mission.goal, nodes, plan_hash: shortHash, resume_plan: true, redrive,
    roles: ['architect', 'security', 'qa'], routing_strategy: 'first', acceptance_criteria: mission.acceptance_criteria || [],
    max_iterations: nodes.length, deadline_at: new Date(Date.now() + 240_000).toISOString()};
  const jobState = {...mission.job_state, job_id: jobId, state: 'running', plan_hash: shortHash, iteration: 0,
    max_iterations: nodes.length, queued_at: at, started_at: at, updated_at: at};
  const loopState = {...mission.loop_state, job_id: jobId, status: 'running', plan_hash: shortHash,
    iteration: 0, max_iterations: nodes.length, queued_at: at, started_at: at, updated_at: at};
  const taskAttempts = [...mission.task_attempts, ...crashedAttempts.map((attempt_id, index) => ({schema: 1,
    event_id: crypto.randomUUID(), attempt_id, job_id: jobId, plan_hash: shortHash, task_id: 'effect',
    generation: redrive.next_generation, attempt: index + 1, status: 'started', actor: 'mission_dag', reason: 'started',
    occurred_at: at, checkpoint_version: mission.task_state.checkpoint_version + index + 1}))];
  const taskTransitions = [...mission.task_transitions, {schema: 1, transition_id: crypto.randomUUID(), job_id: jobId,
    plan_hash: shortHash, task_id: 'effect', generation: redrive.next_generation, from_state: 'uncertain', to_state: 'running',
    actor: 'mission_dag', reason: 'operator_redrive', redrive_action_id: redrive.action_id, occurred_at: at,
    checkpoint_version: mission.task_state.checkpoint_version}];
  const dagNodes = {...mission.dag_state.nodes, effect: {status: 'running', generation: redrive.next_generation, attempts: 2, attempt_id: crashedAttempts.at(-1)}};
  await s.memory.mutateMission('p', missionId, current => ({...current,
    job_history: [...(current.job_history || []), current.job_state], job_state: jobState, loop_state: loopState,
    job_queue: {schema: 1, job_id: jobId, state: 'running', queued_at: at, recoverable: true, spec, updated_at: at},
    job_transitions: [...(current.job_transitions || []), {schema: 1, transition_id: crypto.randomUUID(), job_id: jobId,
      from_state: 'queued', to_state: 'running', actor: 'mission_manager', reason: 'redrive_dispatch_admitted', occurred_at: at,
      mission_sequence: current.sequence + 1}],
    task_reconciliations: [...current.task_reconciliations, auth],
    dag_state: {...current.dag_state, job_id: jobId, plan_hash: shortHash, nodes: dagNodes},
    task_state: {...current.task_state, job_id: jobId, plan_hash: shortHash, checkpoint_version: current.task_state.checkpoint_version + 2,
      tasks: {...current.task_state.tasks, effect: {state: 'running', generation: redrive.next_generation, attempts: 2,
        attempt_id: crashedAttempts.at(-1), attempt_status: 'started'}}},
    task_attempts: taskAttempts, task_transitions: taskTransitions,
    sequence: current.sequence + 1, updated_at: at}));
  const activeToken = `active-${memoryStore}`;
  const activeFence = await claimMissionFence(s.memory, 'p', missionId, activeToken, new Date(Date.now() + 60_000).toISOString());
  const busy = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.equal(busy.busy, 1);
  assert.equal(providerCalls, 1, 'active prior fence prevents takeover and dispatch');
  await releaseMissionFence(s.memory, 'p', missionId, activeToken);
  const contenderTokens = [`recover-a-${memoryStore}`, `recover-b-${memoryStore}`];
  const fenceWorker = path.join(import.meta.dirname, '..', 'test-fixtures', 'mission-redrive-fence-worker.mjs');
  const claim = token => spawnSync(process.execPath, [fenceWorker, s.stateDir, memoryStore, 'p', missionId, token], {encoding: 'utf8', timeout: 10_000});
  const firstClaim = claim(contenderTokens[0]);
  assert.equal(firstClaim.status, 0, firstClaim.stderr);
  const secondClaim = claim(contenderTokens[1]);
  assert.equal(secondClaim.status, 3, secondClaim.stderr);
  assert.match(secondClaim.stdout, /REFUSED mission_busy/);
  const competingOwner = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.equal(competingOwner.busy, 1, 'redrive scanner cannot dispatch while another store owns the fence');
  const winningFence = await s.memory.getMission('p', missionId);
  const winningEpoch = winningFence.lease_fence.epoch;
  await releaseMissionFence(s.memory, 'p', missionId, contenderTokens[0]);
  const preDispatch = await s.memory.getMission('p', missionId);
  assert.doesNotThrow(() => validatePreDispatchMissionTaskRedriveRecovery(preDispatch, redrive, jobId, nodes));
  assert.throws(() => validatePreDispatchMissionTaskRedriveRecovery({...preDispatch, lease_fence: undefined}, redrive, jobId, nodes),
    error => error.code === 'mission_redrive_recovery_invalid');
  assert.throws(() => validatePreDispatchMissionTaskRedriveRecovery({...preDispatch, lease_fence: {...preDispatch.lease_fence, expires_at: 'invalid'}}, redrive, jobId, nodes),
    error => error.code === 'mission_redrive_recovery_invalid');
  const shapeFenceToken = `shape-check-${memoryStore}`;
  const shapeFence = await claimMissionFence(s.memory, 'p', missionId, shapeFenceToken, new Date(Date.now() + 30_000).toISOString());
  const fencedMission = await s.memory.getMission('p', missionId);
  assert.throws(() => validatePreDispatchMissionTaskRedriveRecovery({...fencedMission,
    lease_fence: {...fencedMission.lease_fence, released: 'true'}}, redrive, jobId, nodes,
  {expectedFence: {epoch: shapeFence.epoch, token: shapeFenceToken}}), error => error.code === 'mission_redrive_recovery_invalid');
  await releaseMissionFence(s.memory, 'p', missionId, shapeFenceToken);
  const tamperedQueue = structuredClone(preDispatch);
  tamperedQueue.job_queue.spec.redrive.reason = 'different authorized action';
  assert.throws(() => validateMissionTaskRedriveState(tamperedQueue, {integrity: true}), error => error.code === 'memory_integrity');
  const missingRedriveSpec = structuredClone(preDispatch);
  delete missingRedriveSpec.job_queue.spec.redrive;
  assert.throws(() => validateMissionTaskRedriveState(missingRedriveSpec, {integrity: true}), error => error.code === 'memory_integrity');
  assert.throws(() => validatePreDispatchMissionTaskRedriveRecovery({...preDispatch,
    provider_attempt_events: [...preDispatch.provider_attempt_events, {job_id: jobId}]}, redrive, jobId, nodes),
  error => error.code === 'mission_redrive_recovery_invalid');
  assert.throws(() => validatePreDispatchMissionTaskRedriveRecovery({...preDispatch, task_attempts: [...preDispatch.task_attempts,
    {...taskAttempts.at(-1), event_id: crypto.randomUUID(), status: 'returned'}]}, redrive, jobId, nodes),
  error => error.code === 'mission_redrive_recovery_invalid');
  const recovered = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.equal(recovered.started, 1);
  await waitFor(async () => {
    const current = await s.memory.getMission('p', missionId);
    return current?.job_state?.job_id === jobId && ['completed', 'awaiting_acceptance', 'failed', 'failed_safe'].includes(current.job_state.state);
  });
  const after = await s.memory.getMission('p', missionId);
  assert.equal(after.job_state.state, 'awaiting_acceptance', JSON.stringify({job: after.job_state, queue: after.job_queue}));
  const generationStarts = after.task_attempts.filter(event => event.job_id === jobId && event.task_id === 'effect' && event.status === 'started');
  assert.equal(generationStarts.length, 3);
  assert.equal(new Set(generationStarts.map(event => event.attempt_id)).size, 3);
  assert.ok(after.lease_fence.epoch > Math.max(activeFence.epoch, winningEpoch), 'recovery acquires a fresh fencing epoch before dispatch');
  assert.equal(after.task_state.tasks.effect.state, 'succeeded');
  assert.equal(after.task_state.tasks.after.state, 'succeeded');
  assert.equal(providerCalls, 3);
  assert.deepEqual((await s.memory.inspectIntegrity({projectId: 'p'})).issues, []);
});

function taskDecisionRecord(opening, current, preview, reservation) {
  const payload = Object.fromEntries(Object.keys(opening).sort().map(key => [key, opening[key]]));
  const providerCall = preview.provider_calls.find(call => call.state === 'unknown');
  return {schema: 2, action_id: 'crash-decision', project_id: 'p', mission_id: 'm', task_id: 'task',
    task_attempt_id: current.task_state.tasks.task.attempt_id, task_generation: current.task_state.tasks.task.generation,
    plan_hash: preview.plan_hash, expected_sequence: current.sequence, call_set_digest: preview.call_set_digest,
    provider_call_ids: preview.provider_calls.map(call => call.provider_call_id), decision: 'confirmed_not_applied',
    actor: approver.identity, reason: 'Provider confirmed no effect', evidence_kind: 'provider_status', evidence_digest: 'c'.repeat(64),
    at: new Date().toISOString(), resolves_action_id: opening.action_id,
    expected_open_digest: crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
    provider_attempt_id: providerCall.attempt_id, provider_call_id: providerCall.provider_call_id,
    reservation_id: reservation.id, provider: reservation.provider, model: reservation.model};
}

async function seedUncertainTask(memory, missionId = 'm', providerJobId = 'job-1', {successfulCall = false} = {}) {
  await memory.startMission('p', missionId, {goal: 'test'});
  const attemptId = crypto.randomUUID();
  const providerAttemptId = crypto.randomUUID();
  const providerCallId = crypto.randomUUID();
  const planHash = 'a'.repeat(64);
  const checkpointPlanHash = planHash.slice(0, 16);
  const at = new Date().toISOString();
  await memory.updateMission('p', missionId, {
    dag_state: {job_id: 'job-1', plan_hash: checkpointPlanHash, nodes: {task: {status: 'uncertain', generation: 1, attempt_id: attemptId}}},
    task_state: {schema: 1, job_id: 'job-1', plan_hash: checkpointPlanHash, checkpoint_version: 2,
      tasks: {task: {state: 'uncertain', generation: 1, attempts: 1, attempt_id: attemptId, attempt_status: 'outcome_unknown'}}},
    task_attempts: [
      {schema: 1, attempt_id: attemptId, job_id: 'job-1', plan_hash: checkpointPlanHash, task_id: 'task', generation: 1, attempt: 1,
        status: 'started', actor: 'mission_dag', checkpoint_version: 1, occurred_at: at},
      {schema: 1, attempt_id: attemptId, job_id: 'job-1', plan_hash: checkpointPlanHash, task_id: 'task', generation: 1, attempt: 1,
        status: 'outcome_unknown', effect_outcome: 'unknown', actor: 'mission_dag', checkpoint_version: 2, occurred_at: at}
    ],
    provider_attempt_events: [...['prepared', 'submitted', 'unknown'].map(state => ({schema: 2, attempt_id: providerAttemptId,
      project_id: 'p', mission_id: missionId, job_id: providerJobId, task_id: 'job-task-1', provider_call_id: providerCallId,
      task_attempt_id: attemptId, task_generation: 1, plan_hash: planHash, dag_task_id: 'task', provider: 'test-provider',
      model: 'test-model', role: 'qa', state, at})), ...(successfulCall ? (() => {
        const successAttempt = crypto.randomUUID();
        const successCall = crypto.randomUUID();
        return ['prepared', 'submitted', 'succeeded'].map(state => ({schema: 2, attempt_id: successAttempt,
          project_id: 'p', mission_id: missionId, job_id: providerJobId, task_id: 'job-task-2', provider_call_id: successCall,
          task_attempt_id: attemptId, task_generation: 1, plan_hash: planHash, dag_task_id: 'task', provider: 'other-provider',
          model: 'other-model', role: 'qa', state, at}));
      })() : [])]
  });
  const reservationId = `reservation-${crypto.randomUUID()}`;
  const reservation = {id: reservationId, usage_id: reservationId, day: at.slice(0, 10), scope: 'mission', calls: 1, tokens: 20,
    cost: 0.01, input_tokens: 5, status: 'submitted', created_at: at, project_id: 'p', mission_id: missionId,
    attempt_id: providerAttemptId, provider_call_id: providerCallId, provider: 'test-provider', model: 'test-model'};
  assert.equal((await memory.reserveBudgetReservation(reservation, {})).ok, true);
  const mission = await memory.getMission('p', missionId);
  return {mission, attemptId, planHash, input: {project_id: 'p', mission_id: missionId, task_id: 'task',
    task_attempt_id: attemptId, task_generation: 1, plan_hash: planHash, expected_sequence: mission.sequence}, reservation};
}

for (const corruption of ['task-state-checkpoint-hash', 'provider-full-hash-prefix-collision']) {
  for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`reconciliation rejects ${corruption} on ${memoryStore}`, async t => {
    const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
    const seeded = await seedUncertainTask(s.memory, `hash-integrity-${corruption}-${memoryStore}`);
    if (corruption === 'task-state-checkpoint-hash') {
      await s.memory.updateMission('p', seeded.input.mission_id, {task_state: {...seeded.mission.task_state, plan_hash: 'f'.repeat(16)}});
    } else {
      const event = {...seeded.mission.provider_attempt_events.at(-1), plan_hash: `${seeded.planHash.slice(0, 16)}${'b'.repeat(48)}`};
      await s.memory.updateMission('p', seeded.input.mission_id, {provider_attempt_events: [...seeded.mission.provider_attempt_events.slice(0, -1), event]});
    }
    const before = await s.memory.getMission('p', seeded.input.mission_id);
    const result = await s.tool('mission_task_reconciliation_preview', {...seeded.input, expected_sequence: before.sequence}, principal);
    assert.equal(result.error?.code, corruption === 'task-state-checkpoint-hash' ? 'mission_reconciliation_stale' : 'mission_reconciliation_unavailable', JSON.stringify(result));
    assert.equal((await s.memory.getMission('p', seeded.input.mission_id)).task_reconciliations?.length ?? 0, 0);
    assert.equal((await s.memory.listBudgetReservations('p')).total, 1, 'rejected preview leaves reservation unchanged');
  });

  for (const operation of ['open', 'decide']) for (const memoryStore of ['filesystem', 'sqlite-wal']) {
    test(`reconciliation ${operation} rejects ${corruption} without mutation on ${memoryStore}`, async t => {
      const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
      const seeded = await seedUncertainTask(s.memory, `hash-integrity-${operation}-${corruption}-${memoryStore}`);
      let opening;
      let callSetDigest;
      if (operation === 'decide') {
        const before = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
        const opened = await s.tool('mission_task_reconciliation_open', {...seeded.input, action_id: 'hash-review',
          expected_call_set_digest: before.call_set_digest, reason: 'Open review before integrity mutation',
          evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)}, principal);
        assert.equal(opened.error, undefined, JSON.stringify(opened));
        opening = opened.record;
        const refreshed = await s.tool('mission_task_reconciliation_preview', {...seeded.input,
          expected_sequence: (await s.memory.getMission('p', seeded.input.mission_id)).sequence}, principal);
        callSetDigest = refreshed.call_set_digest;
      } else {
        callSetDigest = (await s.tool('mission_task_reconciliation_preview', seeded.input, principal)).call_set_digest;
      }
      const beforeCorruption = await s.memory.getMission('p', seeded.input.mission_id);
      if (corruption === 'task-state-checkpoint-hash') {
        await s.memory.updateMission('p', seeded.input.mission_id, {task_state: {...beforeCorruption.task_state, plan_hash: 'f'.repeat(16)}});
      } else {
        const events = beforeCorruption.provider_attempt_events;
        const event = {...events.at(-1), plan_hash: `${seeded.planHash.slice(0, 16)}${'b'.repeat(48)}`};
        await s.memory.updateMission('p', seeded.input.mission_id, {provider_attempt_events: [...events.slice(0, -1), event]});
      }
      const beforeCall = await s.memory.getMission('p', seeded.input.mission_id);
      const reservationsBefore = await s.memory.listBudgetReservations('p');
      let args = {...seeded.input, expected_sequence: beforeCall.sequence};
      if (operation === 'open') args = {...args, action_id: 'hash-open-rejected', expected_call_set_digest: callSetDigest,
        reason: 'Hash mismatch must reject opening', evidence_kind: 'ticket', evidence_digest: 'd'.repeat(64)};
      else args = {...args, action_id: 'hash-decision-rejected', decision: 'confirmed_not_applied', expected_call_set_digest: callSetDigest,
        resolves_action_id: opening.action_id, expected_open_digest: crypto.createHash('sha256')
          .update(JSON.stringify(Object.fromEntries(Object.keys(opening).sort().map(key => [key, opening[key]])))).digest('hex'),
        reason: 'Hash mismatch must reject terminal decision', evidence_kind: 'provider_status', evidence_digest: 'e'.repeat(64)};
      const result = await s.tool(operation === 'open' ? 'mission_task_reconciliation_open' : 'mission_task_reconciliation_decide',
        args, operation === 'open' ? principal : approver);
      assert.equal(result.error?.code, corruption === 'task-state-checkpoint-hash' ? 'mission_reconciliation_stale' : 'mission_reconciliation_unavailable', JSON.stringify(result));
      assert.deepEqual(await s.memory.getMission('p', seeded.input.mission_id), beforeCall, 'rejected mutation preserves mission byte-for-byte');
      assert.deepEqual(await s.memory.listBudgetReservations('p'), reservationsBefore, 'rejected mutation preserves reservations');
    });
  }
}

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`mission task reconciliation preview/open on ${memoryStore} store`, async t => {
  const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  const seeded = await seedUncertainTask(s.memory);
  const preview = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  assert.ok(!preview.error && !preview.rpcError, JSON.stringify(preview));
  assert.equal(preview.mission_sequence, seeded.mission.sequence);
  assert.equal(preview.provider_calls.length, 1);
  const reservationsBefore = await s.memory.listBudgetReservations('p');
  const openInput = {...seeded.input, action_id: 'review-1', expected_call_set_digest: preview.call_set_digest,
    reason: 'Operator is collecting provider evidence', evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)};
  const opened = await s.tool('mission_task_reconciliation_open', openInput, principal);
  assert.equal(opened.opened, true);
  assert.equal(opened.replayed, false);
  assert.equal(opened.record.decision, 'unresolved');
  const after = await s.memory.getMission('p', 'm');
  assert.equal(after.task_state.tasks.task.state, 'uncertain');
  assert.equal(after.task_reconciliations.length, 1);
  assert.deepEqual(await s.memory.listBudgetReservations('p'), reservationsBefore);
  assert.equal(s.calls.length, 0);
  const replay = await s.tool('mission_task_reconciliation_open', openInput, principal);
  assert.equal(replay.replayed, true);
  assert.equal((await s.memory.getMission('p', 'm')).task_reconciliations.length, 1);
  const inspection = await s.memory.inspectIntegrity({projectId: 'p'});
  assert.deepEqual(inspection.issues, []);
  const snapshot = await s.memory.exportSnapshot();
  const restored = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  await restored.memory.importSnapshot(snapshot);
  assert.equal((await restored.memory.getMission('p', 'm')).task_reconciliations[0].action_id, 'review-1');
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`concurrent task reconciliation openings have one CAS winner on ${memoryStore}`, async t => {
  const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  const seeded = await seedUncertainTask(s.memory);
  const preview = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  const base = {...seeded.input, expected_call_set_digest: preview.call_set_digest,
    reason: 'Concurrent operator review', evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)};
  const results = await Promise.all(['review-race-a', 'review-race-b'].map(action_id =>
    s.tool('mission_task_reconciliation_open', {...base, action_id}, principal)));
  assert.equal(results.filter(result => result.opened).length, 1);
  assert.equal(results.filter(result => result.error?.code === 'mission_reconciliation_stale').length, 1);
  assert.equal((await s.memory.getMission('p', 'm')).task_reconciliations.length, 1);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`confirmed_not_applied atomically releases only the matching reservation on ${memoryStore}`, async t => {
  const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  const seeded = await seedUncertainTask(s.memory);
  const before = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  const opened = await s.tool('mission_task_reconciliation_open', {...seeded.input, action_id: 'review-terminal',
    expected_call_set_digest: before.call_set_digest, reason: 'Collecting authoritative provider status',
    evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)}, principal);
  assert.equal(opened.opened, true);
  const current = await s.memory.getMission('p', 'm');
  const previewInput = {...seeded.input, expected_sequence: current.sequence};
  const preview = await s.tool('mission_task_reconciliation_preview', previewInput, principal);
  const decision = {...previewInput, action_id: 'decision-terminal', resolves_action_id: preview.open_action_id,
    expected_open_digest: preview.open_record_digest, decision: 'confirmed_not_applied', expected_call_set_digest: preview.call_set_digest,
    reason: 'Provider confirmed request was not applied', evidence_kind: 'provider_status', evidence_digest: 'c'.repeat(64)};
  const result = await s.tool('mission_task_reconciliation_decide', decision, approver);
  assert.equal(result.decided, true);
  assert.equal(result.replayed, false);
  assert.equal(result.record.decision, 'confirmed_not_applied');
  assert.equal((await s.memory.listBudgetReservations('p')).total, 0);
  const after = await s.memory.getMission('p', 'm');
  assert.equal(after.task_state.tasks.task.state, 'uncertain');
  assert.equal(after.task_reconciliations.length, 2);
  const tampered = structuredClone(after.task_reconciliations);
  tampered[1].provider_call_ids = ['substituted-call-id'];
  assert.throws(() => validateMissionTaskReconciliationHistory(tampered, {integrity: true}), error => error.code === 'memory_integrity');
  assert.equal(s.calls.length, 0);
  assert.equal((await s.tool('mission_task_reconciliation_decide', decision, approver)).replayed, true);
  assert.deepEqual((await s.memory.inspectIntegrity({projectId: 'p'})).issues, []);
  const snapshot = await s.memory.exportSnapshot();
  const restored = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  await restored.memory.importSnapshot(snapshot);
  assert.equal((await restored.memory.getMission('p', 'm')).task_reconciliations[1].decision, 'confirmed_not_applied');
  assert.equal((await restored.memory.reserveBudgetReservation(seeded.reservation, {})).ok, true);
  assert.ok((await restored.memory.inspectIntegrity({projectId: 'p'})).issues.some(issue =>
    issue.type === 'corrupt_mission_state' && issue.mission === 'm'));
});

for (const crashPoint of ['after-journal', 'after-write-1', 'after-write-2', 'after-write-3']) test(`filesystem task reconciliation recovers ${crashPoint}`, async t => {
  const s = await stack(t);
  const seeded = await seedUncertainTask(s.memory);
  const initial = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  await s.tool('mission_task_reconciliation_open', {...seeded.input, action_id: 'review-crash-recovery',
    expected_call_set_digest: initial.call_set_digest, reason: 'Review before crash test', evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)}, principal);
  const current = await s.memory.getMission('p', 'm');
  const preview = await s.tool('mission_task_reconciliation_preview', {...seeded.input, expected_sequence: current.sequence}, principal);
  const record = taskDecisionRecord(current.task_reconciliations[0], current, preview, seeded.reservation);
  const fixture = path.join(import.meta.dirname, '..', 'test-fixtures', 'mtr-fs-crash.mjs');
  const child = spawnSync(process.execPath, [fixture, s.memory.root, JSON.stringify(record), crashPoint], {encoding: 'utf8', timeout: 10_000});
  assert.equal(child.status, 73, `child must stop at ${crashPoint}: ${child.stderr}`);
  s.memory.lockTimeoutMs = 5_000;
  s.memory.lockStaleMs = 1;
  const replay = await s.memory.reconcileMissionTask(record);
  assert.equal(replay.replayed, true);
  assert.equal((await s.memory.listBudgetReservations('p')).total, 0);
  const after = await s.memory.getMission('p', 'm');
  assert.equal(after.task_reconciliations.filter(item => item.schema === 2).length, 1);
  assert.equal(after.task_state.tasks.task.state, 'uncertain');
  assert.deepEqual((await s.memory.inspectIntegrity({projectId: 'p'})).issues, []);
  assert.equal(s.calls.length, 0);
});

for (const recoveryCrashPoint of ['after-write-1', 'after-write-2']) test(`filesystem task reconciliation resumes after crash during recovery ${recoveryCrashPoint}`, async t => {
  const s = await stack(t);
  const seeded = await seedUncertainTask(s.memory);
  const initial = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  await s.tool('mission_task_reconciliation_open', {...seeded.input, action_id: 'review-recovery-crash',
    expected_call_set_digest: initial.call_set_digest, reason: 'Review before recovery crash test', evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)}, principal);
  const current = await s.memory.getMission('p', 'm');
  const preview = await s.tool('mission_task_reconciliation_preview', {...seeded.input, expected_sequence: current.sequence}, principal);
  const record = taskDecisionRecord(current.task_reconciliations[0], current, preview, seeded.reservation);
  const dir = path.join(import.meta.dirname, '..', 'test-fixtures');
  const firstCrash = spawnSync(process.execPath, [path.join(dir, 'mtr-fs-crash.mjs'),
    s.memory.root, JSON.stringify(record), 'after-write-1'], {encoding: 'utf8', timeout: 10_000});
  assert.equal(firstCrash.status, 73, `initial child must leave a pending transaction: ${firstCrash.stderr}`);
  const transactionDir = path.join(s.memory.root, 'usage', 'transactions');
  const pendingFiles = (await fs.readdir(transactionDir)).filter(name => /^pending-task-reconcile-[a-f0-9]{40}\.json$/.test(name));
  assert.equal(pendingFiles.length, 1);
  const manifest = JSON.parse(await fs.readFile(path.join(transactionDir, pendingFiles[0]), 'utf8'));
  assert.equal(manifest.writes.length, 3);
  const rawMission = JSON.parse(await fs.readFile(s.memory.missionFile('p', 'm'), 'utf8'));
  assert.equal(rawMission.task_reconciliations.length, 1, 'mission projection is still at the opening state before recovery');
  const rawLedger = JSON.parse(await fs.readFile(path.join(s.memory.usageDir(), 'budget-reservations.json'), 'utf8'));
  assert.equal(Object.hasOwn(rawLedger.reservations, seeded.reservation.id), false, 'first journaled projection was applied');
  const rawDaily = JSON.parse(await fs.readFile(path.join(s.memory.usageDir(), `${seeded.reservation.day}.json`), 'utf8'));
  assert.equal(Object.hasOwn(rawDaily._budget_reservations, seeded.reservation.id), true, 'daily mirror still awaits recovery');
  const recoveryCrash = spawnSync(process.execPath, [path.join(dir, 'mtr-fs-recovery-crash.mjs'),
    s.memory.root, recoveryCrashPoint], {encoding: 'utf8', timeout: 10_000});
  assert.equal(recoveryCrash.status, 73, `recovery child must stop after ${recoveryCrashPoint}: ${recoveryCrash.stderr}`);
  s.memory.lockTimeoutMs = 5_000;
  s.memory.lockStaleMs = 1;
  const replay = await s.memory.reconcileMissionTask(record);
  assert.equal(replay.replayed, true);
  assert.equal((await s.memory.listBudgetReservations('p')).total, 0);
  const after = await s.memory.getMission('p', 'm');
  assert.equal(after.task_reconciliations.filter(item => item.schema === 2).length, 1);
  assert.equal(after.task_state.tasks.task.state, 'uncertain');
  assert.deepEqual((await s.memory.inspectIntegrity({projectId: 'p'})).issues, []);
  assert.equal(s.calls.length, 0);
});

test('SQLite task reconciliation crash rolls back before retry', async t => {
  const s = await stack(t, {cfg: {memoryStore: 'sqlite-wal'}});
  const seeded = await seedUncertainTask(s.memory);
  const initial = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  await s.tool('mission_task_reconciliation_open', {...seeded.input, action_id: 'review-sqlite-crash',
    expected_call_set_digest: initial.call_set_digest, reason: 'Review before crash test', evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)}, principal);
  const current = await s.memory.getMission('p', 'm');
  const preview = await s.tool('mission_task_reconciliation_preview', {...seeded.input, expected_sequence: current.sequence}, principal);
  const record = taskDecisionRecord(current.task_reconciliations[0], current, preview, seeded.reservation);
  const fixture = path.join(import.meta.dirname, '..', 'test-fixtures', 'mtr-sqlite-crash.mjs');
  const child = spawnSync(process.execPath, [fixture, s.memory.file, JSON.stringify(record)], {encoding: 'utf8', timeout: 10_000});
  assert.equal(child.status, 73, `SQLite child must stop inside the transaction: ${child.stderr}`);
  s.memory.lockTimeoutMs = 5_000;
  s.memory.lockStaleMs = 1;
  assert.equal((await s.memory.listBudgetReservations('p')).total, 1);
  assert.equal((await s.memory.getMission('p', 'm')).task_reconciliations.length, 1);
  const result = await s.memory.reconcileMissionTask(record);
  assert.equal(result.replayed, false);
  assert.equal((await s.memory.listBudgetReservations('p')).total, 0);
  assert.equal((await s.memory.getMission('p', 'm')).task_state.tasks.task.state, 'uncertain');
  assert.deepEqual((await s.memory.inspectIntegrity({projectId: 'p'})).issues, []);
  assert.equal(s.calls.length, 0);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`task terminal decision rejects same opener and missing approval scope on ${memoryStore}`, async t => {
  const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  const seeded = await seedUncertainTask(s.memory);
  const initial = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  await s.tool('mission_task_reconciliation_open', {...seeded.input, action_id: 'review-auth', expected_call_set_digest: initial.call_set_digest,
    reason: 'Review', evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)}, principal);
  const mission = await s.memory.getMission('p', 'm');
  const taskInput = {...seeded.input, expected_sequence: mission.sequence};
  const preview = await s.tool('mission_task_reconciliation_preview', taskInput, principal);
  const decision = {...taskInput, action_id: 'decision-auth', resolves_action_id: preview.open_action_id, expected_open_digest: preview.open_record_digest,
    decision: 'confirmed_not_applied', expected_call_set_digest: preview.call_set_digest, reason: 'Review complete',
    evidence_kind: 'ticket', evidence_digest: 'c'.repeat(64)};
  const sameActor = await s.tool('mission_task_reconciliation_decide', decision, {...approver, identity: principal.identity});
  assert.equal(sameActor.error?.code, 'mission_reconciliation_conflict');
  const noScope = await s.tool('mission_task_reconciliation_decide', decision,
    {...approver, scopes: new Set(['mission:reconcile', 'memory:write'])});
  assert.ok(noScope.rpcError || noScope.error?.code === 'forbidden');
  assert.equal((await s.memory.listBudgetReservations('p')).total, 1);
  assert.equal((await s.memory.getMission('p', 'm')).task_reconciliations.length, 1);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`concurrent terminal decisions have one atomic winner on ${memoryStore}`, async t => {
  const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  const seeded = await seedUncertainTask(s.memory);
  const first = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  await s.tool('mission_task_reconciliation_open', {...seeded.input, action_id: 'review-race-terminal',
    expected_call_set_digest: first.call_set_digest, reason: 'Review', evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)}, principal);
  const mission = await s.memory.getMission('p', 'm');
  const taskInput = {...seeded.input, expected_sequence: mission.sequence};
  const preview = await s.tool('mission_task_reconciliation_preview', taskInput, principal);
  const common = {...taskInput, resolves_action_id: preview.open_action_id, expected_open_digest: preview.open_record_digest,
    decision: 'confirmed_not_applied', expected_call_set_digest: preview.call_set_digest,
    reason: 'Provider confirmed no effect', evidence_kind: 'provider_status', evidence_digest: 'c'.repeat(64)};
  const results = await Promise.all(['decision-race-a', 'decision-race-b'].map(action_id =>
    s.tool('mission_task_reconciliation_decide', {...common, action_id}, approver)));
  assert.equal(results.filter(result => result.decided).length, 1);
  assert.equal(results.filter(result => result.error?.code === 'mission_reconciliation_stale').length, 1);
  assert.equal((await s.memory.listBudgetReservations('p')).total, 0);
  assert.equal((await s.memory.getMission('p', 'm')).task_reconciliations.filter(item => item.schema === 2).length, 1);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`terminal CAS rejects a duplicate reservation inserted after preview on ${memoryStore}`, async t => {
  const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  const seeded = await seedUncertainTask(s.memory);
  const initial = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  await s.tool('mission_task_reconciliation_open', {...seeded.input, action_id: 'review-duplicate-reservation',
    expected_call_set_digest: initial.call_set_digest, reason: 'Review', evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)}, principal);
  const mission = await s.memory.getMission('p', 'm');
  const taskInput = {...seeded.input, expected_sequence: mission.sequence};
  const preview = await s.tool('mission_task_reconciliation_preview', taskInput, principal);
  const decision = {...taskInput, action_id: 'decision-duplicate-reservation', resolves_action_id: preview.open_action_id,
    expected_open_digest: preview.open_record_digest, decision: 'confirmed_not_applied', expected_call_set_digest: preview.call_set_digest,
    reason: 'Provider confirmed no effect', evidence_kind: 'provider_status', evidence_digest: 'c'.repeat(64)};
  const list = s.memory.listBudgetReservations.bind(s.memory);
  let inserted = false;
  s.memory.listBudgetReservations = async (...args) => {
    const page = await list(...args);
    if (!inserted) {
      inserted = true;
      const duplicate = {...seeded.reservation, id: 'reservation-duplicate', usage_id: 'reservation-duplicate'};
      assert.equal((await s.memory.reserveBudgetReservation(duplicate, {})).ok, true);
    }
    return page;
  };
  const result = await s.tool('mission_task_reconciliation_decide', decision, approver);
  assert.equal(result.error?.code, 'mission_reconciliation_unavailable');
  assert.equal((await list('p')).total, 2);
  assert.equal((await s.memory.getMission('p', 'm')).task_reconciliations.length, 1);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`confirmed_not_applied fails closed when any correlated call succeeded on ${memoryStore}`, async t => {
  const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  const seeded = await seedUncertainTask(s.memory, 'm', 'job-1', {successfulCall: true});
  const before = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  await s.tool('mission_task_reconciliation_open', {...seeded.input, action_id: 'review-success-conflict',
    expected_call_set_digest: before.call_set_digest, reason: 'Review', evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)}, principal);
  const mission = await s.memory.getMission('p', 'm');
  const taskInput = {...seeded.input, expected_sequence: mission.sequence};
  const preview = await s.tool('mission_task_reconciliation_preview', taskInput, principal);
  const result = await s.tool('mission_task_reconciliation_decide', {...taskInput, action_id: 'decision-success-conflict',
    resolves_action_id: preview.open_action_id, expected_open_digest: preview.open_record_digest, decision: 'confirmed_not_applied',
    expected_call_set_digest: preview.call_set_digest, reason: 'Review', evidence_kind: 'ticket', evidence_digest: 'c'.repeat(64)}, approver);
  assert.equal(result.error?.code, 'mission_reconciliation_unavailable');
  assert.equal((await s.memory.listBudgetReservations('p')).total, 1);
  assert.equal((await s.memory.getMission('p', 'm')).task_reconciliations.length, 1);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`mission task reconciliation rejects unauthorized/stale calls on ${memoryStore}`, async t => {
  const s = await stack(t, {cfg: memoryStore === 'sqlite-wal' ? {memoryStore} : {}});
  const seeded = await seedUncertainTask(s.memory);
  const unauthenticated = await s.tool('mission_task_reconciliation_preview', seeded.input,
    {scopes: new Set(['mission:reconcile', 'memory:read']), projectIds: new Set(['p'])});
  assert.ok(unauthenticated.rpcError);
  const wrongProject = await s.tool('mission_task_reconciliation_preview', seeded.input,
    {...principal, projectIds: new Set(['elsewhere'])});
  assert.ok(wrongProject.error || wrongProject.rpcError);
  const preview = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  const openInput = {...seeded.input, action_id: 'review-2', expected_call_set_digest: 'c'.repeat(64),
    reason: 'Review', evidence_kind: 'ticket', evidence_digest: 'b'.repeat(64)};
  const secretReason = await s.tool('mission_task_reconciliation_open', {...openInput, action_id: 'review-secret',
    expected_call_set_digest: preview.call_set_digest, reason: `creden${'tial sk-'+'proj-'}${'a'.repeat(32)}`}, principal);
  assert.equal(secretReason.error?.code, 'invalid_mission_task_reconciliation');
  const stale = await s.tool('mission_task_reconciliation_open', openInput, principal);
  assert.equal(stale.error?.code, 'mission_reconciliation_stale');
  const wrongDigest = await s.tool('mission_task_reconciliation_open', {...openInput, action_id: 'review-3', expected_call_set_digest: preview.call_set_digest,
    expected_sequence: seeded.input.expected_sequence - 1}, principal);
  assert.equal(wrongDigest.error?.code, 'mission_reconciliation_stale');
  assert.equal((await s.memory.getMission('p', 'm')).task_reconciliations, undefined);
});

test('mission task reconciliation rejects provider events owned by a different job', async t => {
  const s = await stack(t);
  const seeded = await seedUncertainTask(s.memory, 'm', 'foreign-job');
  const result = await s.tool('mission_task_reconciliation_preview', seeded.input, principal);
  assert.equal(result.error?.code, 'mission_reconciliation_unavailable');
});
