import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {startWindowsJobProcess, loadWindowsJobProcessAddon, createWindowsJobProcessSpawner} from '../src/windows-job-process.js';

const options = (overrides = {}) => ({
  command: 'C:\\Program Files\\agent.exe', args: ['--stdio'], cwd: 'C:\\work', env: {PATH: 'C:\\bin'},
  maxStdoutBytes: 32, maxStderrBytes: 16, ...overrides
});

function addonFixture({onStart, onWrite, onTerminate, onWait} = {}) {
  const state = {events: [], writes: [], closes: 0, terminations: 0, disposals: 0, waits: 0};
  let emit;
  const addon = {
    agentProcessAbiVersion: () => 2,
    WindowsJobProcess: {start: async (opts, callback) => {
      state.options = opts;
      emit = callback;
      await onStart?.(event => callback(null, event), state);
      return {
        pid: 4312,
        writeStdin: async data => { state.writes.push(Buffer.from(data)); await onWrite?.(data, state); },
        closeStdin: () => { state.closes++; },
        waitRootExit: async timeoutMs => { state.waits++; state.timeoutMs = timeoutMs; return onWait ? onWait(timeoutMs, state) : {code: 0, signal: null}; },
        terminateAndWait: async timeoutMs => {
          state.terminations++; state.timeoutMs = timeoutMs;
          return onTerminate ? onTerminate(timeoutMs, state) : {confirmed: true, activeProcesses: 0};
        },
        dispose: async () => { state.disposals++; }
      };
    }}
  };
  return {addon, state, emit: event => emit(null, event), emitFailure: error => emit(error)};
}

function listenError(child) {
  return new Promise(resolve => child.once('error', resolve));
}

test('validates command, cwd, args, env and byte limits before invoking native code', async () => {
  const fixture = addonFixture();
  for (const bad of [
    {command: 'agent.exe'}, {command: 'C:\\agent.exe\0bad'}, {cwd: 'work'},
    {args: ['bad\0arg']}, {env: null}, {env: {'BAD-KEY': 'x'}}, {env: {PATH: 'C:\\one', Path: 'C:\\two'}},
    {verbatimArguments: true}, {maxStdoutBytes: -1},
    {maxStderrBytes: Number.MAX_SAFE_INTEGER}, {startTimeoutMs: 0}
  ]) await assert.rejects(startWindowsJobProcess(options(bad), {addon: fixture.addon}));
  assert.equal(fixture.state.options, undefined);
});

test('normalizes identical Windows environment aliases before creating the process', async () => {
  const fixture = addonFixture();
  const child = await startWindowsJobProcess(options({env: {PATH: 'C:\\bin', Path: 'C:\\bin', SYSTEMROOT: 'C:\\Windows', SystemRoot: 'C:\\Windows'}}),
    {addon: fixture.addon});
  assert.deepEqual(fixture.state.options.env, {PATH: 'C:\\bin', SYSTEMROOT: 'C:\\Windows'});
  const closed = once(child, 'close');
  fixture.emit({type: 'exit', code: 0, signal: null});
  await closed;
});

test('allows verbatim arguments only for the fixed cmd.exe /d /s /c shell shape', async () => {
  const fixture = addonFixture();
  const child = await startWindowsJobProcess(options({command: 'C:\\Windows\\System32\\cmd.exe',
    args: ['/d', '/s', '/c', 'node -e "console.log(123)"'], verbatimArguments: true}), {addon: fixture.addon});
  assert.equal(fixture.state.options.verbatimArguments, true);
  const closed = once(child, 'close');
  fixture.emit({type: 'exit', code: 0, signal: null});
  await closed;
});

test('rejects missing or mismatched ABI without exposing provider details', async () => {
  const mismatch = {agentProcessAbiVersion: () => 1, WindowsJobProcess: {start: async () => { throw new Error('must not run'); }}};
  await assert.rejects(startWindowsJobProcess(options(), {addon: mismatch}), error => error.code === 'windows_job_process_abi_mismatch');
  await assert.rejects(startWindowsJobProcess(options(), {addon: {}}), error => error.code === 'windows_job_process_abi_mismatch');
});

test('loads no native addon except on Windows and requires an absolute path', async () => {
  if (process.platform !== 'win32') {
    await assert.rejects(loadWindowsJobProcessAddon('C:\\dz23\\agent.node'), error => error.code === 'windows_job_process_unsupported_platform');
    await assert.rejects(loadWindowsJobProcessAddon('relative.node'), error => error.code === 'windows_job_process_unsupported_platform');
  } else {
    await assert.rejects(loadWindowsJobProcessAddon('relative.node'), error => error instanceof TypeError);
  }
});

test('provides a synchronous spawnProcess-compatible factory with explicit output caps', async () => {
  const fixture = addonFixture();
  const spawnProcess = createWindowsJobProcessSpawner({addon: fixture.addon, maxStdoutBytes: 32, maxStderrBytes: 16});
  const child = spawnProcess(options().command, options().args, {
    cwd: options().cwd, env: options().env, shell: false, stdio: ['pipe', 'pipe', 'pipe']
  });
  assert.equal(typeof child.then, 'undefined');
  const spawned = once(child, 'spawn');
  await spawned;
  assert.equal(child.pid, 4312);
  const closed = new Promise(resolve => child.once('close', resolve));
  fixture.emit({type: 'exit', code: 0, signal: null});
  await closed;
  assert.equal(fixture.state.terminations, 1);
  assert.equal(fixture.state.disposals, 1);
  assert.throws(() => spawnProcess(options().command, options().args, {
    cwd: options().cwd, env: options().env, shell: true, stdio: ['pipe', 'pipe', 'pipe']
  }), /shell-free/);
});

test('passes the restricted verbatim cmd shell tail through the spawn-compatible factory', async () => {
  const fixture = addonFixture();
  const spawnProcess = createWindowsJobProcessSpawner({addon: fixture.addon, maxStdoutBytes: 32, maxStderrBytes: 16});
  const child = spawnProcess('C:\\Windows\\System32\\cmd.exe', ['/d', '/s', '/c', 'node -e "console.log(123)"'], {
    cwd: 'C:\\work', env: {PATH: 'C:\\bin'}, shell: false, verbatimArguments: true, stdio: ['pipe', 'pipe', 'pipe']
  });
  const spawned = once(child, 'spawn');
  await spawned;
  assert.equal(fixture.state.options.verbatimArguments, true);
  const closed = once(child, 'close');
  fixture.emit({type: 'exit', code: 0, signal: null});
  await closed;
});

test('cancelStartupAndWait cancels delayed native startup before emitting spawn', async () => {
  const fixture = addonFixture({onStart: async () => new Promise(resolve => setTimeout(resolve, 20))});
  const spawnProcess = createWindowsJobProcessSpawner({addon: fixture.addon, maxStdoutBytes: 32, maxStderrBytes: 16, startTimeoutMs: 100});
  const child = spawnProcess(options().command, options().args, {
    cwd: options().cwd, env: options().env, shell: false, stdio: ['pipe', 'pipe', 'pipe']
  });
  let spawnEvents = 0;
  child.on('spawn', () => { spawnEvents++; });
  const cancellation = child.cancelStartupAndWait(500);
  assert.deepEqual(await cancellation, {confirmed: true, activeProcesses: 0});
  assert.equal(spawnEvents, 0);
  assert.equal(child.pid, 4312);
  assert.equal(fixture.state.options.startTimeoutMs, 100);
  assert.equal(fixture.state.terminations, 1);
  assert.equal(fixture.state.disposals, 1);
});

test('cancelStartupAndWait is bounded and terminates a successful start that arrives late', async () => {
  let releaseStart;
  const fixture = addonFixture({onStart: async () => new Promise(resolve => { releaseStart = resolve; }), onTerminate: async (_timeoutMs, state) => {
    if (state.terminations === 1) return {confirmed: false, activeProcesses: 1};
    return {confirmed: true, activeProcesses: 0};
  }});
  const spawnProcess = createWindowsJobProcessSpawner({addon: fixture.addon, maxStdoutBytes: 32, maxStderrBytes: 16, startTimeoutMs: 100});
  const child = spawnProcess(options().command, options().args, {
    cwd: options().cwd, env: options().env, shell: false, stdio: ['pipe', 'pipe', 'pipe']
  });
  child.on('error', () => {});
  let spawnEvents = 0;
  child.on('spawn', () => { spawnEvents++; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof releaseStart, 'function');
  await assert.rejects(child.cancelStartupAndWait(20), error => error.code === 'windows_job_process_start_unreconciled');
  const closed = once(child, 'close');
  releaseStart();
  await closed;
  assert.equal(spawnEvents, 0);
  assert.equal(fixture.state.terminations, 2, 'an unconfirmed late-start cleanup is retried');
  assert.equal(fixture.state.disposals, 1);
});

test('cancelStartupAndWait bounds termination after startup has already resolved', async () => {
  const fixture = addonFixture({onTerminate: async () => new Promise(resolve => setTimeout(() => resolve({confirmed: true, activeProcesses: 0}), 100))});
  const spawnProcess = createWindowsJobProcessSpawner({addon: fixture.addon, maxStdoutBytes: 32, maxStderrBytes: 16});
  const child = spawnProcess(options().command, options().args, {
    cwd: options().cwd, env: options().env, shell: false, stdio: ['pipe', 'pipe', 'pipe']
  });
  await once(child, 'spawn');
  const closed = once(child, 'close');
  await assert.rejects(child.cancelStartupAndWait(20), error => error.code === 'windows_job_process_start_unreconciled');
  assert.equal(fixture.state.terminations, 1);
  await closed;
  assert.equal(fixture.state.disposals, 1);
});

test('late startup keeps native handles when bounded cleanup cannot be confirmed', async () => {
  let releaseStart;
  const fixture = addonFixture({onStart: async () => new Promise(resolve => { releaseStart = resolve; }),
    onTerminate: async () => ({confirmed: false, activeProcesses: 1})});
  const spawnProcess = createWindowsJobProcessSpawner({addon: fixture.addon, maxStdoutBytes: 32, maxStderrBytes: 16, startTimeoutMs: 100});
  const child = spawnProcess(options().command, options().args, {
    cwd: options().cwd, env: options().env, shell: false, stdio: ['pipe', 'pipe', 'pipe']
  });
  child.on('error', () => {});
  const cleanupFailure = new Promise(resolve => child.on('error', error => {
    if (error.code === 'windows_job_process_cleanup_unconfirmed') resolve();
  }));
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(child.cancelStartupAndWait(20), error => error.code === 'windows_job_process_start_unreconciled');
  releaseStart();
  await cleanupFailure;
  assert.equal(fixture.state.terminations, 4, 'one startup cleanup and three bounded retries are attempted');
  assert.equal(fixture.state.disposals, 0, 'the native handle is not disposed without confirmed zero processes');
});

test('late startup surfaces a pending output-limit failure and still confirms cleanup', async () => {
  let releaseStart;
  const fixture = addonFixture({onStart: async emit => {
    emit({type: 'stdout', data: Buffer.from('overflow')});
    await new Promise(resolve => { releaseStart = resolve; });
  }});
  const spawnProcess = createWindowsJobProcessSpawner({addon: fixture.addon, maxStdoutBytes: 3, maxStderrBytes: 16, startTimeoutMs: 100});
  const child = spawnProcess(options().command, options().args, {
    cwd: options().cwd, env: options().env, shell: false, stdio: ['pipe', 'pipe', 'pipe']
  });
  const errors = [];
  child.on('error', error => errors.push(error.code));
  let spawnEvents = 0;
  child.on('spawn', () => { spawnEvents++; });
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(child.cancelStartupAndWait(20), error => error.code === 'windows_job_process_start_unreconciled');
  const closed = new Promise(resolve => child.once('close', resolve));
  releaseStart();
  await closed;
  assert.equal(spawnEvents, 0);
  assert.ok(errors.includes('windows_job_process_output_limit'));
  assert.equal(fixture.state.terminations, 1);
  assert.equal(fixture.state.disposals, 1);
});

test('startup deadline rejection resolves cancellation only under the no-late-start contract', async () => {
  const fixture = addonFixture({onStart: async (_emit, state) => new Promise((_, reject) => {
    setTimeout(() => reject(new Error('START_NO_PROCESS')), state.options.startTimeoutMs);
  })});
  const spawnProcess = createWindowsJobProcessSpawner({addon: fixture.addon, maxStdoutBytes: 32, maxStderrBytes: 16, startTimeoutMs: 15});
  const child = spawnProcess(options().command, options().args, {
    cwd: options().cwd, env: options().env, shell: false, stdio: ['pipe', 'pipe', 'pipe']
  });
  const error = once(child, 'error');
  assert.deepEqual(await child.cancelStartupAndWait(500), {confirmed: true, activeProcesses: 0});
  assert.equal((await error)[0].code, 'windows_job_process_start_failed');
  assert.equal(fixture.state.terminations, 0);
  assert.equal(fixture.state.disposals, 0);
});

test('startup cleanup uncertainty is never reported as confirmed no-process state', async () => {
  const fixture = addonFixture({onStart: async () => { throw new Error('START_CLEANUP_UNCONFIRMED'); }});
  const spawnProcess = createWindowsJobProcessSpawner({addon: fixture.addon, maxStdoutBytes: 32, maxStderrBytes: 16});
  const child = spawnProcess(options().command, options().args, {
    cwd: options().cwd, env: options().env, shell: false, stdio: ['pipe', 'pipe', 'pipe']
  });
  const error = once(child, 'error');
  await assert.rejects(child.cancelStartupAndWait(500), error => error.code === 'windows_job_process_start_unreconciled');
  assert.equal((await error)[0].code, 'windows_job_process_start_failed');
  assert.equal(fixture.state.terminations, 0);
  assert.equal(fixture.state.disposals, 0);
});

test('provides child-like streams and emits bounded stdout/stderr and one exit/close lifecycle', async () => {
  const fixture = addonFixture();
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  assert.equal(child.pid, 4312);
  const stdout = []; const stderr = [];
  child.stdout.on('data', chunk => stdout.push(chunk));
  child.stderr.on('data', chunk => stderr.push(chunk));
  const exits = []; const closes = [];
  child.on('exit', (...args) => exits.push(args));
  child.on('close', (...args) => closes.push(args));
  fixture.emit({type: 'stdout', data: Buffer.from('hello')});
  fixture.emit({type: 'stderr', data: Buffer.from('warn')});
  fixture.emit({type: 'exit', code: 7, signal: null});
  fixture.emit({type: 'exit', code: 9, signal: 'SIGTERM'});
  await once(child, 'close');
  assert.equal(Buffer.concat(stdout).toString(), 'hello');
  assert.equal(Buffer.concat(stderr).toString(), 'warn');
  assert.deepEqual(exits, [[7, null]]);
  assert.deepEqual(closes, [[7, null]]);
  assert.equal(child.exitCode, 7);
  assert.equal(child.signalCode, null);
});

test('buffers synchronous startup events safely until the child is observable', async () => {
  const fixture = addonFixture({onStart: async emit => {
    emit({type: 'stdout', data: Buffer.from('early')});
    emit({type: 'exit', code: 0, signal: null});
  }});
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  const output = [];
  child.stdout.on('data', chunk => output.push(chunk));
  let exitCount = 0;
  child.on('exit', () => { exitCount++; });
  await once(child, 'close');
  assert.equal(Buffer.concat(output).toString(), 'early');
  assert.equal(exitCount, 1);
});

test('enforces output limits even when the addon emits before start resolves', async () => {
  const fixture = addonFixture({onStart: async emit => {
    emit({type: 'stdout', data: Buffer.from('123456')});
  }});
  const child = await startWindowsJobProcess(options({maxStdoutBytes: 5}), {addon: fixture.addon});
  const errorPromise = listenError(child);
  assert.equal((await errorPromise).code, 'windows_job_process_output_limit');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.state.terminations, 1);
});

test('serializes asynchronous stdin writes and supports closeStdin', async () => {
  const order = [];
  const fixture = addonFixture({onWrite: async chunk => {
    const value = chunk.toString(); order.push(`start:${value}`);
    if (value === 'one') await new Promise(resolve => setTimeout(resolve, 15));
    order.push(`end:${value}`);
  }});
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  await Promise.all([child.writeStdin(Buffer.from('one')), child.writeStdin(Buffer.from('two'))]);
  child.closeStdin();
  await once(child.stdin, 'finish');
  assert.deepEqual(order, ['start:one', 'end:one', 'start:two', 'end:two']);
  assert.equal(fixture.state.closes, 1);
  await assert.rejects(child.writeStdin('not a buffer'), /Buffer/);
});

test('checks cumulative output limits before pushing and terminates the job', async () => {
  const fixture = addonFixture();
  const child = await startWindowsJobProcess(options({maxStdoutBytes: 5}), {addon: fixture.addon});
  const errorPromise = listenError(child);
  let delivered = 0;
  child.stdout.on('data', chunk => { delivered += chunk.length; });
  fixture.emit({type: 'stdout', data: Buffer.from('12345')});
  fixture.emit({type: 'stdout', data: Buffer.from('6')});
  const error = await errorPromise;
  assert.equal(error.code, 'windows_job_process_output_limit');
  assert.equal(delivered, 5);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.state.terminations, 1);
  assert.equal(fixture.state.disposals, 1);
  assert.equal(child.stdout.destroyed, true);
  assert.equal(child.stderr.destroyed, true);
});

test('native errors are de-duplicated, sanitized, and trigger one cleanup attempt', async () => {
  const fixture = addonFixture();
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  const errorPromise = listenError(child);
  fixture.emit({type: 'error', code: 'C:\\secret\\token=abc'});
  fixture.emit({type: 'error', code: 'second'});
  const error = await errorPromise;
  assert.equal(error.code, 'windows_job_process_native_error');
  assert.match(error.message, /Windows job process failed \(UNKNOWN\)/);
  assert.equal(error.message.includes('secret'), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.state.terminations, 1);
  assert.equal(fixture.state.disposals, 1);
});

test('maps the bounded native output failure to a stable output-limit error', async () => {
  const fixture = addonFixture();
  const child = createWindowsJobProcessSpawner({addon: fixture.addon, maxStdoutBytes: 32, maxStderrBytes: 16})(
    options().command, options().args, {cwd: options().cwd, env: options().env, shell: false, stdio: ['pipe', 'pipe', 'pipe']}
  );
  const error = listenError(child);
  await once(child, 'spawn');
  fixture.emit({type: 'error', code: 'OUTPUT_LIMIT_EXCEEDED'});
  assert.equal((await error).code, 'windows_job_process_output_limit');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.state.terminations, 1);
  assert.equal(fixture.state.disposals, 1);
});

test('reports a fixed native supervisor error code without reflecting arbitrary event text', async () => {
  const fixture = addonFixture();
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  const errorPromise = listenError(child);
  fixture.emit({type: 'error', code: 'JOB_ACCOUNTING_QUERY_FAILED'});
  const error = await errorPromise;
  assert.equal(error.code, 'windows_job_process_native_error');
  assert.match(error.message, /JOB_ACCOUNTING_QUERY_FAILED/);
});

test('maps a threadsafe-function callback error to a sanitized native event', async () => {
  const fixture = addonFixture();
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  const errorPromise = listenError(child);
  fixture.emitFailure(new Error('C:\\private\\secret=abc'));
  const error = await errorPromise;
  assert.equal(error.code, 'windows_job_process_native_error');
  assert.equal(error.message, 'Windows job process failed (THREADSAFE_CALLBACK_FAILED)');
});

test('wait, termination confirmation, and dispose are validated and idempotent', async () => {
  let terminationCalls = 0;
  const fixture = addonFixture({onTerminate: async () => {
    terminationCalls++;
    return terminationCalls === 1 ? {confirmed: true, activeProcesses: 2} : {confirmed: true, activeProcesses: 0};
  }});
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  assert.deepEqual(await child.waitRootExit(100), {code: 0, signal: null});
  assert.deepEqual(await child.terminateJobAndWait(250), {confirmed: false, activeProcesses: 2});
  assert.deepEqual(await child.terminateJobAndWait(250), {confirmed: true, activeProcesses: 0});
  const first = child.dispose();
  const second = child.dispose();
  assert.equal(first, second);
  await Promise.all([first, second]);
  assert.equal(fixture.state.disposals, 1);
  assert.equal(terminationCalls, 2);
  await assert.rejects(child.waitRootExit(100), error => error.code === 'windows_job_process_closed');
});

test('normalizes an omitted null signal from the native N-API result', async () => {
  const fixture = addonFixture({onWait: async () => ({code: 0})});
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  assert.deepEqual(await child.waitRootExit(100), {code: 0, signal: null});
  const exit = once(child, 'exit');
  fixture.emit({type: 'exit', code: 0});
  assert.deepEqual(await exit, [0, null]);
  assert.equal(child.signalCode, null);
});

test('rejects Windows exit codes outside the native DWORD range', async () => {
  for (const code of [-1, 0x1_0000_0000, Number.MAX_SAFE_INTEGER + 1, null]) {
    const fixture = addonFixture({onWait: async () => ({code})});
    const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
    await assert.rejects(child.waitRootExit(100), error => error.code === 'windows_job_process_native_error');

    const exitFailure = listenError(child);
    fixture.emit({type: 'exit', code, signal: null});
    assert.equal((await exitFailure).code, 'windows_job_process_native_error');
  }
});

test('root exit confirms descendant cleanup before disposing native handles', async () => {
  let attempts = 0;
  const fixture = addonFixture({onTerminate: async () => {
    attempts++;
    return attempts < 3 ? {confirmed: false, activeProcesses: 1} : {confirmed: true, activeProcesses: 0};
  }});
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  child.stdout.resume(); child.stderr.resume();
  fixture.emit({type: 'exit', code: 0, signal: null});
  await once(child, 'close');
  assert.equal(attempts, 3);
  assert.equal(fixture.state.disposals, 1);
  assert.equal(child.exitCode, 0);
});

test('unconfirmed cleanup reports failure and retains handles for another attempt', async () => {
  const fixture = addonFixture({onTerminate: async () => ({confirmed: false, activeProcesses: 1})});
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  child.stdout.resume(); child.stderr.resume();
  const failure = listenError(child);
  fixture.emit({type: 'exit', code: 0, signal: null});
  assert.equal((await failure).code, 'windows_job_process_cleanup_unconfirmed');
  assert.equal(fixture.state.terminations, 3);
  assert.equal(fixture.state.disposals, 0);
  assert.equal((await child.terminateJobAndWait(100)).confirmed, false);
  assert.equal(fixture.state.terminations, 4);
});

test('reports cleanup uncertainty separately after an output or native failure', async () => {
  const fixture = addonFixture({onTerminate: async () => ({confirmed: false, activeProcesses: 1})});
  const child = await startWindowsJobProcess(options({maxStdoutBytes: 1}), {addon: fixture.addon});
  const errors = [];
  child.on('error', error => errors.push(error.code));
  fixture.emit({type: 'stdout', data: Buffer.from('too large')});
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(errors, ['windows_job_process_output_limit', 'windows_job_process_cleanup_unconfirmed']);
  assert.equal(fixture.state.disposals, 0);
});

test('keeps streams open after root exit until confirmed job cleanup drains descendants', async () => {
  let finishTermination;
  const fixture = addonFixture({onTerminate: async () => new Promise(resolve => {
    finishTermination = () => resolve({confirmed: true, activeProcesses: 0});
  })});
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  const output = [];
  child.stdout.on('data', chunk => output.push(chunk));
  fixture.emit({type: 'exit', code: 0, signal: null});
  fixture.emit({type: 'stdout', data: Buffer.from('descendant-final-output')});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.state.disposals, 0);
  assert.equal(child.stdout.readableEnded, false);
  const closed = once(child, 'close');
  finishTermination();
  await closed;
  assert.equal(Buffer.concat(output).toString(), 'descendant-final-output');
  assert.equal(child.stdout.readableEnded, true);
});

test('close waits for both stream finish signals while preserving unread buffered output', async () => {
  const fixture = addonFixture();
  const child = await startWindowsJobProcess(options(), {addon: fixture.addon});
  fixture.emit({type: 'stdout', data: Buffer.from('unread stdout')});
  fixture.emit({type: 'stderr', data: Buffer.from('unread stderr')});
  fixture.emit({type: 'exit', code: 0, signal: null});
  await once(child, 'close');
  assert.equal(child.stdout.writableFinished, true);
  assert.equal(child.stderr.writableFinished, true);
  assert.equal(child.stdout.readableLength, Buffer.byteLength('unread stdout'));
  assert.equal(child.stderr.readableLength, Buffer.byteLength('unread stderr'));
  assert.equal(child.stdout.read().toString(), 'unread stdout');
  assert.equal(child.stderr.read().toString(), 'unread stderr');
});

test('startup errors do not forward native messages, paths, or credentials', async () => {
  const fixture = addonFixture({onStart: async () => { throw new Error('C:\\private\\agent.exe token=secret'); }});
  await assert.rejects(startWindowsJobProcess(options(), {addon: fixture.addon}), error => {
    assert.equal(error.code, 'windows_job_process_start_failed');
    assert.equal(error.message.includes('private'), false);
    assert.equal(error.message.includes('secret'), false);
    return true;
  });
});
