import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {issuePatchValidationApproval, patchValidationDigest} from '../src/sandbox-approval.js';

const binding = {workspace: 'scoped-fixture-workspace', patch: 'diff --git a/fixture.txt b/fixture.txt\n',
  command: 'local-fixture-command', timeout_ms: 5000};
const approver = {authenticated: true, identity: 'token:cross-process-approver', scopes: new Set(['sandbox:approve'])};
const executor = {authenticated: true, identity: 'token:cross-process-executor', scopes: new Set(['sandbox:execute'])};

const workerSource = `
  import fs from 'node:fs/promises';
  import path from 'node:path';
  const root = process.env.APPROVAL_TEST_ROOT;
  const id = process.env.APPROVAL_TEST_WORKER;
  const marker = path.join(root, id + '.ready');
  await fs.writeFile(marker, String(process.pid), {flag: 'wx'});
  const deadline = Date.now() + 30000;
  while (true) {
    try { await fs.access(path.join(root, 'release')); break; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (Date.now() > deadline) throw new Error('start barrier timed out');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const {ProjectMemory} = await import(process.env.APPROVAL_TEST_MEMORY_MODULE);
  const {consumePatchValidationApproval} = await import(process.env.APPROVAL_TEST_APPROVAL_MODULE);
  const request = JSON.parse(process.env.APPROVAL_TEST_BINDING);
  const actor = {authenticated: true, identity: process.env.APPROVAL_TEST_EXECUTOR, scopes: new Set(['sandbox:execute'])};
  try {
    await consumePatchValidationApproval(new ProjectMemory(root), request, process.env.APPROVAL_TEST_TOKEN, actor);
    // This marker models the dispatch boundary: no dispatch is possible until consume returns.
    await fs.writeFile(path.join(root, id + '.dispatch'), 'consumed', {flag: 'wx'});
    process.stdout.write(JSON.stringify({status: 'consumed', dispatched: true}));
  } catch (error) {
    if (error.code !== 'sandbox_approval_invalid') throw error;
    process.stdout.write(JSON.stringify({status: 'rejected', code: error.code, dispatched: false}));
  }
`;

function startWorker(root, id, token) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', workerSource], {
    env: {...process.env, APPROVAL_TEST_ROOT: root, APPROVAL_TEST_WORKER: id,
      APPROVAL_TEST_TOKEN: token, APPROVAL_TEST_BINDING: JSON.stringify(binding),
      APPROVAL_TEST_EXECUTOR: executor.identity,
      APPROVAL_TEST_MEMORY_MODULE: new URL('../src/memory.js', import.meta.url).href,
      APPROVAL_TEST_APPROVAL_MODULE: new URL('../src/sandbox-approval.js', import.meta.url).href},
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-4000); });
  const closed = new Promise(resolve => child.once('close', code => resolve({code, stdout, stderr})));
  return {child, closed};
}

async function waitForFiles(files, children, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (children.some(({child}) => child.exitCode !== null)) throw new Error('worker exited before the start barrier');
    const present = await Promise.all(files.map(file => fs.access(file).then(() => true, error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    })));
    if (present.every(Boolean)) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('workers did not reach the start barrier');
}

test('one patch_validate approval can be consumed and dispatched by at most one separate process', {timeout: 60000}, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-approval-xproc-'));
  t.after(async () => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(root);
  const issued = await issuePatchValidationApproval(memory, binding, executor.identity, approver);
  assert.equal(issued.operation_digest, patchValidationDigest(binding));

  const workers = ['worker-a', 'worker-b'].map(id => startWorker(root, id, issued.approval_token));
  t.after(async () => {
    for (const {child} of workers) if (child.exitCode === null && child.signalCode === null) child.kill();
    await Promise.all(workers.map(({closed}) => closed));
  });
  await waitForFiles(workers.map(({child}, index) => path.join(root, ['worker-a.ready', 'worker-b.ready'][index])), workers);
  await fs.writeFile(path.join(root, 'release'), 'go', {flag: 'wx'});
  const outcomes = await Promise.all(workers.map(({closed}) => closed));
  for (const outcome of outcomes) assert.equal(outcome.code, 0, outcome.stderr || outcome.stdout);
  const results = outcomes.map(({stdout}) => JSON.parse(stdout));

  assert.equal(results.filter(result => result.status === 'consumed' && result.dispatched).length, 1, JSON.stringify(results));
  assert.equal(results.filter(result => result.status === 'rejected' && result.code === 'sandbox_approval_invalid' && !result.dispatched).length, 1, JSON.stringify(results));
  const dispatches = (await fs.readdir(root)).filter(name => name.endsWith('.dispatch'));
  assert.equal(dispatches.length, 1, `expected one dispatch marker, found ${dispatches.length}`);

  const {consumePatchValidationApproval} = await import('../src/sandbox-approval.js');
  await assert.rejects(consumePatchValidationApproval(new ProjectMemory(root), binding, issued.approval_token, executor),
    error => error.code === 'sandbox_approval_invalid');
});
