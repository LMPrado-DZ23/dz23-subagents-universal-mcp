import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {AcpJsonlPeer} from './acp-jsonl-peer.js';
import {AcpSession} from './acp-session.js';
import {resolveNativeWorkspaceAddonPath} from './native-workspace.js';
import {killProcessTree} from './process-tree.js';

const DEFAULT_START_TIMEOUT_MS = 5000;
const DEFAULT_CLOSE_TIMEOUT_MS = 7000;
const DEFAULT_MAX_STDOUT_BYTES = 16 * 1024 * 1024;
const DEFAULT_MAX_STDERR_BYTES = 1024 * 1024;

function processError(code, message) { return Object.assign(new Error(message), {code}); }

async function terminateAcpChild(child, terminateTree, timeoutMs, options = {}) {
  if (typeof child?.terminateJobAndWait === 'function') {
    const result = await child.terminateJobAndWait(timeoutMs);
    return result?.confirmed === true && result.activeProcesses === 0;
  }
  return terminateTree(child, options);
}

function validateOptions({command, args, cwd, env, startTimeoutMs, closeTimeoutMs, maxStdoutBytes, maxStderrBytes, readTextFile}) {
  if (typeof command !== 'string' || !path.isAbsolute(command) || command.includes('\0')) {
    throw new TypeError('command must be an absolute executable path');
  }
  if (!Array.isArray(args) || args.some(arg => typeof arg !== 'string' || arg.includes('\0'))) {
    throw new TypeError('args must be an array of strings without NUL bytes');
  }
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new TypeError('cwd must be an absolute path');
  if (!env || typeof env !== 'object' || Array.isArray(env)
      || Object.entries(env).some(([key, value]) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || typeof value !== 'string' || value.includes('\0'))) {
    throw new TypeError('env must be an explicit environment object with string values');
  }
  if (readTextFile !== undefined && typeof readTextFile !== 'function') throw new TypeError('readTextFile must be a function');
  for (const [name, value, min, max] of [
    ['startTimeoutMs', startTimeoutMs, 1, 60_000], ['closeTimeoutMs', closeTimeoutMs, 1, 60_000],
    ['maxStdoutBytes', maxStdoutBytes, 128, 256 * 1024 * 1024], ['maxStderrBytes', maxStderrBytes, 0, 64 * 1024 * 1024]
  ]) {
    if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`${name} is outside its allowed range`);
  }
}

/**
 * Starts an ACP stdio process and binds it to the protocol/session client.
 * This primitive does not sandbox the process or grant workspace capabilities.
 * Callers must establish and verify those controls before using a CLI as an agent.
 */
export async function startAcpProcess({command, args = [], cwd, env = {}, startTimeoutMs = DEFAULT_START_TIMEOUT_MS,
  closeTimeoutMs = DEFAULT_CLOSE_TIMEOUT_MS, maxStdoutBytes = DEFAULT_MAX_STDOUT_BYTES,
  maxStderrBytes = DEFAULT_MAX_STDERR_BYTES, readTextFile, spawnProcess,
  windowsJobAddonPath = process.env.DZ23_WINDOWS_JOB_ADDON_PATH ?? resolveNativeWorkspaceAddonPath(),
  terminateTree = killProcessTree,
  peerOptions = {}, clientInfo} = {}) {
  validateOptions({command, args, cwd, env, startTimeoutMs, closeTimeoutMs, maxStdoutBytes, maxStderrBytes, readTextFile});
  let selectedSpawner;
  if (process.platform === 'win32') {
    if (spawnProcess !== undefined) {
      throw processError('acp_process_containment_override_forbidden', 'Windows ACP launch cannot override native Job Object containment; no process was started');
    }
    if (typeof windowsJobAddonPath !== 'string' || !path.isAbsolute(windowsJobAddonPath) || windowsJobAddonPath.includes('\0')) {
      throw processError('acp_process_containment_unavailable', 'Windows ACP execution requires a configured native Job Object addon; no process was started');
    }
    try {
      const {createWindowsJobProcessSpawnerFromAddonPath} = await import('./windows-job-process.js');
      selectedSpawner = await createWindowsJobProcessSpawnerFromAddonPath({maxStdoutBytes, maxStderrBytes, startTimeoutMs}, windowsJobAddonPath);
    } catch {
      throw processError('acp_process_containment_unavailable', 'Windows ACP native Job Object addon is unavailable or incompatible; no process was started');
    }
  } else {
    selectedSpawner = spawnProcess ?? spawn;
  }
  let child;
  try {
    child = selectedSpawner(command, args, {
      cwd, env: {...env}, shell: false, windowsHide: true, detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe']
    });
  } catch (error) {
    throw processError('acp_process_spawn_failed', `ACP process could not start: ${error.message}`);
  }
  if (!child?.once || !child.stdin || !child.stdout || !child.stderr) {
    try { child?.kill?.(); } catch {}
    throw processError('acp_process_spawn_failed', 'ACP process did not provide piped stdio');
  }

  let startupTimer;
  try {
    await new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(startupTimer);
        child.removeListener('spawn', onSpawn);
        child.removeListener('error', onError);
      };
      const onSpawn = () => { cleanup(); resolve(); };
      const onError = error => { cleanup(); reject(processError('acp_process_spawn_failed', `ACP process could not start: ${error.message}`)); };
      startupTimer = setTimeout(() => {
        cleanup();
        reject(processError('acp_process_start_timeout', 'ACP process did not start before its deadline'));
      }, startTimeoutMs);
      child.once('spawn', onSpawn);
      child.once('error', onError);
      if (child.pid) onSpawn();
    });
  } catch (error) {
    // Keep the failed spawn from producing an unhandled ChildProcess error after
    // the startup promise has detached its temporary listener.
    child.on('error', () => {});
    let nativeClosePromise;
    if (typeof child.cancelStartupAndWait === 'function') {
      nativeClosePromise = once(child, 'close').catch(() => {});
      try {
        const cleanup = await child.cancelStartupAndWait(closeTimeoutMs);
        if (cleanup?.confirmed !== true || cleanup.activeProcesses !== 0) {
          throw processError('acp_process_cleanup_unconfirmed', 'ACP startup failed and Windows Job Object cleanup was not confirmed');
        }
      } catch {
        throw processError('acp_process_cleanup_unconfirmed', 'ACP startup failed and Windows Job Object cleanup could not be confirmed');
      }
    } else if (child.pid) {
      try { await terminateAcpChild(child, terminateTree, closeTimeoutMs); } catch {}
    } else {
      child.once('spawn', () => { void terminateAcpChild(child, terminateTree, closeTimeoutMs).catch(() => {}); });
    }
    let closeTimer;
    await Promise.race([
      nativeClosePromise ?? once(child, 'close').catch(() => {}),
      new Promise(resolve => { closeTimer = setTimeout(resolve, Math.min(closeTimeoutMs, 1000)); })
    ]).finally(() => clearTimeout(closeTimer));
    throw error;
  }

  return new AcpProcessAgent({child, terminateTree, closeTimeoutMs, maxStdoutBytes, maxStderrBytes, peerOptions, clientInfo, readTextFile});
}

class AcpProcessAgent {
  #child;
  #terminateTree;
  #closeTimeoutMs;
  #maxStdoutBytes;
  #maxStderrBytes;
  #peer;
  #closePromise;
  #terminationPromise;
  #closed;
  #outputError;
  #stats = {stdoutBytes: 0, stderrBytes: 0, stderrTruncated: false, exitCode: null, signal: null};

  constructor({child, terminateTree, closeTimeoutMs, maxStdoutBytes, maxStderrBytes, peerOptions, clientInfo, readTextFile}) {
    this.#child = child;
    this.#terminateTree = terminateTree;
    this.#closeTimeoutMs = closeTimeoutMs;
    this.#maxStdoutBytes = maxStdoutBytes;
    this.#maxStderrBytes = maxStderrBytes;
    this.#closed = new Promise(resolve => child.once('close', (exitCode, signal) => {
      this.#stats.exitCode = exitCode;
      this.#stats.signal = signal;
      this.#peer?.close(processError('acp_process_exited', 'ACP process exited'));
      void this.session?.close().catch(() => {});
      resolve({...this.#stats});
    }));
    child.on('error', error => {
      if (error?.code === 'windows_job_process_output_limit') {
        this.#outputError = processError('acp_process_output_limit', 'ACP process output exceeded its byte limit');
        this.#peer?.close(this.#outputError);
        void this.#requestTreeTermination().catch(() => {});
        return;
      }
      this.#peer?.close(error);
    });
    child.stdout.on('data', chunk => {
      this.#stats.stdoutBytes += Buffer.byteLength(chunk);
      if (!this.#outputError && this.#stats.stdoutBytes > this.#maxStdoutBytes) {
        this.#failOutput('ACP stdout exceeded its byte limit');
      }
    });
    child.stderr.on('data', chunk => {
      this.#stats.stderrBytes += Buffer.byteLength(chunk);
      if (this.#stats.stderrBytes > this.#maxStderrBytes) {
        this.#stats.stderrTruncated = true;
        if (!this.#outputError) this.#failOutput('ACP stderr exceeded its byte limit');
      }
    });
    this.#peer = new AcpJsonlPeer({...peerOptions, readable: child.stdout, writable: child.stdin});
    this.session = new AcpSession({peer: this.#peer, readTextFile});
    if (clientInfo) this.clientInfo = structuredClone(clientInfo);
  }

  get stats() { return {...this.#stats}; }
  get state() { return this.session.state; }
  get exited() { return this.#child.exitCode !== null || this.#child.signalCode !== null; }

  initialize(options = {}) { return this.session.initialize({...options, ...(this.clientInfo ? {clientInfo: this.clientInfo} : {})}); }
  newSession(options) { return this.session.newSession(options); }
  prompt(text, options) { return this.session.prompt(text, options); }

  async close() {
    if (this.#closePromise) return this.#closePromise;
    this.#closePromise = (async () => {
      // Give an active prompt a short window to receive session/cancel and
      // report its final state before terminating the process tree.
      let sessionClose;
      let sessionCloseError;
      try { sessionClose = await this.session.close(); }
      catch (error) {
        sessionCloseError = error;
        sessionClose = error.closeResult ?? {cancelConfirmed: false};
      }
      const killed = await this.#requestTreeTermination();
      if (!killed) throw processError('acp_process_tree_kill_unconfirmed', 'ACP process tree termination could not be confirmed');
      let timer;
      const result = await Promise.race([
        this.#closed,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(processError('acp_process_close_timeout', 'ACP process did not close before its deadline')), this.#closeTimeoutMs);
        })
      ]).finally(() => clearTimeout(timer));
      if (this.#outputError) throw this.#outputError;
      if (sessionCloseError) throw sessionCloseError;
      return {...result, sessionCancellationConfirmed: sessionClose.cancelConfirmed,
        processTreeTerminationConfirmed: true};
    })();
    return this.#closePromise;
  }

  #failOutput(message) {
    this.#outputError = processError('acp_process_output_limit', message);
    this.#peer?.close(this.#outputError);
    void this.#requestTreeTermination().catch(() => {});
  }

  #requestTreeTermination() {
    if (!this.#terminationPromise) {
      this.#terminationPromise = Promise.resolve().then(async () => {
        return terminateAcpChild(this.#child, this.#terminateTree, this.#closeTimeoutMs, {allowExitedRoot: true});
      });
    }
    return this.#terminationPromise;
  }
}
