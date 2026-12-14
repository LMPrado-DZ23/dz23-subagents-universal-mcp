import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {validateMemorySnapshot} from '../src/memory-snapshot.js';
import {decodePortableFilesystemSnapshot} from '../src/memory-snapshot-filesystem.js';
import {scrubAutomaticMemoryBackups} from '../src/memory-erasure-backups.js';
import {recoverAutomaticMemoryBackupErasures, recoverAutomaticMemoryBackupErasuresUnlocked, scrubAutomaticMemoryBackupsUnlocked} from '../src/memory-erasure-backups.js';
import {withMemoryBackupLock} from '../src/memory-backup-lock.js';
import {eraseFromPortableMemorySnapshot} from '../src/memory-erasure-snapshot.js';
import {atomicJson} from '../src/fsutil.js';
import {inspectLock} from '../src/locks.js';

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
  const interruptedAutomaticBackup = '.memory-2026-12-14T12-00-00.000Z-12345678-1234-4234-8234-123456789abc.partial';
  await fs.writeFile(path.join(backupDir, interruptedAutomaticBackup), JSON.stringify(snapshot), {mode: 0o600});
  await fs.writeFile(path.join(backupDir, 'unrelated.txt'), 'keep');

  const report = await scrubAutomaticMemoryBackups(backupDir, {projectId: 'alpha', missionId: 'remove'});
  assert.deepEqual({status: report.status, seen: report.files_seen, rewritten: report.files_rewritten},
    {status: 'complete', seen: 2, rewritten: 2});
  assert.deepEqual((await fs.readdir(backupDir)).filter(name => name.endsWith('.json')).sort(), ['memory-first.json', 'memory-second.json']);
  assert.equal((await fs.readdir(backupDir)).includes(interruptedAutomaticBackup), false,
    'confirmed erasure also removes an unpublished automatic snapshot left by a crashed backup worker');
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

test('process death after the first backup replacement recovers remaining configured snapshots', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-backup-process-crash-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('alpha');
  await memory.startMission('alpha', 'remove', {goal: 'recover process interruption'});
  await memory.appendEvent('alpha', 'remove', 'crash-fixture', {secret_fixture: 'must be erased'});
  await memory.startMission('beta', 'keep', {goal: 'preserve unrelated data'});
  const original = await memory.exportSnapshot();
  const backupDir = path.join(root, 'backups');
  await fs.mkdir(backupDir);
  for (const name of ['memory-a.json', 'memory-b.json']) await fs.writeFile(path.join(backupDir, name), JSON.stringify(original));

  const source = `
    import fs from 'node:fs/promises';
    import path from 'node:path';
    const {scrubAutomaticMemoryBackupsUnlocked} = await import(${JSON.stringify(new URL('../src/memory-erasure-backups.js', import.meta.url).href)});
    const {withMemoryBackupLock} = await import(${JSON.stringify(new URL('../src/memory-backup-lock.js', import.meta.url).href)});
    await withMemoryBackupLock(path.resolve(process.argv[1]), () => scrubAutomaticMemoryBackupsUnlocked(process.argv[1], {projectId: 'alpha'}, {
      rename: async (from, to) => { await fs.rename(from, to); if (path.basename(to) === 'memory-a.json') process.exit(86); }
    }));
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source, backupDir], {stdio: ['ignore', 'ignore', 'pipe']});
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-2000); });
  t.after(() => child.kill());
  const exitCode = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`Backup erasure crash worker timed out: ${stderr}`)); }, 120_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('close', code => { clearTimeout(timeout); resolve(code); });
  });
  assert.equal(exitCode, 86, stderr);

  const firstAfterCrash = JSON.parse(await fs.readFile(path.join(backupDir, 'memory-a.json'), 'utf8'));
  const secondAfterCrash = JSON.parse(await fs.readFile(path.join(backupDir, 'memory-b.json'), 'utf8'));
  assert.equal(decodePortableFilesystemSnapshot(firstAfterCrash).some(entry => entry.path.startsWith('projects/alpha/')), false,
    'the first replacement was committed before the subprocess exited');
  assert.equal(decodePortableFilesystemSnapshot(secondAfterCrash).some(entry => entry.path.startsWith('projects/alpha/')), true,
    'the second original remains until recovery rolls its staged replacement forward');
  assert.equal((await fs.readdir(backupDir)).filter(name => name.startsWith('.dz23-erasure-pending-')).length, 1,
    'the durable recovery intent remains after process death');

  const ownerFile = path.join(backupDir, '.lock', 'owner.json');
  const owner = JSON.parse(await fs.readFile(ownerFile, 'utf8'));
  owner.updated_at = new Date(Date.now() - 31_000).toISOString();
  await fs.writeFile(ownerFile, JSON.stringify(owner));

  const recovered = await recoverAutomaticMemoryBackupErasures(backupDir);
  assert.equal(recovered.recovered, 1);
  for (const name of ['memory-a.json', 'memory-b.json']) {
    const snapshot = JSON.parse(await fs.readFile(path.join(backupDir, name), 'utf8'));
    validateMemorySnapshot(snapshot);
    const entries = decodePortableFilesystemSnapshot(snapshot);
    assert.equal(entries.some(entry => entry.path.startsWith('projects/alpha/')), false);
    assert.equal(entries.some(entry => entry.path.startsWith('projects/beta/')), true);
  }
  assert.equal((await fs.readdir(backupDir)).some(name => name.startsWith('.dz23-erasure-pending-')), false);
});

test('backup erasure does not clear its intent when an injected rename does not publish', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erase-backup-noop-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const memory = new ProjectMemory(path.join(root, 'state'));
  await memory.initProject('alpha');
  await memory.startMission('alpha', 'remove');
  const original = await memory.exportSnapshot();
  const backupDir = path.join(root, 'backups');
  await fs.mkdir(backupDir);
  const backupFile = path.join(backupDir, 'memory-a.json');
  await fs.writeFile(backupFile, JSON.stringify(original));

  await assert.rejects(withMemoryBackupLock(backupDir, () => scrubAutomaticMemoryBackupsUnlocked(backupDir, {projectId: 'alpha'}, {
    rename: async () => {}
  })), error => error.code === 'memory_erasure_partial');
  assert.equal(decodePortableFilesystemSnapshot(JSON.parse(await fs.readFile(backupFile, 'utf8')))
    .some(entry => entry.path.startsWith('projects/alpha/')), true);
  assert.equal((await fs.readdir(backupDir)).filter(name => name.startsWith('.dz23-erasure-pending-')).length, 1);

  const recovered = await recoverAutomaticMemoryBackupErasuresUnlocked(backupDir);
  assert.equal(recovered.recovered, 1);
  const repaired = JSON.parse(await fs.readFile(backupFile, 'utf8'));
  validateMemorySnapshot(repaired);
  assert.equal(decodePortableFilesystemSnapshot(repaired).some(entry => entry.path.startsWith('projects/alpha/')), false);
});

test('backup lock waits for a live owner and keeps recent ownerless locks', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-backup-lock-live-owner-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const ownerlessPath = path.join(root, 'ownerless');
  await fs.mkdir(ownerlessPath);
  assert.equal((await inspectLock(ownerlessPath)).removable, false, 'a recent ownerless lock is not removable');
  let entered;
  const firstEntered = new Promise(resolve => { entered = resolve; });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const first = withMemoryBackupLock(root, async () => { entered(); await gate; });
  await firstEntered;

  let secondEntered = false;
  const second = withMemoryBackupLock(root, async () => { secondEntered = true; });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(secondEntered, false, 'backup operations must leave an active owner\'s lock intact');
  release();
  await Promise.all([first, second]);
  assert.equal(secondEntered, true, 'the waiting operation enters after the owner releases the lock');
});
