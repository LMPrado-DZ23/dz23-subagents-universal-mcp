import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {StringDecoder} from 'node:string_decoder';
import {ToolError} from './errors.js';
import {killProcessTree} from './process-tree.js';
import {maskSecrets} from './privacy.js';
import {nativeEntries, nativeWorkspaceEnabled, openNativeWorkspace, resolveNativeWorkspace} from './native-workspace.js';

// Names that usually hold credentials or private keys. Checked on every path segment.
const PROTECTED = new RegExp([
  String.raw`\.env(?:\..*)?`, String.raw`.*\.env`, String.raw`\.(?:npmrc|yarnrc(?:\.yml)?|pypirc|netrc|git-credentials|htpasswd|pgpass|claude\.json)`, '_netrc',
  String.raw`\.(?:git|ssh|gnupg|aws|azure|kube|docker)`, String.raw`id_(?:rsa|dsa|ecdsa|ed25519)(?:\..*)?`,
  String.raw`.*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|tfstate|ppk)`,
  // Credential-like names without an extension or with a data/config extension (source files such as
  // secretStore.js stay readable).
  String.raw`[^.]*(?:secret|passw(?:or)?d|credential|private[_-]?key|api[_-]?key|access[_-]?token|auth[_-]?token|service[_-]?account|keyfile)[^.]*(?:\.(?:json|ya?ml|txt|toml|ini|conf|cfg|env|properties|xml|csv))?`
].map(p => `(?:${p})`).join('|').replace(/^/, '^(?:').concat(')$'), 'i');
const UNC = /^(?:\\\\|\/\/)/;
const SKIP_DIRS = new Set(['node_modules']);
const RISKY_GIT_CONFIG = /^(?:filter\..+\.(?:clean|smudge|process)|diff\..+\.(?:textconv|command)|diff\.external|merge\..+\.driver|core\.(?:fsmonitor|pager|sshcommand|hookspath|askpass|editor|gitproxy)|gpg\..*program|credential\..*helper|pager\..+|sequence\.editor|include\.path|includeif\..+)$/i;
const REGEX_FILE_TIMEOUT_MS = 1000;
const gitOutputLimit = cfg => Number.isSafeInteger(cfg?.workspaceMaxOutputChars) && cfg.workspaceMaxOutputChars > 0 ? cfg.workspaceMaxOutputChars : 256 * 1024;
function boundedTextSlice(text, max) {
  let end = Math.min(text.length, max);
  if (end > 0 && end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]) && /[\uDC00-\uDFFF]/.test(text[end])) end--;
  return text.slice(0, end);
}

const fold = value => (process.platform === 'win32' ? value.toLowerCase() : value);
const within = (file, root) => fold(file) === fold(root) || fold(file).startsWith(`${fold(root)}${path.sep}`);
export const isProtectedName = name => PROTECTED.test(name);
const isProtectedPath = relative => relative.split(/[\\/]/).some(part => part && PROTECTED.test(part));

async function resolveWindowsGitExecutable(env) {
  const pathValue = env.PATH ?? env.Path ?? '';
  for (const directory of pathValue.split(path.delimiter).filter(Boolean)) {
    const candidate = path.resolve(directory, 'git.exe');
    try { await fs.access(candidate); return candidate; } catch {}
  }
  throw new ToolError('git_containment_unavailable', 'git.exe could not be resolved from the configured PATH');
}

async function realRoots(cfg) {
  const roots = [];
  for (const root of cfg.workspaceRoots || []) {
    const real = await fs.realpath(path.resolve(root)).catch(() => null);
    if (real) roots.push(real);
  }
  return roots;
}

export async function resolveWorkspace(cfg, requested) {
  if (!requested || typeof requested !== 'string' || UNC.test(requested) || requested.includes('\0')) throw new ToolError('workspace_denied', 'workspace path is not allowed');
  if (!(cfg.workspaceRoots || []).length) throw new ToolError('workspace_denied', 'DZ23_WORKSPACE_ROOTS is not configured');
  const real = await fs.realpath(path.resolve(requested)).catch(() => { throw new ToolError('workspace_not_found', 'workspace path was not found'); });
  const root = (await realRoots(cfg)).find(candidate => within(real, candidate));
  if (!root || isProtectedPath(path.relative(root, real))) throw new ToolError('workspace_denied', 'path is outside the configured workspace roots or protected');
  return {root, real};
}

async function resolveChild(cfg, workspace, relative) {
  if (typeof relative !== 'string' || relative.includes('\0') || UNC.test(relative) || path.isAbsolute(relative)) throw new ToolError('workspace_denied', 'relative workspace path required');
  const base = await resolveWorkspace(cfg, workspace);
  if (isProtectedPath(relative)) throw new ToolError('workspace_denied', 'path is outside the workspace or protected');
  const real = await fs.realpath(path.resolve(base.real, relative)).catch(() => { throw new ToolError('workspace_not_found', 'workspace path was not found'); });
  if (!within(real, base.real) || isProtectedPath(path.relative(base.root, real))) throw new ToolError('workspace_denied', 'path is outside the workspace or protected');
  return {...base, workspaceReal: base.real, real};
}

async function directoryEntries(dir, allowedRoot) {
  const before = await fs.realpath(dir);
  if (!within(before, allowedRoot)) throw new ToolError('workspace_denied', 'path is outside the workspace');
  const beforeStat = await fs.stat(before);
  if (!beforeStat.isDirectory()) throw new ToolError('workspace_denied', 'only regular files and directories can be read');
  const entries = await fs.readdir(dir, {withFileTypes: true});
  const current = await fs.realpath(dir);
  if (!within(current, allowedRoot)) throw new ToolError('workspace_denied', 'path is outside the workspace');
  const currentStat = await fs.stat(current);
  if (beforeStat.dev !== currentStat.dev || beforeStat.ino !== currentStat.ino) throw new ToolError('workspace_denied', 'workspace directory changed during authorization');
  return entries;
}

async function readAuthorizedFile(file, allowedRoot, maxBytes) {
  const handle = await fs.open(file, 'r');
  try {
    const opened = await handle.stat();
    if (!opened.isFile()) throw new ToolError('workspace_denied', 'only regular files and directories can be read');
    if (opened.nlink !== 1) throw new ToolError('workspace_denied', 'hard-linked workspace files are not permitted');
    const current = await fs.realpath(file);
    if (!within(current, allowedRoot)) throw new ToolError('workspace_denied', 'path is outside the workspace');
    const currentStat = await fs.stat(current);
    if (opened.dev !== currentStat.dev || opened.ino !== currentStat.ino) throw new ToolError('workspace_denied', 'workspace file changed during authorization');
    if (opened.size > maxBytes) throw new ToolError('workspace_limit', 'file size limit exceeded', {max_bytes: maxBytes});
    return {stat: opened, text: await handle.readFile('utf8')};
  } finally {
    await handle.close();
  }
}

export async function readWorkspace(cfg, {workspace, path: relative = '.'} = {}) {
  if (nativeWorkspaceEnabled()) {
    const target = await resolveNativeWorkspace(cfg, workspace, relative);
    if (isProtectedPath(target.nativePath)) throw new ToolError('workspace_denied', 'path is protected');
    const handle = openNativeWorkspace(target.root, target.rootIdentity);
    try {
      const entries = nativeEntries(handle, target.nativePath, 100_000, name => PROTECTED.test(name));
      const limited = entries.slice(0, cfg.workspaceMaxEntries).map(({name, type}) => ({name, type}));
      return {workspace: target.root, path: target.shown, entries: limited,
        ...(entries.length > limited.length ? {truncated: true, total_entries: entries.length} : {})};
    } catch {
      try {
        const bytes = handle.read(target.nativePath, cfg.workspaceMaxFileBytes);
        return {workspace: target.root, path: target.shown, content: maskSecrets(bytes.toString('utf8'))};
      } catch (error) {
        if (/size limit/i.test(error.message)) throw new ToolError('workspace_limit', 'file size limit exceeded', {max_bytes: cfg.workspaceMaxFileBytes});
        throw new ToolError('workspace_denied', 'workspace path could not be securely read');
      }
    }
  }
  const target = await resolveChild(cfg, workspace, relative);
  const stat = await fs.stat(target.real);
  const shown = path.relative(target.root, target.real) || '.';
  if (stat.isDirectory()) {
    const entries = (await directoryEntries(target.real, target.workspaceReal)).filter(e => !PROTECTED.test(e.name));
    const limited = entries.slice(0, cfg.workspaceMaxEntries);
    return {workspace: target.root, path: shown, entries: limited.map(e => ({name: e.name, type: e.isDirectory() ? 'directory' : 'file'})),
      ...(entries.length > limited.length ? {truncated: true, total_entries: entries.length} : {})};
  }
  if (!stat.isFile()) throw new ToolError('workspace_denied', 'only regular files and directories can be read');
  const {text} = await readAuthorizedFile(target.real, target.workspaceReal, cfg.workspaceMaxFileBytes);
  return {workspace: target.root, path: shown, content: maskSecrets(text)};
}

/** Yields regular files below dir without following links or entering protected or dependency folders. */
async function* files(dir, budget, allowedRoot) {
  const entries = await directoryEntries(dir, allowedRoot).catch(error => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [];
    throw error;
  });
  for (const entry of entries) {
    if (budget.remaining <= 0) return;
    if (PROTECTED.test(entry.name) || entry.isSymbolicLink()) continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) yield* files(file, budget, allowedRoot); continue; }
    if (!entry.isFile()) continue;
    budget.remaining--;
    yield file;
  }
}

const WORKER_SOURCE = `
const {parentPort, workerData} = require('node:worker_threads');
const matcher = new RegExp(workerData.pattern, 'i');
parentPort.on('message', ({id, text, limit}) => {
  const hits = [];
  const lines = text.split(/\\r?\\n/);
  for (let i = 0; i < lines.length && hits.length < limit; i++) if (matcher.test(lines[i])) hits.push(i);
  parentPort.postMessage({id, hits});
});`;

/** A user regular expression runs in a worker that is terminated when one file takes too long. */
function regexMatcher(pattern) {
  try { new RegExp(pattern, 'i'); } catch { throw new ToolError('invalid_request', 'query is not a valid regular expression'); }
  const worker = new Worker(WORKER_SOURCE, {eval: true, workerData: {pattern}});
  worker.unref();
  let next = 0;
  return {
    match(text, limit) {
      return new Promise((resolve, reject) => {
        const id = ++next;
        const timer = setTimeout(() => { worker.terminate(); reject(new ToolError('regex_timeout', 'regular expression took too long; simplify the pattern', {timeout_ms: REGEX_FILE_TIMEOUT_MS})); }, REGEX_FILE_TIMEOUT_MS);
        const onMessage = message => { if (message.id !== id) return; clearTimeout(timer); worker.off('message', onMessage); resolve(message.hits); };
        worker.on('message', onMessage);
        worker.postMessage({id, text, limit});
      });
    },
    close: () => worker.terminate()
  };
}

export async function searchWorkspace(cfg, {workspace, query, regex = false, max_results = 50} = {}) {
  if (typeof query !== 'string' || !query.trim()) throw new ToolError('invalid_request', 'query is required');
  const nativeMode = nativeWorkspaceEnabled();
  const target = nativeMode ? await resolveNativeWorkspace(cfg, workspace) : await resolveWorkspace(cfg, workspace);
  if (nativeMode && isProtectedPath(target.nativePath)) throw new ToolError('workspace_denied', 'path is protected');
  const matcher = regex ? regexMatcher(query) : null;
  const needle = query.toLowerCase();
  const results = [];
  const budget = {remaining: cfg.workspaceMaxFiles};
  let scanned = 0;
  try {
    const iterator = nativeMode
      ? nativeFiles(target, budget, 100_000)
      : files(target.real, budget, target.real);
    for await (const file of iterator) {
      if (results.length >= max_results) break;
      let text;
      try {
        if (nativeMode) {
          const handle = openNativeWorkspace(target.root, target.rootIdentity);
          text = handle.read(file, cfg.workspaceMaxFileBytes).toString('utf8');
        } else ({text} = await readAuthorizedFile(file, target.real, cfg.workspaceMaxFileBytes));
      }
      catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
        if (nativeMode && /size limit/i.test(error.message)) {
          throw new ToolError('workspace_limit', 'file size limit exceeded', {max_bytes: cfg.workspaceMaxFileBytes});
        }
        if (nativeMode) throw new ToolError('workspace_denied', 'workspace file could not be securely read');
        throw error;
      }
      scanned++;
      const lines = text.split(/\r?\n/);
      const limit = max_results - results.length;
      const hits = matcher ? await matcher.match(text, limit) : lines.flatMap((line, i) => (line.toLowerCase().includes(needle) ? [i] : [])).slice(0, limit);
      for (const i of hits) results.push({path: nativeMode ? file : path.relative(target.root, file), line: i + 1, text: maskSecrets(lines[i].slice(0, cfg.workspaceMaxLineChars))});
    }
  } finally {
    await matcher?.close();
  }
  return {workspace: target.root, query, results, files_scanned: scanned, ...(budget.remaining <= 0 ? {file_limit_reached: true} : {})};
}

async function* nativeFiles(target, budget, maxEntries) {
  const handle = openNativeWorkspace(target.root, target.rootIdentity);
  const pending = [target.nativePath];
  while (pending.length && budget.remaining > 0) {
    const relative = pending.pop();
    const entries = nativeEntries(handle, relative, maxEntries, name => PROTECTED.test(name));
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.type === 'directory') {
        if (!SKIP_DIRS.has(entry.name)) pending.push(path.join(relative, entry.name));
      } else if (entry.nativeKind === 'file') {
        budget.remaining--;
        yield path.join(relative, entry.name);
        if (budget.remaining <= 0) return;
      }
    }
  }
}

export function runGit(cfg, cwd, args) {
  // Only what git needs to run; provider keys and tokens in this process never reach the child.
  const env = {GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_NOSYSTEM: '1', LC_ALL: 'C'};
  for (const name of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'TEMP', 'TMP']) if (process.env[name]) env[name] = process.env[name];
  if (cfg.gitConfigGlobalPath) env.GIT_CONFIG_GLOBAL = cfg.gitConfigGlobalPath;
  const hardened = ['-c', 'core.fsmonitor=false', '-c', 'core.pager=cat', '-c', 'core.hooksPath=', '-c', 'diff.external=', '-c', 'log.showSignature=false', '--no-pager'];
  return (async () => {
    let child;
    if (process.platform === 'win32' && process.env.DZ23_WINDOWS_JOB_ADDON_PATH) {
      try {
        const {createWindowsJobProcessSpawnerFromAddonPath} = await import('./windows-job-process.js');
        const maxBytes = Math.min(256 * 1024 * 1024, Math.max(1, gitOutputLimit(cfg) * 4));
        const spawnJobProcess = await createWindowsJobProcessSpawnerFromAddonPath({
          maxStdoutBytes: maxBytes, maxStderrBytes: maxBytes, startTimeoutMs: 5_000
        }, process.env.DZ23_WINDOWS_JOB_ADDON_PATH);
        child = spawnJobProcess(await resolveWindowsGitExecutable(env), [...hardened, ...args], {
          cwd, env, shell: false, windowsHide: true, detached: false, stdio: ['pipe', 'pipe', 'pipe']
        });
        child.once('spawn', () => child.stdin?.end());
      } catch {
        throw new ToolError('git_containment_unavailable', 'Git could not start with the configured Windows Job Object addon');
      }
    } else {
      child = spawn('git', [...hardened, ...args], {cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32'});
    }
    return new Promise((resolve, reject) => {
    child.once('exit', () => { child.__dz23ExitAtMs ||= Date.now(); });
    const max = gitOutputLimit(cfg);
    const timeoutMs = Number.isSafeInteger(cfg?.workspaceCommandTimeoutMs) && cfg.workspaceCommandTimeoutMs > 0 ? cfg.workspaceCommandTimeoutMs : 10_000;
    const stdoutDecoder = new StringDecoder('utf8');
    const stderrDecoder = new StringDecoder('utf8');
    let stdout = '';
    let stderr = '';
    let totalChars = 0;
    let timedOut = false;
    let outputLimitExceeded = false;
    let terminationPromise = null;
    let terminationFailed = false;
    let settled = false;
    const finish = code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const appendTail = (current, tailText) => {
        const remaining = max - totalChars;
        if (tailText.length > remaining) outputLimitExceeded = true;
        const appended = boundedTextSlice(tailText, Math.max(0, remaining));
        totalChars += appended.length;
        return current + appended;
      };
      stdout = appendTail(stdout, stdoutDecoder.end());
      stderr = appendTail(stderr, stderrDecoder.end());
      resolve({code, stdout, stderr, timed_out: timedOut,
        output_limit_exceeded: outputLimitExceeded, termination_failed: terminationFailed});
    };
    const stop = () => {
      if (!terminationPromise) {
        terminationPromise = Promise.resolve().then(() => killProcessTree(child)).then(success => {
          terminationFailed = !success;
          if (timedOut || outputLimitExceeded) finish(child.exitCode ?? null);
        }, () => {
          terminationFailed = true;
          if (timedOut || outputLimitExceeded) finish(child.exitCode ?? null);
        });
      }
      return terminationPromise;
    };
    const collect = (current, decoder, chunk) => {
      const text = decoder.write(chunk);
      const remaining = max - totalChars;
      if (text.length > remaining) {
        outputLimitExceeded = true;
        stop();
        totalChars = max;
        return current + boundedTextSlice(text, Math.max(0, remaining));
      }
      totalChars += text.length;
      return current + text;
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    child.stdout.on('data', d => { stdout = collect(stdout, stdoutDecoder, d); });
    child.stderr.on('data', d => { stderr = collect(stderr, stderrDecoder, d); });
    child.on('error', error => {
      if (settled) return;
      if (error?.code === 'windows_job_process_output_limit') {
        outputLimitExceeded = true;
        stop();
        return;
      }
      if (child.pid) {
        terminationFailed = true;
        stop();
        return;
      }
      settled = true;
      clearTimeout(timer);
      reject(new ToolError('git_unavailable', 'git is not installed or not on PATH'));
    });
    child.on('close', code => {
      Promise.resolve(terminationPromise).then(() => finish(code));
    });
    });
  })();
}

export function gitCommandComplete(result) {
  return result?.code === 0 && !result.timed_out && !result.output_limit_exceeded && !result.termination_failed;
}

/** Resolves a workspace inside the allowed roots whose repository starts inside the root and cannot run programs. */
export async function safeRepository(cfg, workspace) {
  if (nativeWorkspaceEnabled()) throw new ToolError('workspace_backend_unsupported', 'git and patch operations are unavailable with the native workspace backend');
  const target = await resolveWorkspace(cfg, workspace);
  const top = await runGit(cfg, target.real, ['rev-parse', '--show-toplevel']);
  if (!gitCommandComplete(top)) throw new ToolError('git_not_repository', 'workspace is not inside a Git repository or its metadata could not be read completely');
  const toplevel = await fs.realpath(path.resolve(top.stdout.trim())).catch(() => '');
  if (!toplevel || !within(toplevel, target.root)) throw new ToolError('git_repository_outside_root', 'the git repository starts outside the configured workspace root');
  // Repository-local configuration is untrusted: refuse settings that make git run programs.
  const local = await runGit(cfg, target.real, ['config', '--local', '--includes', '--name-only', '--list']);
  if (!gitCommandComplete(local)) {
    throw new ToolError('git_config_inspection_failed', 'could not safely inspect repository Git configuration');
  }
  const risky = local.stdout.split(/\r?\n/).filter(name => RISKY_GIT_CONFIG.test(name.trim()));
  if (risky.length) throw new ToolError('git_config_unsafe', 'repository configuration can execute programs; refusing to run git', {keys: [...new Set(risky)].slice(0, 20)});
  return {...target, toplevel};
}

export async function gitReadonly(cfg, {workspace, operation = 'status'} = {}) {
  if (!['status', 'diff', 'log', 'show'].includes(operation)) throw new ToolError('invalid_request', 'unsupported git readonly operation');
  const target = await safeRepository(cfg, workspace);
  const args = {status: ['status', '--short'], diff: ['diff', '--no-ext-diff', '--no-textconv', '--'], log: ['log', '-n', '20', '--oneline'],
    show: ['show', '--stat', '--oneline', '--no-ext-diff', '--no-textconv', 'HEAD']}[operation];
  const out = await runGit(cfg, target.real, args);
  if (!gitCommandComplete(out)) throw new ToolError('git_readonly_failed', 'Git read-only command failed or returned incomplete output', {
    operation, exit_code: out.code, timed_out: out.timed_out, output_limit_exceeded: out.output_limit_exceeded,
    termination_failed: out.termination_failed});
  const output = maskSecrets(out.stdout);
  return {operation, output: boundedTextSlice(output, gitOutputLimit(cfg)), ...(output.length > gitOutputLimit(cfg) ? {truncated: true} : {})};
}
