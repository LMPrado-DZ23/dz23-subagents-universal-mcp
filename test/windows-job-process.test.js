import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';

const addonPath = process.env.DZ23_WINDOWS_JOB_ADDON;
const windowsRuntime = process.platform === 'win32' && Boolean(addonPath);
const addon = windowsRuntime ? createRequire(import.meta.url)(addonPath) : null;
const WindowsJobProcess = addon?.WindowsJobProcess;

if (windowsRuntime && typeof WindowsJobProcess?.start !== 'function') {
  throw new Error('DZ23_WINDOWS_JOB_ADDON does not expose WindowsJobProcess.start');
}

function skipReason() {
  if (process.platform !== 'win32') return 'Windows Job Object runtime coverage runs on Windows';
  if (!addonPath) return 'DZ23_WINDOWS_JOB_ADDON must point to the compiled Windows addon';
  return false;
}

async function fixtureDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-windows-job-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

function startOptions(code, overrides = {}) {
  return {
    command: process.execPath,
    args: ['-e', code],
    cwd: process.cwd(),
    env: Object.fromEntries(['SystemRoot', 'TEMP', 'TMP', 'PATH']
      .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]])),
    startTimeoutMs: 5000,
    deadlineMs: 10_000,
    ...overrides
  };
}

function start(code, overrides = {}, events = []) {
  return WindowsJobProcess.start(startOptions(code, overrides), (error, event) => {
    if (error != null) {
      events.push({type: 'callback-error', message: String(error.message ?? error)});
      return undefined;
    }
    if (event != null) events.push(event);
    return undefined;
  });
}

function hasEvent(events, predicate) {
  return events.some(event => event != null && predicate(event));
}

async function waitFor(predicate, timeoutMs = 5000, diagnostic = '') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.fail(`condition was not met within ${timeoutMs}ms${diagnostic ? `; ${diagnostic}` : ''}`);
}

test('WindowsJobProcess launches the real addon process, transfers stdin and settles root waiters', {skip: skipReason()}, async t => {
  const events = [];
  const processHandle = await start("process.stdin.once('data', data => { process.stdout.write(data, () => process.exit(7)); });", {}, events);
  t.after(() => processHandle.dispose());
  assert.ok(processHandle.pid > 0);
  const waiting = processHandle.waitRootExit(5000);
  await processHandle.writeStdin(Buffer.from('runtime-proof'));
  const exit = await waiting;
  assert.equal(exit.code, 7);
  await waitFor(
    () => hasEvent(events, event => event.type === 'stdout' && event.data.toString() === 'runtime-proof'),
    5000,
    `events=${JSON.stringify(events, (_, value) => Buffer.isBuffer(value) ? value.toString() : value)}`
  );
  await waitFor(() => hasEvent(events, event => event.type === 'exit' && event.code === 7));
  assert.ok(hasEvent(events, event => event.type === 'exit' && event.code === 7));
  const cleanup = await processHandle.terminateAndWait(5000);
  assert.deepEqual(cleanup, {confirmed: true, activeProcesses: 0});
  await processHandle.dispose();
});

test('dispose settles concurrent waiters and removes descendants from the Windows Job Object', {skip: skipReason()}, async t => {
  const dir = await fixtureDir(t);
  const heartbeat = path.join(dir, 'descendant-heartbeat');
  const childCode = `const fs=require('node:fs');setInterval(()=>fs.appendFileSync(${JSON.stringify(heartbeat)},'x'),20)`;
  const code = `
    const fs = require('node:fs');
    const {spawn} = require('node:child_process');
    const childCode = ${JSON.stringify(childCode)};
    spawn(process.execPath, ['-e', childCode], {stdio:'ignore'});
    setInterval(() => {}, 1000);
  `;
  const events = [];
  const processHandle = await start(code, {}, events);
  t.after(() => processHandle.dispose());
  await waitFor(async () => (await fs.stat(heartbeat).catch(() => null))?.size > 0);
  const rootWaiter = processHandle.waitRootExit(5000);
  const cleanupWaiters = [
    processHandle.terminateAndWait(5000),
    processHandle.terminateAndWait(5000)
  ];
  const disposing = processHandle.dispose();
  const results = await Promise.allSettled([rootWaiter, ...cleanupWaiters, disposing]);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled']);
  const [rootResult, ...cleanupResults] = results;
  assert.ok(typeof rootResult.value.code === 'number');
  assert.ok(rootResult.value.code >= 0);
  assert.deepEqual(cleanupResults, [
    {status: 'fulfilled', value: {confirmed: true, activeProcesses: 0}},
    {status: 'fulfilled', value: {confirmed: true, activeProcesses: 0}},
    {status: 'fulfilled', value: undefined}
  ]);
  await waitFor(
    () => hasEvent(events, event => event.type === 'exit'),
    5000,
    `events=${JSON.stringify(events, (_, value) => Buffer.isBuffer(value) ? value.toString() : value)}`
  );
  const stoppedAt = (await fs.stat(heartbeat)).size;
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal((await fs.stat(heartbeat)).size, stoppedAt, 'descendant heartbeat must stop after confirmed dispose');
  await assert.rejects(processHandle.writeStdin(Buffer.from('late')), /PROCESS_DISPOSED/);
});

test('process deadline terminates the job and bounded cleanup settles', {skip: skipReason()}, async t => {
  const events = [];
  const processHandle = await start('setInterval(() => {}, 1000);', {deadlineMs: 300}, events);
  t.after(() => processHandle.dispose());
  await waitFor(
    () => hasEvent(events, event => event.type === 'exit' || event.type === 'error'),
    5000,
    `events=${JSON.stringify(events)}`
  );
  assert.ok(hasEvent(events, event => event.type === 'exit'), JSON.stringify(events.filter(Boolean).map(({type, code}) => ({type, code}))));
  const cleanup = await processHandle.terminateAndWait(5000);
  assert.deepEqual(cleanup, {confirmed: true, activeProcesses: 0});
  await processHandle.dispose();
});
