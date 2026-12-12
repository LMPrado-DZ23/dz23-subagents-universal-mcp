import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {stack} from './helpers-410.js';

const principal = {authenticated: true, identity: 'token:operator-a', scopes: new Set(['mission:reconcile', 'memory:read', 'memory:write']), projectIds: new Set(['p'])};

async function seedUncertainTask(memory, missionId = 'm', providerJobId = 'job-1') {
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
    provider_attempt_events: ['prepared', 'submitted', 'unknown'].map(state => ({schema: 2, attempt_id: providerAttemptId,
      project_id: 'p', mission_id: missionId, job_id: providerJobId, task_id: 'job-task-1', provider_call_id: providerCallId,
      task_attempt_id: attemptId, task_generation: 1, plan_hash: planHash, dag_task_id: 'task', provider: 'test-provider',
      model: 'test-model', role: 'qa', state, at}))
  });
  const mission = await memory.getMission('p', missionId);
  return {mission, attemptId, planHash, input: {project_id: 'p', mission_id: missionId, task_id: 'task',
    task_attempt_id: attemptId, task_generation: 1, plan_hash: planHash, expected_sequence: mission.sequence}};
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
