import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {stack, waitFor} from './helpers-410.js';
import {planHash, validatePlan} from '../src/mission-dag.js';

// Fixture-only contract slice. This does not homologate real clients, providers,
// all U03 modes, or complete mission equivalence between M1 and M2.
const definition = Object.freeze({
  schema: 1,
  goal: 'Fixture acceptance: inspect the mission contract and return a bounded result',
  acceptance_criteria: ['The fixture returns its marker and the harness records the result'],
  nodes: validatePlan({nodes: [{id: 'inspect', role: 'qa', prompt: 'Return the exact fixture marker: U03_FIXTURE_OK', max_attempts: 1}]}),
});
const definitionHash = createHash('sha256').update(JSON.stringify(definition)).digest('hex');
const dagHash = planHash(definition.nodes);
const projectId = 'u03-fixture-project';

test('U03 fixture-only M1 harness orchestration and M2 DZ23 DAG share the versioned mission definition', async t => {
  const m1 = await stack(t, {caller: async () => ({content: 'U03_FIXTURE_OK'})});
  const m2Gate = deferred();
  let m2Started = false;
  const m2 = await stack(t, {caller: async () => {
    m2Started = true;
    await m2Gate.promise;
    return {content: 'U03_FIXTURE_OK'};
  }});

  // M1: the test harness explicitly chooses and calls each MCP operation.
  const m1MissionId = 'u03-fixture-m1';
  await m1.tool('project_init', {project_id: projectId});
  const m1Result = await m1.tool('delegate', {
    project_id: projectId,
    mission_id: m1MissionId,
    goal: definition.goal,
    prompt: definition.nodes[0].prompt,
    role: 'qa',
    target: 'p1:m'
  });
  assert.equal(m1Result.error, undefined, JSON.stringify(m1Result));
  assert.match(m1Result.content, /U03_FIXTURE_OK/);
  await m1.tool('memory_checkpoint', {
    project_id: projectId,
    mission_id: m1MissionId,
    goal: definition.goal,
    acceptance_criteria: definition.acceptance_criteria,
    summary: 'Fixture-only M1 result observed by the harness.',
    artifacts: [`fixture_definition_sha256:${definitionHash}`, `fixture_dag_hash:${dagHash}`],
    completed_tasks: ['inspect']
  });
  const m1State = await m1.tool('mission_status', {project_id: projectId, mission_id: m1MissionId, include_outputs: true});
  assert.equal(m1State.state.project_id, projectId);
  assert.equal(m1State.state.mission_id, m1MissionId);
  assert.equal(m1State.state.goal, definition.goal);
  assert.deepEqual(m1State.state.acceptance_criteria, definition.acceptance_criteria);
  assert.ok(m1State.state.artifacts.includes(`fixture_definition_sha256:${definitionHash}`));
  assert.ok(m1State.state.artifacts.includes(`fixture_dag_hash:${dagHash}`));
  assert.equal(m1.calls.length, 1, 'M1 fixture uses one local stub dispatch chosen by the harness');
  assert.equal(m1State.state.job_state, undefined, 'M1 public tool sequence does not create a DZ23 job_id');

  // M2: mission_start admits the same goal, criteria and DAG; the harness only
  // observes status and requests safe cancellation while the fixture is gated.
  const m2MissionId = 'u03-fixture-m2';
  const m2Start = await m2.tool('mission_start', {
    project_id: projectId,
    mission_id: m2MissionId,
    goal: definition.goal,
    acceptance_criteria: definition.acceptance_criteria,
    roles: ['qa'],
    max_iterations: 1,
    plan: {nodes: definition.nodes}
  });
  assert.equal(m2Start.error, undefined, JSON.stringify(m2Start));
  assert.ok(m2Start.job_id);
  await waitFor(() => m2Started);
  const m2Observed = await m2.tool('mission_status_job', {job_id: m2Start.job_id});
  assert.equal(m2Observed.project_id, projectId);
  assert.equal(m2Observed.mission_id, m2MissionId);
  assert.equal(m2Observed.job_id, m2Start.job_id);
  assert.ok(['queued', 'running'].includes(m2Observed.status));
  const m2State = await m2.memory.getMission(projectId, m2MissionId);
  assert.equal(m2State.goal, definition.goal);
  assert.deepEqual(m2State.acceptance_criteria, definition.acceptance_criteria);
  assert.equal(m2State.job_queue.spec.plan_hash, dagHash);
  assert.deepEqual(m2State.job_queue.spec.nodes, JSON.parse(JSON.stringify(definition.nodes)));

  const cancelled = await m2.tool('mission_cancel', {job_id: m2Start.job_id});
  assert.ok(['cancelling', 'cancelled'].includes(cancelled.status), JSON.stringify(cancelled));
  m2Gate.resolve();
  await waitFor(async () => ['cancelled', 'failed_safe'].includes((await m2.tool('mission_status_job', {job_id: m2Start.job_id})).status));
  assert.equal((await m2.tool('mission_status_job', {job_id: m2Start.job_id})).status, 'cancelled');
  assert.equal(m2.calls.length, 1, 'M2 cancellation prevents the queued DAG node from dispatching again');

  // Both isolated runs received the same immutable definition and computed hash.
  assert.equal(createHash('sha256').update(JSON.stringify(definition)).digest('hex'), definitionHash);
  assert.equal(planHash(definition.nodes), dagHash);
  assert.equal(m2State.job_queue.spec.goal, definition.goal);
  assert.deepEqual(m2State.job_queue.spec.acceptance_criteria, definition.acceptance_criteria);
});

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
}
