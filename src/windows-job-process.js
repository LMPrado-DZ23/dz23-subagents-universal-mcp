import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import {PassThrough, Writable} from 'node:stream';

const ABI_VERSION = 2;
const MAX_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const CLEANUP_ATTEMPTS = 3;
const CLEANUP_TIMEOUT_MS = 5_000;
const DEFAULT_START_TIMEOUT_MS = 5_000;

function safeError(code, message) { return Object.assign(new Error(message), {code}); }
function validWindowsExitCode(value) { return Number.isSafeInteger(value) && value >= 0 && value <= 0xFFFFFFFF; }

function normalizeWindowsEnvironment(env) {
  const normalized = {};
  const values = new Map();
  for (const [name, value] of Object.entries(env)) {
    const folded = name.toLowerCase();
    if (values.has(folded)) {
      if (values.get(folded) !== value) throw new TypeError('env contains conflicting case-insensitive variable names');
      continue;
    }
    values.set(folded, value);
    normalized[name] = value;
  }
  return normalized;
}

function validateOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('options must be an object');
  const {command, args, cwd, env, maxStdoutBytes, maxStderrBytes, startTimeoutMs = DEFAULT_START_TIMEOUT_MS,
    verbatimArguments = false} = options;
  if (typeof command !== 'string' || !pathIsAbsolute(command) || command.includes('\0')) throw new TypeError('command must be an absolute executable path');
  if (!Array.isArray(args) || args.some(value => typeof value !== 'string' || value.includes('\0'))) throw new TypeError('args must be strings without NUL bytes');
  if (typeof cwd !== 'string' || !pathIsAbsolute(cwd) || cwd.includes('\0')) throw new TypeError('cwd must be an absolute path');
  if (!env || typeof env !== 'object' || Array.isArray(env) || Object.entries(env).some(([key, value]) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || typeof value !== 'string' || value.includes('\0'))) {
    throw new TypeError('env must be an explicit environment object with string values');
  }
  for (const [name, value] of [['maxStdoutBytes', maxStdoutBytes], ['maxStderrBytes', maxStderrBytes]]) {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_OUTPUT_BYTES) throw new RangeError(`${name} is outside its allowed range`);
  }
  validateTimeout(startTimeoutMs);
  if (typeof verbatimArguments !== 'boolean') throw new TypeError('verbatimArguments must be a boolean');
  if (verbatimArguments && (!command.replaceAll('/', '\\').toLowerCase().endsWith('\\cmd.exe')
      || args.length !== 4 || args[0] !== '/d' || args[1] !== '/s' || args[2] !== '/c')) {
    throw new TypeError('verbatimArguments is restricted to a cmd.exe /d /s /c command');
  }
  return {command, args: [...args], cwd, env: normalizeWindowsEnvironment(env), maxStdoutBytes, maxStderrBytes, startTimeoutMs,
    verbatimArguments};
}

function pathIsAbsolute(value) {
  // Accept Windows paths in injected-addon unit tests on non-Windows hosts.
  return value.startsWith('\\\\') || /^[A-Za-z]:[\\/]/.test(value);
}

function validateTimeout(timeoutMs) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) throw new RangeError('timeoutMs is outside its allowed range');
}

async function waitUntilDeadline(promise, deadline, message) {
  const remaining = deadline - performance.now();
  if (remaining <= 0) throw safeError('windows_job_process_start_unreconciled', message);
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(safeError('windows_job_process_start_unreconciled', message)), remaining); })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function validateAddon(addon) {
  let version;
  try { version = addon?.agentProcessAbiVersion?.(); } catch {}
  if (typeof addon?.agentProcessAbiVersion !== 'function' || version !== ABI_VERSION
      || typeof addon.WindowsJobProcess?.start !== 'function') {
    throw safeError('windows_job_process_abi_mismatch', 'Windows process addon is unavailable or has an unsupported ABI');
  }
}

function validateHandle(handle) {
  if (!handle || !Number.isSafeInteger(handle.pid) || handle.pid < 1
      || typeof handle.writeStdin !== 'function' || typeof handle.closeStdin !== 'function'
      || typeof handle.waitRootExit !== 'function' || typeof handle.terminateAndWait !== 'function'
      || typeof handle.dispose !== 'function') throw new TypeError('invalid native process handle');
}

function startNativeHandle(child, nativeOptions, addon) {
  let handle;
  const invocation = Promise.resolve().then(() => addon.WindowsJobProcess.start(nativeOptions, (callbackError, event) => {
    if (callbackError) return child.acceptNativeEvent({type: 'error', code: 'THREADSAFE_CALLBACK_FAILED'});
    child.acceptNativeEvent(event);
  })).then(value => {
    handle = value;
    return value;
  }, error => {
    if (error?.message === 'START_NO_PROCESS') child.markStartupNoProcess();
    throw safeError('windows_job_process_start_failed', 'Windows job process could not be started');
  });
  const startup = invocation.then(value => {
    validateHandle(handle);
    child.attach(handle);
    if (child.startupCancellationRequested) {
      child.flushPendingEvents();
      child.activatePendingFailure();
      return child.terminateJobAndWait(CLEANUP_TIMEOUT_MS).then(result => {
        if (!result.confirmed) {
          void child.requestCleanup();
          throw safeError('windows_job_process_cleanup_unconfirmed', 'Cancelled Windows job startup could not confirm cleanup');
        }
        return handle;
      });
    }
    child.emit('spawn');
    setImmediate(() => {
      child.flushPendingEvents();
      child.activatePendingFailure();
    });
    return handle;
  }).catch(async () => {
    if (child.hasNativeHandle && !child.terminationConfirmed) void child.requestCleanup();
    if (child.terminationConfirmed) {
      try { await child.dispose(); } catch {}
    }
    child.destroyStreams();
    throw safeError('windows_job_process_start_failed', 'Windows job process could not be started');
  });
  child.trackStartup(startup);
  return startup.then(() => child);
}

/**
 * Start an isolated Windows Job Object child-process adapter.
 * Contract assumptions for the native worker: events preserve pipe order; terminateAndWait
 * resolves confirmed only after the job is empty and all pipe events are delivered; it is
 * repeatable after an unconfirmed result. dispose is idempotent and follows confirmed zero.
 * No spawn/taskkill fallback exists.
 */
export async function startWindowsJobProcess(options, {addon} = {}) {
  const nativeOptions = validateOptions(options);
  if (!addon) throw safeError('windows_job_process_addon_required', 'A verified Windows process addon is required');
  validateAddon(addon);
  const child = new WindowsJobChild(nativeOptions);
  return startNativeHandle(child, nativeOptions, addon);
}

/**
 * Return a synchronous spawnProcess-compatible factory for the existing ACP launcher.
 * The output caps are explicit because spawnProcess does not receive ACP's own limits.
 */
export function createWindowsJobProcessSpawner({addon, maxStdoutBytes, maxStderrBytes, startTimeoutMs = DEFAULT_START_TIMEOUT_MS} = {}) {
  validateAddon(addon);
  const limits = {maxStdoutBytes, maxStderrBytes, startTimeoutMs};
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_OUTPUT_BYTES) throw new RangeError(`${name} is outside its allowed range`);
  }
  validateTimeout(startTimeoutMs);
  return (command, args, spawnOptions = {}) => {
    const stdio = spawnOptions.stdio;
    if (spawnOptions.shell === true || !Array.isArray(stdio) || stdio.length !== 3 || stdio.some(value => value !== 'pipe')) {
      throw new TypeError('Windows job process requires shell-free piped stdio');
    }
    const nativeOptions = validateOptions({command, args, cwd: spawnOptions.cwd, env: spawnOptions.env,
      verbatimArguments: spawnOptions.verbatimArguments === true, ...limits});
    const child = new WindowsJobChild(nativeOptions);
    void startNativeHandle(child, nativeOptions, addon).catch(() => {
      child.failStart();
    });
    return child;
  };
}

/** Load only an absolute addon path on Windows; injected addons are intended for tests. */
export async function loadWindowsJobProcessAddon(addonPath) {
  if (process.platform !== 'win32') throw safeError('windows_job_process_unsupported_platform', 'Native job processes are supported only on Windows');
  if (typeof addonPath !== 'string' || !pathIsAbsolute(addonPath) || addonPath.includes('\0')) throw new TypeError('addonPath must be an absolute Windows path');
  let loaded;
  try { loaded = createRequire(import.meta.url)(addonPath); }
  catch { throw safeError('windows_job_process_addon_load_failed', 'Windows process addon could not be loaded'); }
  const addon = loaded.default ?? loaded;
  validateAddon(addon);
  return addon;
}

export async function startWindowsJobProcessFromAddonPath(options, addonPath) {
  const addon = await loadWindowsJobProcessAddon(addonPath);
  return startWindowsJobProcess(options, {addon});
}

export async function createWindowsJobProcessSpawnerFromAddonPath(options, addonPath) {
  return createWindowsJobProcessSpawner({...options, addon: await loadWindowsJobProcessAddon(addonPath)});
}

export class WindowsJobChild extends EventEmitter {
  #handle;
  #stdoutBytes = 0;
  #stderrBytes = 0;
  #exitSeen = false;
  #errorSeen = false;
  #cleanupErrorSeen = false;
  #closed = false;
  #terminationConfirmed = false;
  #jobTerminated = false;
  #stdoutTerminal = false;
  #stderrTerminal = false;
  #disposed = false;
  #disposePromise;
  #terminationPromise;
  #cleanupPromise;
  #startupPromise;
  #startupNoProcess = false;
  #startupCancellationRequested = false;
  #pendingEvents = [];
  #pendingFailure;
  #maxStdoutBytes;
  #maxStderrBytes;

  constructor({maxStdoutBytes, maxStderrBytes}) {
    super();
    this.#maxStdoutBytes = maxStdoutBytes;
    this.#maxStderrBytes = maxStderrBytes;
    this.pid = undefined;
    this.exitCode = null;
    this.signalCode = null;
    this.stdout = new PassThrough();
    this.stderr = new PassThrough();
    this.stdout.on('finish', () => { this.#stdoutTerminal = true; this.#emitClose(); });
    this.stderr.on('finish', () => { this.#stderrTerminal = true; this.#emitClose(); });
    this.stdout.on('close', () => { this.#stdoutTerminal = true; this.#emitClose(); });
    this.stderr.on('close', () => { this.#stderrTerminal = true; this.#emitClose(); });
    this.stdin = new Writable({
      write: (chunk, _encoding, callback) => {
        if (!Buffer.isBuffer(chunk)) return callback(safeError('windows_job_process_invalid_stdin', 'stdin accepts Buffer chunks only'));
        if (!this.#handle || this.#disposed) return callback(safeError('windows_job_process_closed', 'stdin is closed'));
        Promise.resolve().then(() => this.#handle.writeStdin(chunk)).then(() => callback(), () => {
          const error = safeError('windows_job_process_native_error', 'Windows process stdin failed');
          callback(error);
          this.#fail(error);
        });
      },
      final: callback => {
        try {
          const result = this.#handle?.closeStdin();
          Promise.resolve(result).then(() => callback(), () => {
            const error = safeError('windows_job_process_native_error', 'Windows process stdin close failed');
            callback(error);
            this.#fail(error);
          });
        } catch {
          const error = safeError('windows_job_process_native_error', 'Windows process stdin close failed');
          callback(error);
          this.#fail(error);
        }
      }
    });
  }

  attach(handle) {
    this.#handle = handle;
    this.pid = handle.pid;
  }

  trackStartup(promise) { this.#startupPromise = promise; }
  markStartupNoProcess() { this.#startupNoProcess = true; }
  get startupCancellationRequested() { return this.#startupCancellationRequested; }
  get hasNativeHandle() { return Boolean(this.#handle); }
  get terminationConfirmed() { return this.#terminationConfirmed; }

  flushPendingEvents() { for (const event of this.#pendingEvents.splice(0)) this.acceptNativeEvent(event); }

  acceptNativeEvent(event) {
    if (!this.#handle) {
      if (event?.type === 'stdout' || event?.type === 'stderr') return this.#acceptOutput(event);
      if (this.#pendingEvents.length === 0) this.#pendingEvents.push(event);
      return;
    }
    if (this.#closed || this.#disposed) return;
    if (!event || typeof event !== 'object') return this.#fail();
    if (event.type === 'stdout' || event.type === 'stderr') {
      return this.#acceptOutput(event);
    }
    if (event.type === 'exit') {
      if (this.#exitSeen) return;
      const signal = event.signal === undefined ? null : event.signal;
      if (!validWindowsExitCode(event.code)
          || !(signal === null || (typeof signal === 'string' && /^SIG[A-Z0-9]+$/.test(signal)))) return this.#fail();
      this.#exitSeen = true;
      this.exitCode = event.code;
      this.signalCode = signal;
      this.stdin.destroy();
      this.emit('exit', this.exitCode, this.signalCode);
      void this.#requestCleanup();
      return;
    }
    if (event.type === 'error') {
      // Native codes are fixed identifiers; reject arbitrary strings so paths or other
      // attacker-controlled data cannot be reflected through the process error.
      const nativeCode = typeof event.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(event.code) ? event.code : 'UNKNOWN';
      if (nativeCode === 'OUTPUT_LIMIT_EXCEEDED') {
        return this.#fail(safeError('windows_job_process_output_limit', 'Windows process output exceeded its byte limit'));
      }
      return this.#fail(safeError('windows_job_process_native_error', `Windows job process failed (${nativeCode})`));
    }
    this.#fail();
  }

  #acceptOutput(event) {
    if (!Buffer.isBuffer(event?.data)) return this.#fail();
    const isStdout = event.type === 'stdout';
    const current = isStdout ? this.#stdoutBytes : this.#stderrBytes;
    const limit = isStdout ? this.#maxStdoutBytes : this.#maxStderrBytes;
    if (event.data.length > limit - current) return this.#fail(safeError('windows_job_process_output_limit', 'Windows process output exceeded its byte limit'));
    if (isStdout) this.#stdoutBytes += event.data.length;
    else this.#stderrBytes += event.data.length;
    (isStdout ? this.stdout : this.stderr).write(event.data);
  }

  #emitClose() {
    if (!this.#closed && this.#jobTerminated && this.#stdoutTerminal && this.#stderrTerminal) {
      this.#closed = true;
      this.emit('close', this.exitCode, this.signalCode);
    }
  }

  #fail(error = safeError('windows_job_process_native_error', 'Windows job process failed')) {
    if (this.#errorSeen || this.#closed) return;
    this.#errorSeen = true;
    this.stdin.destroy();
    this.destroyStreams();
    if (!this.#handle) { this.#pendingFailure = error; return; }
    this.#reportFailure(error);
  }

  #reportFailure(error) {
    this.emit('error', error);
    void this.#requestCleanup();
  }

  #requestCleanup() {
    if (this.#cleanupPromise) return this.#cleanupPromise;
    this.#cleanupPromise = (async () => {
      for (let attempt = 0; attempt < CLEANUP_ATTEMPTS; attempt++) {
        try {
          const result = await this.terminateJobAndWait(CLEANUP_TIMEOUT_MS);
          if (!result.confirmed) continue;
          // terminateJobAndWait ends pipes and disposes handles only after native zero-active confirmation.
          return true;
        } catch {
          // Keep the native handle available for the next bounded confirmation attempt.
        }
      }
      this.#emitCleanupFailure();
      return false;
    })().finally(() => { this.#cleanupPromise = undefined; });
    return this.#cleanupPromise;
  }

  #emitCleanupFailure() {
    if (this.#cleanupErrorSeen || this.#closed) return;
    this.#cleanupErrorSeen = true;
    this.emit('error', safeError('windows_job_process_cleanup_unconfirmed', 'Windows job cleanup could not be confirmed'));
  }

  activatePendingFailure() {
    if (this.#pendingFailure && this.#handle) {
      const error = this.#pendingFailure;
      this.#pendingFailure = undefined;
      this.#reportFailure(error);
    }
  }

  requestCleanup() { return this.#requestCleanup(); }

  failStart() {
    this.stdin.destroy();
    this.destroyStreams();
    setImmediate(() => this.emit('error', safeError('windows_job_process_start_failed', 'Windows job process could not be started')));
  }

  destroyStreams() { this.stdout.destroy(); this.stderr.destroy(); }
  writeStdin(buffer) {
    if (!Buffer.isBuffer(buffer)) return Promise.reject(new TypeError('buffer must be a Buffer'));
    return new Promise((resolve, reject) => this.stdin.write(buffer, error => error ? reject(error) : resolve()));
  }
  closeStdin() { this.stdin.end(); }

  /**
   * Request cancellation and wait at most timeoutMs for startup reconciliation. A late
   * successful native start is terminated before it can be reported as spawned. Timeout or
   * uncertain native cleanup is never reported as confirmed no-process state.
   */
  async cancelStartupAndWait(timeoutMs) {
    validateTimeout(timeoutMs);
    if (this.#jobTerminated) return {confirmed: true, activeProcesses: 0};
    if (!this.#startupPromise) throw safeError('windows_job_process_start_untracked', 'Native startup cannot be safely reconciled');
    this.#startupCancellationRequested = true;
    const deadline = performance.now() + timeoutMs;
    try {
      await waitUntilDeadline(this.#startupPromise, deadline, 'Windows job startup did not reconcile before the cancellation deadline');
    }
    catch {
      if (this.#startupNoProcess) return {confirmed: true, activeProcesses: 0};
      if (this.#handle && !this.#jobTerminated) void this.#requestCleanup();
      throw safeError('windows_job_process_start_unreconciled', 'Native startup failed without a no-process guarantee');
    }
    if (this.#jobTerminated) return {confirmed: true, activeProcesses: 0};
    if (!this.#handle) throw safeError('windows_job_process_start_untracked', 'Native startup returned no process handle');
    try {
      const remaining = Math.max(1, deadline - performance.now());
      const result = await waitUntilDeadline(this.terminateJobAndWait(remaining), deadline, 'Windows Job cleanup did not complete before the cancellation deadline');
      if (!result.confirmed) void this.#requestCleanup();
      return result;
    } catch (error) {
      if (!this.#jobTerminated) void this.#requestCleanup();
      throw error?.code === 'windows_job_process_start_unreconciled'
        ? error
        : safeError('windows_job_process_start_unreconciled', 'Windows Job cleanup did not complete before the cancellation deadline');
    }
  }

  waitRootExit(timeoutMs) {
    validateTimeout(timeoutMs);
    if (!this.#handle || this.#disposed) return Promise.reject(safeError('windows_job_process_closed', 'Windows process is unavailable'));
    return Promise.resolve().then(() => this.#handle.waitRootExit(timeoutMs)).then(result => {
      const signal = result?.signal ?? null;
      if (!result || !validWindowsExitCode(result.code)
          || !(signal === null || (typeof signal === 'string' && /^SIG[A-Z0-9]+$/.test(signal)))) throw safeError('windows_job_process_native_error', 'Windows process exit wait failed');
      return {code: result.code, signal};
    }, () => { throw safeError('windows_job_process_native_error', 'Windows process exit wait failed'); });
  }

  terminateJobAndWait(timeoutMs) {
    validateTimeout(timeoutMs);
    if (this.#terminationPromise) return this.#terminationPromise;
    if (!this.#handle || this.#disposed) return Promise.reject(safeError('windows_job_process_closed', 'Windows process is unavailable'));
    let attempt;
    attempt = Promise.resolve().then(() => this.#handle.terminateAndWait(timeoutMs)).then(async result => {
      if (!result || typeof result.confirmed !== 'boolean' || !Number.isSafeInteger(result.activeProcesses) || result.activeProcesses < 0) throw safeError('windows_job_process_native_error', 'Windows process termination result is invalid');
      const normalized = {confirmed: result.confirmed && result.activeProcesses === 0, activeProcesses: result.activeProcesses};
      if (!normalized.confirmed && this.#terminationPromise === attempt) this.#terminationPromise = undefined;
      if (normalized.confirmed) {
        this.#terminationConfirmed = true;
        this.stdin.destroy();
        this.stdout.end();
        this.stderr.end();
        await this.dispose();
        this.#jobTerminated = true;
        setImmediate(() => this.#emitClose());
      }
      return normalized;
    }).catch(() => {
      if (this.#terminationPromise === attempt) this.#terminationPromise = undefined;
      throw safeError('windows_job_process_native_error', 'Windows process termination failed');
    });
    this.#terminationPromise = attempt;
    return attempt;
  }

  dispose() {
    if (this.#disposePromise) return this.#disposePromise;
    if (!this.#handle) return Promise.resolve();
    if (!this.#terminationConfirmed) return Promise.reject(safeError('windows_job_process_termination_unconfirmed', 'Windows job must be confirmed empty before disposal'));
    this.#disposed = true;
    this.#disposePromise = Promise.resolve().then(() => this.#handle.dispose()).catch(() => {
      this.#disposed = false;
      this.#disposePromise = undefined;
      throw safeError('windows_job_process_dispose_failed', 'Windows process resources could not be disposed');
    });
    return this.#disposePromise;
  }
}
