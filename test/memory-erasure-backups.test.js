import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {validateMemorySnapshot} from '../src/memory-snapshot.js';
import {decodePortableFilesystemSnapshot} from '../src/memory-snapshot-filesystem.js';
import {scrubAutomaticMemoryBackups} from '../src/memory-erasure-backups.js';
import {recoverAutomaticMemoryBackupErasuresUnlocked} from '../src/memory-erasure-backups.js';
import {eraseFromPortableMemorySnapshot} from '../src/memory-erasure-snapshot.js';
import {atomicJson} from '../src/fsutil.js';

test('configured automatic snapshots are atomically rewritten and retained after targeted erasure', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-backups-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('alpha');
  await memory.startMission('alpha', 'remove', {goal: 'sensitive fixture'});
  await memory.appendEvent('alpha', 'remove', 'private-fixture', {content: 'remove me'});
  await memory.startMission('alpha', 'keep', {goal: 'preserve fixture'});
  const snapshot = await memory.exportSnapshot();
  const backupDir = path.join(root, 'backups');
  await fs.mkdir(backupDir);
  await fs.writeFile(path.join(backupDir, 'memory-first.json'), JSON.stringify(snapshot), {mode: 0o600});
  await fs.writeFile(path.join(backupDir, 'memory-second.json'), JSON.stringify(snapshot), {mode: 0o600});
  await fs.writeFile(path.join(backupDir, 'unrelated.txt'), 'keep');

  const report = await scrubAutomaticMemoryBackups(backupDir, {projectId: 'alpha', missionId: 'remove'});
  assert.deepEqual({status: report.status, seen: report.files_seen, rewritten: report.files_rewritten},
    {status: 'complete', seen: 2, rewritten: 2});
  assert.deepEqual((await fs.readdir(backupDir)).filter(name => name.endsWith('.json')).sort(), ['memory-first.json', 'memory-second.json']);
  assert.equal(await fs.readFile(path.join(backupDir, 'unrelated.txt'), 'utf8'), 'keep');
  for (const name of ['memory-first.json', 'memory-second.json']) {
    const rewritten = JSON.parse(await fs.readFile(path.join(backupDir, name), 'utf8'));
    validateMemorySnapshot(rewritten);
    assert.equal(rewritten.created_at, snapshot.created_at);
    const entries = decodePortableFilesystemSnapshot(rewritten);
    assert.equal(entries.some(entry => entry.path.startsWith('projects/alpha/missions/remove/')), false);
    assert.equal(entries.some(entry => entry.content.includes('remove me')), false);
    assert.equal(entries.some(entry => entry.path === 'projects/alpha/missions/keep/state.json'), true);
  }
  const repeated = await scrubAutomaticMemoryBackups(backupDir, {projectId: 'alpha', missionId: 'remove'});
  assert.equal(repeated.files_rewritten, 0);
  assert.equal((await fs.readdir(backupDir)).filter(name => name.endsWith('.json')).length, 2);
});

test('invalid configured backup aborts before replacing any valid snapshots', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-backup-invalid-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('alpha');
  await memory.startMission('alpha', 'remove');
  const snapshot = await memory.exportSnapshot();
  const backupDir = path.join(root, 'backups');
  await fs.mkdir(backupDir);
  const first = path.join(backupDir, 'memory-a.json');
  await fs.writeFile(first, JSON.stringify(snapshot));
  await fs.writeFile(path.join(backupDir, 'memory-z.json'), '{invalid');
  const before = await fs.readFile(first, 'utf8');
  await assert.rejects(scrubAutomaticMemoryBackups(backupDir, {projectId: 'alpha'}));
  assert.equal(await fs.readFile(first, 'utf8'), before);
});

test('interrupted multi-file backup rewrite rolls forward from its durable intent', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-backup-recovery-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('alpha');
  await memory.startMission('alpha', 'remove', {goal: 'recover fixture'});
  const original = await memory.exportSnapshot();
  const rewritten = eraseFromPortableMemorySnapshot(original, {projectId: 'alpha'}).snapshot;
  const backupDir = path.join(root, 'backups');
  await fs.mkdir(backupDir);
  await fs.writeFile(path.join(backupDir, 'memory-a.json'), JSON.stringify(rewritten));
  await fs.writeFile(path.join(backupDir, 'memory-b.json'), JSON.stringify(original));
  const id = '12345678-1234-4234-8234-123456789abc';
  const temporary = `.erasure-${id}.partial`;
  await fs.writeFile(path.join(backupDir, temporary), JSON.stringify(rewritten));
  await atomicJson(path.join(backupDir, `.dz23-erasure-pending-${id}.json`), {schema: 1, files: [
    {original: 'memory-a.json', temporary: `.erasure-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.partial`, sha256: rewritten.sha256},
    {original: 'memory-b.json', temporary, sha256: rewritten.sha256}
  ]});
  // The first rename happened before a simulated process crash; its temp file is gone.
  await fs.writeFile(path.join(backupDir, 'memory-a.json'), JSON.stringify(rewritten));
  const result = await recoverAutomaticMemoryBackupErasuresUnlocked(backupDir);
  assert.equal(result.recovered, 1);
  for (const name of ['memory-a.json', 'memory-b.json']) {
    const value = JSON.parse(await fs.readFile(path.join(backupDir, name), 'utf8'));
    validateMemorySnapshot(value);
    assert.equal(decodePortableFilesystemSnapshot(value).some(entry => entry.path.startsWith('projects/alpha/')), false);
  }
  assert.equal((await fs.readdir(backupDir)).some(name => name.startsWith('.dz23-erasure-pending-')), false);
});
