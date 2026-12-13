import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {spawnSync} from 'node:child_process';
import {stack} from './helpers-410.js';
import {startDashboard} from '../src/dashboard.js';
import {dockerEndpointIsLocal, dockerSandboxArgs, patchedFiles} from '../src/sandbox.js';

const hasGit = spawnSync('git', ['--version']).status === 0;
const hasDockerCli = spawnSync('docker', ['--version'], {timeout: 5000}).status === 0;
const hasDocker = spawnSync('docker', ['info'], {timeout: 15000}).status === 0;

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
    const out = await s.tool('patch_validate', {workspace: dir, patch: fix, command: 'node check.js'});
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
  const limited = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: commands,
    sandboxMaxStagingBytes: 64, sandboxMode: 'process'}});
  assert.equal((await limited.tool('patch_validate', {workspace: dir, patch: fix, command: 'node check.js'})).error.code, 'sandbox_limit',
    'reject an oversized staging estimate before cloning');
  const passed = await s.tool('patch_validate', {workspace: dir, patch: fix, command: 'node check.js'});
  assert.deepEqual([passed.applied, passed.exit_code, passed.passed, passed.files_changed], [true, 0, true, ['value.txt']]);
  assert.equal((await fs.readFile(path.join(dir, 'value.txt'), 'utf8')).trim(), 'broken', 'original file unchanged');
  assert.equal(git('status', '--porcelain').stdout.trim(), '', 'original repository clean');
  await fs.writeFile(path.join(dir, 'eol.txt'), 'line one\nline two\n');
  await fs.writeFile(path.join(dir, '.gitattributes'), 'eol.txt text eol=crlf\n');
  git('add', 'eol.txt', '.gitattributes'); git('commit', '-qm', 'add checkout conversion fixture');
  const converted = await s.tool('patch_validate', {workspace: dir, patch: fix, command: eolCommand});
  assert.equal(converted.passed, true, 'size preflight and checkout accept CRLF materialization');
  const failed = await s.tool('patch_validate', {workspace: dir, patch: wrong, command: 'node check.js'});
  assert.deepEqual([failed.exit_code, failed.passed], [1, false]);
  assert.equal((await s.tool('patch_validate', {workspace: dir, patch: fix, command: 'rm -rf /'})).error.code, 'command_not_allowed');
  assert.equal((await s.tool('patch_validate', {workspace: dir, patch: '--- a/.env\n+++ b/.env\n@@ -0,0 +1 @@\n+X=1\n', command: 'node check.js'})).error.code, 'patch_denied');
  assert.equal((await s.tool('patch_validate', {workspace: dir, patch: fix.replace('broken', 'nonexistent line'), command: 'node check.js'})).error.code, 'patch_rejected');
  process.env.OPENAI_API_KEY = ['sk', 'sandbox', 'leak', 'check', '0'.repeat(12)].join('-');
  t.after(() => { delete process.env.OPENAI_API_KEY; });
  const env = await s.tool('patch_validate', {workspace: dir, patch: fix, command: envCommand});
  assert.match(env.stdout, /none/, 'provider keys of the server never reach the command');
  const started = Date.now();
  const slow = await s.tool('patch_validate', {workspace: dir, patch: fix, command: slowCommand, timeout_ms: 5000});
  assert.equal(slow.timed_out, true);
  assert.ok(Date.now() - started < 30000);
  assert.equal((await fs.readdir(path.dirname(dir))).length >= 1, true);
  await fs.writeFile(path.join(dir, '.gitattributes'), 'eol.txt working-tree-encoding=UTF-16LE\n');
  git('add', '.gitattributes'); git('commit', '-qm', 'add variable-size checkout attribute');
  const unsupportedConversion = await s.tool('patch_validate', {workspace: dir, patch: fix, command: 'node check.js'});
  assert.equal(unsupportedConversion.error.code, 'sandbox_setup_failed', 'reject checkout encodings without a bounded size transform');
});

test('patch_validate ignores user global Git filters during host-side clone and checkout', {skip: !hasGit}, async t => {
  const s0 = await stack(t);
  const {dir, fix, git} = await repo(s0.root);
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

  const s = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: ['node check.js'], sandboxMode: 'process'}});
  const priorHome = process.env.HOME;
  const priorProfile = process.env.USERPROFILE;
  const priorXdgConfigHome = process.env.XDG_CONFIG_HOME;
  process.env.HOME = globalHome;
  process.env.USERPROFILE = globalHome;
  process.env.XDG_CONFIG_HOME = xdgConfigHome;
  try {
    const out = await s.tool('patch_validate', {workspace: dir, patch: fix, command: 'node check.js'});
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
  const out = await s.tool('patch_validate', {workspace: dir, patch: fix, command: 'node check.js'});
  assert.deepEqual([out.mode, out.network, out.exit_code], ['docker', 'none', 0], out.stderr);
  assert.deepEqual([out.staging_enforcement, out.staging_limit_bytes], ['docker_work_tmpfs', 64 * 1024 * 1024]);
  const hardened = await s.tool('patch_validate', {workspace: dir, patch: fix, command: 'node sandbox-hardening-check.js'});
  assert.equal(hardened.exit_code, 0, JSON.stringify(hardened));
  const bounded = await s.tool('patch_validate', {workspace: dir, patch: fix, command: fillCommand});
  assert.equal(bounded.exit_code, 0, JSON.stringify(bounded));
  assert.equal(bounded.passed, true, 'the test observed ENOSPC at the configured temporary filesystem ceiling');
  const offline = await stack(t, {cfg: {workspaceRoots: [dir], sandboxEnabled: true, sandboxCommands: ['node -e "fetch(\'https://example.com\').then(()=>process.exit(0),()=>process.exit(3))"'], sandboxTimeoutMs: 120000, sandboxMode: 'docker', sandboxImage: image}});
  const net = await offline.tool('patch_validate', {workspace: dir, patch: fix, command: 'node -e "fetch(\'https://example.com\').then(()=>process.exit(0),()=>process.exit(3))"'});
  assert.equal(net.exit_code, 3, 'the container has no network');
});
