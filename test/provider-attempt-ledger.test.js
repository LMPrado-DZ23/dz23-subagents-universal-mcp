import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {createMemoryStore} from '../src/memory-store-factory.js';
import {claimMissionFence, releaseMissionFence} from '../src/mission-fencing.js';
import {appendProviderAttemptEvent, PROVIDER_ATTEMPT_EVENT_LIMIT} from '../src/provider-attempt-ledger.js';
import {ProviderError} from '../src/provider-errors.js';
import {stack, waitFor} from './helpers-410.js';

const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const sqliteAvailable = nodeMajor > 23 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13);

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-provider-attempt-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(root);
  await memory.initProject('project');
  await memory.startMission('project', 'mission');
  const token = 'lease-token';
  const lease = await claimMissionFence(memory, 'project', 'mission', token, new Date(Date.now() + 60_000).toISOString());
  const fence = {...lease, token};
  return {memory, fence};
}

function metadata(overrides = {}) {
  return {attempt_id: 'attempt-1', job_id: 'job-1', task_id: 'task-1', provider_call_id: 'call-1',
    provider: 'test-provider', model: 'test-model', role: 'worker', ...overrides};
}

const append = (f, state, data = metadata(), fence = f.fence) =>
  appendProviderAttemptEvent(f.memory, 'project', 'mission', data, state, {fence});

test('appends lifecycle events in order with schema v1 and metadata only', async t => {
  const f = await fixture(t);
  const prepared = await append(f, 'prepared');
  const submitted = await append(f, 'submitted');
  const succeeded = await append(f, 'succeeded');
  assert.deepEqual([prepared.schema, submitted.state, succeeded.state], [1, 'submitted', 'succeeded']);
  assert.deepEqual(Object.keys(succeeded).sort(), [
    'schema', 'attempt_id', 'project_id', 'mission_id', 'job_id', 'task_id', 'provider_call_id',
    'provider', 'model', 'role', 'state', 'at'
  ].sort());
  const serialized = JSON.stringify((await f.memory.getMission('project', 'mission')).provider_attempt_events);
  for (const forbidden of ['prompt-secret', 'result-secret', 'credential-secret', 'raw-error-secret']) assert.equal(serialized.includes(forbidden), false);
});

test('preserves and reads legacy schema v1 events unchanged', async t => {
  const f = await fixture(t);
  const legacy = {schema: 1, ...metadata(), project_id: 'project', mission_id: 'mission', state: 'prepared', at: new Date().toISOString()};
  await f.memory.updateMission('project', 'mission', {provider_attempt_events: [legacy]});
  const submitted = await append(f, 'submitted');
  assert.equal(submitted.schema, 1);
  assert.deepEqual((await f.memory.getMission('project', 'mission')).provider_attempt_events[0], legacy);
});

test('schema v2 stores strict DAG correlation and rejects incomplete or malformed metadata', async t => {
  const f = await fixture(t);
  const correlation = {task_attempt_id: 'd9428888-122b-4a19-a0e2-71e8bfa728a8', task_generation: 2,
    plan_hash: 'a'.repeat(64), dag_task_id: 'task-a'};
  const data = metadata(correlation);
  const prepared = await append(f, 'prepared', data);
  const submitted = await append(f, 'submitted', data);
  assert.equal(prepared.schema, 2);
  assert.deepEqual([prepared.task_attempt_id, prepared.task_generation, prepared.plan_hash, prepared.dag_task_id],
    [correlation.task_attempt_id, correlation.task_generation, correlation.plan_hash, correlation.dag_task_id]);
  assert.equal(submitted.schema, 2);
  for (const invalid of [
    {task_attempt_id: correlation.task_attempt_id},
    {...correlation, task_generation: 0},
    {...correlation, task_generation: Number.MAX_SAFE_INTEGER + 1},
    {...correlation, task_attempt_id: 'not-a-uuid'},
    {...correlation, dag_task_id: 'not a DAG id'},
    {...correlation, plan_hash: 'A'.repeat(64)},
    {...correlation, plan_hash: 'f'.repeat(63)}
  ]) {
    await assert.rejects(append(f, 'prepared', metadata({...invalid, attempt_id: `attempt-invalid-${Math.random()}`})),
      {code: 'invalid_provider_attempt'});
  }
  const mission = await f.memory.getMission('project', 'mission');
  await f.memory.updateMission('project', 'mission', {provider_attempt_events: mission.provider_attempt_events.map(event =>
    event.attempt_id === data.attempt_id ? {...event, task_generation: 0} : event)});
  await assert.rejects(append(f, 'succeeded', data), {code: 'memory_integrity'}, 'persisted schema v2 is revalidated on read');
});

test('provider-call transitions cannot change DAG logical-attempt correlation', async t => {
  const f = await fixture(t);
  const correlation = {task_attempt_id: 'd9428888-122b-4a19-a0e2-71e8bfa728a8', task_generation: 1,
    plan_hash: 'b'.repeat(64), dag_task_id: 'task-a'};
  await append(f, 'prepared', metadata(correlation));
  await assert.rejects(append(f, 'submitted', metadata({...correlation, task_generation: 2})), {code: 'provider_attempt_conflict'});
  assert.deepEqual((await f.memory.getMission('project', 'mission')).provider_attempt_events.map(event => event.state), ['prepared']);
});

test('direct-call appends are atomic without a fence while supplied stale fences are rejected', async t => {
  const f = await fixture(t);
  await appendProviderAttemptEvent(f.memory, 'project', 'mission', metadata({attempt_id: 'unfenced-attempt'}), 'prepared');
  await releaseMissionFence(f.memory, 'project', 'mission', f.fence.token);
  const newToken = 'new-owner';
  const lease = await claimMissionFence(f.memory, 'project', 'mission', newToken, new Date(Date.now() + 60_000).toISOString());
  const staleFence = {...lease, token: newToken};
  await assert.rejects(append(f, 'prepared', metadata(), f.fence), {code: 'mission_lease_lost'});
  const stored = (await f.memory.getMission('project', 'mission')).provider_attempt_events;
  assert.equal(stored.length, 1);
  assert.equal(stored[0].attempt_id, 'unfenced-attempt');
  assert.ok(staleFence.epoch > f.fence.epoch);
});

test('rejects invalid transitions and keeps terminal states immutable', async t => {
  const f = await fixture(t);
  await assert.rejects(append(f, 'submitted'), {code: 'invalid_provider_attempt_transition'});
  await append(f, 'prepared');
  await assert.rejects(append(f, 'succeeded'), {code: 'invalid_provider_attempt_transition'});
  await append(f, 'failed_before_effect');
  await assert.rejects(append(f, 'submitted'), {code: 'invalid_provider_attempt_transition'});
  assert.equal((await f.memory.getMission('project', 'mission')).provider_attempt_events.length, 2);
});

test('same attempt/state is idempotent only when metadata matches', async t => {
  const f = await fixture(t);
  const first = await append(f, 'prepared');
  const duplicate = await append(f, 'prepared');
  assert.deepEqual(duplicate, first);
  await assert.rejects(append(f, 'prepared', metadata({model: 'different-model'})), {code: 'provider_attempt_conflict'});
  assert.equal((await f.memory.getMission('project', 'mission')).provider_attempt_events.length, 1);
});

test('task admission is atomic across concurrent calls and a completed task cannot be replayed', async t => {
  const f = await fixture(t);
  const contenders = await Promise.allSettled([
    append(f, 'prepared', metadata({attempt_id: 'attempt-race-a'})),
    append(f, 'prepared', metadata({attempt_id: 'attempt-race-b', provider_call_id: 'call-race-b'}))
  ]);
  assert.equal(contenders.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(contenders.filter(item => item.status === 'rejected' && item.reason.code === 'provider_effect_unresolved').length, 1);
  const admitted = contenders.find(item => item.status === 'fulfilled').value;
  const winner = admitted.attempt_id === 'attempt-race-a'
    ? metadata({attempt_id: 'attempt-race-a'})
    : metadata({attempt_id: 'attempt-race-b', provider_call_id: 'call-race-b'});
  await append(f, 'submitted', winner);
  await append(f, 'succeeded', winner);
  await assert.rejects(append(f, 'prepared', metadata({attempt_id: 'attempt-replay', provider_call_id: 'call-replay'})),
    {code: 'provider_effect_unresolved'});
});

test('fails closed at the fixed event cap without dropping prior history', async t => {
  const f = await fixture(t);
  const base = metadata();
  const events = Array.from({length: PROVIDER_ATTEMPT_EVENT_LIMIT}, (_, index) => ({
    schema: 1, ...base, attempt_id: `attempt-${index}`, task_id: `task-${index}`, project_id: 'project', mission_id: 'mission',
    state: 'prepared', at: new Date(0).toISOString()
  }));
  await f.memory.updateMission('project', 'mission', {provider_attempt_events: events});
  await assert.rejects(append(f, 'prepared', metadata({attempt_id: 'attempt-over-cap', task_id: 'task-over-cap'})), {code: 'provider_attempt_ledger_full'});
  const stored = (await f.memory.getMission('project', 'mission')).provider_attempt_events;
  assert.equal(stored.length, PROVIDER_ATTEMPT_EVENT_LIMIT);
  assert.equal(stored[0].attempt_id, 'attempt-0');
});

test('strict runtime validation rejects sensitive or unknown metadata fields', async t => {
  const f = await fixture(t);
  await assert.rejects(append(f, 'prepared', metadata({prompt: 'prompt-secret'})), {code: 'invalid_provider_attempt'});
  await assert.rejects(append(f, 'prepared', metadata({credential: 'credential-secret'})), {code: 'invalid_provider_attempt'});
  await assert.rejects(append(f, 'prepared', metadata({role: 'unknown-role'})), {code: 'invalid_provider_attempt'});
  assert.equal((await f.memory.getMission('project', 'mission')).provider_attempt_events, undefined);
});

test('router records the real dispatch lifecycle and blocks retry/failover after an ambiguous provider error', async t => {
  const f = await stack(t, {caller: async () => { throw new Error('socket closed'); }});
  await f.memory.startMission('project', 'mission');
  const token = 'router-lease';
  const lease = await claimMissionFence(f.memory, 'project', 'mission', token, new Date(Date.now() + 60_000).toISOString());
  await assert.rejects(f.router.delegate({project_id: 'project', mission_id: 'mission', prompt: 'do work', target: 'p1:m', request_id: 'job-1', fence: {...lease, token}}),
    {code: 'provider_effect_unknown'});
  assert.equal(f.calls.length, 1);
  const events = (await f.memory.getMission('project', 'mission')).provider_attempt_events;
  assert.deepEqual(events.map(item => item.state), ['prepared', 'submitted', 'unknown']);
  assert.ok(events.every(item => item.schema === 1 && !Object.hasOwn(item, 'task_attempt_id')));
  const usage = await f.memory.usageRecords('project', 'mission');
  assert.equal(usage.length, 0, 'ambiguous provider usage is not recorded as observed before reconciliation');
  const reservations = await f.memory.listBudgetReservations('project');
  assert.equal(reservations.total, 1, 'the conservative reservation remains active until reconciliation');
  assert.deepEqual([reservations.items[0].attempt_id, reservations.items[0].provider_call_id], [events[0].attempt_id, events[0].provider_call_id]);
});

test('Router rejects partial DAG correlation before provider dispatch', async t => {
  const f = await stack(t);
  await assert.rejects(f.router.delegate({project_id: 'project', mission_id: 'partial-correlation', prompt: 'do work',
    task_attempt_id: 'd9428888-122b-4a19-a0e2-71e8bfa728a8'}), {code: 'invalid_request'});
  assert.equal(f.calls.length, 0);
  assert.equal((await f.memory.getMission('project', 'partial-correlation'))?.provider_attempt_events, undefined);
});

test('unfenced direct calls are ledgered and HTTP status alone never proves no effect', async t => {
  const f = await stack(t, {caller: async () => { throw Object.assign(new Error('request rejected'), {status: 422, kind: 'invalid_request'}); }});
  await assert.rejects(f.router.delegate({project_id: 'project', mission_id: 'direct-unknown', prompt: 'do work', target: 'p1:m', request_id: 'req-direct-unknown'}),
    {code: 'provider_effect_unknown'});
  assert.equal(f.calls.length, 1);
  assert.deepEqual((await f.memory.getMission('project', 'direct-unknown')).provider_attempt_events.map(item => item.state),
    ['prepared', 'submitted', 'unknown']);
  await assert.rejects(f.router.delegate({project_id: 'project', mission_id: 'direct-unknown', prompt: 'retry same task', target: 'p1:m', request_id: 'req-direct-unknown'}),
    {code: 'provider_effect_unresolved'});
  assert.equal(f.calls.length, 1, 'a later direct call cannot replay an unresolved mission task');
});

test('failed unknown-event persistence keeps the durable submitted marker and never retries', async t => {
  const f = await stack(t, {caller: async () => { throw new Error('connection reset'); }});
  const mutateMission = f.memory.mutateMission.bind(f.memory);
  f.memory.mutateMission = (projectId, missionId, mutate) => mutateMission(projectId, missionId, current => {
    const next = mutate(current);
    if (next.provider_attempt_events?.at(-1)?.state === 'unknown') throw new Error('injected unknown-event write failure');
    return next;
  });
  await assert.rejects(f.router.delegate({project_id: 'project', mission_id: 'unknown-write-failure', prompt: 'do work', target: 'p1:m'}),
    {code: 'provider_effect_unknown'});
  assert.equal(f.calls.length, 1);
  assert.deepEqual((await f.memory.getMission('project', 'unknown-write-failure')).provider_attempt_events.map(item => item.state),
    ['prepared', 'submitted']);
});

test('a lost submitted-write acknowledgement cannot cross the adapter dispatch boundary', async t => {
  const f = await stack(t, {cfg: {maxRetries: 0, rotation: ['p1:m']}});
  const mutateMission = f.memory.mutateMission.bind(f.memory);
  let loseAcknowledgement = true;
  f.memory.mutateMission = async (projectId, missionId, mutate) => {
    const result = await mutateMission(projectId, missionId, mutate);
    const stored = await f.memory.getMission(projectId, missionId);
    if (loseAcknowledgement && stored.provider_attempt_events?.at(-1)?.state === 'submitted') {
      loseAcknowledgement = false;
      throw new Error('injected lost storage acknowledgement');
    }
    return result;
  };
  await assert.rejects(f.router.delegate({project_id: 'project', mission_id: 'submitted-ack-loss', prompt: 'do work', target: 'p1:m', request_id: 'req-ack-loss'}),
    {code: 'all_providers_failed'});
  assert.equal(f.calls.length, 0, 'callTarget awaits the submitted marker before invoking the adapter');
  const events = (await f.memory.getMission('project', 'submitted-ack-loss')).provider_attempt_events;
  assert.deepEqual(events.map(item => item.state), ['prepared', 'submitted', 'failed_before_effect']);
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`unknown provider effect retains its reservation without estimated usage on ${memoryStore}`, {
  skip: memoryStore === 'sqlite-wal' && !sqliteAvailable && 'node:sqlite requires Node 22.13+ or 24+'
}, async t => {
  const f = await stack(t, {cfg: {memoryStore}, caller: async () => { throw new Error('connection reset'); }});
  await assert.rejects(f.router.delegate({project_id: 'project', mission_id: 'unknown-usage-failure', prompt: 'do work', target: 'p1:m'}),
    {code: 'provider_effect_unknown'});
  assert.ok(f.router.budget.reservedFor('mission:project/unknown-usage-failure').tokens > 0,
    'the in-process reservation continues blocking budget admission');
  const usage = await f.memory.usageRecords('project', 'unknown-usage-failure');
  assert.equal(usage.length, 0, 'unknown provider usage is deferred until a terminal decision');
  const reservations = await f.memory.listBudgetReservations('project');
  assert.equal(reservations.total, 1);
  assert.equal(reservations.items[0].status, 'submitted');
});

for (const memoryStore of ['filesystem', 'sqlite-wal']) test(`cancellation after provider dispatch retains unknown effect reservation on ${memoryStore}`, {
  skip: memoryStore === 'sqlite-wal' && !sqliteAvailable && 'node:sqlite requires Node 22.13+ or 24+'
}, async t => {
  const controller = new AbortController();
  const f = await stack(t, {cfg: {memoryStore}, caller: async () => {
    controller.abort();
    throw new Error('connection reset after provider dispatch');
  }});
  await assert.rejects(f.router.delegate({project_id: 'project', mission_id: 'cancelled-unknown-effect', prompt: 'do work', target: 'p1:m',
    signal: controller.signal}), error => error.code === 'cancelled' && error.details.effect_outcome_unknown === true);
  const mission = await f.memory.getMission('project', 'cancelled-unknown-effect');
  assert.deepEqual(mission.provider_attempt_events.map(item => item.state), ['prepared', 'submitted', 'unknown']);
  assert.equal((await f.memory.usageRecords('project', 'cancelled-unknown-effect')).length, 0);
  const reservations = await f.memory.listBudgetReservations('project');
  assert.equal(reservations.total, 1);
  assert.equal(reservations.items[0].status, 'submitted');
});

test('a known pre-effect provider failure keeps its durable reservation when usage settlement fails', async t => {
  const f = await stack(t, {cfg: {maxRetries: 0}, caller: async () => {
    throw new ProviderError({kind: 'rate_limited', provider: 'p1', model: 'm', effectOutcome: 'failed_before_effect'});
  }});
  f.memory.recordUsage = async () => { throw new Error('injected usage persistence failure'); };
  await assert.rejects(f.router.delegate({project_id: 'project', mission_id: 'pre-effect-usage-failure', prompt: 'do work', target: 'p1:m'}),
    error => error.code === 'all_providers_failed');
  const reservations = await f.memory.listBudgetReservations('project');
  assert.ok(reservations.total > 0, 'failed settlement must not erase budget protection');
  assert.ok(reservations.items.every(item => item.status === 'submitted'));
});

test('router records succeeded only after a real provider response', async t => {
  const f = await stack(t);
  await f.memory.startMission('project', 'mission');
  const token = 'router-lease-success';
  const lease = await claimMissionFence(f.memory, 'project', 'mission', token, new Date(Date.now() + 60_000).toISOString());
  const result = await f.router.delegate({project_id: 'project', mission_id: 'mission', prompt: 'say hello', target: 'p1:m', request_id: 'job-2', task_id: 'task-1', fence: {...lease, token}});
  assert.equal(result.content, 'answer from p1');
  const events = (await f.memory.getMission('project', 'mission')).provider_attempt_events;
  assert.deepEqual(events.map(item => item.state), ['prepared', 'submitted', 'succeeded']);
  await assert.rejects(f.router.delegate({project_id: 'project', mission_id: 'mission', prompt: 'replayed task', target: 'p1:m', request_id: 'job-2', task_id: 'task-1', fence: {...lease, token}}),
    {code: 'provider_effect_unresolved'});
  assert.equal(f.calls.length, 1, 'a duplicate successful execution identity never reaches the provider twice');
});

test('a failed terminal ledger append preserves the answer and reports a memory warning', async t => {
  const f = await stack(t);
  await f.memory.startMission('project', 'mission');
  const token = 'terminal-write-lease';
  const lease = await claimMissionFence(f.memory, 'project', 'mission', token, new Date(Date.now() + 60_000).toISOString());
  const mutateMission = f.memory.mutateMission.bind(f.memory);
  f.memory.mutateMission = (projectId, missionId, mutate) => mutateMission(projectId, missionId, current => {
    const next = mutate(current);
    if (next.provider_attempt_events?.at(-1)?.state === 'succeeded') throw new Error('injected terminal ledger write failure');
    return next;
  });
  const result = await f.router.delegate({project_id: 'project', mission_id: 'mission', prompt: 'say hello', target: 'p1:m',
    request_id: 'job-terminal-warning', fence: {...lease, token}});
  assert.equal(result.content, 'answer from p1');
  assert.ok(result.memory_warnings.includes('provider_attempt:memory_write_failed'));
  assert.deepEqual((await f.memory.getMission('project', 'mission')).provider_attempt_events.map(item => item.state), ['prepared', 'submitted']);
});

test('mission DAG persists ambiguous provider effects as uncertain instead of scheduling another attempt', async t => {
  const f = await stack(t, {caller: async () => { throw new Error('connection reset'); }});
  const started = await f.tool('mission_start', {project_id: 'project', mission_id: 'dag-unknown', goal: 'execute once',
    plan: {nodes: [{id: 'effect', prompt: 'possibly effectful', max_attempts: 3}]}});
  await waitFor(async () => ['failed', 'cancelled'].includes((await f.tool('mission_status_job', {job_id: started.job_id})).status));
  const state = await f.memory.getMission('project', 'dag-unknown');
  assert.equal(state.task_state.tasks.effect.state, 'uncertain');
  assert.equal(state.task_state.tasks.effect.attempts, 1);
  assert.deepEqual(state.provider_attempt_events.map(item => item.state), ['prepared', 'submitted', 'unknown']);
  assert.equal(f.calls.length, 1);
});

test('SQLite MemoryStore atomically persists provider attempt lifecycle under a mission fence', {skip: !sqliteAvailable && 'node:sqlite requires Node 22.13+ or 24+'}, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-provider-attempt-sqlite-'));
  const memory = await createMemoryStore({stateDir: root, memoryStore: 'sqlite-wal'});
  t.after(async () => {
    memory.close();
    await fs.rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 50});
  });
  await memory.initProject('project');
  await memory.startMission('project', 'mission');
  const token = 'sqlite-lease';
  const lease = await claimMissionFence(memory, 'project', 'mission', token, new Date(Date.now() + 60_000).toISOString());
  const fence = {...lease, token};
  const data = metadata();
  await appendProviderAttemptEvent(memory, 'project', 'mission', data, 'prepared', {fence});
  await appendProviderAttemptEvent(memory, 'project', 'mission', data, 'submitted', {fence});
  await appendProviderAttemptEvent(memory, 'project', 'mission', data, 'unknown', {fence});
  assert.deepEqual((await memory.getMission('project', 'mission')).provider_attempt_events.map(item => item.state),
    ['prepared', 'submitted', 'unknown']);
});
