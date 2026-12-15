import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {ProjectMemory} from '../src/memory.js';

async function temp(t) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'dz23-usage-tx-'));
  t.after(() => fsp.rm(root, {recursive: true, force: true}));
  return {root, memory: new ProjectMemory(root)};
}

function record(usageId, at = '2026-12-10T12:00:00.000Z') {
  return {usage_id: usageId, schema: 1, at, provider: 'local', model: 'test', role: 'worker', status: 'success',
    input_tokens: 10, output_tokens: 5, total_tokens: 15, estimated_cost_usd: 0.001, cost_source: 'configured_price'};
}

function startUsageTransactionCrashWorker(root, projectionFile, usage, lock = {}) {
  const source = `
    import path from 'node:path';
    const projectionFile = path.resolve(process.argv[2]);
    const {ProjectMemory} = await import(${JSON.stringify(new URL('../src/memory.js', import.meta.url).href)});
    const memory = new ProjectMemory(process.argv[1], {
      ...JSON.parse(process.argv[4]),
      _testHooks: {
        afterUsageManifestPublished: () => { if (process.argv[2] === 'manifest') process.exit(86); },
        afterUsageProjectionPublished: relative => {
          if (process.argv[2] !== 'manifest' && path.resolve(process.argv[1], relative) === projectionFile) process.exit(86);
        }
      }
    });
    await memory.recordUsage('p', 'm', JSON.parse(process.argv[3]));
    process.exit(87);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source, root, projectionFile, JSON.stringify(usage), JSON.stringify(lock)], {stdio: ['ignore', 'ignore', 'pipe']});
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-2000); });
  const closed = new Promise(resolve => child.once('close', code => resolve({code, stderr})));
  return {child, closed};
}

test('filesystem usage transaction recovers every projection and retries idempotently', async t => {
  const {root, memory} = await temp(t);
  await memory.startMission('p', 'm', {goal: 'transaction'});
  const usage = record('usage-attempt-1');
  const daily = path.join(memory.usageDir(), '2026-12-10.json');
  const rename = fsp.rename;
  let fail = true;
  fsp.rename = async (source, destination, ...args) => {
    if (fail && path.basename(destination) === path.basename(daily) && source.endsWith('.tmp')) {
      fail = false;
      throw Object.assign(new Error('injected daily write failure'), {code: 'EIO'});
    }
    return rename(source, destination, ...args);
  };
  try {
    await assert.rejects(memory.recordUsage('p', 'm', usage), error => error.code === 'memory_write_failed');
  } finally {
    fsp.rename = rename;
  }

  const restarted = new ProjectMemory(root);
  assert.equal((await restarted.getMission('p', 'm')).usage.calls, 1);
  assert.equal((await restarted.getProject('p')).usage_totals.calls, 1);
  assert.equal((await restarted.getDailyUsage('2026-12-10')).calls, 1);
  assert.equal((await restarted.usageRecords('p', 'm')).length, 1);
  assert.equal(Object.hasOwn(await restarted.getDailyUsage('2026-12-10'), '_usage_receipts'), false);

  await restarted.recordUsage('p', 'm', usage);
  assert.equal((await restarted.getMission('p', 'm')).usage.calls, 1);
  assert.equal((await restarted.getProject('p')).usage_totals.calls, 1);
  assert.equal((await restarted.getDailyUsage('2026-12-10')).calls, 1);
  await assert.rejects(restarted.recordUsage('p', 'm', {...usage, output_tokens: 99}), error => error.code === 'idempotency_conflict');
  assert.equal(fs.existsSync(path.join(root, 'usage', 'transactions', 'pending-usage-attempt-1.json')), false);
});

test('filesystem usage transaction recovers after process death between durable projections', {timeout: 90_000}, async t => {
  const {root, memory} = await temp(t);
  await memory.startMission('p', 'm', {goal: 'recover real process death'});
  const usage = record('usage-crash-mid-transaction');
  const missionStateFile = memory.missionFile('p', 'm');
  const {child, closed} = startUsageTransactionCrashWorker(root, missionStateFile, usage);
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  });
  const timeout = setTimeout(() => child.kill(), 30_000);
  const crashed = await closed;
  clearTimeout(timeout);
  assert.equal(crashed.code, 86, crashed.stderr);

  const pendingDir = path.join(root, 'usage', 'transactions');
  const manifestFile = path.join(pendingDir, 'pending-usage-crash-mid-transaction.json');
  assert.equal(fs.existsSync(path.join(pendingDir, 'PENDING')), true);
  assert.equal(fs.existsSync(manifestFile), true, 'durable recovery intent survives process death');
  assert.equal(JSON.parse(await fsp.readFile(missionStateFile, 'utf8')).usage.calls, 1, 'first projection was published before process death');
  assert.equal(JSON.parse(await fsp.readFile(memory.projectFile('p'), 'utf8')).usage_totals.calls, 0, 'later projection has not yet been published');
  await assert.rejects(fsp.stat(path.join(memory.usageDir(), '2026-12-10.json')), {code: 'ENOENT'});

  const recovered = new ProjectMemory(root);
  assert.equal(recovered.lockStaleMs, 30_000);
  assert.equal(recovered.lockTimeoutMs, 35_000, 'default timeout includes recovery grace above the stale threshold');
  const ownerFile = path.join(pendingDir, '.lock', 'owner.json');
  const owner = JSON.parse(await fsp.readFile(ownerFile, 'utf8'));
  await new Promise(resolve => setTimeout(resolve, recovered.lockStaleMs + 100));
  assert.ok(Date.now() - Date.parse(owner.updated_at) > recovered.lockStaleMs,
    'the crashed process lock must age past the real default stale threshold');
  let daily;
  try {
    daily = await recovered.getDailyUsage('2026-12-10');
  } catch (error) {
    // Keep stale-lock recovery failures diagnosable in CI without exposing owner metadata.
    assert.fail(`transaction lock recovery failed: ${JSON.stringify({code: error.code, lock: error.details?.lock})}`);
  }
  assert.equal(daily.calls, 1);
  assert.equal((await recovered.getMission('p', 'm')).usage.calls, 1);
  assert.equal((await recovered.getProject('p')).usage_totals.calls, 1);
  assert.equal((await recovered.usageRecords('p', 'm')).length, 1);
  assert.equal(fs.existsSync(manifestFile), false);
  assert.equal(fs.existsSync(path.join(pendingDir, 'PENDING')), false);

  await recovered.recordUsage('p', 'm', usage);
  assert.equal((await recovered.getDailyUsage('2026-12-10')).calls, 1, 'retry after recovery remains idempotent');
});

test('filesystem usage transaction recovers process death after every durable projection', {timeout: 120_000}, async t => {
  const lock = {lockStaleMs: 5_000, lockTimeoutMs: 10_000};
  const boundaries = ['manifest', 'mission', 'usage-log', 'project', 'daily'];
  for (const boundary of boundaries) {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), `dz23-usage-crash-${boundary}-`));
    t.after(() => fsp.rm(root, {recursive: true, force: true}));
    const memory = new ProjectMemory(root, lock);
    await memory.startMission('p', 'm', {goal: `recover crash after ${boundary}`});
    const usage = record(`usage-crash-${boundary}`);
    const projectionFile = {
      manifest: 'manifest',
      mission: memory.missionFile('p', 'm'),
      'usage-log': path.join(memory.missionDir('p', 'm'), 'usage.jsonl'),
      project: memory.projectFile('p'),
      daily: path.join(memory.usageDir(), '2026-12-10.json')
    }[boundary];
    const {child, closed} = startUsageTransactionCrashWorker(root, projectionFile, usage, lock);
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    });
    const timeout = setTimeout(() => child.kill(), 30_000);
    const crashed = await closed;
    clearTimeout(timeout);
    assert.equal(crashed.code, 86, `${boundary}: ${crashed.stderr}`);

    const manifest = path.join(root, 'usage', 'transactions', `pending-usage-crash-${boundary}.json`);
    assert.equal(fs.existsSync(manifest), true, `${boundary}: recovery intent survives process death`);
    const recovered = new ProjectMemory(root, lock);
    const ownerFile = path.join(root, 'usage', 'transactions', '.lock', 'owner.json');
    const owner = JSON.parse(await fsp.readFile(ownerFile, 'utf8'));
    await new Promise(resolve => setTimeout(resolve, recovered.lockStaleMs + 100));
    assert.ok(Date.now() - Date.parse(owner.updated_at) > recovered.lockStaleMs, `${boundary}: owner crossed stale threshold`);
    assert.equal((await recovered.getDailyUsage('2026-12-10')).calls, 1, `${boundary}: daily total`);
    assert.equal((await recovered.getMission('p', 'm')).usage.calls, 1, `${boundary}: mission total`);
    assert.equal((await recovered.getProject('p')).usage_totals.calls, 1, `${boundary}: project total`);
    assert.equal((await recovered.usageRecords('p', 'm')).length, 1, `${boundary}: usage log`);
    assert.equal(fs.existsSync(manifest), false, `${boundary}: recovered intent removed`);
    await recovered.recordUsage('p', 'm', usage);
    assert.equal((await recovered.getDailyUsage('2026-12-10')).calls, 1, `${boundary}: idempotent replay`);
  }
});

test('system usage is idempotent and keeps receipt metadata out of its public result', async t => {
  const {memory} = await temp(t);
  const usage = record('system-attempt');
  const first = await memory.recordSystemUsage(usage);
  const second = await memory.recordSystemUsage(usage);
  assert.deepEqual(second, first);
  assert.equal(second.calls, 1);
  assert.equal(Object.hasOwn(second, '_usage_receipts'), false);
  const stored = JSON.parse(await fsp.readFile(path.join(memory.usageDir(), '2026-12-10.json'), 'utf8'));
  assert.deepEqual(stored._usage_attribution, {});
  assert.deepEqual(stored._usage_receipt_attribution, {});
});

test('project usage stores attributable totals and receipt ownership privately', async t => {
  const {root, memory} = await temp(t);
  await memory.startMission('owned-project', 'owned-mission', {goal: 'attribution'});
  await memory.recordUsage('owned-project', 'owned-mission', record('owned-usage'));
  const stored = JSON.parse(await fsp.readFile(path.join(memory.usageDir(), '2026-12-10.json'), 'utf8'));
  assert.equal(stored._usage_attribution['owned-project']['owned-mission'].calls, 1);
  assert.deepEqual(stored._usage_receipt_attribution['owned-usage'], {project_id: 'owned-project', mission_id: 'owned-mission'});
  const publicDaily = await memory.getDailyUsage('2026-12-10');
  assert.equal(publicDaily.calls, 1);
  assert.equal(Object.hasOwn(publicDaily, '_usage_attribution'), false);
  assert.equal(Object.hasOwn(publicDaily, '_usage_receipt_attribution'), false);
});

test('usage idempotency safely handles a prototype-shaped identifier', async t => {
  const {memory} = await temp(t);
  const usage = record('__proto__');
  await memory.recordSystemUsage(usage);
  assert.equal((await memory.recordSystemUsage(usage)).calls, 1);
});

test('daily usage schema v1 remains readable and is upgraded on the next usage write', async t => {
  const {root, memory} = await temp(t);
  await fsp.mkdir(memory.usageDir(), {recursive: true});
  await fsp.writeFile(path.join(memory.usageDir(), '2026-12-10.json'), JSON.stringify({
    schema: 1, day: '2026-12-10', calls: 2, input_tokens: 20, output_tokens: 10, total_tokens: 30,
    cost_usd: 0.002, estimated_cost_usd: 0.002
  }));
  assert.equal((await memory.getDailyUsage('2026-12-10')).calls, 2);
  const result = await memory.recordSystemUsage(record('upgrade-v1'));
  assert.equal(result.calls, 3);
  const upgraded = JSON.parse(await fsp.readFile(path.join(memory.usageDir(), '2026-12-10.json'), 'utf8'));
  assert.equal(upgraded.schema, 3);
  assert.deepEqual(upgraded._usage_attribution, {});
});

test('usage writes refuse to downgrade a future daily schema', async t => {
  const {memory} = await temp(t);
  await fsp.mkdir(memory.usageDir(), {recursive: true});
  const file = path.join(memory.usageDir(), '2026-12-10.json');
  const future = {schema: 999, day: '2026-12-10', calls: 50, future_data: {kept: true}};
  await fsp.writeFile(file, JSON.stringify(future));
  await assert.rejects(memory.recordSystemUsage(record('future-schema')), error => error.details?.kind === 'future_schema');
  assert.deepEqual(JSON.parse(await fsp.readFile(file, 'utf8')), future);
});

test('usage transaction recovery refuses to overwrite an external conflicting edit', async t => {
  const {root, memory} = await temp(t);
  await memory.startMission('p', 'm', {goal: 'conflict'});
  const usage = record('usage-conflict');
  const daily = path.join(memory.usageDir(), '2026-12-10.json');
  const rename = fsp.rename;
  let fail = true;
  fsp.rename = async (source, destination, ...args) => {
    if (fail && path.basename(destination) === path.basename(daily) && source.endsWith('.tmp')) {
      fail = false;
      throw Object.assign(new Error('injected daily write failure'), {code: 'EIO'});
    }
    return rename(source, destination, ...args);
  };
  try {
    await assert.rejects(memory.recordUsage('p', 'm', usage), error => error.code === 'memory_write_failed');
  } finally {
    fsp.rename = rename;
  }
  await fsp.writeFile(daily, JSON.stringify({external_edit: true}));
  await assert.rejects(new ProjectMemory(root).getDailyUsage('2026-12-10'), error => error.details?.kind === 'usage_transaction_conflict');
  assert.deepEqual(JSON.parse(await fsp.readFile(daily, 'utf8')), {external_edit: true});
});

test('usage transaction recovery rejects symlink targets outside the state root', async t => {
  const {root, memory} = await temp(t);
  const outside = await fsp.mkdtemp(path.join(os.tmpdir(), 'dz23-usage-outside-'));
  t.after(() => fsp.rm(outside, {recursive: true, force: true}));
  const sentinel = path.join(outside, 'sentinel.txt');
  await fsp.writeFile(sentinel, 'keep');
  const link = path.join(root, 'outside-link');
  try {
    await fsp.symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return t.skip(`symlink unavailable: ${error.code}`);
    throw error;
  }
  const pending = path.join(root, 'usage', 'transactions', 'pending-symlink-check.json');
  await fsp.mkdir(path.dirname(pending), {recursive: true});
  const beforeHash = crypto.createHash('sha256').update(JSON.stringify(null)).digest('hex');
  await fsp.writeFile(pending, JSON.stringify({schema: 1, writes: [{
    path: 'outside-link/sentinel.txt', before_hash: beforeHash, contents: 'overwritten'
  }]}));
  await assert.rejects(memory.getDailyUsage('2026-12-10'), error => error.details?.kind === 'usage_transaction_symlink');
  assert.equal(await fsp.readFile(sentinel, 'utf8'), 'keep');
});
