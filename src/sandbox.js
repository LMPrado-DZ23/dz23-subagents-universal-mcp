import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {StringDecoder} from 'node:string_decoder';
import {ToolError} from './errors.js';
import {safeRepository, runGit, isProtectedName} from './workspace.js';
import {maskSecrets} from './privacy.js';

// Patch validation in a throwaway copy. The original working tree is never written: the repository is
// cloned into a temporary folder, the diff is applied there and one command from the operator's allowlist
// runs in a bounded Docker tmpfs with a minimal environment and timeout. Off unless DZ23_SANDBOX_ENABLED.
let busy = false;
const GIT_LONG = cfg => ({...cfg, workspaceCommandTimeoutMs: Math.max(cfg.workspaceCommandTimeoutMs || 10_000, 120_000), workspaceMaxOutputChars: 1024 * 1024});

/** Paths a unified diff touches; refuses absolute paths, parent segments, .git and protected names. */
export function patchedFiles(patch) {
  const files = new Set();
  for (const line of String(patch).split(/\r?\n/)) {
    // Symlinks and submodules could point the copy at files outside it.
    if (/^(?:new file|deleted file|old|new) mode (?:120000|160000)\b|^index [0-9a-f]+\.\.[0-9a-f]+ (?:120000|160000)\b/.test(line)) {
      throw new ToolError('patch_denied', 'the patch creates or changes a symbolic link or submodule');
    }
    let match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    const paths = match ? [match[1], match[2]] : [];
    match = /^(?:\+\+\+|---) (?:[ab]\/)?(.+?)(?:\t.*)?$/.exec(line);
    if (match && match[1] !== '/dev/null') paths.push(match[1]);
    match = /^(?:rename|copy) (?:from|to) (.+)$/.exec(line);
    if (match) paths.push(match[1]);
    for (const file of paths) {
      const parts = file.split(/[\\/]/);
      if (path.isAbsolute(file) || /^[A-Za-z]:/.test(file) || parts.includes('..') || parts.some(part => part === '.git' || isProtectedName(part))) {
        throw new ToolError('patch_denied', 'the patch touches a protected or out-of-tree path', {path: file.slice(0, 200)});
      }
      files.add(parts.join('/'));
    }
  }
  if (!files.size) throw new ToolError('invalid_request', 'patch must be a unified diff');
  return [...files];
}

function minimalEnv(home) {
  const env = {CI: '1', HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, TEMP: home, TMP: home, TMPDIR: home};
  for (const name of ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'COMSPEC', 'LANG']) if (process.env[name]) env[name] = process.env[name];
  return env;
}

/** Environment of the docker CLI on the host: its own configuration, never the server's provider keys (not forwarded into the container). */
function dockerCliEnv(home) {
  const env = minimalEnv(home);
  for (const name of ['HOME', 'USERPROFILE', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG', 'DOCKER_CERT_PATH', 'DOCKER_TLS_VERIFY']) if (process.env[name]) env[name] = process.env[name];
  return env;
}

function killTree(child) {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {windowsHide: true, stdio: 'ignore'});
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

const tail = (text, max) => maskSecrets(text.length > max ? `…${text.slice(-max)}` : text);

async function directoryBytes(root, limit, blockBytes) {
  let total = 0;
  let entriesSeen = 0;
  const pending = [root];
  while (pending.length) {
    const current = pending.pop();
    for (const entry of await fs.readdir(current, {withFileTypes: true})) {
      if (++entriesSeen > 200_000) throw new ToolError('sandbox_limit', 'Git object store exceeds the staging scan entry limit');
      const file = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw new ToolError('sandbox_setup_failed', 'Git object store contains a symbolic link');
      if (entry.isDirectory()) {
        total += blockBytes;
        if (total > limit) return total;
        pending.push(file);
      }
      else if (entry.isFile()) {
        const size = (await fs.lstat(file)).size;
        total += Math.max(blockBytes, Math.ceil(size / blockBytes) * blockBytes);
        if (total > limit) return total;
      } else throw new ToolError('sandbox_setup_failed', 'Git object store contains an unsupported filesystem entry');
    }
  }
  return total;
}

function gitEnvironment(cfg) {
  const env = {GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_NOSYSTEM: '1', LC_ALL: 'C'};
  for (const name of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'TEMP', 'TMP']) if (process.env[name]) env[name] = process.env[name];
  if (cfg.gitConfigGlobalPath) env.GIT_CONFIG_GLOBAL = cfg.gitConfigGlobalPath;
  return env;
}

async function checkoutBytes(cfg, cwd, limit, blockBytes) {
  const args = ['-c', 'core.fsmonitor=false', '-c', 'core.pager=cat', '-c', 'core.hooksPath=', '-c', 'diff.external=', '--no-pager', 'ls-tree', '-r', '-l', '-z', 'HEAD'];
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, {cwd, env: gitEnvironment(cfg), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
    const decoder = new StringDecoder('utf8');
    let carry = '';
    let total = 0;
    let count = 0;
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => child.kill('SIGKILL'), cfg.workspaceCommandTimeoutMs || 10_000);
    const fail = error => { if (settled) return; settled = true; clearTimeout(timer); child.kill('SIGKILL'); reject(error); };
    const consume = record => {
      if (!record) return;
      const tab = record.indexOf('\t');
      const fields = (tab < 0 ? record : record.slice(0, tab)).trim().split(/\s+/);
      if (fields.length !== 4 || (fields[3] !== '-' && !/^\d+$/.test(fields[3]))) throw new ToolError('sandbox_setup_failed', 'could not measure Git checkout size');
      if (fields[1] !== 'commit' && fields[3] === '-') throw new ToolError('sandbox_setup_failed', 'could not measure Git checkout size');
      const size = fields[3] === '-' ? 0 : Number(fields[3]);
      if (size > Number.MAX_SAFE_INTEGER / 2) throw new ToolError('sandbox_limit', 'repository checkout size cannot be represented safely');
      const filename = tab < 0 ? '' : record.slice(tab + 1);
      const directories = filename ? filename.split('/').length - 1 : 0;
      // A CRLF checkout can add at most one byte per input byte; reserve 2x per tracked blob.
      total += directories * blockBytes + Math.max(blockBytes, Math.ceil((size * 2) / blockBytes) * blockBytes);
      if (++count > 200_000 || total > limit) throw new ToolError('sandbox_limit', 'repository checkout exceeds the staging size limit');
    };
    child.stdout.on('data', chunk => {
      try {
        carry += decoder.write(chunk);
        let end;
        while ((end = carry.indexOf('\0')) !== -1) { consume(carry.slice(0, end)); carry = carry.slice(end + 1); }
        if (carry.length > 8192) throw new ToolError('sandbox_setup_failed', 'malformed Git tree response');
      } catch (error) { fail(error); }
    });
    child.stderr.on('data', chunk => { if (stderr.length < 4096) stderr += chunk.toString('utf8').slice(0, 4096 - stderr.length); });
    child.on('error', () => fail(new ToolError('git_unavailable', 'git is not installed or not on PATH')));
    child.on('close', code => {
      if (settled) return;
      clearTimeout(timer);
      try {
        carry += decoder.end();
        if (carry) consume(carry);
      } catch (error) { settled = true; reject(error); return; }
      settled = true;
      if (code !== 0) reject(new ToolError('sandbox_setup_failed', 'could not inspect repository checkout', {detail: tail(stderr, 1000)}));
      else resolve(total);
    });
  });
}

async function enforceStagingLimit(cfg, repo, patchBytes) {
  const max = cfg.sandboxMaxStagingBytes || 768 * 1024 * 1024;
  const unsupportedAttributes = await runGit(cfg, repo, ['grep', '-I', '-q', '-E', '-e', '(^|[[:space:]])[-!]?(working-tree-encoding|ident)(=|[[:space:]]|$)',
    'HEAD', '--', ':(glob)**/.gitattributes']);
  if (unsupportedAttributes.code === 0) throw new ToolError('sandbox_setup_failed', 'Git checkout attributes with unbounded size conversion are not supported');
  if (unsupportedAttributes.code !== 1) throw new ToolError('sandbox_setup_failed', 'could not inspect Git checkout attributes');
  const objectsPath = await runGit(cfg, repo, ['rev-parse', '--git-path', 'objects']);
  if (objectsPath.code !== 0) throw new ToolError('sandbox_setup_failed', 'could not locate Git object store');
  const unresolvedObjects = path.resolve(repo, objectsPath.stdout.trim());
  if ((await fs.lstat(unresolvedObjects)).isSymbolicLink()) throw new ToolError('sandbox_setup_failed', 'Git object store must not be a symbolic link');
  const objects = await fs.realpath(unresolvedObjects);
  const alternates = await fs.readFile(path.join(objects, 'info', 'alternates'), 'utf8').catch(error => error.code === 'ENOENT' ? '' : Promise.reject(error));
  if (alternates.trim()) throw new ToolError('sandbox_setup_failed', 'Git object alternates are not supported by bounded staging');
  const gitDirPath = await runGit(cfg, repo, ['rev-parse', '--absolute-git-dir']);
  const commonDirPath = await runGit(cfg, repo, ['rev-parse', '--git-common-dir']);
  if (gitDirPath.code !== 0 || commonDirPath.code !== 0) throw new ToolError('sandbox_setup_failed', 'could not locate Git metadata for staging estimate');
  const metadata = [...new Set([gitDirPath.stdout.trim(), commonDirPath.stdout.trim()].map(value => path.resolve(repo, value)))];
  const canonical = [];
  for (const candidate of metadata) {
    const real = await fs.realpath(candidate);
    if ((await fs.lstat(candidate)).isSymbolicLink()) throw new ToolError('sandbox_setup_failed', 'Git metadata directory must not be a symbolic link');
    if (!canonical.some(parent => { const relative = path.relative(parent, real); return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)); })) canonical.push(real);
  }
  if (!canonical.some(parent => { const relative = path.relative(parent, objects); return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)); })) canonical.push(objects);
  const stats = await fs.statfs(os.tmpdir()).catch(() => null);
  if (!Number.isSafeInteger(stats?.bsize) || stats.bsize <= 0) {
    throw new ToolError('sandbox_setup_failed', 'could not determine temp filesystem block size for bounded staging');
  }
  // Docker's /work tmpfs is Linux 4 KiB; use the larger host temp block size for both stages.
  const blockBytes = Math.max(stats.bsize, 4096);
  let metadataBytes = 0;
  for (const directory of canonical) {
    metadataBytes += await directoryBytes(directory, max - metadataBytes, blockBytes);
    if (metadataBytes > max) break;
  }
  const checkout = await checkoutBytes(cfg, repo, max, blockBytes);
  // Reserve 25% headroom for Git metadata/indexes, filesystem block rounding and the patch file.
  const estimated = Math.ceil((metadataBytes + checkout + patchBytes) * 1.25) + 16 * 1024 * 1024;
  if (estimated > max) throw new ToolError('sandbox_limit', 'repository staging estimate exceeds DZ23_SANDBOX_MAX_STAGING_BYTES',
    {estimated_bytes: estimated, max_bytes: max});
  return estimated;
}

export function dockerSandboxArgs({name, work, image, command}) {
  return ['run', '--rm', '--name', name, '--network', 'none', '--cap-drop=ALL', '--security-opt=no-new-privileges:true',
    '--read-only', '--tmpfs', '/tmp:rw,nosuid,nodev,size=256m', '--tmpfs', '/work:rw,nosuid,nodev,size=1g',
    '--cpus', '2', '--memory', '2g', '--pids-limit', '512', '-e', 'HOME=/tmp', '-e', 'TMPDIR=/tmp',
    '-v', `${work}:/source:ro`, '-w', '/work', image, 'sh', '-c', 'cp -R /source/. /work/ && exec sh -c "$1"',
    'dz23-sandbox', command];
}

function run(cfg, {command, work, home, timeoutMs}) {
  const docker = cfg.sandboxMode !== 'process';
  const name = `dz23-sandbox-${crypto.randomUUID()}`;
  const child = docker
    ? spawn('docker', dockerSandboxArgs({name, work, image: cfg.sandboxImage, command}),
      {env: dockerCliEnv(home), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true})
    : spawn(command, {cwd: work, shell: true, env: minimalEnv(home), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32'});
  const max = cfg.sandboxMaxOutputChars || 65_536;
  let stdout = '';
  let stderr = '';
  let timedOut = false;
  const keep = (buffer, chunk) => { const next = buffer + chunk; return next.length > max * 2 ? next.slice(-max) : next; };
  return new Promise(resolve => {
    const started = Date.now();
    const timer = setTimeout(() => {
      timedOut = true;
      if (docker) spawn('docker', ['kill', name], {stdio: 'ignore', windowsHide: true});
      killTree(child);
    }, timeoutMs);
    child.stdout.on('data', d => { stdout = keep(stdout, d); });
    child.stderr.on('data', d => { stderr = keep(stderr, d); });
    child.on('error', error => { clearTimeout(timer); resolve({exit_code: null, timed_out: false, spawn_error: error.code || 'spawn_failed', duration_ms: Date.now() - started, stdout: '', stderr: ''}); });
    child.on('close', code => { clearTimeout(timer); resolve({exit_code: code, timed_out: timedOut, duration_ms: Date.now() - started, stdout: tail(stdout, max), stderr: tail(stderr, max)}); });
  });
}

export async function patchValidate(cfg, {workspace, patch, command, timeout_ms} = {}) {
  if (!cfg.sandboxEnabled) throw new ToolError('sandbox_disabled', 'patch validation is disabled; set DZ23_SANDBOX_ENABLED=true and DZ23_SANDBOX_COMMANDS');
  if (!(cfg.sandboxCommands || []).includes(command)) throw new ToolError('command_not_allowed', 'command must match one entry of DZ23_SANDBOX_COMMANDS exactly', {allowed: cfg.sandboxCommands || []});
  const files = patchedFiles(patch);
  const patchBytes = Buffer.byteLength(patch, 'utf8');
  if (busy) throw new ToolError('sandbox_busy', 'another patch validation is running');
  busy = true;
  let tmp;
  try {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-sandbox-'));
    const home = path.join(tmp, 'home');
    await fs.mkdir(home);
    const gitConfigGlobalPath = path.join(home, 'gitconfig');
    await fs.writeFile(gitConfigGlobalPath, '');
    const sandboxCfg = {...cfg, gitConfigGlobalPath};
    const {toplevel} = await safeRepository(sandboxCfg, workspace);
    const head = await runGit(sandboxCfg, toplevel, ['rev-parse', 'HEAD']);
    if (head.code !== 0) throw new ToolError('git_no_commits', 'the repository has no commit to validate against');
    const long = GIT_LONG(sandboxCfg);
    const stagingEstimateBytes = await enforceStagingLimit(long, toplevel, patchBytes);
    const work = path.join(tmp, 'work');
    if ((await runGit(long, tmp, ['clone', '--no-hardlinks', '--no-checkout', '--quiet', toplevel, work])).code !== 0) throw new ToolError('sandbox_setup_failed', 'could not copy the repository');
    if ((await runGit(long, work, ['checkout', '--quiet', '--detach', head.stdout.trim()])).code !== 0) throw new ToolError('sandbox_setup_failed', 'could not check out HEAD');
    const patchFile = path.join(tmp, 'change.diff');
    await fs.writeFile(patchFile, patch.endsWith('\n') ? patch : `${patch}\n`);
    const check = await runGit(long, work, ['apply', '--check', '--whitespace=nowarn', patchFile]);
    if (check.code !== 0) throw new ToolError('patch_rejected', 'the patch does not apply to HEAD', {detail: tail(check.stderr || check.stdout, 2000)});
    if ((await runGit(long, work, ['apply', '--whitespace=nowarn', patchFile])).code !== 0) throw new ToolError('patch_rejected', 'the patch could not be applied');
    const timeoutMs = Math.min(timeout_ms || cfg.sandboxTimeoutMs || 300_000, cfg.sandboxTimeoutMs || 300_000);
    const result = await run(cfg, {command, work, home, timeoutMs});
    return {mode: cfg.sandboxMode === 'process' ? 'process' : 'docker', network: cfg.sandboxMode === 'process' ? 'not_isolated' : 'none',
      head: head.stdout.trim().slice(0, 40), files_changed: files, applied: true, command, passed: result.exit_code === 0 && !result.timed_out, ...result,
      staging_estimate_bytes: stagingEstimateBytes, original_workspace_modified: false};
  } finally {
    if (tmp) await fs.rm(tmp, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}).catch(() => undefined);
    busy = false;
  }
}
