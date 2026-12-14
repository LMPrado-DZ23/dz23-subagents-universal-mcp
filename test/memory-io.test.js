import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {Router} from '../src/core.js';

async function tempMemory(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dz23-memio-'));
  t.after(() => fsp.rm(dir, {recursive: true, force: true}));
  return {dir, memory: new ProjectMemory(dir)};
}

function spawnFilesystemUsageWriter(root, startFile, workerId, count) {
  const source = `
    import fs from 'node:fs/promises';
    import {ProjectMemory} from ${JSON.stringify(new URL('../src/memory.js', import.meta.url).href)};
    const memory = new ProjectMemory(process.argv[1]);
    process.stdout.write('READY\\n');
    while (true) {
      try { await fs.access(process.argv[2]); break; }
      catch { await new Promise(resolve => setTimeout(resolve, 5)); }
    }
    for (let i = 0; i < Number(process.argv[4]); i++) {
      await memory.recordUsage('shared', 'mission', {
        usage_id: process.argv[3] + '-' + i,
        at: '2026-12-10T12:00:00.000Z', status: 'success', provider: 'fixture', model: 'fixture',
        input_tokens: 1, output_tokens: 2, total_tokens: 3, estimated_cost_usd: 0.001
      });
    }
    process.stdout.write('DONE\\n');
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source, root, startFile, workerId, String(count)], {stdio: ['ignore', 'pipe', 'pipe']});
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout = `${stdout}${chunk}`.slice(-2000); });
  child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-2000); });
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`Filesystem usage writer ${workerId} did not become ready: ${stderr}`)); }, 15_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    const poll = () => {
      if (stdout.includes('READY')) { clearTimeout(timeout); resolve(); }
      else if (child.exitCode !== null || child.signalCode !== null) {
        clearTimeout(timeout);
        reject(new Error(`Filesystem usage writer ${workerId} exited before ready: ${stderr}`));
      } else setTimeout(poll, 10);
    };
    poll();
  });
  const exit = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`Filesystem usage writer ${workerId} timed out: ${stderr}`)); }, 120_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('close', code => {
      clearTimeout(timeout);
      code === 0 && stdout.includes('DONE') ? resolve() : reject(new Error(`Filesystem usage writer ${workerId} exited ${code}: ${stderr}`));
    });
  });
  exit.catch(() => {});
  return {ready, exit, terminate: () => child.kill()};
}

// Regression: on Windows, renaming state.json failed with EPERM while budget admission
// read the same file without the project lock, failing a worker after a successful call.
test('state writes survive concurrent unlocked readers', {timeout: 60_000}, async t => {
  const {memory} = await tempMemory(t);
  await memory.initProject('p');
  await memory.startMission('p', 'm', {goal: 'g'});
  let readersStarted = 0;
  const readers = Array.from({length: 4}, async () => {
    readersStarted++;
    for (let i = 0; i < 8; i++) {
      await memory.getMission('p', 'm');
      await memory.getProject('p');
    }
  });
  while (readersStarted < 4) await new Promise(resolve => setImmediate(resolve));
  const usage = {status: 'success', at: new Date().toISOString(), input_tokens: 1, output_tokens: 1, total_tokens: 2, estimated_cost_usd: 0.001, cost_source: 'configured_price'};
  const writes = [];
  for (let i = 0; i < 12; i++) writes.push(memory.updateMission('p', 'm', {note: i}), memory.recordUsage('p', 'm', usage));
  await Promise.all([...writes, ...readers]);
  const state = await memory.getMission('p', 'm');
  assert.deepEqual([state.usage.calls, state.sequence, state.usage.cost_usd], [12, 12, 0.012]);
  assert.deepEqual((await fsp.readdir(memory.missionDir('p', 'm'))).filter(name => name.endsWith('.tmp')), []);
});

test('filesystem usage accounting does not lose writes from concurrent processes', {timeout: 180_000}, async t => {
  const {dir, memory} = await tempMemory(t);
  await memory.initProject('shared');
  await memory.startMission('shared', 'mission');
  const startFile = path.join(dir, 'start-concurrent-usage-writers');
  const workers = [
    spawnFilesystemUsageWriter(dir, startFile, 'writer-a', 12),
    spawnFilesystemUsageWriter(dir, startFile, 'writer-b', 12)
  ];
  t.after(async () => {
    for (const worker of workers) worker.terminate();
    await Promise.allSettled(workers.map(worker => worker.exit));
  });
  await Promise.all(workers.map(worker => worker.ready));
  await fsp.writeFile(startFile, 'start');
  await Promise.all(workers.map(worker => worker.exit));

  const [mission, project, daily, receipts] = await Promise.all([
    memory.getMission('shared', 'mission'), memory.getProject('shared'), memory.getDailyUsage('2026-12-10'),
    memory.usageRecords('shared', 'mission', 100)
  ]);
  assert.deepEqual([mission.usage.calls, project.usage_totals.calls, daily.calls, receipts.length], [24, 24, 24, 24]);
  assert.deepEqual([daily.input_tokens, daily.output_tokens, daily.total_tokens, daily.cost_usd], [24, 48, 72, 0.024]);
  const receiptStore = JSON.parse(await fsp.readFile(path.join(memory.usageDir(), '2026-12-10.json'), 'utf8'));
  const usageIds = Array.from({length: 12}, (_, index) => [`writer-a-${index}`, `writer-b-${index}`]).flat().sort();
  assert.deepEqual(Object.keys(receiptStore._usage_receipts).sort(), usageIds);
  assert.deepEqual(Object.keys(receiptStore._usage_receipt_attribution).sort(), usageIds);
  assert.deepEqual(receiptStore._usage_attribution.shared.mission, {
    calls: 24, failed_calls: 0, input_tokens: 24, output_tokens: 48, total_tokens: 72, cost_usd: 0.024, unknown_cost_calls: 0
  });
  assert.ok(Object.values(receiptStore._usage_receipt_attribution).every(owner => owner.project_id === 'shared' && owner.mission_id === 'mission'));
});

test('atomic writes retry transient sharing errors and clean up after persistent failure', {timeout: 60_000}, async t => {
  const {memory} = await tempMemory(t);
  await memory.initProject('p');
  const original = fsp.rename;
  const projectFile = memory.projectFile('p');
  let remainingFailures = 3;
  let injectedFailures = 0;
  const isProjectAtomicRename = (source, destination) => destination === projectFile && source.startsWith(`${projectFile}.`) && source.endsWith('.tmp');
  fsp.rename = async (source, destination, ...args) => {
    if (isProjectAtomicRename(source, destination) && remainingFailures > 0) {
      remainingFailures--;
      injectedFailures++;
      throw Object.assign(new Error('busy'), {code: 'EPERM'});
    }
    return original(source, destination, ...args);
  };
  try {
    await memory.initProject('p', {branch: 'main'});
  } finally {
    fsp.rename = original;
  }
  assert.deepEqual([injectedFailures, remainingFailures], [3, 0], 'three transient failures, then success');
  assert.equal((await memory.getProject('p')).branch, 'main');
  fsp.rename = async (source, destination, ...args) => {
    if (isProjectAtomicRename(source, destination)) throw Object.assign(new Error('busy'), {code: 'EBUSY'});
    return original(source, destination, ...args);
  };
  try {
    await assert.rejects(memory.initProject('p', {branch: 'next'}), error => error.code === 'memory_write_failed' && !error.message.includes(memory.root));
  } finally {
    fsp.rename = original;
  }
  assert.equal((await memory.getProject('p')).branch, 'main', 'a failed write keeps the previous state');
  assert.deepEqual((await fsp.readdir(memory.projectDir('p'))).filter(name => name.endsWith('.tmp')), []);
});

test('unexpected worker failures are reported generically, without paths or messages', async t => {
  const {dir, memory} = await tempMemory(t);
  const registry = {p1: {name: 'p1', baseURL: 'http://p1', apiKey: 'x', keyName: 'X', defaultModel: 'm1', tier: 'free-tier', protocol: 'openai', enabled: true}};
  const eperm = () => Object.assign(new Error(`EPERM: operation not permitted, rename '${dir}${path.sep}state.json'`), {code: 'EPERM'});
  // Before any provider call: the worker fails, reported generically.
  const append = memory.appendEvent.bind(memory);
  let startFailures = 1;
  memory.appendEvent = async (projectId, missionId, type, payload) => {
    if (type === 'delegation_started' && startFailures-- > 0) throw eperm();
    return append(projectId, missionId, type, payload);
  };
  // After a successful provider call (3.1.0): the answer is kept and the failure becomes a sanitized warning.
  const record = memory.recordAgentResult.bind(memory);
  let resultFailures = 1;
  memory.recordAgentResult = async (...args) => {
    if (resultFailures-- > 0) throw eperm();
    return record(...args);
  };
  const router = new Router({rotation: ['p1:m1'], policy: 'free-first', maxConcurrency: 2, maxWorkersPerTarget: 2, timeoutMs: 1000, maxContextChars: 20000, maxRetries: 0,
    budget: {prices: {'p1:*': {input_per_million_usd: 0, output_per_million_usd: 0}}}},
    memory, {registry, caller: async () => ({content: 'ok'})});
  const out = await router.swarmRun({project_id: 'p', mission_id: 'm', goal: 'build', roles: ['architect', 'qa'], max_agents: 2});
  const failed = out.workers.filter(worker => !worker.ok);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].code, 'internal_error');
  const kept = out.workers.filter(worker => worker.ok);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].content, 'ok');
  assert.deepEqual(kept[0].memory_warnings, ['agent_result:memory_write_failed']);
  assert.equal(JSON.stringify(out).includes(dir), false);
  assert.equal(JSON.stringify(out).includes('EPERM'), false);
});
