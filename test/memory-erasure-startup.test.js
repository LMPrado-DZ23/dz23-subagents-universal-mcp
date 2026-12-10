import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ProjectMemory} from '../src/memory.js';
import {startMemoryBackupScheduler} from '../src/memory-backup-scheduler.js';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));

function childProcess(args, env) {
  const child = spawn(process.execPath, args, {cwd: repoRoot, env, stdio: ['pipe', 'pipe', 'pipe']});
  let output = '';
  const waiters = [];
  child.stdout.on('data', chunk => {
    output += chunk.toString();
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (output.includes(waiters[i].text)) {
        clearTimeout(waiters[i].timer);
        waiters[i].resolve(output);
        waiters.splice(i, 1);
      }
    }
  });
  child.stderr.on('data', chunk => {
    output += chunk.toString();
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (output.includes(waiters[i].text)) {
        clearTimeout(waiters[i].timer);
        waiters[i].resolve(output);
        waiters.splice(i, 1);
      }
    }
  });
  child.on('error', error => {
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  });
  const closed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({code, signal}));
  });
  return {
    child,
    output: () => output,
    waitFor(text, timeoutMs = 20_000) {
      if (output.includes(text)) return Promise.resolve(output);
      return new Promise((resolve, reject) => {
        const waiter = {text, resolve, reject, timer: setTimeout(() => {
          waiters.splice(waiters.indexOf(waiter), 1);
          reject(new Error(`Timed out waiting for child output ${JSON.stringify(text)}; received: ${output}`));
        }, timeoutMs)};
        waiters.push(waiter);
      });
    },
    closed
  };
}

function cleanChildEnv(stateDir, backupDir) {
  const env = {DZ23_STATE_DIR: stateDir, DZ23_MEMORY_BACKUP_DIR: backupDir, DZ23_LOG_LEVEL: 'info', DZ23_SHUTDOWN_GRACE_MS: '0'};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

test('real server startup recovers a confirmed erase after its owner process dies', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erasure-real-startup-'));
  t.after(() => fs.rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 50}));
  const stateDir = path.join(root, 'state');
  const backupDir = path.join(root, 'backups');
  const memory = new ProjectMemory(stateDir);
  await memory.initProject('erase-startup-target', {summary: 'remove this project'});
  await memory.initProject('erase-startup-neighbor', {summary: 'preserve this project'});
  const backup = startMemoryBackupScheduler({memory, directory: backupDir, intervalMs: 60_000, logger: {info() {}, warn() {}, error() {}}});
  try { await backup.backupOnce(); }
  finally { await backup.stop(); }

  const writerSource = `
    import {ProjectMemory} from ${JSON.stringify(new URL('../src/memory.js', import.meta.url).href)};
    import {activateMemoryErasureGuard} from ${JSON.stringify(new URL('../src/memory-erasure-guard.js', import.meta.url).href)};
    const memory = new ProjectMemory(process.env.DZ23_STATE_DIR);
    await activateMemoryErasureGuard(memory, 'erase-startup-target', undefined, process.env.DZ23_MEMORY_BACKUP_DIR,
      '123e4567-e89b-42d3-a456-426614174000');
    process.stdout.write('durable_guard_ready\\n');
    setInterval(() => {}, 60_000);
  `;
  const owner = childProcess(['--input-type=module', '-e', writerSource], cleanChildEnv(stateDir, backupDir));
  t.after(async () => { if (owner.child.exitCode === null && owner.child.signalCode === null) owner.child.kill(); await owner.closed; });
  await owner.waitFor('durable_guard_ready');
  owner.child.kill();
  await owner.closed;

  const serverUrl = new URL('../src/server.js', import.meta.url).href;
  const server = childProcess(['--input-type=module', '-e', `import {serve} from ${JSON.stringify(serverUrl)}; await serve([]);`],
    cleanChildEnv(stateDir, backupDir));
  t.after(() => { if (server.child.exitCode === null && server.child.signalCode === null) server.child.kill(); });
  try {
    const recovered = await server.waitFor('"event":"memory_confirmed_erasure_recovered"');
    assert.match(recovered, /"count":1/);
    const started = await server.waitFor('"event":"server_started"');
    assert.ok(started.indexOf('"event":"memory_confirmed_erasure_recovered"') < started.indexOf('"event":"server_started"'));
  } finally {
    server.child.kill();
    await server.closed;
  }

  const reopened = new ProjectMemory(stateDir);
  assert.deepEqual(await reopened.listProjects(), ['erase-startup-neighbor']);
  assert.equal((await reopened.getProject('erase-startup-neighbor')).summary, 'preserve this project');
  assert.equal(await reopened.getProject('erase-startup-target'), null);
  const snapshot = JSON.parse(await fs.readFile(path.join(backupDir, (await fs.readdir(backupDir)).find(name => name.endsWith('.json'))), 'utf8'));
  assert.equal(snapshot.payload.entries.some(entry => entry.path === 'projects/erase-startup-target/project.json'), false);
  assert.equal(snapshot.payload.entries.some(entry => entry.path === 'projects/erase-startup-neighbor/project.json'), true);
  const auditDir = path.join(stateDir, 'audit');
  const audit = (await Promise.all((await fs.readdir(auditDir)).map(name => fs.readFile(path.join(auditDir, name), 'utf8')))).join('\n');
  assert.match(audit, /memory\.erasure\.completed/);
  assert.deepEqual((await fs.readdir(path.join(stateDir, 'erasures'))).filter(name => name.startsWith('active-')), []);
});
