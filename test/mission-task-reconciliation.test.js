import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {stack} from './helpers-410.js';
import {validateMissionTaskReconciliationHistory} from '../src/mission-task-reconciliation.js';

const principal = {authenticated: true, identity: 'token:operator-a', scopes: new Set(['mission:reconcile', 'memory:read', 'memory:write']), projectIds: new Set(['p'])};
const approver = {authenticated: true, identity: 'token:operator-b', scopes: new Set(['mission:reconcile', 'mission:reconcile:approve', 'memory:write']), projectIds: new Set(['p'])};

async function seedUncertainTask(memory, missionId = 'm', providerJobId = 'job-1', {successfulCall = false} = {}) {
  await memory.startMission('p', missionId, {goal: 'test'});
  const attemptId = crypto.randomUUID();
  const providerAttemptId = crypto.randomUUID();
  const providerCallId = crypto.randomUUID();
  const planHash = 'a'.repeat(64);
  const at = new Date().toISOString();
  await memory.updateMission('p', missionId, {
    dag_state: {job_id: 'job-1', plan_hash: planHash, nodes: {task: {status: 'uncertain', generation: 1, attempt_id: attemptId}}},
    task_state: {schema: 1, job_id: 'job-1', plan_hash: planHash, checkpoint_version: 2,
      tasks: {task: {state: 'uncertain', generation: 1, attempts: 1, attempt_id: attemptId, attempt_status: 'outcome_unknown'}}},
    task_attempts: [
      {schema: 1, attempt_id: attemptId, job_id: 'job-1', plan_hash: planHash, task_id: 'task', generation: 1, attempt: 1,
        status: 'started', actor: 'mission_dag', checkpoint_version: 1, occurred_at: at},
      {schema: 1, attempt_id: attemptId, job_id: 'job-1', plan_hash: planHash, task_id: 'task', generation: 1, attempt: 1,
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
    expected_call_set_digest: preview.call_set_digest, reason: `credential sk-proj-${'a'.repeat(32)}`}, principal);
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
