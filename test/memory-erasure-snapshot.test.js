import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {SQLiteMemory} from '../src/sqlite-memory.js';
import {eraseFromPortableMemorySnapshot} from '../src/memory-erasure-snapshot.js';
import {rewriteMemorySnapshot} from '../src/memory-snapshot.js';

async function seededMemory(root) {
  const memory = new ProjectMemory(root);
  for (const [project, mission] of [['alpha', 'one'], ['alpha', 'two'], ['beta', 'one']]) {
    await memory.initProject(project);
    await memory.startMission(project, mission, {goal: `${project}/${mission}`});
    await memory.appendEvent(project, mission, 'recorded', {project, mission});
    await memory.recordUsage(project, mission, {usage_id: `${project}-${mission}`, at: '2026-12-10T12:00:00.000Z',
      status: 'success', provider: 'fixture', model: 'fixture', input_tokens: 10, output_tokens: 2, total_tokens: 12, estimated_cost_usd: 0.25});
  }
  return memory;
}

async function readStoredDailyUsage(store, day) {
  if (typeof store.dailyUsageStored === 'function') return store.dailyUsageStored(day);
  return JSON.parse(await fs.readFile(path.join(store.usageDir(), `${day}.json`), 'utf8'));
}

test('filesystem and SQLite mission/project erasure return the same public result shape', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erasure-adapter-parity-'));
  const stores = [new ProjectMemory(path.join(base, 'filesystem')), new SQLiteMemory(path.join(base, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(base, {recursive: true, force: true}); });
  const outcomes = [];
  for (const store of stores) {
    for (const [project, mission] of [['alpha', 'one'], ['alpha', 'two'], ['beta', 'one']]) {
      await store.initProject(project);
      await store.startMission(project, mission, {goal: `${project}/${mission}`});
      await store.appendEvent(project, mission, 'recorded', {project, mission});
      await store.recordUsage(project, mission, {usage_id: `${project}-${mission}`, at: '2026-12-10T12:00:00.000Z',
        status: 'success', provider: 'fixture', model: 'fixture', input_tokens: 10, output_tokens: 2, total_tokens: 12, estimated_cost_usd: 0.25});
    }
    const mission = await store.eraseMission('alpha', 'one');
    const project = await store.eraseProject('alpha');
    const missing = await store.eraseMission('alpha', 'one');
    outcomes.push([mission, project, missing].map(({erased, scope, removed_entries, removed_missions, receipts_removed, usage_removed}) =>
      ({erased, scope, removed_entries, removed_missions, receipts_removed, usage_removed})));
  }
  assert.deepEqual(outcomes[0], outcomes[1]);
  assert.equal(outcomes[0][0].removed_missions, 1);
  assert.equal(outcomes[0][1].removed_missions, 1);
  assert.equal(outcomes[0][2].removed_missions, 0);
});

test('filesystem and SQLite project erasure preserve system usage and other-project attribution', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erasure-usage-parity-'));
  const stores = [new ProjectMemory(path.join(base, 'filesystem')), new SQLiteMemory(path.join(base, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(base, {recursive: true, force: true}); });
  const outcomes = [];
  for (const store of stores) {
    for (const [project, mission, inputTokens, outputTokens] of [['alpha', 'one', 10, 2], ['beta', 'one', 20, 3]]) {
      await store.initProject(project);
      await store.startMission(project, mission);
      await store.recordUsage(project, mission, {usage_id: `${project}-usage`, at: '2026-12-10T12:00:00.000Z',
        status: 'success', provider: 'fixture', model: 'fixture', input_tokens: inputTokens, output_tokens: outputTokens,
        total_tokens: inputTokens + outputTokens, estimated_cost_usd: inputTokens / 40});
    }
    await store.recordSystemUsage({usage_id: 'system-usage', at: '2026-12-10T12:00:00.000Z',
      status: 'success', provider: 'fixture', model: 'fixture', input_tokens: 5, output_tokens: 1, total_tokens: 6, estimated_cost_usd: 0.10});
    const erasure = await store.eraseProject('alpha');
    outcomes.push({
      erasure,
      daily: await store.getDailyUsage('2026-12-10'),
      storedDaily: await readStoredDailyUsage(store, '2026-12-10'),
      remainingProjects: await store.listProjects(),
      betaUsage: (await store.getProject('beta')).usage_totals,
      betaReceipts: await store.usageRecords('beta', 'one')
    });
  }
  assert.deepEqual(outcomes[0], outcomes[1]);
  assert.equal(outcomes[0].erasure.usage_removed.input_tokens, 10);
  assert.deepEqual(outcomes[0].remainingProjects, ['beta']);
  assert.equal(outcomes[0].daily.calls, 2);
  assert.equal(outcomes[0].daily.input_tokens, 25);
  assert.equal(outcomes[0].betaUsage.input_tokens, 20);
  assert.equal(outcomes[0].betaReceipts.length, 1);
  assert.equal(outcomes[0].betaReceipts[0].input_tokens, 20);
  assert.deepEqual(Object.keys(outcomes[0].storedDaily._usage_attribution), ['beta']);
  assert.equal(outcomes[0].storedDaily._usage_attribution.beta.one.input_tokens, 20);
  assert.deepEqual(outcomes[0].storedDaily._usage_receipt_attribution, {['beta-usage']: {project_id: 'beta', mission_id: 'one'}});
  assert.deepEqual(Object.keys(outcomes[0].storedDaily._usage_receipts).sort(), ['beta-usage', 'system-usage']);
});

test('filesystem and SQLite mission erasure preserve system usage and unrelated missions', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erasure-mission-usage-parity-'));
  const stores = [new ProjectMemory(path.join(base, 'filesystem')), new SQLiteMemory(path.join(base, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(base, {recursive: true, force: true}); });
  const outcomes = [];
  for (const store of stores) {
    for (const [project, mission, inputTokens, outputTokens] of [['alpha', 'remove', 10, 1], ['alpha', 'keep', 20, 2], ['beta', 'keep', 30, 3]]) {
      await store.initProject(project);
      await store.startMission(project, mission);
      await store.recordUsage(project, mission, {usage_id: `${project}-${mission}`, at: '2026-12-10T12:00:00.000Z',
        status: 'success', provider: 'fixture', model: 'fixture', input_tokens: inputTokens, output_tokens: outputTokens,
        total_tokens: inputTokens + outputTokens, estimated_cost_usd: inputTokens / 40});
    }
    await store.recordSystemUsage({usage_id: 'system-mission-erasure', at: '2026-12-10T12:00:00.000Z',
      status: 'success', provider: 'fixture', model: 'fixture', input_tokens: 5, output_tokens: 1, total_tokens: 6, estimated_cost_usd: 0.10});
    const erasure = await store.eraseMission('alpha', 'remove');
    outcomes.push({
      erasure,
      daily: await store.getDailyUsage('2026-12-10'),
      storedDaily: await readStoredDailyUsage(store, '2026-12-10'),
      projects: await store.listProjects(),
      alphaUsage: (await store.getProject('alpha')).usage_totals,
      keptMission: await store.getMission('alpha', 'keep').then(({status, goal, usage}) => ({status, goal, usage})),
      keptMissionReceipts: await store.usageRecords('alpha', 'keep'),
      otherProjectUsage: (await store.getProject('beta')).usage_totals
    });
  }
  assert.deepEqual(outcomes[0], outcomes[1]);
  assert.equal(outcomes[0].erasure.usage_removed.input_tokens, 10);
  assert.deepEqual(outcomes[0].projects, ['alpha', 'beta']);
  assert.equal(outcomes[0].daily.calls, 3);
  assert.equal(outcomes[0].daily.input_tokens, 55);
  assert.equal(outcomes[0].alphaUsage.calls, 1);
  assert.equal(outcomes[0].keptMissionReceipts.length, 1);
  assert.equal(outcomes[0].keptMissionReceipts[0].input_tokens, 20);
  assert.equal(outcomes[0].otherProjectUsage.input_tokens, 30);
  assert.deepEqual(Object.keys(outcomes[0].storedDaily._usage_attribution).sort(), ['alpha', 'beta']);
  assert.equal(outcomes[0].storedDaily._usage_attribution.alpha.keep.input_tokens, 20);
  assert.equal(Object.hasOwn(outcomes[0].storedDaily._usage_attribution.alpha, 'remove'), false);
  assert.equal(outcomes[0].storedDaily._usage_attribution.beta.keep.input_tokens, 30);
  assert.deepEqual(outcomes[0].storedDaily._usage_receipt_attribution, {
    ['alpha-keep']: {project_id: 'alpha', mission_id: 'keep'},
    ['beta-keep']: {project_id: 'beta', mission_id: 'keep'}
  });
  assert.deepEqual(Object.keys(outcomes[0].storedDaily._usage_receipts).sort(), ['alpha-keep', 'beta-keep', 'system-mission-erasure']);
});

test('mission erasure rewrites a portable snapshot and preserves other missions and project usage totals', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-snapshot-'));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const source = await seededMemory(path.join(base, 'source'));
  const snapshot = await source.exportSnapshot();
  const result = eraseFromPortableMemorySnapshot(snapshot, {projectId: 'alpha', missionId: 'one'});
  assert.equal(result.changed, true);
  assert.equal(result.snapshot.created_at, snapshot.created_at);
  assert.equal(result.receipts_removed, 1);
  assert.equal(result.removed_missions, 1);
  const restored = new ProjectMemory(path.join(base, 'mission-restore'));
  await restored.importSnapshot(result.snapshot);
  assert.equal(await restored.getMission('alpha', 'one'), null);
  assert.equal((await restored.getMission('alpha', 'two')).goal, 'alpha/two');
  assert.equal((await restored.getProject('alpha')).usage_totals.calls, 1);
  assert.equal((await restored.getProject('beta')).usage_totals.calls, 1);
  assert.equal((await restored.getDailyUsage('2026-12-10')).calls, 2);
  assert.equal((await restored.usageRecords('alpha', 'two')).length, 1);
});

test('project erasure removes only its project tree and attributable daily receipts', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-project-'));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const source = await seededMemory(path.join(base, 'source'));
  const snapshot = await source.exportSnapshot();
  const result = eraseFromPortableMemorySnapshot(snapshot, {projectId: 'alpha'});
  assert.equal(result.changed, true);
  assert.equal(result.removed_entries, 7);
  assert.equal(result.removed_missions, 2);
  assert.equal(result.receipts_removed, 2);
  const restored = new ProjectMemory(path.join(base, 'project-restore'));
  await restored.importSnapshot(result.snapshot);
  assert.equal(await restored.getProject('alpha'), null);
  assert.equal((await restored.listProjects()).join(','), 'beta');
  assert.equal((await restored.getDailyUsage('2026-12-10')).calls, 1);
  assert.equal((await restored.usageRecords('beta', 'one')).length, 1);
});

test('portable SQLite snapshots scrub mission data and remain importable by SQLite', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-sqlite-'));
  let source, restored;
  t.after(async () => {
    try { source?.close(); } catch {}
    try { restored?.close(); } catch {}
    await fs.rm(base, {recursive: true, force: true});
  });
  source = new SQLiteMemory(path.join(base, 'source.sqlite'));
  await source.initProject('alpha');
  await source.startMission('alpha', 'one', {goal: 'remove'});
  await source.startMission('alpha', 'two', {goal: 'keep'});
  await source.appendEvent('alpha', 'one', 'remove', {sensitive: 'fixture'});
  await source.recordUsage('alpha', 'one', {usage_id: 'erase-sqlite', at: '2026-12-10T12:00:00.000Z', status: 'success',
    provider: 'fixture', model: 'fixture', input_tokens: 10, output_tokens: 2, total_tokens: 12, estimated_cost_usd: 0.25});
  await source.appendEvent('alpha', 'two', 'keep', {safe: true});
  const snapshot = await source.exportSnapshot();
  const result = eraseFromPortableMemorySnapshot(snapshot, {projectId: 'alpha', missionId: 'one'});
  source.close();
  source = null;
  restored = new SQLiteMemory(path.join(base, 'restored.sqlite'));
  await restored.importSnapshot(result.snapshot);
  assert.equal(await restored.getMission('alpha', 'one'), null);
  assert.equal((await restored.getMission('alpha', 'two')).goal, 'keep');
  assert.equal((await restored.readJournal('alpha', 'two')).events[0].type, 'keep');
  assert.equal((await restored.getDailyUsage('2026-12-10')).calls, 0);
});

test('mission erasure refuses a legacy snapshot when its usage aggregate cannot be reconciled', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-legacy-'));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const source = await seededMemory(path.join(base, 'source'));
  const snapshot = await source.exportSnapshot();
  const entries = snapshot.payload.entries.map(entry => ({...entry}));
  const state = entries.find(entry => entry.path === 'projects/alpha/missions/one/state.json');
  const legacyState = JSON.parse(state.content);
  delete legacyState.usage;
  state.content = JSON.stringify(legacyState);
  const legacySnapshot = rewriteMemorySnapshot(snapshot, {...snapshot.payload, entries});
  assert.throws(() => eraseFromPortableMemorySnapshot(legacySnapshot, {projectId: 'alpha', missionId: 'one'}),
    error => error.code === 'memory_integrity' && error.details.kind === 'usage_erasure_project_aggregate_ambiguous');
});
