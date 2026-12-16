import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {stack} from './helpers-410.js';
import {startDashboard} from '../src/dashboard.js';
import {createCleanupQueue, removeDockerContainer, runDockerCleanupControl} from '../src/cleanup-queue.js';
import {killProcessTree} from '../src/process-tree.js';
import {classifyDockerProducerExit, directoryBytes, dockerEndpointIsLocal, dockerProducerArgs, dockerSandboxArgs, patchedFiles} from '../src/sandbox.js';

test('Git metadata size scan streams directory entries and stops at the global cap', async () => {
  let yielded = 0;
  const openExactlyAtLimit = async () => ({
    async *[Symbol.asyncIterator]() {
      while (yielded < 200_000) {
        yielded++;
        yield {name: 'file', isSymbolicLink: () => false, isDirectory: () => false, isFile: () => true};
      }
    },
  });
  assert.equal(await directoryBytes('git-objects', Number.MAX_SAFE_INTEGER, 1, openExactlyAtLimit, async () => ({size: 0})), 200_000,
    'scanner accepts exactly the configured entry count');
  yielded = 0;
  const openDirectory = async () => ({
    async *[Symbol.asyncIterator]() {
      while (true) {
        yielded++;
        yield {name: 'file', isSymbolicLink: () => false, isDirectory: () => false, isFile: () => true};
      }
    },
  });
  await assert.rejects(directoryBytes('git-objects', Number.MAX_SAFE_INTEGER, 1, openDirectory, async () => ({size: 0})), error =>
    error.code === 'sandbox_limit' && error.message.includes('entry limit'));
  assert.equal(yielded, 200_001, 'scanner stops immediately when the entry cap is exceeded');
});

test('Git metadata size scan bounds queued directory path memory', async () => {
  let yielded = 0;
  const exactOpenDirectory = async current => ({
    async *[Symbol.asyncIterator]() {
      if (current === 'x') {
        for (let i = 0; i < 1024; i++) {
          yield {name: 'dd', isSymbolicLink: () => false, isDirectory: () => true, isFile: () => false};
        }
      }
    },
  });
  assert.equal(await directoryBytes('x', 64 * 1024, 1, exactOpenDirectory), 1024,
    'scanner accepts exactly the 4096-byte path budget');
  const openDirectory = async () => ({
    async *[Symbol.asyncIterator]() {
      while (true) {
        yielded++;
        yield {name: 'd'.repeat(240), isSymbolicLink: () => false, isDirectory: () => true, isFile: () => false};
      }
    },
  });
  await assert.rejects(directoryBytes('x', 64 * 1024, 1, openDirectory), error =>
    error.code === 'sandbox_limit' && error.message.includes('queue budget'));
  assert.ok(yielded < 100, 'scanner refuses before retaining an unbounded breadth of paths');
});

test('Git metadata size scan bounds the number of queued directories', async () => {
  let yielded = 0;
  const exactOpenDirectory = async current => ({
    async *[Symbol.asyncIterator]() {
      if (current === 'x') {
        for (let i = 0; i < 4096; i++) {
          yield {name: 'a', isSymbolicLink: () => false, isDirectory: () => true, isFile: () => false};
        }
      }
    },
  });
  assert.equal(await directoryBytes('x', 64 * 1024 * 1024, 1, exactOpenDirectory), 4096,
    'scanner accepts exactly the pending-directory count cap');
  const openDirectory = async () => ({
    async *[Symbol.asyncIterator]() {
      while (true) {
        yielded++;
        yield {name: 'a', isSymbolicLink: () => false, isDirectory: () => true, isFile: () => false};
      }
    },
  });
  await assert.rejects(directoryBytes('x', 64 * 1024 * 1024, 1, openDirectory), error =>
    error.code === 'sandbox_limit' && error.message.includes('queue budget'));
  assert.equal(yielded, 4097, 'scanner enforces the independent pending-directory count cap');
});

const hasGit = spawnSync('git', ['--version']).status === 0;
const hasDockerCli = spawnSync('docker', ['--version'], {timeout: 5000}).status === 0;
const hasDocker = spawnSync('docker', ['info'], {timeout: 15000}).status === 0;
const nativeWindowsRuntimeUnavailable = process.platform === 'win32' && !process.env.DZ23_WINDOWS_JOB_ADDON_PATH;
if (nativeWindowsRuntimeUnavailable && process.env.GITHUB_ACTIONS === 'true') {
  throw new Error('Windows sandbox integration tests require DZ23_WINDOWS_JOB_ADDON_PATH in CI');
}
const sandboxApprover = {authenticated: true, identity: 'token:sandbox-test-approver', scopes: new Set(['sandbox:approve'])};
const sandboxExecutor = {authenticated: true, identity: 'token:sandbox-test-executor', scopes: new Set(['sandbox:execute'])};

async function approvedPatchValidate(s, args) {
  const request = {...args, timeout_ms: args.timeout_ms ?? 120_000};
  const issued = await s.tool('patch_validate_approve', {...request, executor_identity: sandboxExecutor.identity}, sandboxApprover);
  if (issued.error || issued.rpcError) return issued;
  return s.tool('patch_validate', {...request, approval_token: issued.approval_token}, sandboxExecutor);
}

test('Docker cleanup queue retains consumer added after producer EPIPE cleanup began', async () => {
  const batches = [];
  let releaseFirst;
  let startedFirst;
  const firstStarted = new Promise(resolve => { startedFirst = resolve; });
  const release = new Promise(resolve => { releaseFirst = resolve; });
  const cleanup = createCleanupQueue(async names => {
    batches.push(names);
    if (batches.length === 1) { startedFirst(); await release; }
  }, () => {});
  const epipeCleanup = cleanup(['producer']);
  await firstStarted;
  const timeoutCleanup = cleanup(['producer', 'consumer']);
  releaseFirst();
  await Promise.all([epipeCleanup, timeoutCleanup]);
  assert.deepEqual(batches, [['producer'], ['consumer']]);
});

test('Docker cleanup queue reports failure after attempting later container cleanup', async () => {
  const attempted = [];
  let failureReported;
  const cleanup = createCleanupQueue(async names => {
    attempted.push(...names);
    if (names.includes('producer')) throw new Error('simulated process-tree failure');
  }, error => { failureReported = error; });
  const result = await cleanup(['producer', 'consumer']);
  assert.ok(result instanceof Error);
  assert.equal(failureReported, result);
  assert.deepEqual(attempted, ['producer', 'consumer']);
});

test('Docker cleanup control rejects failed CLI commands but accepts an already removed container', async () => {
  const childWithResult = (code, stderrText) => {
    const child = new EventEmitter();
    child.stderr = new EventEmitter();
    process.nextTick(() => { child.stderr.emit('data', Buffer.from(stderrText)); child.emit('close', code); });
    return child;
  };
  await assert.rejects(runDockerCleanupControl(['rm', '-f', 'box'], {env: {}, spawnProcess: () => childWithResult(1, 'daemon unavailable'),
    killProcessTree: () => {}, allowMissing: /no such container/i}), error => error.message.includes('exited with code 1') &&
      error.cleanupFailureKind === 'docker_cleanup_rm_exit_nonzero' && error.cleanupOperation === 'rm');
  await assert.rejects(runDockerCleanupControl(['rm', '-f', 'box'], {env: {}, spawnProcess: () => childWithResult(1, 'removal of container is already in progress'),
    killProcessTree: () => {}, allowMissing: /no such container/i}), error => error.cleanupFailureKind === 'docker_container_removal_in_progress');
  await runDockerCleanupControl(['rm', '-f', 'box'], {env: {}, spawnProcess: () => childWithResult(1, 'No such container: box'),
    killProcessTree: () => {}, allowMissing: /no such container/i});
  await assert.rejects(runDockerCleanupControl(['rm', '-f', 'box'], {env: {}, spawnProcess: () => { throw new Error('spawn failed'); },
    killProcessTree: () => {}, allowMissing: /no such container/i}), error => error.message === 'spawn failed' &&
      error.cleanupFailureKind === 'docker_cleanup_spawn_failed' && error.cleanupOperation === 'rm');
});

test('Docker cleanup waits for an automatic container removal already in progress', async () => {
  const calls = [];
  let inspections = 0;
  const childWithResult = (code, stderrText = '', stdoutText = '') => {
    const child = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdout = new EventEmitter();
    process.nextTick(() => {
      if (stdoutText) child.stdout.emit('data', Buffer.from(stdoutText));
      if (stderrText) child.stderr.emit('data', Buffer.from(stderrText));
      child.emit('close', code);
    });
    return child;
  };
  await removeDockerContainer('box', {env: {}, pollMs: 1, spawnProcess: (_exe, args) => {
    calls.push(args);
    if (args[0] === 'rm') return childWithResult(1, 'removal of container is already in progress');
    inspections++;
    if (inspections === 1) return childWithResult(0, '', 'box is still visible');
    return childWithResult(1, 'Error: No such object: box');
  }, killProcessTree: () => {}});
  assert.deepEqual(calls.map(args => args[0]), ['rm', 'inspect', 'inspect']);

  await assert.rejects(removeDockerContainer('box', {env: {}, timeoutMs: 25, pollMs: 2, spawnProcess: (_exe, args) => {
    if (args[0] === 'rm') return childWithResult(1, 'removal of container is already in progress');
    return childWithResult(0);
  }, killProcessTree: () => {}}), error => error.cleanupFailureKind === 'docker_container_removal_wait_timeout');
});

test('Windows process-tree cleanup requires Job Object confirmation for descendant success', async () => {
  const makeTarget = (pid, overrides = {}) => {
    const target = new EventEmitter();
    Object.assign(target, {pid, exitCode: null, signalCode: null, killed: false,
      kill() { this.killed = true; process.nextTick(() => { this.exitCode = 1; this.__dz23ExitAtMs = Date.now(); this.emit('exit', 1, null); }); return true; },
      ...overrides});
    return target;
  };
  const target = makeTarget(42);
  assert.equal(await killProcessTree(target, {platform: 'win32'}), false,
    'root termination without a Job Object cannot prove descendant cleanup');
  assert.equal(target.killed, true);
  const exitedRoot = {pid: 44, exitCode: 0, signalCode: null, __dz23ExitAtMs: Date.now()};
  assert.equal(await killProcessTree(exitedRoot, {platform: 'win32'}), false,
    'an exited root cannot prove that descendants are absent');
  let jobTerminationCalls = 0;
  const jobChild = makeTarget(45, {terminateJobAndWait: async () => {
    jobTerminationCalls++;
    return {confirmed: true, activeProcesses: 0};
  }});
  assert.equal(await killProcessTree(jobChild, {platform: 'win32'}), true);
  assert.equal(jobTerminationCalls, 1, 'native Job Object termination is the Windows confirmation source');
  const unconfirmedJob = makeTarget(46, {terminateJobAndWait: async () => ({confirmed: false, activeProcesses: 1})});
  assert.equal(await killProcessTree(unconfirmedJob, {platform: 'win32'}), false);
  let startupCancellationTimeout;
  const startingJobChild = makeTarget(undefined, {cancelStartupAndWait: async timeoutMs => {
    startupCancellationTimeout = timeoutMs;
    return {confirmed: true, activeProcesses: 0};
  }});
  assert.equal(await killProcessTree(startingJobChild, {platform: 'win32', timeoutMs: 321}), true);
  assert.equal(startupCancellationTimeout, 321, 'a timeout during native startup must cancel and reconcile startup');
  const unknownStartup = makeTarget(undefined);
  assert.equal(await killProcessTree(unknownStartup, {platform: 'win32'}), false,
    'a process without a PID or startup reconciliation API cannot be declared absent');
  assert.equal(await killProcessTree(makeTarget(undefined), {platform: 'linux'}), false,
    'a process without a PID cannot be declared absent on POSIX either');
  const unresponsiveJob = makeTarget(47, {terminateJobAndWait: () => new Promise(() => {})});
  const cleanupStarted = Date.now();
  assert.equal(await killProcessTree(unresponsiveJob, {platform: 'win32', timeoutMs: 20}), false,
    'a native cleanup promise that ignores its timeout remains unconfirmed');
  assert.ok(Date.now() - cleanupStarted < 500, 'the caller applies its own cleanup deadline');
  const hungTarget = new EventEmitter();
  Object.assign(hungTarget, {pid: 43, exitCode: null, signalCode: null, killed: false, kill() { this.killed = true; return true; }});
  assert.equal(await killProcessTree(hungTarget, {platform: 'win32', timeoutMs: 10}), false);
  assert.equal(hungTarget.killed, true);
});

function request(port, {pathname = '/', method = 'GET', headers = {}} = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port, path: pathname, method, headers: {host: `127.0.0.1:${port}`, ...headers}}, res => {
      let body = '';
      res.on('data', d => { body += d; });
      res.on('end', () => resolve({status: res.statusCode, headers: res.headers, body}));
    });
    req.on('error', reject);
    req.end();
  });
}

test('docker sandbox drops capabilities and mounts a read-only root with bounded writable scratch', () => {
  const args = dockerSandboxArgs({name: 'dz23-sandbox-test', patchFile: 'C:/tmp/dz23-change.diff', image: 'node:test', command: 'npm test',
    objectFormat: 'sha1', head: 'a'.repeat(40), stagingLimitBytes: 64 * 1024 * 1024, setupMarker: 'DZ23_SETUP:', readyMarker: 'DZ23_READY'});
  assert.deepEqual(args, ['run', '-i', '--rm', '--name', 'dz23-sandbox-test', '--network', 'none', '--cap-drop=ALL',
    '--security-opt=no-new-privileges:true', '--read-only', '--tmpfs', '/tmp:rw,nosuid,nodev,size=256m', '--tmpfs',
    `/work:rw,nosuid,nodev,size=${64 * 1024 * 1024}`, '--cpus', '2', '--memory', '2g', '--pids-limit', '512',
    '-e', 'HOME=/tmp', '-e', 'TMPDIR=/tmp', '-e', 'GIT_CONFIG_NOSYSTEM=1', '-e', 'GIT_CONFIG_GLOBAL=/tmp/dz23-gitconfig',
    '-v', 'C:/tmp/dz23-change.diff:/patch/change.diff:ro', '-w', '/work', 'node:test', 'sh', '-c',
    'set -eu; if ! command -v git >/dev/null 2>&1; then printf "%s%s\\n" "$4" git >&2; exit 251; fi; : > /tmp/dz23-gitconfig; if ! output=$(git init -q --object-format="$1" /work/repo 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi; if ! output=$(git -C /work/repo index-pack --stdin 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi; if ! output=$(git -C /work/repo update-ref refs/heads/dz23 "$2" 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi; if ! output=$(git -C /work/repo checkout --quiet --detach "$2" 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi; if ! output=$(git -C /work/repo apply --check --whitespace=nowarn /patch/change.diff 2>&1); then printf "%s\\n" "$output" >&2; printf "%s%s\\n" "$4" patch >&2; exit 251; fi; if ! output=$(git -C /work/repo apply --whitespace=nowarn /patch/change.diff 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=patch;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi; printf "%s\\n" "$5" >&2; cd /work/repo; exec sh -c "$3"',
    'dz23-sandbox', 'sha1', 'a'.repeat(40), 'npm test', 'DZ23_SETUP:', 'DZ23_READY']);
});

test('Docker Git producer is resource-limited and mounts only read-only Git metadata', () => {
  const commonDir = path.resolve('fixture', '.git-common');
  const gitDir = path.join(commonDir, 'worktrees', 'task');
  const args = dockerProducerArgs({name: 'dz23-producer-test', image: 'node:test', commonDir, gitDir, head: 'a'.repeat(40)});
  assert.ok(args.includes('--network') && args[args.indexOf('--network') + 1] === 'none');
  assert.ok(args.includes('--cpus') && args[args.indexOf('--cpus') + 1] === '2');
  assert.ok(args.includes('--memory') && args[args.indexOf('--memory') + 1] === '2g');
  assert.ok(args.includes('--pids-limit') && args[args.indexOf('--pids-limit') + 1] === '512');
  assert.ok(args.includes('--read-only'));
  assert.ok(args.includes('--mount') && args[args.indexOf('--mount') + 1] === `type=bind,source=${commonDir},target=/source,readonly`);
  assert.ok(args.includes('/source/worktrees/task'));
  assert.ok(args.join(' ').includes('pack-objects --stdout --revs --window=0 --threads=1'));
  assert.ok(!args.includes('-v'), 'producer does not use a writable bind mount');
});

test('Docker Git producer supports a separate Git directory and rejects unsafe mount paths', () => {
  const root = path.resolve('fixture');
  const commonDir = path.join(root, 'common');
  const gitDir = path.join(root, 'separate-gitdir');
  const args = dockerProducerArgs({name: 'dz23-producer-separate-test', image: 'node:test', commonDir, gitDir, head: 'b'.repeat(40)});
  assert.equal(args[args.indexOf('GIT_COMMON_DIR=/source-common') - 1], '-e');
  assert.ok(args.includes(`type=bind,source=${gitDir},target=/source-git,readonly`));
  assert.ok(args.includes(`type=bind,source=${commonDir},target=/source-common,readonly`));
  assert.ok(args.includes('/source-git'));
  assert.throws(() => dockerProducerArgs({name: 'bad', image: 'node:test', commonDir: `${commonDir},malicious`, gitDir, head: 'b'.repeat(40)}),
    {code: 'sandbox_setup_failed'});
});

test('Docker Git producer exit classification never treats 137 alone as a resource-limit proof', () => {
  assert.equal(classifyDockerProducerExit(0), null);
  assert.equal(classifyDockerProducerExit(137), 'terminated');
  assert.equal(classifyDockerProducerExit(137, {timedOut: true}), null);
  assert.equal(classifyDockerProducerExit(137, {terminationRequested: true}), null);
  assert.equal(classifyDockerProducerExit(2), 'setup');
});

async function gitWorkspaceState(dir) {
  const gitDirResult = spawnSync('git', ['-C', dir, 'rev-parse', '--absolute-git-dir'], {encoding: 'utf8'});
  const commonDirResult = spawnSync('git', ['-C', dir, 'rev-parse', '--git-common-dir'], {encoding: 'utf8'});
  assert.equal(gitDirResult.status, 0, gitDirResult.stderr);
  assert.equal(commonDirResult.status, 0, commonDirResult.stderr);
  const roots = [...new Set([dir, path.resolve(dir, gitDirResult.stdout.trim()), path.resolve(dir, commonDirResult.stdout.trim())])].sort();
  const snapshots = [];
  for (const root of roots) {
    const entries = [];
    const walk = async (relative = '') => {
      const current = path.join(root, relative);
      const children = relative ? [current] : [root];
      for (const fullPath of children) {
        const stat = await fs.lstat(fullPath);
        const rel = relative || '.';
        if (stat.isSymbolicLink()) entries.push([rel, 'link', await fs.readlink(fullPath)]);
        else if (stat.isDirectory()) {
          entries.push([rel, 'directory']);
          const names = (await fs.readdir(fullPath)).sort();
          for (const name of names) await walk(path.join(relative, name));
        } else {
          const data = await fs.readFile(fullPath);
          entries.push([rel, 'file', stat.size, createHash('sha256').update(data).digest('hex')]);
        }
      }
    };
    await walk();
    snapshots.push([root, entries]);
  }
  return snapshots;
}

test('Docker Git producer reads a linked worktree repository through its read-only common-dir mount', {skip: !hasGit || !hasDocker}, async t => {
  const image = 'dz23/sandbox-node22:local';
  const built = spawnSync(process.execPath, ['scripts/build-sandbox-image.mjs'], {cwd: process.cwd(), encoding: 'utf8', timeout: 240000});
  if (built.status !== 0) { t.skip(`sandbox image build failed or Docker base image unavailable: ${built.stderr?.slice(-500) || built.error?.message || built.status}`); return; }
  const s0 = await stack(t);
  const {dir, fix, git} = await repo(s0.root);
  const worktree = path.join(s0.root, 'linked-worktree');
  const added = git('-C', dir, 'worktree', 'add', '-b', 'dz23-sandbox-test-worktree', worktree, 'HEAD');
  assert.equal(added.status, 0, added.stderr);
  const s = await stack(t, {cfg: {workspaceRoots: [s0.root], sandboxEnabled: true, sandboxCommands: ['node check.js'],
    sandboxTimeoutMs: 120000, sandboxMode: 'docker', sandboxImage: image}});
  const before = await gitWorkspaceState(worktree);
  const out = await approvedPatchValidate(s, {workspace: worktree, patch: fix, command: 'node check.js'});
  assert.equal(out.passed, true, JSON.stringify(out));
  assert.equal(out.original_workspace_modified, false);
  assert.deepEqual(await gitWorkspaceState(worktree), before, 'linked worktree files and Git state are unchanged');
});

test('Docker Git producer reads a separate-git-dir repository through read-only metadata', {skip: !hasGit || !hasDocker}, async t => {
  const image = 'dz23/sandbox-node22:local';
  const built = spawnSync(process.execPath, ['scripts/build-sandbox-image.mjs'], {cwd: process.cwd(), encoding: 'utf8', timeout: 240000});
  if (built.status !== 0) { t.skip(`sandbox image build failed or Docker base image unavailable: ${built.stderr?.slice(-500) || built.error?.message || built.status}`); return; }
  const s0 = await stack(t);
  const dir = path.join(s0.root, 'separate-worktree');
  const gitDir = path.join(s0.root, 'separate-gitdir');
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, 'value.txt'), 'broken\n');
  await fs.writeFile(path.join(dir, 'check.js'), "const fs = require('fs'); process.exit(fs.readFileSync('value.txt', 'utf8').includes('fixed') ? 0 : 1);\n");
  const git = (...args) => spawnSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=a', ...args], {cwd: dir, encoding: 'utf8'});
  const initialized = git('init', '-q', `--separate-git-dir=${gitDir}`);
  assert.equal(initialized.status, 0, initialized.stderr);
  assert.equal(git('add', '.').status, 0);
  assert.equal(git('commit', '-qm', 'init').status, 0);
  await fs.writeFile(path.join(dir, 'value.txt'), 'fixed\n');
  const fix = git('diff').stdout;
  await fs.writeFile(path.join(dir, 'value.txt'), 'broken\n');
  const s = await stack(t, {cfg: {workspaceRoots: [s0.root], sandboxEnabled: true, sandboxCommands: ['node check.js'],
    sandboxTimeoutMs: 120000, sandboxMode: 'docker', sandboxImage: image}});
  const before = await gitWorkspaceState(dir);
  const out = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'node check.js'});
  assert.equal(out.passed, true, JSON.stringify(out));
  assert.equal(out.original_workspace_modified, false);
  assert.deepEqual(await gitWorkspaceState(dir), before, 'separate-git-dir files and Git state are unchanged');
});

test('sandbox Docker endpoint policy accepts local engines and rejects remote or credentialed endpoints', () => {
  for (const endpoint of ['npipe:////./pipe/dockerDesktopLinuxEngine', 'unix:///var/run/docker.sock',
    'tcp://127.42.0.8:2376', 'tcp://[::1]:2376']) {
    assert.equal(dockerEndpointIsLocal(endpoint), true, endpoint);
  }
  for (const endpoint of ['npipe:////remotehost/pipe/docker_engine', 'tcp://localhost:2375',
    'tcp://203.0.113.7:2375', 'ssh://builder.example',
    'tcp://user:password@127.0.0.1:2375', 'tcp://127.0.0.1:2375/path', 'tcp://127.0.0.1:2375?token=x',
    'unix://', 'tcp://[2001:db8::1]:2375', 'not-an-endpoint', null]) {
    assert.equal(dockerEndpointIsLocal(endpoint), false, String(endpoint));
  }
});

test('dashboard is read-only, loopback-only, token-protected and never exposes secrets', async t => {
  const s = await stack(t);
  await s.tool('memory_checkpoint', {project_id: 'p', mission_id: 'm', status: 'active', next_action: 'continue'});
  const lease = await s.tool('mission_claim', {project_id: 'p', mission_id: 'm', identity: 'claude-code'});
  await s.tool('memory_checkpoint', {project_id: 'p', mission_id: 'm', status: 'active', lease_token: lease.token});
  const {server, token, url} = await startDashboard({cfg: s.router.cfg, memory: s.memory, router: s.router});
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const port = server.address().port;
  assert.match(url, new RegExp(`^http://127\\.0\\.0\\.1:${port}/#token=`));
  const page = await request(port);
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /default-src 'none'; script-src 'nonce-/);
  assert.equal(page.headers['x-frame-options'], 'DENY');
  assert.doesNotMatch(page.body, /https?:\/\/(?!127)/, 'no external resources');
  assert.doesNotMatch(page.body, /innerHTML/, 'data is rendered with textContent');
  assert.equal((await request(port, {pathname: '/api/overview'})).status, 401);
  assert.equal((await request(port, {pathname: '/api/overview', headers: {authorization: 'Bearer wrong'}})).status, 401);
  assert.equal((await request(port, {headers: {host: 'evil.example'}})).status, 403);
  assert.equal((await request(port, {method: 'POST'})).status, 405);
  const api = await request(port, {pathname: '/api/overview', headers: {authorization: `Bearer ${token}`}});
  assert.equal(api.status, 200);
  const data = JSON.parse(api.body);
  assert.equal(data.missions[0].mission_id, 'm');
  assert.equal(data.leases[0].identity, 'claude-code');
  assert.ok(data.audit.length >= 3);
  assert.equal(api.body.includes(lease.token), false, 'lease tokens are never shown');
  assert.equal(api.body.includes('"apiKey"'), false);
});

async function repo(root) {
  const dir = path.join(root, 'repo');
  await fs.mkdir(dir, {recursive: true});
  await fs.writeFile(path.join(dir, 'value.txt'), 'broken\n');
  await fs.writeFile(path.join(dir, 'check.js'), "const fs = require('fs'); process.exit(fs.readFileSync('value.txt', 'utf8').includes('fixed') ? 0 : 1);\n");
  await fs.writeFile(path.join(dir, 'sandbox-hardening-check.js'), [
    "const assert = require('node:assert/strict');",
    "const fs = require('node:fs');",
    "const status = fs.readFileSync('/proc/self/status', 'utf8');",
    "assert.match(status, /^CapEff:\\s*0+$/m);",
    "assert.match(status, /^NoNewPrivs:\\s+1/m);",
    "assert.ok(fs.readFileSync('/proc/mounts', 'utf8').includes(' /work tmpfs '));",
    "assert.ok(fs.existsSync('.git/objects'));",
    "assert.equal(process.cwd(), '/work/repo');",
    "assert.equal(fs.existsSync('/source'), false, 'the host workspace is not mounted into the container');",
    "assert.equal(fs.existsSync('.git/objects/info/alternates'), false);",
    "assert.throws(() => fs.writeFileSync('/etc/dz23-sandbox-probe', 'x'), {code: 'EROFS'});",
    "fs.writeFileSync('/tmp/dz23-sandbox-probe', 'ok');",
    "fs.writeFileSync('/work/dz23-sandbox-probe', 'ok');"
  ].join('\n'));
  await fs.writeFile(path.join(dir, 'sandbox-storage-cap-check.js'), [
    "const assert = require('node:assert/strict');",
    "const fs = require('node:fs');",
    'const limit = 64 * 1024 * 1024;',
    "const stat = fs.statfsSync('/work');",
    'assert.equal(Number(stat.bsize) * Number(stat.blocks), limit, "configured work tmpfs capacity");',
    "const fd = fs.openSync('/work/fill', 'w');",
    'const block = Buffer.alloc(1024 * 1024);',
    'let exhausted = false;',
    'try { while (true) fs.writeSync(fd, block); } catch (error) { if (error.code !== "ENOSPC") throw error; exhausted = true; } finally { fs.closeSync(fd); }',
    'assert.equal(exhausted, true, "the tmpfs rejects writes after its configured capacity");',
    'assert.ok(fs.statSync("/work/fill").size <= limit);'
  ].join('\n'));
  const git = (...args) => spawnSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=a', ...args], {cwd: dir, encoding: 'utf8'});
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'init');
  await fs.writeFile(path.join(dir, 'value.txt'), 'fixed\n');
  const fix = git('diff').stdout;
  await fs.writeFile(path.join(dir, 'value.txt'), 'still broken\n');
  const wrong = git('diff').stdout;
  git('checkout', '--', '.');
  return {dir, fix, wrong, git};
}

test('patch paths are checked before anything runs', () => {
  assert.deepEqual(patchedFiles('diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n'), ['src/a.js']);
  for (const bad of ['--- a/.env\n+++ b/.env\n', '--- a/../x\n+++ b/../x\n', 'diff --git a/.git/config b/.git/config\n', '+++ b/C:/Windows/x\n', 'rename to secrets.json\n']) {
    assert.throws(() => patchedFiles(bad), /protected or out-of-tree/, bad);
  }
  const symlink = 'diff --git a/link b/link\nnew file mode 120000\nindex 0000000..e69de29\n--- /dev/null\n+++ b/link\n@@ -0,0 +1 @@\n+/etc/passwd\n';
  assert.throws(() => patchedFiles(symlink), /symbolic link or submodule/);
  assert.throws(() => patchedFiles('diff --git a/sub b/sub\nnew file mode 160000\n--- /dev/null\n+++ b/sub\n'), /symbolic link or submodule/);
});

test('patch_validate refuses a remote Docker endpoint before staging or command execution', {skip: !hasGit || !hasDockerCli}, async t => {
  const s0 = await stack(t);
  const {dir, fix, git} = await repo(s0.root);
  const s = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: ['node check.js'], sandboxMode: 'docker'}});
  const previous = process.env.DOCKER_HOST;
  process.env.DOCKER_HOST = 'tcp://203.0.113.7:2375';
  try {
    const context = spawnSync('docker', ['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}'], {encoding: 'utf8'});
    assert.equal(context.status, 0, context.stderr);
    assert.equal(JSON.parse(context.stdout.trim()), process.env.DOCKER_HOST, 'Docker CLI resolves the configured remote endpoint');
    const out = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'node check.js'});
    assert.equal(out.error?.code, 'sandbox_setup_failed');
    assert.match(out.error?.message || '', /requires a Docker endpoint classified as local/);
    assert.doesNotMatch(JSON.stringify(out), /203\.0\.113\.7/, 'endpoint addresses are not echoed to tool callers');
    assert.equal(git('status', '--porcelain').stdout.trim(), '', 'remote endpoint rejection leaves the original checkout unchanged');
  } finally {
    if (previous === undefined) delete process.env.DOCKER_HOST; else process.env.DOCKER_HOST = previous;
  }
});

test('patch_validate runs an allowlisted command on a copy and never touches the original tree', {skip: !hasGit}, async t => {
  const s0 = await stack(t);
  const {dir, fix, wrong, git} = await repo(s0.root);
  const eolCommand = 'node -e "const b=require(\'fs\').readFileSync(\'eol.txt\');process.exit(b.includes(Buffer.from([13,10]))?0:1)"';
  const slowCommand = 'node -e "setTimeout(()=>{},60000)"';
  const envCommand = 'node -e "console.log(process.env.OPENAI_API_KEY||String.fromCharCode(110,111,110,101))"';
  const commands = ['node check.js', eolCommand, slowCommand, envCommand];
  const off = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: false, sandboxCommands: commands}});
  assert.equal((await off.rpc('tools/list')).result.tools.some(x => x.name === 'patch_validate'), false, 'disabled by default');
  const s = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: commands, sandboxTimeoutMs: 60000, sandboxMode: 'process'}});
  if (process.platform === 'win32' && !process.env.DZ23_WINDOWS_JOB_ADDON_PATH) {
    const denied = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'node check.js'});
    assert.equal(denied.error?.code, 'sandbox_setup_failed');
    assert.match(denied.error?.message || '', /native Job Object addon/);
    assert.equal((await fs.readFile(path.join(dir, 'value.txt'), 'utf8')).trim(), 'broken', 'fail closed before running the allowlisted command');
    return;
  }
  const limited = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: commands,
    sandboxMaxStagingBytes: 64, sandboxMode: 'process'}});
  assert.equal((await approvedPatchValidate(limited, {workspace: dir, patch: fix, command: 'node check.js'})).error.code, 'sandbox_limit',
    'reject an oversized staging estimate before cloning');
  const passed = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'node check.js'});
  assert.deepEqual([passed.applied, passed.exit_code, passed.passed, passed.files_changed], [true, 0, true, ['value.txt']]);
  assert.equal((await fs.readFile(path.join(dir, 'value.txt'), 'utf8')).trim(), 'broken', 'original file unchanged');
  assert.equal(git('status', '--porcelain').stdout.trim(), '', 'original repository clean');
  await fs.writeFile(path.join(dir, 'eol.txt'), 'line one\nline two\n');
  await fs.writeFile(path.join(dir, '.gitattributes'), 'eol.txt text eol=crlf\n');
  git('add', 'eol.txt', '.gitattributes'); git('commit', '-qm', 'add checkout conversion fixture');
  const converted = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: eolCommand});
  assert.equal(converted.passed, true, 'size preflight and checkout accept CRLF materialization');
  const failed = await approvedPatchValidate(s, {workspace: dir, patch: wrong, command: 'node check.js'});
  assert.deepEqual([failed.exit_code, failed.passed], [1, false]);
  assert.equal((await approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'rm -rf /'})).error.code, 'command_not_allowed');
  assert.equal((await approvedPatchValidate(s, {workspace: dir, patch: '--- a/.env\n+++ b/.env\n@@ -0,0 +1 @@\n+X=1\n', command: 'node check.js'})).error.code, 'patch_denied');
  assert.equal((await approvedPatchValidate(s, {workspace: dir, patch: fix.replace('broken', 'nonexistent line'), command: 'node check.js'})).error.code, 'patch_rejected');
  process.env.OPENAI_API_KEY = ['sk', 'sandbox', 'leak', 'check', '0'.repeat(12)].join('-');
  t.after(() => { delete process.env.OPENAI_API_KEY; });
  const env = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: envCommand});
  assert.match(env.stdout, /none/, 'provider keys of the server never reach the command');
  const started = Date.now();
  const slow = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: slowCommand, timeout_ms: 5000});
  assert.equal(slow.timed_out, true);
  assert.ok(Date.now() - started < 30000);
  assert.equal((await fs.readdir(path.dirname(dir))).length >= 1, true);
  await fs.writeFile(path.join(dir, '.gitattributes'), 'eol.txt working-tree-encoding=UTF-16LE\n');
  git('add', '.gitattributes'); git('commit', '-qm', 'add variable-size checkout attribute');
  const unsupportedConversion = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'node check.js'});
  assert.equal(unsupportedConversion.error.code, 'sandbox_setup_failed', 'reject checkout encodings without a bounded size transform');
});

test('patch_validate ignores user global Git filters during host-side clone and checkout', {skip: !hasGit}, async t => {
  const s0 = await stack(t);
  const {dir, git} = await repo(s0.root);
  const executionMarker = path.join(s0.root, 'allowlisted-command-executed');
  await fs.writeFile(path.join(dir, 'execution-probe.js'),
    `require('node:fs').writeFileSync(${JSON.stringify(executionMarker)}, 'executed');\n`);
  git('add', 'execution-probe.js');
  git('commit', '-qm', 'add allowlisted command execution probe');
  await fs.writeFile(path.join(dir, 'value.txt'), 'fixed\n');
  const fix = git('diff').stdout;
  await fs.writeFile(path.join(dir, 'value.txt'), 'broken\n');
  await fs.writeFile(path.join(dir, '.gitattributes'), 'filter-probe.txt filter=dz23-probe\n');
  await fs.writeFile(path.join(dir, 'filter-probe.txt'), 'tracked content\n');
  git('add', '.gitattributes', 'filter-probe.txt');
  git('commit', '-qm', 'add filter probe fixture');

  const globalHome = path.join(s0.root, 'global-home');
  await fs.mkdir(globalHome);
  const xdgConfigHome = path.join(s0.root, 'xdg-config');
  await fs.mkdir(path.join(xdgConfigHome, 'git'), {recursive: true});
  const marker = path.join(s0.root, 'global-filter-executed');
  const smudge = path.join(s0.root, 'smudge-probe.js');
  await fs.writeFile(smudge, `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'executed'); process.stdin.pipe(process.stdout);`);
  const globalConfig = path.join(globalHome, '.gitconfig');
  const smudgeCommand = `node "${smudge.replaceAll('\\', '/')}"`;
  const filterConfig = `[filter "dz23-probe"]\n\tsmudge = ${smudgeCommand}\n`;
  await fs.writeFile(globalConfig, filterConfig);
  await fs.mkdir(path.join(globalHome, '.config', 'git'), {recursive: true});
  await fs.writeFile(path.join(globalHome, '.config', 'git', 'config'), filterConfig);
  await fs.writeFile(path.join(xdgConfigHome, 'git', 'config'), filterConfig);

  const env = {HOME: globalHome, USERPROFILE: globalHome, XDG_CONFIG_HOME: xdgConfigHome, GIT_CONFIG_NOSYSTEM: '1'};
  for (const name of ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'COMSPEC']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const clone = path.join(s0.root, 'unisolated-clone');
  const copied = spawnSync('git', ['clone', '--no-hardlinks', '--no-checkout', '--quiet', dir, clone], {env, encoding: 'utf8'});
  assert.equal(copied.status, 0, copied.stderr);
  const checkedOut = spawnSync('git', ['-C', clone, 'checkout', '--quiet', 'HEAD'], {env, encoding: 'utf8'});
  assert.equal(checkedOut.status, 0, checkedOut.stderr);
  assert.equal(await fs.readFile(marker, 'utf8'), 'executed', 'unisolated Git checkout reproduces global smudge execution');
  await fs.rm(marker);

  const s = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true,
    sandboxCommands: ['node check.js', 'node execution-probe.js'], sandboxMode: 'process'}});
  const priorHome = process.env.HOME;
  const priorProfile = process.env.USERPROFILE;
  const priorXdgConfigHome = process.env.XDG_CONFIG_HOME;
  process.env.HOME = globalHome;
  process.env.USERPROFILE = globalHome;
  process.env.XDG_CONFIG_HOME = xdgConfigHome;
  try {
    if (nativeWindowsRuntimeUnavailable) {
      const denied = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'node execution-probe.js'});
      assert.equal(denied.error?.code, 'sandbox_setup_failed', JSON.stringify(denied));
      assert.match(denied.error?.message || '', /native Job Object addon/);
      assert.equal(await fs.stat(executionMarker).then(() => true, error => error.code === 'ENOENT' ? false : Promise.reject(error)), false,
        'fail-closed sandbox must not run the allowlisted command');
      assert.equal(await fs.stat(marker).then(() => true, error => error.code === 'ENOENT' ? false : Promise.reject(error)), false,
        'fail-closed sandbox must not run the global smudge filter or allowlisted command');
      assert.equal((await fs.readFile(path.join(dir, 'value.txt'), 'utf8')).trim(), 'broken', 'original workspace remains unchanged');
      return;
    }
    const out = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'node check.js'});
    assert.equal(out.passed, true, JSON.stringify(out));
    assert.equal(await fs.stat(marker).then(() => true, error => error.code === 'ENOENT' ? false : Promise.reject(error)), false,
      'sandbox Git must ignore the user global smudge filter');
  } finally {
    if (priorHome === undefined) delete process.env.HOME; else process.env.HOME = priorHome;
    if (priorProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = priorProfile;
    if (priorXdgConfigHome === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = priorXdgConfigHome;
  }
});

test('patch_validate stages the streamed Git pack and patch inside a capped tmpfs with no network', {skip: !hasGit || !hasDocker}, async t => {
  const image = 'dz23/sandbox-node22:local';
  const built = spawnSync(process.execPath, ['scripts/build-sandbox-image.mjs'], {cwd: process.cwd(), encoding: 'utf8', timeout: 240000});
  if (built.status !== 0) { t.skip(`sandbox image build failed or Docker base image unavailable: ${built.stderr?.slice(-500) || built.error?.message || built.status}`); return; }
  const s0 = await stack(t);
  const {dir, fix} = await repo(s0.root);
  const fillCommand = 'node sandbox-storage-cap-check.js';
  const s = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: ['node check.js', 'node sandbox-hardening-check.js', fillCommand],
    sandboxTimeoutMs: 300000, sandboxMode: 'docker', sandboxImage: image, sandboxMaxStagingBytes: 64 * 1024 * 1024}});
  const out = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'node check.js'});
  assert.deepEqual([out.mode, out.network, out.exit_code], ['docker', 'none', 0], out.stderr);
  assert.deepEqual([out.staging_enforcement, out.staging_limit_bytes], ['docker_work_tmpfs', 64 * 1024 * 1024]);
  const hardened = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'node sandbox-hardening-check.js'});
  assert.equal(hardened.exit_code, 0, JSON.stringify(hardened));
  const bounded = await approvedPatchValidate(s, {workspace: dir, patch: fix, command: fillCommand});
  assert.equal(bounded.exit_code, 0, JSON.stringify(bounded));
  assert.equal(bounded.passed, true, 'the test observed ENOSPC at the configured temporary filesystem ceiling');
  const offline = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: ['node -e "fetch(\'https://example.com\').then(()=>process.exit(0),()=>process.exit(3))"'], sandboxTimeoutMs: 120000, sandboxMode: 'docker', sandboxImage: image}});
  const net = await approvedPatchValidate(offline, {workspace: dir, patch: fix, command: 'node -e "fetch(\'https://example.com\').then(()=>process.exit(0),()=>process.exit(3))"'});
  assert.equal(net.exit_code, 3, `the container has no network: ${JSON.stringify(net)}`);
  const slowCommand = 'printf producer-timeout-started; sleep 60';
  const slow = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: [slowCommand],
    sandboxTimeoutMs: 30000, sandboxMode: 'docker', sandboxImage: image}});
  const containersBefore = spawnSync('docker', ['ps', '-aq', '--filter', 'name=dz23-sandbox-'], {encoding: 'utf8'});
  assert.equal(containersBefore.status, 0, containersBefore.stderr);
  const started = Date.now();
  const timed = await approvedPatchValidate(slow, {workspace: dir, patch: fix, command: slowCommand, timeout_ms: 15000});
  assert.equal(timed.timed_out, true, JSON.stringify(timed));
  assert.match(timed.stdout, /producer-timeout-started/, 'the allowlisted command started before timeout');
  assert.ok(Date.now() - started < 30000, 'timeout cleanup completes within the test bound');
  const containersAfter = spawnSync('docker', ['ps', '-aq', '--filter', 'name=dz23-sandbox-'], {encoding: 'utf8'});
  assert.equal(containersAfter.status, 0, containersAfter.stderr);
  const beforeIds = new Set(containersBefore.stdout.trim().split(/\r?\n/).filter(Boolean));
  const leakedIds = containersAfter.stdout.trim().split(/\r?\n/).filter(Boolean).filter(id => !beforeIds.has(id));
  assert.deepEqual(leakedIds, [], 'producer and consumer containers are removed after timeout');
});

test('patch_validate runs an ACP fixture inside Docker with isolated workspace and confirmed cleanup', {
  skip: !hasGit || !hasDocker,
  timeout: 300_000
}, async t => {
  const image = 'dz23/sandbox-node22:local';
  const built = spawnSync(process.execPath, ['scripts/build-sandbox-image.mjs'], {cwd: process.cwd(), encoding: 'utf8', timeout: 240_000});
  if (built.status !== 0) { t.skip(`sandbox image build failed or Docker base image unavailable: ${built.stderr?.slice(-500) || built.error?.message || built.status}`); return; }
  const s0 = await stack(t);
  const {dir, fix, git} = await repo(s0.root);
  const fixtures = path.join(process.cwd(), 'test-fixtures');
  await fs.mkdir(path.join(dir, 'test-fixtures'));
  await fs.copyFile(path.join(fixtures, 'acp-sandbox-agent.mjs'), path.join(dir, 'test-fixtures', 'acp-sandbox-agent.mjs'));
  await fs.copyFile(path.join(fixtures, 'acp-sandbox-driver.mjs'), path.join(dir, 'test-fixtures', 'acp-sandbox-driver.mjs'));
  await fs.mkdir(path.join(dir, 'src'));
  for (const module of ['acp-process.js', 'acp-jsonl-peer.js', 'acp-session.js', 'process-tree.js', 'native-workspace.js', 'errors.js']) {
    await fs.copyFile(path.join(process.cwd(), 'src', module), path.join(dir, 'src', module));
  }
  await fs.writeFile(path.join(dir, 'agent-output.txt'), 'original-workspace-content\n');
  git('add', 'test-fixtures', 'src', 'agent-output.txt');
  const fixtureCommit = git('commit', '-qm', 'add isolated ACP integration fixture');
  assert.equal(fixtureCommit.status, 0, fixtureCommit.stderr);

  const command = 'node test-fixtures/acp-sandbox-driver.mjs';
  const s = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: [command],
    sandboxTimeoutMs: 180_000, sandboxMode: 'docker', sandboxImage: image,
    sandboxMaxStagingBytes: 64 * 1024 * 1024, sandboxMaxOutputChars: 65_536}});
  const before = spawnSync('docker', ['ps', '-aq', '--filter', 'name=dz23-sandbox-'], {encoding: 'utf8'});
  assert.equal(before.status, 0, before.stderr);
  const out = await approvedPatchValidate(s, {workspace: dir, patch: fix, command});
  assert.equal(out.passed, true, JSON.stringify(out));
  assert.deepEqual([out.mode, out.network, out.exit_code, out.original_workspace_modified], ['docker', 'none', 0, false]);
  assert.match(out.stdout, /ACP_SANDBOX_FIXTURE=PASS/);
  const evidenceLine = out.stdout.split(/\r?\n/).find(line => line.startsWith('ACP_SANDBOX_FIXTURE=PASS '));
  assert.ok(evidenceLine, out.stdout);
  const evidence = JSON.parse(evidenceLine.slice('ACP_SANDBOX_FIXTURE=PASS '.length));
  assert.deepEqual([evidence.protocolVersion, evidence.mcpServers, evidence.network, evidence.credentialsPassed], [1, 0, 'none', false]);
  assert.equal(evidence.sessionCancellationConfirmed, true);
  assert.equal(evidence.processTreeTerminationConfirmed, true);
  assert.equal(evidence.descendantTerminationConfirmed, true);
  assert.match(evidence.diffSha256, /^[a-f0-9]{64}$/);
  assert.equal(await fs.readFile(path.join(dir, 'agent-output.txt'), 'utf8'), 'original-workspace-content\n', 'the ACP process must not write to the original workspace');
  assert.equal(git('status', '--porcelain').stdout.trim(), '', 'the original checkout remains clean');
  const after = spawnSync('docker', ['ps', '-aq', '--filter', 'name=dz23-sandbox-'], {encoding: 'utf8'});
  assert.equal(after.status, 0, after.stderr);
  const beforeIds = new Set(before.stdout.trim().split(/\r?\n/).filter(Boolean));
  const leaked = after.stdout.trim().split(/\r?\n/).filter(Boolean).filter(id => !beforeIds.has(id));
  assert.deepEqual(leaked, [], 'the task container must be removed after ACP completion');
});

test('patch_validate timeout terminates an active Git producer and consumer container', {skip: !hasGit || !hasDocker, timeout: 300_000}, async t => {
  const baseImage = 'dz23/sandbox-node22:local';
  const built = spawnSync(process.execPath, ['scripts/build-sandbox-image.mjs'], {cwd: process.cwd(), encoding: 'utf8', timeout: 240000});
  if (built.status !== 0) { t.skip(`sandbox image build failed or Docker base image unavailable: ${built.stderr?.slice(-500) || built.error?.message || built.status}`); return; }
  const s0 = await stack(t);
  const {dir, fix} = await repo(s0.root);
  const image = 'dz23/sandbox-producer-stall-test:local';
  const context = path.join(s0.root, 'producer-stall-image');
  await fs.mkdir(context);
  await fs.writeFile(path.join(context, 'Dockerfile'), [
    `FROM ${baseImage}`,
    'COPY producer-stall-sh /usr/local/bin/sh',
    'RUN chmod 755 /usr/local/bin/sh'
  ].join('\n') + '\n');
  await fs.writeFile(path.join(context, 'producer-stall-sh'), [
    '#!/bin/sh',
    '# In this executable wrapper $0 is its pathname; $3 holds the sh -c argv[0].',
    'if [ "$3" = "dz23-producer" ]; then exec /bin/sleep 180; fi',
    'exec /bin/sh "$@"'
  ].join('\n') + '\n');
  const imageBuild = spawnSync('docker', ['build', '--tag', image, context], {encoding: 'utf8', timeout: 120000});
  if (imageBuild.status !== 0) { t.skip(`test image build failed: ${imageBuild.stderr?.slice(-500) || imageBuild.error?.message || imageBuild.status}`); return; }
  t.after(() => { spawnSync('docker', ['image', 'rm', '--force', image], {stdio: 'ignore', timeout: 15000}); });

  const s = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: ['node check.js'],
    sandboxTimeoutMs: 120_000, sandboxMode: 'docker', sandboxImage: image}});
  const listSandboxContainers = () => {
    const result = spawnSync('docker', ['ps', '--format', '{{.ID}} {{.Names}}', '--filter', 'name=dz23-sandbox-'], {encoding: 'utf8', timeout: 30_000});
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split(/\r?\n/).filter(Boolean).map(line => {
      const [id, ...names] = line.split(' ');
      return {id, name: names.join(' ')};
    });
  };
  const beforeIds = new Set(listSandboxContainers().map(item => item.id));
  const validation = approvedPatchValidate(s, {workspace: dir, patch: fix, command: 'node check.js', timeout_ms: 90_000});
  const pollUntil = Date.now() + 75_000;
  let active = [];
  while (Date.now() < pollUntil) {
    active = listSandboxContainers().filter(item => !beforeIds.has(item.id));
    const producer = active.find(item => item.name.endsWith('-producer'));
    if (active.length === 2 && producer && active.some(item => item.name === producer.name.slice(0, -'-producer'.length))) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const producer = active.find(item => item.name.endsWith('-producer'));
  const sawActivePair = active.length === 2 && producer && active.some(item => item.name === producer.name.slice(0, -'-producer'.length));
  const result = await validation;
  assert.equal(sawActivePair, true, `expected active producer and consumer before timeout; saw ${JSON.stringify(active)}`);
  const leaked = listSandboxContainers().filter(item => !beforeIds.has(item.id));
  assert.deepEqual(leaked, [], 'active producer and consumer containers are removed after timeout');
  assert.equal(result.error?.code, 'sandbox_setup_failed', JSON.stringify(result));
  assert.match(result.error?.message || '', /repository staging timed out/, JSON.stringify(result));
});
