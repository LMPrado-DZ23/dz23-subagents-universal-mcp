import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {atomicJson} from '../src/fsutil.js';

async function seeded(root) {
  const memory = new ProjectMemory(root);
  for (const [project, mission] of [['alpha', 'remove'], ['alpha', 'keep'], ['beta', 'keep']]) {
    await memory.initProject(project);
    await memory.startMission(project, mission, {goal: `${project}/${mission}`});
    await memory.appendEvent(project, mission, 'fixture', {project, mission});
    await memory.recordUsage(project, mission, {usage_id: `${project}-${mission}`, at: '2026-12-10T12:00:00.000Z',
      status: 'success', provider: 'fixture', model: 'fixture', input_tokens: 10, output_tokens: 2, total_tokens: 12, estimated_cost_usd: 0.25});
  }
  return memory;
}

test('filesystem mission erasure removes only its files and attributable usage', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-live-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = await seeded(root);
  const result = await memory.eraseMission('alpha', 'remove');
  assert.equal(result.erased, true);
  assert.equal(await memory.getMission('alpha', 'remove'), null);
  assert.equal((await memory.getMission('alpha', 'keep')).goal, 'alpha/keep');
  assert.equal((await memory.getProject('alpha')).usage_totals.calls, 1);
  assert.equal((await memory.getProject('beta')).usage_totals.calls, 1);
  assert.equal((await memory.getDailyUsage('2026-12-10')).calls, 2);
  assert.deepEqual((await memory.usageRecords('alpha', 'remove')), []);
});

test('filesystem project erasure removes project tree and recovery replays durable intent idempotently', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-recover-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = await seeded(root);
  const result = await memory.eraseProject('alpha');
  assert.equal(result.erased, true);
  assert.equal(await memory.getProject('alpha'), null);
  assert.deepEqual(await memory.listProjects(), ['beta']);
  assert.equal((await memory.getDailyUsage('2026-12-10')).calls, 1);

  await memory.initProject('gamma');
  await memory.startMission('gamma', 'remove', {goal: 'crash fixture'});
  const daily = await memory.getDailyUsage('2026-12-10');
  const intentDir = path.join(root, 'erasures');
  await fs.mkdir(intentDir, {recursive: true});
  const id = '12345678-1234-4234-8234-123456789abc';
  const file = path.join(intentDir, `pending-${id}.json`);
  await atomicJson(file, {schema: 1, id, project_id: 'gamma', writes: [],
    result: {erased: true, scope: 'project', removed_entries: 1, receipts_removed: 0, usage_removed: {}}});
  const recovered = await memory.recoverErasures();
  assert.equal(recovered.length, 1);
  assert.equal(await memory.getProject('gamma'), null);
  assert.equal((await memory.recoverErasures()).length, 0);
  assert.equal((await memory.getDailyUsage('2026-12-10')).calls, daily.calls);

  await memory.initProject('delta');
  await memory.startMission('delta', 'remove', {goal: 'pending snapshot guard'});
  const pendingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const pendingFile = path.join(intentDir, `pending-${pendingId}.json`);
  await atomicJson(pendingFile, {schema: 1, id: pendingId, project_id: 'delta', writes: [],
    result: {erased: true, scope: 'project', removed_entries: 1, receipts_removed: 0, usage_removed: {}}});
  await assert.rejects(memory.exportSnapshot(), error => error.code === 'memory_erasure_partial');
  await memory.recoverErasures();
  assert.equal(await memory.getProject('delta'), null);
});
