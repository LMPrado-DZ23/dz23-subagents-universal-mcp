import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const [addonArgument] = process.argv.slice(2);
assert.ok(addonArgument && path.isAbsolute(addonArgument), 'pass the absolute path to the compiled native addon');
assert.equal(process.platform, 'win32', 'this containment proof must run on Windows');

const addonPath = path.resolve(addonArgument);
const require = createRequire(import.meta.url);
const loaded = require(addonPath);
const addon = loaded.default ?? loaded;
assert.equal(typeof addon.agentProcessAbiVersion, 'function', 'native addon must export agentProcessAbiVersion');
assert.equal(addon.agentProcessAbiVersion(), 1, 'native process ABI must be version 1');
assert.equal(typeof addon.WindowsJobProcess?.start, 'function', 'native addon must export WindowsJobProcess.start');

async function waitForPidExit(pid, timeoutMs) {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    try { process.kill(pid, 0); }
    catch (error) {
      if (error?.code === 'ESRCH') return;
      if (error?.code !== 'EPERM') throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail(`descendant PID ${pid} remains alive after native Job Object termination`);
}

const fixturePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../test-fixtures/windows-acp-descendant.mjs');
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-job-proof-'));
const markerPath = path.join(tempDir, 'descendant.json');
const allowlistedEnv = {};
for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'PATHEXT', 'ComSpec']) {
  if (typeof process.env[name] === 'string') allowlistedEnv[name] = process.env[name];
}
assert.ok(allowlistedEnv.SystemRoot || allowlistedEnv.WINDIR, 'Windows system root environment is required');

let handle;
let terminationConfirmed = false;
let nativeEventError;
let nativeExitEvent;
const nativeEventTypes = [];
try {
  handle = await addon.WindowsJobProcess.start({
    command: process.execPath,
    args: [fixturePath, '--root', markerPath],
    cwd: tempDir,
    env: allowlistedEnv,
    maxStdoutBytes: 64 * 1024,
    maxStderrBytes: 64 * 1024
  }, (callbackError, event) => {
    if (callbackError) {
      nativeEventError = {type: 'threadsafe_callback_error'};
      return;
    }
    nativeEventTypes.push(event?.type ?? 'invalid');
    if (event?.type === 'error') nativeEventError = event;
    if (event?.type === 'exit') nativeExitEvent = event;
  });

  assert.ok(Number.isSafeInteger(handle?.pid) && handle.pid > 0, 'native launcher must return the root PID');
  for (const [name, method] of Object.entries({writeStdin: handle.writeStdin, closeStdin: handle.closeStdin,
    waitRootExit: handle.waitRootExit, terminateAndWait: handle.terminateAndWait, dispose: handle.dispose})) {
    assert.equal(typeof method, 'function', `native process handle must expose ${name}`);
  }

  const rootExit = await handle.waitRootExit(15_000);
  assert.equal(nativeEventError, undefined, `native process reported an error: ${JSON.stringify(nativeEventError)}`);
  assert.equal(rootExit.code, 0, 'fixture root must exit successfully');
  assert.ok(rootExit.signal == null, 'fixture root must exit without a signal');
  const eventDeadline = performance.now() + 5_000;
  while (!nativeExitEvent && performance.now() < eventDeadline) await new Promise(resolve => setTimeout(resolve, 25));
  assert.deepEqual(nativeExitEvent && {type: nativeExitEvent.type, code: nativeExitEvent.code, signal: nativeExitEvent.signal ?? null},
    {type: 'exit', code: 0, signal: null}, `N-API callback must deliver its exit event; observed ${nativeEventTypes.join(',')}`);
  assert.equal(nativeEventError, undefined, `native process reported an error: ${JSON.stringify(nativeEventError)}`);
  const repeatedRootExit = await handle.waitRootExit(1_000);
  assert.equal(repeatedRootExit.code, 0, 'a repeated root-exit query must return the cached exit code');
  assert.ok(repeatedRootExit.signal == null, 'a repeated root-exit query must preserve the optional signal contract');
  const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
  assert.ok(Number.isSafeInteger(marker.pid) && marker.pid > 0, 'descendant fixture must publish its PID');

  // Verify active progress after root exit, allowing for Windows runner scheduling and file IO.
  let laterMarker = marker;
  const heartbeatDeadline = Date.now() + 5_000;
  while (Date.now() < heartbeatDeadline && laterMarker.ticks <= marker.ticks) {
    await new Promise(resolve => setTimeout(resolve, 100));
    try { laterMarker = JSON.parse(await fs.readFile(markerPath, 'utf8')); } catch {}
  }
  try { process.kill(marker.pid, 0); }
  catch (error) { assert.fail(`descendant PID ${marker.pid} exited after root (ticks ${marker.ticks} -> ${laterMarker.ticks}): ${error.code}`); }
  assert.ok(laterMarker.ticks > marker.ticks,
    `descendant heartbeat must advance after root exit (PID ${marker.pid}, ticks ${marker.ticks} -> ${laterMarker.ticks})`);

  const result = await handle.terminateAndWait(10_000);
  assert.equal(result?.confirmed, true, 'native Job Object must confirm termination');
  assert.equal(result?.activeProcesses, 0, 'native Job Object accounting must report zero active processes');
  await waitForPidExit(marker.pid, 5_000);
  assert.equal(nativeEventError, undefined, `native process reported a late error: ${JSON.stringify(nativeEventError)}`);
  terminationConfirmed = true;
  console.log(`PASS: root PID ${handle.pid} exited while descendant PID ${marker.pid} heartbeat advanced; Job Object reported ${result.activeProcesses} active processes and the descendant PID exited after termination.`);

  let forcedHandle;
  let forcedReady = false;
  let forcedOutputTail = Buffer.alloc(0);
  let forcedExitEvent;
  let forcedEventError;
  try {
    forcedHandle = await addon.WindowsJobProcess.start({
      command: process.execPath,
      args: ['-e', "process.stdout.write('ready\\n'); setInterval(() => {}, 1000)"],
      cwd: tempDir,
      env: allowlistedEnv,
      maxStdoutBytes: 64 * 1024,
      maxStderrBytes: 64 * 1024
    }, (callbackError, event) => {
      if (callbackError) forcedEventError = 'threadsafe_callback_error';
      else if (event?.type === 'error') forcedEventError = event.code;
      else if (event?.type === 'stdout' && !forcedReady) {
        forcedOutputTail = Buffer.concat([forcedOutputTail, Buffer.from(event.data)]).subarray(-6);
        if (forcedOutputTail.includes(Buffer.from('ready\n'))) forcedReady = true;
      }
      else if (event?.type === 'exit') forcedExitEvent = event;
    });
    const readyDeadline = performance.now() + 5_000;
    while (!forcedReady && !forcedEventError && performance.now() < readyDeadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(forcedReady, true, 'forced-termination fixture must run and emit its ready marker first');
    const forcedResult = await forcedHandle.terminateAndWait(10_000);
    assert.equal(forcedResult?.confirmed, true, 'forced root termination must confirm an empty Job Object');
    assert.equal(forcedResult?.activeProcesses, 0, 'forced termination must report zero active processes');
    assert.equal(forcedEventError, undefined, `forced termination reported an error: ${String(forcedEventError)}`);
    assert.ok(Number.isSafeInteger(forcedExitEvent?.code), 'forced root exit callback must arrive before cleanup resolves');
    assert.ok(forcedExitEvent.signal == null, 'forced root exit must use the Windows exit-code contract');
  } finally {
    if (forcedHandle) {
      try { await forcedHandle.terminateAndWait(10_000); } catch {}
      try { await forcedHandle.dispose(); } catch {}
    }
  }
} finally {
  if (handle) {
    if (!terminationConfirmed) {
      try {
        const cleanup = await handle.terminateAndWait(10_000);
        if (cleanup?.confirmed && cleanup.activeProcesses === 0) terminationConfirmed = true;
      } catch {}
    }
    try { await handle.dispose(); } catch {}
  }
  try { await fs.rm(tempDir, {recursive: true, force: true}); } catch {}
}

if (!terminationConfirmed) throw new Error('native Job Object cleanup was not confirmed');
