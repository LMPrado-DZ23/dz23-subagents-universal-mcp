import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {claimMissionFence, releaseMissionFence, updateMissionFenced} from '../src/mission-fencing.js';
import {missionStart} from '../src/mission-manager.js';
import {runConsensus} from '../src/orchestration.js';

const sqliteSupported = (() => {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return major > 23 || (major === 23 && minor >= 4) || (major === 22 && minor >= 13);
})();

for (const backend of ['filesystem', 'sqlite']) {
  test(`${backend} fenced mission mutation rejects a stale epoch after takeover`, {skip: backend === 'sqlite' && !sqliteSupported}, async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), `dz23-fence-${backend}-`));
    let memory;
    if (backend === 'filesystem') memory = new ProjectMemory(root);
    else {
      const {SQLiteMemory} = await import('../src/sqlite-memory.js');
      memory = new SQLiteMemory(path.join(root, 'memory.sqlite'));
    }
    t.after(async () => { memory.close?.(); await fs.rm(root, {recursive: true, force: true}); });
    await memory.startMission('p', 'm');
    const first = await claimMissionFence(memory, 'p', 'm', 'old-token', new Date(Date.now() + 30_000).toISOString());
    await updateMissionFenced(memory, 'p', 'm', {summary: 'first'}, {epoch: first.epoch, token: 'old-token'});
    await releaseMissionFence(memory, 'p', 'm', 'old-token');
    const second = await claimMissionFence(memory, 'p', 'm', 'new-token', new Date(Date.now() + 30_000).toISOString());
    assert.ok(second.epoch > first.epoch);
    await assert.rejects(updateMissionFenced(memory, 'p', 'm', {summary: 'stale'}, {epoch: first.epoch, token: 'old-token'}), {code: 'mission_lease_lost'});
    await assert.rejects(memory.recordAgentResult('p', 'm', {id: 'stale', role: 'qa'}, 'stale output', {fence: {epoch: first.epoch, token: 'old-token'}}), {code: 'mission_lease_lost'});
    await assert.rejects(memory.appendEvent('p', 'm', 'stale', {}, {fence: {epoch: first.epoch, token: 'old-token'}}), {code: 'mission_lease_lost'});
    await assert.rejects(memory.recordHandoff('p', 'm', {tool: 'stale'}, {fence: {epoch: first.epoch, token: 'old-token'}}), {code: 'mission_lease_lost'});
    await updateMissionFenced(memory, 'p', 'm', {summary: 'second'}, {epoch: second.epoch, token: 'new-token'});
    const final = await memory.getMission('p', 'm');
    assert.equal(final.summary, 'second');
    assert.ok(!final.agent_outputs?.some(output => output.agent_id === 'stale'));
  });
}

test('mission_start refuses a competing fence before it can replace the stored goal', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-fence-start-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(root);
  await memory.startMission('p', 'm', {goal: 'owner goal'});
  await claimMissionFence(memory, 'p', 'm', 'owner-token', new Date(Date.now() + 30_000).toISOString());
  await assert.rejects(missionStart({router: {cfg: {stateDir: root}}, memory}, {project_id: 'p', mission_id: 'm', goal: 'stale replacement'}), {code: 'mission_busy'});
  assert.equal((await memory.getMission('p', 'm')).goal, 'owner goal');
});

test('consensus propagates one fencing epoch to reviewers and model synthesis', async () => {
  const seen = [];
  const router = {
    async refreshSharedCooldowns() {},
    availableTargets: () => [{name: 'provider-a', model: 'model-a'}, {name: 'provider-b', model: 'model-b'}, {name: 'provider-c', model: 'model-c'}],
    routingHelpers: () => ({}),
    async ensureMission() {},
    async delegate(args) { seen.push(args); return {provider: args.target, model: 'model', content: 'review', attempts: []}; }
  };
  const fence = {epoch: 8, token: 'owner-token'};
  await runConsensus(router, {project_id: 'p', mission_id: 'm', prompt: 'review', models: 2, synthesis: 'model', fence});
  assert.equal(seen.length, 3);
  assert.ok(seen.every(value => value.fence === fence));
  assert.deepEqual(seen.map(value => value.task_id), ['consensus-reviewer-1', 'consensus-reviewer-2', 'consensus-synthesis']);
});
