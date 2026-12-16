import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ProjectMemory} from '../src/memory.js';
import {sha256Hex} from '../src/auth.js';
import {EventEmitter} from 'node:events';
import {missionLifecycle} from '../src/cli-missions.js';

const source = fileURLToPath(new URL('../', import.meta.url));
const SECRET = 'cli-provider-secret-value-0000';
const TOKEN = 'cli-http-token-value-for-tests-000000';
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const sqliteAvailable = nodeMajor > 23 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13);

async function fixture(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dz23-cli-'));
  t.after(() => fsp.rm(dir, {recursive: true, force: true}));
  const root = path.join(dir, 'pkg');
  fs.cpSync(path.join(source, 'src'), path.join(root, 'src'), {recursive: true});
  fs.copyFileSync(path.join(source, 'package.json'), path.join(root, 'package.json'));
  const state = path.join(dir, 'state');
  const env = {DZ23_STATE_DIR: state, DZ23_ROTATION: 'custom:test-model', CUSTOM_BASE_URL: 'http://127.0.0.1:9/v1', CUSTOM_API_KEY: SECRET, DZ23_HEALTH_TIMEOUT_MS: '2000'};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) if (process.env[key] !== undefined) env[key] = process.env[key];
  return {dir, root, state, env};
}

function cli(f, args, {env = {}, input = '', timeoutMs = 30_000} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(f.root, 'src', 'index.js'), ...args], {cwd: f.dir, env: {...f.env, ...env}});
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`CLI timed out: ${args.join(' ')}`)); }, timeoutMs);
    child.on('close', status => { clearTimeout(timer); resolve({status, stdout, stderr, json: () => JSON.parse(stdout)}); });
    child.stdin.end(input);
  });
}

test('doctor checks locally without provider calls or secrets', async t => {
  const f = await fixture(t);
  const ok = await cli(f, ['doctor', '--json']);
  assert.equal(ok.status, 0, ok.stderr);
  const report = ok.json();
  const byName = Object.fromEntries(report.checks.map(check => [check.name, check.status]));
  assert.deepEqual([byName.node_version, byName.configuration, byName.state_dir_writable, byName.providers, byName.http, byName.memory], ['pass', 'pass', 'pass', 'pass', 'pass', 'pass']);
  assert.equal(ok.stdout.includes(SECRET), false);
  const insecure = await cli(f, ['doctor', '--json'], {env: {DZ23_ALLOW_HTTP: 'true', DZ23_HTTP_HOST: '0.0.0.0'}});
  assert.equal(insecure.status, 1);
  assert.equal(insecure.json().checks.find(check => check.name === 'http').status, 'fail');
  const human = await cli(f, ['doctor']);
  assert.match(human.stdout, /^PASS  node_version/m);
});

test('HTTP process restart loads a rotated scoped-token allowlist and revokes the old token', async t => {
  const f = await fixture(t);
  const tokenFile = path.join(f.dir, 'scoped-tokens.json');
  const revokedToken = 'cli-http-revoked-token-for-tests-000000';
  const replacementToken = 'cli-http-replacement-token-for-tests-000';
  const writeTokens = token => fs.writeFileSync(tokenFile, JSON.stringify({tokens: [
    {id: 'http-reader', sha256: sha256Hex(token), scopes: ['memory:read']}
  ]}), {mode: 0o600});
  const makeEnv = () => ({...f.env, DZ23_ALLOW_HTTP: 'true', DZ23_HTTP_HOST: '127.0.0.1', DZ23_HTTP_PORT: '0',
    DZ23_AUTH_MODE: 'scoped', DZ23_MCP_TOKENS_FILE: tokenFile});
  const launch = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(source, 'src', 'index.js'), '--http'], {cwd: f.dir, env: makeEnv()});
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      void stop(child).then(() => finish(new Error('HTTP server readiness timed out')), error => finish(error));
    }, 20_000);
    const finish = (error, port) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve({child, port});
    };
    child.stderr.on('data', chunk => {
      stderr += chunk.toString();
      for (const line of stderr.split(/\r?\n/u)) {
        try {
          const record = JSON.parse(line);
          if (record.event === 'server_started' && record.transport === 'http' && Number.isInteger(record.port)) finish(null, record.port);
        } catch {}
      }
    });
    child.once('error', error => finish(error));
    child.once('close', code => finish(new Error(`HTTP server exited before readiness (${code})`)));
  });
  const stop = child => new Promise(resolve => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const timer = setTimeout(() => {
      if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {windowsHide: true});
      else child.kill('SIGKILL');
    }, 5_000);
    child.once('close', () => { clearTimeout(timer); resolve(); });
    child.kill('SIGTERM');
  });
  const listTools = (port, token) => fetch(`http://127.0.0.1:${port}/mcp`, {method: 'POST',
    headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'},
    body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/list'})});

  let running = null;
  try {
    writeTokens(revokedToken);
    running = await launch();
    assert.equal((await listTools(running.port, revokedToken)).status, 200, 'initial scoped token authenticates');
    await stop(running.child);
    running = null;

    writeTokens(replacementToken);
    running = await launch();
    assert.equal((await listTools(running.port, revokedToken)).status, 401, 'removed token is rejected after real process restart');
    assert.equal((await listTools(running.port, replacementToken)).status, 200, 'replacement token authenticates after restart');
  } finally {
    if (running) await stop(running.child);
  }
});

test('config validate separates valid config, error issues and configuration errors', async t => {
  const f = await fixture(t);
  const valid = await cli(f, ['config', 'validate', '--json'], {env: {DZ23_MCP_TOKEN: TOKEN}});
  assert.equal(valid.status, 0, valid.stderr);
  assert.deepEqual([valid.json().valid, valid.json().summary.token_source], [true, 'env:DZ23_MCP_TOKEN']);
  assert.equal(valid.stdout.includes(TOKEN) || valid.stdout.includes(SECRET), false);
  const weights = await cli(f, ['config', 'validate', '--json'], {env: {DZ23_RATE_LIMIT_POINTS: '20'}});
  assert.equal(weights.status, 1);
  assert.equal(weights.json().issues[0].variable, 'DZ23_RATE_LIMIT_WEIGHTS');
  const rotation = await cli(f, ['config', 'validate', '--json'], {env: {DZ23_ROTATION: 'nobody:model'}});
  assert.deepEqual([rotation.status, rotation.json().valid], [1, false]);
  const broken = await cli(f, ['config', 'validate'], {env: {DZ23_MAX_DAILY_COST_USD: 'abc'}});
  assert.equal(broken.status, 78);
  assert.match(broken.stderr, /^Configuration error: DZ23_MAX_DAILY_COST_USD must be a non-negative number of USD/);
  assert.equal(broken.stderr.includes('at '), false, 'no stack trace');
});

test('providers prints inventory flags without secret values', async t => {
  const f = await fixture(t);
  const out = await cli(f, ['providers', '--json']);
  assert.equal(out.status, 0, out.stderr);
  const custom = out.json().find(entry => entry.provider === 'custom');
  assert.deepEqual([custom.status_flags.credential_present, custom.status_flags.inference_verified], [true, false]);
  assert.equal(out.stdout.includes(SECRET), false);
  assert.match((await cli(f, ['providers'])).stdout, /^PROVIDER\s+STATUS/m);
});

test('providers does not claim ADC credentials are present before authentication is exercised', async t => {
  const f = await fixture(t);
  const out = await cli(f, ['providers', '--json'], {env: {
    DZ23_GEMINI_VERTEX_PROJECT_ID: 'example-project-12345',
    DZ23_GEMINI_VERTEX_MODEL: 'google/model-fixture'
  }});
  assert.equal(out.status, 0, out.stderr);
  const vertex = out.json().find(entry => entry.provider === 'gemini_vertex');
  assert.equal(vertex.status_flags.configured, true);
  assert.equal(vertex.status_flags.credential_present, false);
  assert.equal(vertex.status_flags.inference_verified, false);
});

test('health requires --yes; with it, exactly one real generation per target', async t => {
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    req.resume();
    res.writeHead(200, {'content-type': 'application/json'});
    res.end(JSON.stringify({choices: [{message: {content: 'OK'}}], usage: {prompt_tokens: 4, completion_tokens: 1}}));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const f = await fixture(t);
  const env = {CUSTOM_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`};
  const refused = await cli(f, ['health'], {env});
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /may be billed; re-run with --yes/);
  assert.equal(requests, 0);
  const ran = await cli(f, ['health', '--yes', '--json'], {env});
  assert.equal(ran.status, 0, ran.stderr);
  assert.deepEqual(ran.json().map(r => [r.provider, r.ok]), [['custom', true]]);
  assert.equal(requests, 1);
  const down = await cli(f, ['health', '--yes', '--json']);
  assert.equal(down.status, 1);
  assert.equal(down.json()[0].kind, 'provider_unavailable');
});

test('missions list/show and memory repair with explicit confirmation', async t => {
  const f = await fixture(t);
  const memory = new ProjectMemory(f.state);
  await memory.recordCheckpoint('proj', 'good', {goal: 'healthy mission', status: 'active'});
  await memory.recordCheckpoint('proj', 'broken', {goal: 'restore me', status: 'blocked'});
  fs.writeFileSync(memory.missionFile('proj', 'broken'), '{oops');
  const list = await cli(f, ['missions', 'list', '--json']);
  assert.equal(list.status, 0, list.stderr);
  assert.deepEqual(list.json().map(r => [r.mission_id, r.status]), [['broken', 'unreadable'], ['good', 'active']]);
  const show = await cli(f, ['missions', 'show', 'proj', 'good', '--json']);
  assert.deepEqual([show.status, show.json().state.goal, show.json().journal_integrity.invalid_lines], [0, 'healthy mission', 0]);
  assert.equal((await cli(f, ['missions', 'show', 'proj', 'missing'])).status, 1);
  assert.equal((await cli(f, ['missions', 'show', 'proj', 'broken'])).status, 1);
  assert.equal((await cli(f, ['missions', 'show', '../x', 'y'])).status, 2);
  const dry = await cli(f, ['memory', 'repair', '--json']);
  assert.equal(dry.status, 1, 'repairable problems are reported as problems');
  assert.deepEqual([dry.json().applied, dry.json().actions.map(a => a.status)], [false, ['planned']]);
  assert.equal(fs.readFileSync(memory.missionFile('proj', 'broken'), 'utf8'), '{oops');
  const unconfirmed = await cli(f, ['memory', 'repair', '--apply']);
  assert.equal(unconfirmed.status, 2);
  assert.match(unconfirmed.stderr, /confirm with --yes/);
  const applied = await cli(f, ['memory', 'repair', '--apply', '--yes', '--json']);
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(applied.json().actions.map(a => [a.type, a.status]), [['corrupt_mission_state', 'restored']]);
  const restored = await cli(f, ['missions', 'show', 'proj', 'broken', '--json']);
  assert.deepEqual([restored.status, restored.json().state.goal], [0, 'restore me']);
});

test('missions start requires confirmation before services and runs a persisted foreground lifecycle', async t => {
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    req.resume();
    res.writeHead(200, {'content-type': 'application/json'});
    res.end(JSON.stringify({choices: [{message: {content: 'Reviewed the bounded mission request.'}}], usage: {prompt_tokens: 5, completion_tokens: 6}}));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const f = await fixture(t);
  const env = {CUSTOM_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, DZ23_ALLOW_PAID: 'true'};

  const refused = await cli(f, ['missions', 'start', 'cli-project', 'cli-mission', '--goal', 'Review the sample change', '--json'], {env});
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /may consume provider credits.*--yes/);
  assert.equal(requests, 0);
  await assert.rejects(fsp.stat(f.state), {code: 'ENOENT'});

  const started = await cli(f, ['missions', 'start', 'cli-project', 'cli-mission', '--goal', 'Review the sample change', '--max-iterations', '1', '--yes', '--json'], {env, timeoutMs: 30_000});
  assert.equal(started.status, 0, `${started.stderr}\n${started.stdout}`);
  const result = started.json();
  assert.equal(result.project_id, 'cli-project');
  assert.equal(result.mission_id, 'cli-mission');
  assert.equal(result.status, 'awaiting_acceptance');
  assert.equal(result.interrupted, false);
  assert.ok(requests > 0, 'the controlled local provider fixture should receive the mission requests');

  const memory = new ProjectMemory(f.state);
  const persisted = await memory.getMission('cli-project', 'cli-mission');
  assert.equal(persisted.goal, 'Review the sample change');
  assert.equal(persisted.job_state.job_id, result.job_id);
  assert.equal(persisted.job_state.state, 'awaiting_acceptance');
  memory.close?.();
  const status = await cli(f, ['missions', 'status', result.job_id, 'cli-project', 'cli-mission', '--json']);
  assert.equal(status.status, 0, status.stderr);
  assert.deepEqual([status.json().status, status.json().persisted], ['awaiting_acceptance', true]);
});

test('missions start validates iteration limits before opening services', async t => {
  const f = await fixture(t);
  const result = await cli(f, ['missions', 'start', 'p', 'm', '--goal', 'work', '--max-iterations', '21', '--yes', '--json']);
  assert.equal(result.status, 2);
  assert.match(result.json().error.message, /integer from 1 to 20/);
  await assert.rejects(fsp.stat(f.state), {code: 'ENOENT'});
});

test('missions start handles Ctrl+C by cancelling and persisting the active job', async t => {
  const f = await fixture(t);
  const memory = new ProjectMemory(f.state);
  const signals = new EventEmitter();
  let dispatched;
  const dispatchStarted = new Promise(resolve => { dispatched = resolve; });
  const router = {cfg: {stateDir: f.state, missionDeadlineMs: 30_000, maxMissionJobs: 2, maxMissionJobsPerProject: 2},
    swarmRun: ({signal}) => new Promise(resolve => {
      dispatched();
      signal.addEventListener('abort', () => resolve({stopped: true, workers: []}), {once: true});
    })};
  const chunks = [];
  const io = {env: {}, signals, stdout: {write: chunk => chunks.push(chunk)}};
  const command = missionLifecycle(['start', 'signal-project', 'signal-mission'], {goal: 'Cancel safely', 'max-iterations': '1', yes: true, json: true}, io, {
    config: () => router.cfg, services: async () => ({memory, router}),
    exactIds: async (store, project, mission) => store.checkIds(project, mission),
    validId: value => value, UsageError: Error, print: (target, value) => target.stdout.write(`${JSON.stringify(value)}\n`),
    EXIT: {OK: 0, PROBLEMS: 1}
  });
  await dispatchStarted;
  signals.emit('SIGINT');
  assert.equal(await command, 130);
  const result = JSON.parse(chunks.join(''));
  assert.deepEqual([result.status, result.interrupted], ['cancelled', true]);
  const persisted = await new ProjectMemory(f.state).getMission('signal-project', 'signal-mission');
  assert.equal(persisted.job_state.job_id, result.job_id);
  assert.equal(persisted.job_state.state, 'cancelled');
});

test('memory backup creates a unique verified portable snapshot and restore writes a separate state directory', async t => {
  const f = await fixture(t);
  const source = new ProjectMemory(f.state);
  await source.startMission('project-a', 'mission-a', {goal: 'backup cli'});
  await source.appendEvent('project-a', 'mission-a', 'before_backup', {value: 'preserved'});
  const backupDir = path.join(f.dir, 'backups');
  await fsp.mkdir(backupDir);

  const backup = await cli(f, ['memory', 'backup', '--directory', backupDir, '--json'], {timeoutMs: 90_000});
  assert.equal(backup.status, 0, backup.stderr);
  const backupInfo = backup.json();
  assert.equal(backupInfo.created, true);
  assert.match(backupInfo.sha256, /^[a-f0-9]{64}$/);
  assert.equal(await fsp.realpath(path.dirname(backupInfo.path)), await fsp.realpath(backupDir));
  const backupContents = await fsp.readFile(backupInfo.path, 'utf8');
  assert.equal(sha256Hex(backupContents), backupInfo.sha256);
  const snapshot = JSON.parse(backupContents);
  assert.equal(snapshot.sha256, backupInfo.snapshot_sha256);

  const restoredDir = path.join(f.dir, 'restored-state');
  const missingConfirmation = await cli(f, ['memory', 'restore', '--input', backupInfo.path, '--destination', restoredDir, '--json']);
  assert.equal(missingConfirmation.status, 2);
  await assert.rejects(fsp.stat(restoredDir), {code: 'ENOENT'});

  const restore = await cli(f, ['memory', 'restore', '--input', backupInfo.path, '--destination', restoredDir, '--yes', '--json']);
  assert.equal(restore.status, 0, restore.stderr);
  assert.equal(restore.json().integrity_issues, 0);
  const restored = new ProjectMemory(restoredDir);
  assert.equal((await restored.getMission('project-a', 'mission-a')).goal, 'backup cli');
  assert.equal((await restored.readJournal('project-a', 'mission-a')).events[0].type, 'before_backup');
  assert.equal((await source.readJournal('project-a', 'mission-a')).events[0].type, 'before_backup');

  const secondBackup = await cli(f, ['memory', 'backup', '--directory', backupDir, '--json']);
  assert.equal(secondBackup.status, 0, secondBackup.stderr);
  assert.notEqual(secondBackup.json().path, backupInfo.path);

  const tampered = JSON.parse(await fsp.readFile(backupInfo.path, 'utf8'));
  tampered.payload.entries[0].content += 'tampered';
  const tamperedFile = path.join(backupDir, 'tampered.json');
  await fsp.writeFile(tamperedFile, JSON.stringify(tampered));
  const tamperedTarget = path.join(f.dir, 'tampered-restore');
  const refused = await cli(f, ['memory', 'restore', '--input', tamperedFile, '--destination', tamperedTarget, '--yes', '--json']);
  assert.equal(refused.status, 1);
  await assert.rejects(fsp.stat(tamperedTarget), {code: 'ENOENT'});
});

test('SQLite memory backup can be restored into a verified filesystem rollback profile', {
  skip: !sqliteAvailable && 'node:sqlite requires --experimental-sqlite on Node 22.5-22.12 and 23.0-23.3'
}, async t => {
  const f = await fixture(t);
  await fsp.mkdir(f.state, {recursive: true});
  const {SQLiteMemory} = await import('../src/sqlite-memory.js');
  const sqlite = new SQLiteMemory(path.join(f.state, 'memory.sqlite'));
  await sqlite.startMission('rollback-project', 'rollback-mission', {goal: 'verify portable SQLite rollback'});
  await sqlite.appendEvent('rollback-project', 'rollback-mission', 'post-upgrade-write', {revision: 'sqlite-only'});
  await sqlite.recordCheckpoint('rollback-project', 'rollback-mission', {summary: 'checkpoint after SQLite writes'});
  await sqlite.recordUsage('rollback-project', 'rollback-mission', {
    usage_id: 'rollback-usage-1', schema: 1, at: '2026-12-14T12:00:00.000Z', provider: 'local', model: 'rollback-fixture',
    role: 'worker', status: 'success', input_tokens: 3, output_tokens: 2, total_tokens: 5,
    estimated_cost_usd: 0.001, cost_source: 'configured_price'
  });
  await sqlite.updateProviderStatus('rollback-fixture', current => ({...current, healthy: true, verified_at: '2026-12-14T12:00:00.000Z'}));
  assert.deepEqual(sqlite.inspectIntegrity().issues, []);
  assert.equal((await sqlite.exportSnapshot()).source.adapter, 'sqlite-wal-prototype');
  await fsp.stat(path.join(f.state, 'memory.sqlite-wal'));
  await fsp.stat(path.join(f.state, 'memory.sqlite-shm'));

  const backupDir = path.join(f.dir, 'sqlite-portable-backups');
  await fsp.mkdir(backupDir);
  const backup = await cli(f, ['memory', 'backup', '--directory', backupDir, '--json'], {env: {DZ23_MEMORY_STORE: 'sqlite-wal'}});
  sqlite.close();
  assert.equal(backup.status, 0, `${backup.stderr}\n${backup.stdout}`);
  assert.equal(backup.json().adapter, 'sqlite-wal-prototype');
  const sqliteSnapshot = JSON.parse(await fsp.readFile(backup.json().path, 'utf8'));
  assert.equal(sqliteSnapshot.source.adapter, 'sqlite-wal-prototype');

  const rollbackDir = path.join(f.dir, 'filesystem-rollback-state');
  const restored = await cli(f, ['memory', 'restore', '--input', backup.json().path, '--destination', rollbackDir, '--yes', '--json'], {
    env: {DZ23_MEMORY_STORE: 'filesystem'}
  });
  assert.equal(restored.status, 0, restored.stderr);
  assert.equal(restored.json().integrity_issues, 0);
  await assert.rejects(fsp.stat(path.join(rollbackDir, 'memory.sqlite')), {code: 'ENOENT'});

  const filesystem = new ProjectMemory(rollbackDir);
  assert.equal((await filesystem.getMission('rollback-project', 'rollback-mission')).goal, 'verify portable SQLite rollback');
  const events = (await filesystem.readJournal('rollback-project', 'rollback-mission')).events;
  assert.deepEqual(events.map(event => [event.type, event.payload.revision]), [['post-upgrade-write', 'sqlite-only']]);
  assert.equal((await filesystem.listMissions('rollback-project')).length, 1);
  assert.equal((await filesystem.usageRecords('rollback-project', 'rollback-mission')).length, 1);
  const checkpointDir = path.join(rollbackDir, 'projects', 'rollback-project', 'missions', 'rollback-mission', 'checkpoints');
  const checkpointFiles = await fsp.readdir(checkpointDir);
  assert.equal(checkpointFiles.length, 1);
  assert.equal(JSON.parse(await fsp.readFile(path.join(checkpointDir, checkpointFiles[0]), 'utf8')).summary, 'checkpoint after SQLite writes');
  assert.equal((await filesystem.getDailyUsage('2026-12-14')).calls, 1);
  assert.equal((await filesystem.getProviderStatus()).providers['rollback-fixture'].healthy, true);
  assert.deepEqual((await filesystem.inspectIntegrity()).issues, []);

  const reopened = await cli({...f, state: rollbackDir, env: {...f.env, DZ23_STATE_DIR: rollbackDir, DZ23_MEMORY_STORE: 'filesystem'}}, ['missions', 'show', 'rollback-project', 'rollback-mission', '--json']);
  assert.equal(reopened.status, 0, reopened.stderr);
  assert.equal(reopened.json().state.goal, 'verify portable SQLite rollback');

  const original = new SQLiteMemory(path.join(f.state, 'memory.sqlite'));
  assert.equal(original.db.prepare('PRAGMA user_version').get().user_version, 8);
  assert.equal((await original.getMission('rollback-project', 'rollback-mission')).goal, 'verify portable SQLite rollback');
  original.close();
});

test('memory backup refuses the active state path and restore refuses an existing target', async t => {
  const f = await fixture(t);
  const source = new ProjectMemory(f.state);
  await source.startMission('project-a', 'mission-a');
  const nested = path.join(f.state, 'backups');
  await fsp.mkdir(nested, {recursive: true});
  const unsafeBackup = await cli(f, ['memory', 'backup', '--directory', nested, '--json']);
  assert.equal(unsafeBackup.status, 2);
  assert.match(unsafeBackup.json().error.message, /outside the active state directory/);

  const backupDir = path.join(f.dir, 'backups');
  await fsp.mkdir(backupDir);
  const backup = await cli(f, ['memory', 'backup', '--directory', backupDir, '--json']);
  assert.equal(backup.status, 0, backup.stderr);
  const occupiedTarget = path.join(f.dir, 'occupied-state');
  await fsp.mkdir(occupiedTarget);
  const existingTarget = await cli(f, ['memory', 'restore', '--input', backup.json().path, '--destination', occupiedTarget, '--yes', '--json']);
  assert.equal(existingTarget.status, 2);
  assert.match(existingTarget.json().error.message, /already exists/);
});

test('memory restore can recover into a new path when the configured state directory is missing', async t => {
  const f = await fixture(t);
  const source = new ProjectMemory(f.state);
  await source.startMission('project-a', 'mission-a', {goal: 'recover after state loss'});
  await source.appendEvent('project-a', 'mission-a', 'before_loss');
  const backupDir = path.join(f.dir, 'backups');
  await fsp.mkdir(backupDir);
  const backup = await cli(f, ['memory', 'backup', '--directory', backupDir, '--json'], {timeoutMs: 90_000});
  assert.equal(backup.status, 0, backup.stderr);

  await source.appendEvent('project-a', 'mission-a', 'after_backup', {value: 'must not be restored'});
  await fsp.rm(f.state, {recursive: true});
  const restoredDir = path.join(f.dir, 'recovered-state');
  const restore = await cli(f, ['memory', 'restore', '--input', backup.json().path, '--destination', restoredDir, '--yes', '--json'], {timeoutMs: 90_000});
  assert.equal(restore.status, 0, restore.stderr);
  const recovered = new ProjectMemory(restoredDir);
  assert.equal((await recovered.getMission('project-a', 'mission-a')).goal, 'recover after state loss');
  const recoveredEvents = (await recovered.readJournal('project-a', 'mission-a')).events.map(event => event.type);
  assert.deepEqual(recoveredEvents, ['before_loss']);
});

test('token hash reads stdin and prints only the digest', async t => {
  const f = await fixture(t);
  const out = await cli(f, ['token', 'hash', '--json'], {input: `${TOKEN}\n`});
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(out.json(), {sha256: sha256Hex(TOKEN)});
  assert.equal(out.stdout.includes(TOKEN), false);
  assert.equal((await cli(f, ['token', 'hash'], {input: ''})).status, 2);
});

test('usage errors, version and help', async t => {
  const f = await fixture(t);
  assert.equal((await cli(f, ['missions', 'wat'])).status, 2);
  assert.equal((await cli(f, ['doctor', '--bogus'])).status, 2);
  assert.equal((await cli(f, ['config'])).status, 2);
  const version = await cli(f, ['--version', '--json']);
  assert.deepEqual([version.status, version.json().version], [0, JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8')).version]);
  assert.match((await cli(f, ['help'])).stdout, /Exit codes: 0 ok, 1 problems found, 2 usage error, 78 configuration error/);
});
