import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
let SQLiteMemory;
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const sqliteBuiltinReady = nodeMajor > 23 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13);
if (sqliteBuiltinReady) ({SQLiteMemory} = await import('../src/sqlite-memory.js'));
const sqliteTest = (name, fn) => !sqliteBuiltinReady
  ? test(name, {skip: 'node:sqlite requires --experimental-sqlite on Node 22.5-22.12 and 23.0-23.3'}, fn)
  : test(name, fn);

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-sqlite-memory-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return path.join(dir, 'memory.sqlite');
}

function runWorker(file, count) {
  const source = `
    import {SQLiteMemory} from ${JSON.stringify(new URL('../src/sqlite-memory.js', import.meta.url).href)};
    const memory = new SQLiteMemory(process.argv[1], {busyTimeoutMs: 15000});
    for (let i = 0; i < Number(process.argv[2]); i++) await memory.appendEvent('p', 'm', 'worker', {i});
    memory.close();
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, file, String(count)], {stdio: 'ignore'});
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`SQLite worker exited ${code}`)));
  });
}

function runFreshWorker(file) {
  const source = `
    import {SQLiteMemory} from ${JSON.stringify(new URL('../src/sqlite-memory.js', import.meta.url).href)};
    const memory = new SQLiteMemory(process.argv[1], {busyTimeoutMs: 15000});
    await memory.startMission('fresh', 'm');
    await memory.appendEvent('fresh', 'm', 'initialized');
    memory.close();
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, file], {stdio: ['ignore', 'ignore', 'pipe']});
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-2000); });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`SQLite initializer exited ${code}: ${stderr}`)));
  });
}

sqliteTest('SQLite prototype matches basic project and mission memory behavior across reopen', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  const project = await memory.initProject('sample', {summary: 'basic parity'});
  const mission = await memory.startMission('sample', 'run-1', {goal: 'persist'});
  assert.equal(project.project_id, 'sample');
  assert.equal((await memory.getProject('sample')).summary, 'basic parity');
  assert.equal((await memory.getMission('sample', 'run-1')).goal, 'persist');
  await memory.updateMission('sample', 'run-1', {summary: 'updated'});
  await memory.appendEvent('sample', 'run-1', 'started', {source: 'test'});
  assert.equal(mission.status, 'active');
  assert.equal(memory.db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.equal(memory.db.prepare('PRAGMA user_version').get().user_version, 1);
  memory.close();

  const reopened = new SQLiteMemory(file);
  assert.equal((await reopened.getMission('sample', 'run-1')).summary, 'updated');
  const journal = await reopened.readJournal('sample', 'run-1');
  assert.equal(journal.events[0].type, 'started');
  assert.deepEqual(Object.keys(journal).sort(), ['events', 'invalid_lines', 'last_seq']);
  assert.equal(reopened.db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
  reopened.close();
});

sqliteTest('SQLite transactions roll back and foreign keys reject orphan missions', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file);
  assert.throws(() => memory.transaction(() => {
    memory.db.prepare('INSERT INTO projects(project_id, data) VALUES (?, ?)').run('transient', '{}');
    throw new Error('rollback');
  }), /rollback/);
  assert.equal(await memory.getProject('transient'), null);
  assert.throws(() => memory.db.prepare('INSERT INTO missions(project_id, mission_id, data) VALUES (?, ?, ?)').run('missing', 'm', '{}'), /FOREIGN KEY/);
  memory.close();
});

sqliteTest('case-insensitive identifier aliases match filesystem validation', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file, {caseInsensitive: true});
  await memory.startMission('Project', 'Mission');
  await assert.rejects(memory.startMission('project', 'other'), error => error.code === 'invalid_request');
  await assert.rejects(memory.startMission('Project', 'mission'), error => error.code === 'invalid_request');
  await assert.rejects(memory.getMission('PROJECT', 'Mission'), error => error.code === 'invalid_request');
  memory.close();
});

sqliteTest('two processes can initialize a new schema concurrently', async t => {
  const file = await fixture(t);
  await Promise.all([runFreshWorker(file), runFreshWorker(file)]);
  const reopened = new SQLiteMemory(file);
  const journal = await reopened.readJournal('fresh', 'm', 10);
  assert.equal(journal.events.length, 2);
  assert.deepEqual(journal.events.map(event => event.seq), [1, 2]);
  reopened.close();
});

sqliteTest('separate processes can append events without sequence collisions', async t => {
  const file = await fixture(t);
  const memory = new SQLiteMemory(file, {busyTimeoutMs: 15000});
  await memory.startMission('p', 'm');
  memory.close();
  await Promise.all([runWorker(file, 20), runWorker(file, 20)]);
  const reopened = new SQLiteMemory(file);
  const events = (await reopened.readJournal('p', 'm', 100)).events;
  assert.equal(events.length, 40);
  assert.deepEqual(events.map(event => event.seq), Array.from({length: 40}, (_, index) => index + 1));
  reopened.close();
});
