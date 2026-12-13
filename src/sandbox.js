import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {StringDecoder} from 'node:string_decoder';
import {ToolError} from './errors.js';
import {createCleanupQueue, removeDockerContainer, runDockerCleanupControl} from './cleanup-queue.js';
import {killProcessTree as killTree} from './process-tree.js';
import {safeRepository, runGit, gitCommandComplete, isProtectedName} from './workspace.js';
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
const tail = (text, max) => maskSecrets(text.length > max ? `…${text.slice(-max)}` : text);
const MAX_PENDING_DIRECTORY_PATH_BYTES = 8 * 1024 * 1024;
const MAX_PENDING_DIRECTORY_COUNT = 4096;
export async function directoryBytes(root, limit, blockBytes, openDirectory = fs.opendir, readFileStat = fs.lstat) {
  let total = 0;
  let entriesSeen = 0;
  const pendingPathLimit = Math.min(MAX_PENDING_DIRECTORY_PATH_BYTES, Math.floor(limit / 16));
  let pendingPathBytes = Buffer.byteLength(root);
  if (pendingPathBytes > pendingPathLimit) throw new ToolError('sandbox_limit', 'Git object store exceeds the staging scan queue budget');
  const pending = [root];
  while (pending.length) {
    const current = pending.pop();
    pendingPathBytes -= Buffer.byteLength(current);
    const directory = await openDirectory(current);
    for await (const entry of directory) {
      if (++entriesSeen > 200_000) throw new ToolError('sandbox_limit', 'Git object store exceeds the staging scan entry limit');
      const file = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw new ToolError('sandbox_setup_failed', 'Git object store contains a symbolic link');
      if (entry.isDirectory()) {
        total += blockBytes;
        if (total > limit) return total;
        const pendingPathSize = Buffer.byteLength(file);
        if (pending.length >= MAX_PENDING_DIRECTORY_COUNT || pendingPathBytes + pendingPathSize > pendingPathLimit) {
          throw new ToolError('sandbox_limit', 'Git object store exceeds the staging scan queue budget');
        }
        pendingPathBytes += pendingPathSize;
        pending.push(file);
      }
      else if (entry.isFile()) {
        const size = (await readFileStat(file)).size;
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
  if (unsupportedAttributes.timed_out || unsupportedAttributes.output_limit_exceeded || unsupportedAttributes.termination_failed) {
    throw new ToolError('sandbox_setup_failed', 'could not completely inspect Git checkout attributes');
  }
  if (unsupportedAttributes.code === 0) throw new ToolError('sandbox_setup_failed', 'Git checkout attributes with unbounded size conversion are not supported');
  if (unsupportedAttributes.code !== 1) throw new ToolError('sandbox_setup_failed', 'could not inspect Git checkout attributes');
  const objectsPath = await runGit(cfg, repo, ['rev-parse', '--git-path', 'objects']);
  if (!gitCommandComplete(objectsPath)) throw new ToolError('sandbox_setup_failed', 'could not locate Git object store');
  const unresolvedObjects = path.resolve(repo, objectsPath.stdout.trim());
  if ((await fs.lstat(unresolvedObjects)).isSymbolicLink()) throw new ToolError('sandbox_setup_failed', 'Git object store must not be a symbolic link');
  const objects = await fs.realpath(unresolvedObjects);
  const alternates = await fs.readFile(path.join(objects, 'info', 'alternates'), 'utf8').catch(error => error.code === 'ENOENT' ? '' : Promise.reject(error));
  if (alternates.trim()) throw new ToolError('sandbox_setup_failed', 'Git object alternates are not supported by bounded staging');
  const gitDirPath = await runGit(cfg, repo, ['rev-parse', '--absolute-git-dir']);
  const commonDirPath = await runGit(cfg, repo, ['rev-parse', '--git-common-dir']);
  if (!gitCommandComplete(gitDirPath) || !gitCommandComplete(commonDirPath)) throw new ToolError('sandbox_setup_failed', 'could not locate Git metadata for staging estimate');
  const unresolvedGitDir = path.resolve(repo, gitDirPath.stdout.trim());
  const unresolvedCommonDir = path.resolve(repo, commonDirPath.stdout.trim());
  for (const candidate of new Set([unresolvedGitDir, unresolvedCommonDir])) {
    if ((await fs.lstat(candidate)).isSymbolicLink()) throw new ToolError('sandbox_setup_failed', 'Git metadata directory must not be a symbolic link');
  }
  const gitDir = await fs.realpath(unresolvedGitDir);
  const commonDir = await fs.realpath(unresolvedCommonDir);
  const metadata = [...new Set([unresolvedGitDir, unresolvedCommonDir])];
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
  return {estimated, gitDir, commonDir};
}
export function dockerProducerArgs({name, image, commonDir, gitDir, head}) {
  const unsafeMountPath = value => typeof value !== 'string' || value.includes(',') || /[\r\n\0]/.test(value);
  if (unsafeMountPath(commonDir) || unsafeMountPath(gitDir)) {
    throw new ToolError('sandbox_setup_failed', 'Git metadata path cannot be mounted safely into the Docker producer');
  }
  const relative = path.relative(commonDir, gitDir);
  const gitDirWithinCommon = relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  const gitDirInContainer = gitDirWithinCommon
    ? (relative ? `/source/${relative.split(path.sep).join('/')}` : '/source')
    : '/source-git';
  const marker = 'DZ23_PRODUCER:';
  const script = [
    'set -eu',
    'if ! command -v git >/dev/null 2>&1; then printf "%s%s\\n" "$3" git >&2; exit 251; fi',
    ': > /tmp/dz23-gitconfig',
    'mkfifo /tmp/dz23-revs',
    'git --git-dir="$1" rev-list "$2" > /tmp/dz23-revs 2>/dev/null & rev_pid=$!',
    'if git --git-dir="$1" -c core.fsmonitor=false -c core.pager=cat -c core.hooksPath= -c diff.external= pack-objects --stdout --revs --window=0 --threads=1 < /tmp/dz23-revs; then pack_status=0; else pack_status=$?; fi',
    'if wait "$rev_pid"; then rev_status=0; else rev_status=$?; fi',
    'if [ "$rev_status" -ne 0 ] || [ "$pack_status" -ne 0 ]; then printf "%s%s\\n" "$3" git >&2; exit 252; fi',
  ].join('; ');
  return ['run', '-i', '--rm', '--name', name, '--network', 'none', '--cap-drop=ALL', '--security-opt=no-new-privileges:true',
    '--read-only', '--tmpfs', '/tmp:rw,nosuid,nodev,size=64m', '--cpus', '2', '--memory', '2g', '--pids-limit', '512',
    '-e', 'HOME=/tmp', '-e', 'TMPDIR=/tmp', '-e', 'GIT_CONFIG_NOSYSTEM=1', '-e', 'GIT_CONFIG_GLOBAL=/tmp/dz23-gitconfig',
    '-e', 'GIT_TERMINAL_PROMPT=0', '-e', 'GIT_OPTIONAL_LOCKS=0',
    ...(gitDirWithinCommon ? ['--mount', `type=bind,source=${commonDir},target=/source,readonly`]
      : ['-e', 'GIT_COMMON_DIR=/source-common', '--mount', `type=bind,source=${gitDir},target=/source-git,readonly`,
        '--mount', `type=bind,source=${commonDir},target=/source-common,readonly`]),
    image, 'sh', '-c', script, 'dz23-producer', gitDirInContainer, head, marker];
}
export function classifyDockerProducerExit(code, {timedOut = false, terminationRequested = false} = {}) {
  if (code === 0 || code === null || timedOut || terminationRequested) return null;
  // 137 is SIGKILL-style termination, not proof that a Docker resource limit caused it.
  return code === 137 ? 'terminated' : 'setup';
}
export function dockerSandboxArgs({name, patchFile, image, command, objectFormat = 'sha1', head,
  stagingLimitBytes = 768 * 1024 * 1024, setupMarker, readyMarker}) {
  const stageScript = [
    'set -eu',
    'if ! command -v git >/dev/null 2>&1; then printf "%s%s\\n" "$4" git >&2; exit 251; fi',
    ': > /tmp/dz23-gitconfig',
    'if ! output=$(git init -q --object-format="$1" /work/repo 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi',
    'if ! output=$(git -C /work/repo index-pack --stdin 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi',
    'if ! output=$(git -C /work/repo update-ref refs/heads/dz23 "$2" 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi',
    'if ! output=$(git -C /work/repo checkout --quiet --detach "$2" 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi',
    'if ! output=$(git -C /work/repo apply --check --whitespace=nowarn /patch/change.diff 2>&1); then printf "%s\\n" "$output" >&2; printf "%s%s\\n" "$4" patch >&2; exit 251; fi',
    'if ! output=$(git -C /work/repo apply --whitespace=nowarn /patch/change.diff 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=patch;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi',
    'printf "%s\\n" "$5" >&2',
    'cd /work/repo',
    'exec sh -c "$3"',
  ].join('; ');
  return ['run', '-i', '--rm', '--name', name, '--network', 'none', '--cap-drop=ALL', '--security-opt=no-new-privileges:true',
    '--read-only', '--tmpfs', '/tmp:rw,nosuid,nodev,size=256m', '--tmpfs', `/work:rw,nosuid,nodev,size=${stagingLimitBytes}`,
    '--cpus', '2', '--memory', '2g', '--pids-limit', '512', '-e', 'HOME=/tmp', '-e', 'TMPDIR=/tmp',
    '-e', 'GIT_CONFIG_NOSYSTEM=1', '-e', 'GIT_CONFIG_GLOBAL=/tmp/dz23-gitconfig',
    '-v', `${patchFile}:/patch/change.diff:ro`, '-w', '/work', image, 'sh', '-c', stageScript,
    'dz23-sandbox', objectFormat, head, command, setupMarker, readyMarker];
}
export function dockerEndpointIsLocal(endpoint) {
  if (typeof endpoint !== 'string') return false;
  const value = endpoint.trim();
  if (/^npipe:\/\/\/\/\.\/pipe\//i.test(value)) return true;
  if (/^unix:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      return parsed.hostname === '' && parsed.pathname.startsWith('/') && !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
    } catch { return false; }
  }
  if (!/^tcp:\/\//i.test(value)) return false;
  try {
    const parsed = new URL(value.replace(/^tcp:/i, 'http:'));
    if (parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '')) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === '::1') return true;
    const octets = host.split('.').map(Number);
    return octets.length === 4 && octets.every(part => Number.isInteger(part) && part >= 0 && part <= 255) && octets[0] === 127;
  } catch { return false; }
}
async function requireLocalDockerEndpoint(env, timeoutMs) {
  const child = spawn('docker', ['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}'],
    {env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true});
  await new Promise((resolve, reject) => {
    let output = '';
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve();
    };
    const timer = setTimeout(() => {
      killTree(child);
      finish(new ToolError('sandbox_setup_failed', 'could not verify that the Docker engine is local'));
    }, Math.min(timeoutMs, 10_000));
    child.stdout.on('data', chunk => {
      output += chunk.toString('utf8');
      if (output.length > 4096) {
        killTree(child);
        finish(new ToolError('sandbox_setup_failed', 'could not verify that the Docker engine is local'));
      }
    });
    child.on('error', () => finish(new ToolError('sandbox_setup_failed', 'could not verify that the Docker engine is local')));
    child.on('close', code => {
      if (settled) return;
      let endpoint;
      try { endpoint = JSON.parse(output.trim()); } catch { endpoint = null; }
      if (code !== 0 || !dockerEndpointIsLocal(endpoint)) {
        finish(new ToolError('sandbox_setup_failed', 'patch validation requires a Docker endpoint classified as local'));
      } else finish();
    });
  });
}
function runProcess(cfg, {command, work, home, timeoutMs}) {
  const child = spawn(command, {cwd: work, shell: true, env: minimalEnv(home), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32'});
  const max = cfg.sandboxMaxOutputChars || 65_536;
  let stdout = '';
  let stderr = '';
  let timedOut = false;
  const keep = (buffer, chunk) => { const next = buffer + chunk; return next.length > max * 2 ? next.slice(-max) : next; };
  return new Promise(resolve => {
    const started = Date.now();
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    child.stdout.on('data', d => { stdout = keep(stdout, d); });
    child.stderr.on('data', d => { stderr = keep(stderr, d); });
    child.on('error', error => { clearTimeout(timer); resolve({exit_code: null, timed_out: false, spawn_error: error.code || 'spawn_failed', duration_ms: Date.now() - started, stdout: '', stderr: ''}); });
    child.on('close', code => { clearTimeout(timer); resolve({exit_code: code, timed_out: timedOut, duration_ms: Date.now() - started, stdout: tail(stdout, max), stderr: tail(stderr, max)}); });
  });
}
async function runDocker(cfg, {commonDir, gitDir, head, objectFormat, patchFile, command, home, timeoutMs}) {
  const dockerEnv = dockerCliEnv(home);
  await requireLocalDockerEndpoint(dockerEnv, timeoutMs);
  const name = `dz23-sandbox-${crypto.randomUUID()}`;
  const producerName = `${name}-producer`;
  const setupMarker = `DZ23_SANDBOX_SETUP_${crypto.randomUUID()}:`;
  const readyMarker = `DZ23_SANDBOX_READY_${crypto.randomUUID()}`;
  const args = dockerSandboxArgs({name, patchFile, image: cfg.sandboxImage, command, objectFormat, head,
    stagingLimitBytes: cfg.sandboxMaxStagingBytes || 768 * 1024 * 1024, setupMarker, readyMarker});
  const producerArgs = dockerProducerArgs({name: producerName, image: cfg.sandboxImage, commonDir, gitDir, head});
  const docker = spawn('docker', args, {env: dockerEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
  const producer = spawn('docker', producerArgs, {env: dockerEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
  producer.stdout.pipe(docker.stdin);
  const producerProcessClosed = new Promise(resolve => producer.once('close', resolve));
  const consumerProcessClosed = new Promise(resolve => docker.once('close', resolve));
  let dockerCode = null;
  let producerCode = null;
  let cleanupFailure = false;
  let cleanupFailureReason = null;
  let dockerSpawnError = null;
  let producerSpawnError = null;
  let producerFailure = null;
  let producerMarker = '';
  let stdout = '';
  let stderr = '';
  let markerBuffer = '';
  let stageFailure = null;
  let stageReady = false;
  let timedOut = false;
  let settled = false;
  let dockerClosed = false;
  let producerClosed = false;
  let producerTerminationRequested = false;
  let cleanupPromise = null;
  let cleanupDone = false;
  const max = cfg.sandboxMaxOutputChars || 65_536;
  const keep = (buffer, chunk) => { const next = buffer + chunk; return next.length > max * 2 ? next.slice(-max) : next; };
  return new Promise(resolve => {
    const started = Date.now();
    const timer = setTimeout(() => {
      timedOut = true;
      void terminate([producerName, name]);
    }, timeoutMs);
    const killContainer = containerName => runDockerCleanupControl(['kill', containerName], {env: dockerEnv, spawnProcess: spawn,
      killProcessTree: killTree, allowMissing: /no such container|not running/i});
    const removeContainer = containerName => removeDockerContainer(containerName, {env: dockerEnv, spawnProcess: spawn, killProcessTree: killTree});
    const cleanupContainers = createCleanupQueue(async pending => {
      await Promise.allSettled(pending.map(killContainer));
      if (pending.includes(producerName) && !producerClosed) await killTree(producer);
      if (pending.includes(name) && !dockerClosed) await killTree(docker);
      const processesClosed = await Promise.race([Promise.all([producerProcessClosed, consumerProcessClosed]).then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 5000))]);
      const removeResults = await Promise.allSettled(pending.map(removeContainer));
      const reasons = removeResults.filter(result => result.status === 'rejected')
        .map(result => result.reason?.cleanupFailureKind || 'docker_cleanup_remove_failed');
      if (!processesClosed) reasons.push('docker_child_process_close_timeout');
      if (reasons.length) throw new Error(reasons.join(','));
    }, error => {
      cleanupFailure ||= Boolean(error);
      cleanupFailureReason = error?.message?.slice(0, 300) || null;
      cleanupDone = true;
      cleanupPromise = null;
      finish();
    });
    const terminate = names => {
      if (names.includes(producerName)) producerTerminationRequested = true;
      if (!cleanupPromise) cleanupDone = false;
      cleanupPromise = cleanupContainers(names);
      return cleanupPromise;
    };
    const finish = () => {
      if (settled || ((!dockerClosed || !producerClosed) && !(cleanupDone && cleanupFailure)) || (cleanupPromise && !cleanupDone)) return;
      settled = true;
      clearTimeout(timer);
      if (!producerFailure) producerFailure = classifyDockerProducerExit(producerCode, {timedOut, terminationRequested: producerTerminationRequested});
      resolve({exit_code: dockerCode, timed_out: timedOut, spawn_error: dockerSpawnError || producerSpawnError, duration_ms: Date.now() - started,
        stdout: tail(stdout, max), stderr: tail(stderr, max), stage_failure: stageFailure, stage_ready: stageReady,
        producer_failure: producerFailure, cleanup_failed: cleanupFailure, cleanup_error: cleanupFailureReason});
    };
    producer.stderr.on('data', chunk => {
      producerMarker = (producerMarker + chunk.toString('utf8')).slice(-1024);
      if (producerMarker.split(/\r?\n/).includes('DZ23_PRODUCER:git')) producerFailure = 'git';
    });
    producer.on('error', error => { producerSpawnError = error.code || 'spawn_failed'; });
    producer.on('close', code => {
      producerCode = code;
      producerClosed = true;
      finish();
    });
    docker.stdout.on('data', chunk => { stdout = keep(stdout, chunk.toString('utf8')); });
    docker.stderr.on('data', chunk => {
      const text = chunk.toString('utf8');
      stderr = keep(stderr, text);
      markerBuffer = (markerBuffer + text).slice(-4096);
      for (const line of markerBuffer.split(/\r?\n/)) {
        if (line.startsWith(setupMarker)) stageFailure = line.slice(setupMarker.length);
        if (line === readyMarker) stageReady = true;
      }
    });
    docker.stdin.on('error', error => { if (error.code === 'EPIPE' && !producerClosed) void terminate([producerName]); });
    docker.on('error', error => { dockerSpawnError = error.code || 'spawn_failed'; });
    docker.on('close', code => {
      dockerCode = code;
      dockerClosed = true;
      if (!producerClosed && !cleanupPromise) void terminate([producerName]);
      finish();
    });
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
    if (!gitCommandComplete(head)) throw new ToolError('git_no_commits', 'the repository has no readable commit to validate against');
    const long = GIT_LONG(sandboxCfg);
    const staging = await enforceStagingLimit(long, toplevel, patchBytes);
    const stagingEstimateBytes = staging.estimated;
    const patchFile = path.join(tmp, 'change.diff');
    await fs.writeFile(patchFile, patch.endsWith('\n') ? patch : `${patch}\n`);
    const timeoutMs = Math.min(timeout_ms || cfg.sandboxTimeoutMs || 300_000, cfg.sandboxTimeoutMs || 300_000);
    let result;
    if (cfg.sandboxMode === 'process') {
      const work = path.join(tmp, 'work');
      if (!gitCommandComplete(await runGit(long, tmp, ['clone', '--no-hardlinks', '--no-checkout', '--quiet', toplevel, work]))) throw new ToolError('sandbox_setup_failed', 'could not copy the repository');
      if (!gitCommandComplete(await runGit(long, work, ['checkout', '--quiet', '--detach', head.stdout.trim()]))) throw new ToolError('sandbox_setup_failed', 'could not check out HEAD');
      const check = await runGit(long, work, ['apply', '--check', '--whitespace=nowarn', patchFile]);
      if (!gitCommandComplete(check)) throw new ToolError('patch_rejected', 'the patch does not apply to HEAD', {detail: tail(check.stderr || check.stdout, 2000)});
      if (!gitCommandComplete(await runGit(long, work, ['apply', '--whitespace=nowarn', patchFile]))) throw new ToolError('patch_rejected', 'the patch could not be applied');
      result = await runProcess(cfg, {command, work, home, timeoutMs});
    } else {
      const objectFormat = await runGit(sandboxCfg, toplevel, ['rev-parse', '--show-object-format']);
      if (!gitCommandComplete(objectFormat) || !['sha1', 'sha256'].includes(objectFormat.stdout.trim())) {
        throw new ToolError('sandbox_setup_failed', 'unsupported Git object format for Docker staging');
      }
      result = await runDocker(long, {commonDir: staging.commonDir, gitDir: staging.gitDir, head: head.stdout.trim(), objectFormat: objectFormat.stdout.trim(), patchFile,
        command, home, timeoutMs});
      if (result.cleanup_failed) throw new ToolError('sandbox_setup_failed', 'Docker sandbox container cleanup did not complete reliably', {
        cleanup_error: result.cleanup_error || 'docker_cleanup_unclassified', timed_out: result.timed_out});
      if (result.timed_out && !result.stage_ready) throw new ToolError('sandbox_setup_failed', 'Docker repository staging timed out');
      if (result.producer_failure === 'terminated') throw new ToolError('sandbox_setup_failed', 'Docker Git producer was terminated; the cause is not confirmed as a resource limit');
      if (result.producer_failure === 'git') throw new ToolError('sandbox_setup_failed', 'Docker producer could not read the repository Git objects');
      if (result.producer_failure) throw new ToolError('sandbox_setup_failed', 'Docker producer could not prepare the repository pack');
      if (result.spawn_error) throw new ToolError('sandbox_setup_failed', 'Docker could not start patch validation', {detail: result.spawn_error});
      if (result.stage_failure === 'limit') throw new ToolError('sandbox_limit', 'repository staging exceeded the Docker tmpfs limit', {detail: tail(result.stderr, 1000)});
      if (result.stage_failure === 'patch') throw new ToolError('patch_rejected', 'the patch does not apply to HEAD', {detail: tail(result.stderr, 2000)});
      if (result.stage_failure === 'git') throw new ToolError('sandbox_setup_failed', 'Docker sandbox image must include Git', {detail: 'Build the default image with npm run sandbox:build-image or choose an image with Git.'});
      if (result.stage_failure) throw new ToolError('sandbox_setup_failed', 'Docker could not prepare the bounded repository staging', {detail: tail(result.stderr, 1000)});
    }
    const {stage_failure: _stageFailure, stage_ready: _stageReady, producer_error: _producerError, ...runResult} = result;
    return {mode: cfg.sandboxMode === 'process' ? 'process' : 'docker', network: cfg.sandboxMode === 'process' ? 'not_isolated' : 'none',
      head: head.stdout.trim().slice(0, 40), files_changed: files, applied: true, command, passed: result.exit_code === 0 && !result.timed_out, ...runResult,
      staging_estimate_bytes: stagingEstimateBytes, staging_limit_bytes: cfg.sandboxMaxStagingBytes || 768 * 1024 * 1024,
      staging_enforcement: cfg.sandboxMode === 'process' ? 'preflight_estimate_only' : 'docker_work_tmpfs', original_workspace_modified: false};
  } finally {
    if (tmp) await fs.rm(tmp, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}).catch(() => undefined);
    busy = false;
  }
}
