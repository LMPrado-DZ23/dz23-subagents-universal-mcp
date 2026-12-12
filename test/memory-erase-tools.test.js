import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {stack} from './helpers-410.js';
import {activateMemoryErasureGuard, clearMemoryErasureGuard} from '../src/memory-erasure-guard.js';
import {recoverConfirmedMemoryErasureOperation, recoverConfirmedMemoryErasures} from '../src/memory-erasure-recovery.js';
import {listRecoverableMemoryErasureGuards} from '../src/memory-erasure-guard.js';
import {recoverConfirmedMemoryErasures as recoverStoreErasure} from '../src/memory-erasure-recovery.js';

const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const sqliteBuiltinReady = nodeMajor > 23 || (nodeMajor === 23 && nodeMinor >= 4) || (nodeMajor === 22 && nodeMinor >= 13);
const sqliteTest = (name, fn) => !sqliteBuiltinReady
  ? test(name, {skip: 'node:sqlite requires Node 22.13+ or 24+'}, fn)
  : test(name, fn);

const scopes = {scopes: new Set(['memory:read', 'memory:erase'])};

test('MCP erasure requires a scoped one-use preview challenge and rewrites configured backups', async t => {
  const backupDir = path.join((await import('node:os')).tmpdir(), `dz23-erase-tool-${process.pid}-${Date.now()}`);
  t.after(() => fs.rm(backupDir, {recursive: true, force: true}));
  const s = await stack(t, {cfg: {memoryBackupDir: backupDir}});
  await s.memory.initProject('alpha');
  await s.memory.startMission('alpha', 'remove', {goal: 'fixture to erase'});
  await s.memory.appendEvent('alpha', 'remove', 'fixture', {private_fixture: true});
  await s.memory.startMission('alpha', 'keep', {goal: 'preserve'});
  await fs.mkdir(backupDir, {recursive: true});
  await fs.writeFile(path.join(backupDir, 'memory-fixture.json'), JSON.stringify(await s.memory.exportSnapshot()));

  const preview = await s.tool('memory_erase_preview', {project_id: 'alpha', mission_id: 'remove'}, scopes);
  assert.equal(preview.blocked, false);
  const confirmed = await s.tool('memory_erase_confirm', {project_id: 'alpha', mission_id: 'remove', challenge: preview.challenge}, scopes);
  assert.equal(confirmed.erased, true);
  assert.equal(confirmed.audit_recorded, true);
  const audit = await fs.readFile(path.join(s.stateDir, 'audit', 'events.jsonl'), 'utf8');
  assert.match(audit, /memory\.erasure\.completed/);
  assert.equal(audit.includes('"alpha"'), false, 'erasure audit does not retain the erased project id');
  assert.equal(audit.includes('"remove"'), false, 'erasure audit does not retain the erased mission id');
  assert.equal(audit.includes('target_digest'), false, 'a hash of a low-entropy project id would still be guessable');
  assert.equal(await s.memory.getMission('alpha', 'remove'), null);
  assert.equal((await s.memory.getMission('alpha', 'keep')).goal, 'preserve');
  const backup = JSON.parse(await fs.readFile(path.join(backupDir, 'memory-fixture.json'), 'utf8'));
  assert.equal(backup.payload.entries.some(entry => entry.path.startsWith('projects/alpha/missions/remove/')), false);
  const reused = await s.tool('memory_erase_confirm', {project_id: 'alpha', mission_id: 'remove', challenge: preview.challenge}, scopes);
  assert.equal(reused.error.code, 'memory_erasure_challenge_invalid');
});

test('MCP erasure blocks active lease and spends the preview challenge', async t => {
  const s = await stack(t);
  await s.memory.initProject('alpha');
  await s.memory.startMission('alpha', 'busy');
  const lease = await s.tool('mission_claim', {project_id: 'alpha', mission_id: 'busy', identity: 'fixture'});
  const preview = await s.tool('memory_erase_preview', {project_id: 'alpha'}, scopes);
  assert.equal(preview.blocked, true);
  const blocked = await s.tool('memory_erase_confirm', {project_id: 'alpha', challenge: preview.challenge}, scopes);
  assert.equal(blocked.error.code, 'memory_erasure_active_work');
  await s.tool('mission_release', {project_id: 'alpha', mission_id: 'busy', token: lease.token});
  const retry = await s.tool('memory_erase_confirm', {project_id: 'alpha', challenge: preview.challenge}, scopes);
  assert.equal(retry.error.code, 'memory_erasure_challenge_invalid');
  assert.ok(await s.memory.getProject('alpha'));
});

test('mission_start is serialized behind and refused by a project erasure guard', async t => {
  const s = await stack(t);
  await s.memory.initProject('alpha');
  await s.memory.startMission('alpha', 'existing');
  const marker = await activateMemoryErasureGuard(s.memory, 'alpha');
  try {
    const result = await s.tool('mission_start', {project_id: 'alpha', mission_id: 'new-work', goal: 'should not start'});
    assert.equal(result.error.code, 'memory_erasure_in_progress');
    assert.equal(await s.memory.getMission('alpha', 'new-work'), null);
    const claim = await s.tool('mission_claim', {project_id: 'alpha', mission_id: 'existing', identity: 'other-worker'});
    assert.equal(claim.error.code, 'memory_erasure_in_progress');
    await assert.rejects(s.memory.updateMission('alpha', 'existing', {goal: 'must stay blocked'}),
      error => error.code === 'memory_erasure_in_progress');
    await assert.rejects(s.memory.appendEvent('alpha', 'existing', 'late-write', {value: 'blocked'}),
      error => error.code === 'memory_erasure_in_progress');
    await assert.rejects(s.memory.initProject('alpha', {summary: 'must stay blocked'}),
      error => error.code === 'memory_erasure_in_progress');
  } finally { await clearMemoryErasureGuard(marker); }
});

test('mission_start cannot enter the gap between erasure revalidation and primary-store erase', async t => {
  const s = await stack(t);
  await s.memory.initProject('alpha');
  const preview = await s.tool('memory_erase_preview', {project_id: 'alpha'}, scopes);
  let entered;
  const eraseEntered = new Promise(resolve => { entered = resolve; });
  let continueErase;
  const eraseGate = new Promise(resolve => { continueErase = resolve; });
  t.after(() => continueErase());
  const originalErase = s.memory.eraseProject.bind(s.memory);
  s.memory.eraseProject = async (...args) => {
    entered();
    await eraseGate;
    return originalErase(...args);
  };

  const confirmation = s.tool('memory_erase_confirm', {project_id: 'alpha', challenge: preview.challenge}, scopes);
  await eraseEntered;
  const startScopes = {scopes: new Set([...scopes.scopes, 'mission:control', 'memory:write', 'delegate:execute'])};
  const concurrentStart = await s.tool('mission_start', {project_id: 'alpha', mission_id: 'racing', goal: 'must remain blocked'}, startScopes);
  assert.equal(concurrentStart.error?.code, 'memory_erasure_in_progress', JSON.stringify(concurrentStart));
  assert.equal(await s.memory.getMission('alpha', 'racing'), null);
  continueErase();
  const erased = await confirmation;
  assert.equal(erased.erased, true);
  assert.equal(await s.memory.getProject('alpha'), null);
});

test('restart recovery finishes a confirmed erase after backups were rewritten but before primary memory was erased', async t => {
  const backupDir = path.join((await import('node:os')).tmpdir(), `dz23-erase-restart-${process.pid}-${Date.now()}`);
  t.after(() => fs.rm(backupDir, {recursive: true, force: true}));
  const s = await stack(t, {cfg: {memoryBackupDir: backupDir}});
  await s.memory.initProject('alpha');
  await s.memory.startMission('alpha', 'remove', {goal: 'recovery fixture'});
  await s.memory.appendEvent('alpha', 'remove', 'fixture', {secret_fixture: 'remove after restart'});
  await fs.mkdir(backupDir, {recursive: true});
  const backupFile = path.join(backupDir, 'memory-before-crash.json');
  await fs.writeFile(backupFile, JSON.stringify(await s.memory.exportSnapshot()));

  const markerPath = await activateMemoryErasureGuard(s.memory, 'alpha', undefined, backupDir);
  const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
  await fs.writeFile(markerPath, JSON.stringify({...marker, process_started_at: '2000-01-01T00:00:00.000Z'}));
  // Model a process stop at the vulnerable boundary: the operation is guarded, but primary data remains.
  await fs.writeFile(backupFile, JSON.stringify((await import('../src/memory-erasure-snapshot.js'))
    .eraseFromPortableMemorySnapshot(JSON.parse(await fs.readFile(backupFile, 'utf8')), {projectId: 'alpha'}).snapshot));

  const recovered = await recoverConfirmedMemoryErasures(s.memory, backupDir);
  assert.deepEqual(recovered, {recovered: 1});
  assert.equal(await s.memory.getProject('alpha'), null);
  const backup = JSON.parse(await fs.readFile(backupFile, 'utf8'));
  assert.equal(backup.payload.entries.some(entry => entry.path.startsWith('projects/alpha/')), false);
  const audit = await fs.readFile(path.join(s.stateDir, 'audit', 'events.jsonl'), 'utf8');
  assert.match(audit, /"event":"memory\.erasure\.completed"/);
  assert.match(audit, /"recovered_after_restart":true/);
  assert.match(audit, new RegExp(`"operation_id":"${marker.operation_id}"`));
  await assert.rejects(fs.access(markerPath), error => error.code === 'ENOENT');
});

test('restart recovery records audit when process stopped after primary erase but before completion audit', async t => {
  const s = await stack(t);
  await s.memory.initProject('alpha');
  await s.memory.startMission('alpha', 'remove', {goal: 'already erased before recovery'});
  const markerPath = await activateMemoryErasureGuard(s.memory, 'alpha');
  const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
  await s.memory.eraseProject('alpha');
  assert.equal(await s.memory.getProject('alpha'), null);
  await fs.writeFile(markerPath, JSON.stringify({...marker, process_started_at: '2000-01-01T00:00:00.000Z'}));

  const recovered = await recoverConfirmedMemoryErasures(s.memory);
  assert.deepEqual(recovered, {recovered: 1});
  const audit = await fs.readFile(path.join(s.stateDir, 'audit', 'events.jsonl'), 'utf8');
  assert.match(audit, /memory\.erasure\.completed/);
  assert.match(audit, /"recovered_after_restart":true/);
  assert.match(audit, new RegExp(`"operation_id":"${marker.operation_id}"`));
  assert.equal(audit.includes('"alpha"'), false, 'recovery audit does not reintroduce the erased project id');
  assert.equal(audit.includes('target_digest'), false, 'recovery audit does not add a guessable target hash');
  await assert.rejects(fs.access(markerPath), error => error.code === 'ENOENT');
});

test('a primary-store failure after backup rewrite remains guarded and recovers on restart', async t => {
  const backupDir = path.join((await import('node:os')).tmpdir(), `dz23-erase-primary-failure-${process.pid}-${Date.now()}`);
  t.after(() => fs.rm(backupDir, {recursive: true, force: true}));
  const s = await stack(t, {cfg: {memoryBackupDir: backupDir}});
  await s.memory.initProject('alpha');
  await s.memory.startMission('alpha', 'remove', {goal: 'primary failure fixture'});
  await fs.mkdir(backupDir, {recursive: true});
  const backupFile = path.join(backupDir, 'memory-before-failure.json');
  await fs.writeFile(backupFile, JSON.stringify(await s.memory.exportSnapshot()));
  const eraseProject = s.memory.eraseProject.bind(s.memory);
  s.memory.eraseProject = async () => { throw Object.assign(new Error('synthetic storage failure'), {code: 'memory_integrity'}); };

  const preview = await s.tool('memory_erase_preview', {project_id: 'alpha'}, scopes);
  const failed = await s.tool('memory_erase_confirm', {project_id: 'alpha', challenge: preview.challenge}, scopes);
  assert.equal(failed?.error?.code, 'memory_erasure_partial', JSON.stringify(failed));
  assert.ok(await s.memory.getProject('alpha'));
  const rewritten = JSON.parse(await fs.readFile(backupFile, 'utf8'));
  assert.equal(rewritten.payload.entries.some(entry => entry.path.startsWith('projects/alpha/')), false);
  const guardDirectory = path.join(s.stateDir, 'erasures');
  const markerPath = path.join(guardDirectory, (await fs.readdir(guardDirectory)).find(name => name.startsWith('active-')));
  assert.ok(JSON.parse(await fs.readFile(markerPath, 'utf8')).operation_id);

  s.memory.eraseProject = eraseProject;
  const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
  await fs.writeFile(markerPath, JSON.stringify({...marker, process_started_at: '2000-01-01T00:00:00.000Z'}));
  assert.deepEqual(await recoverConfirmedMemoryErasures(s.memory, backupDir), {recovered: 1});
  assert.equal(await s.memory.getProject('alpha'), null);
});

test('restart recovery keeps a confirmed erase blocked if its configured backup path changed', async t => {
  const s = await stack(t);
  await s.memory.initProject('alpha');
  await s.memory.startMission('alpha', 'keep', {goal: 'must remain until recovery can verify backups'});
  const originalBackupDir = path.join(s.root, 'original-backups');
  const markerPath = await activateMemoryErasureGuard(s.memory, 'alpha', undefined, originalBackupDir);
  const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
  await fs.writeFile(markerPath, JSON.stringify({...marker, process_started_at: '2000-01-01T00:00:00.000Z'}));

  await assert.rejects(recoverConfirmedMemoryErasures(s.memory, path.join(s.root, 'different-backups')),
    error => error.code === 'memory_erasure_recovery_configuration_mismatch');
  assert.ok(await s.memory.getProject('alpha'));
  assert.ok(await fs.readFile(markerPath, 'utf8'));
});

test('recovery revalidates its marker under the lease lock before deleting a reused project id', async t => {
  const s = await stack(t);
  await s.memory.initProject('alpha');
  await s.memory.startMission('alpha', 'old');
  const markerPath = await activateMemoryErasureGuard(s.memory, 'alpha');
  const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
  await fs.writeFile(markerPath, JSON.stringify({...marker, process_started_at: '2000-01-01T00:00:00.000Z'}));
  const [staleOperation] = await listRecoverableMemoryErasureGuards(s.memory);
  assert.ok(staleOperation);

  // Another recovery can finish and release the guard before a queued recovery takes its lease lock.
  await fs.rm(markerPath);
  await s.memory.startMission('alpha', 'new-after-completion');
  const recovered = await recoverConfirmedMemoryErasureOperation(s.memory, null, staleOperation);
  assert.equal(recovered, false);
  assert.ok(await s.memory.getMission('alpha', 'new-after-completion'));
  assert.ok(await s.memory.getProject('alpha'));
});

sqliteTest('public MCP erasure uses SQLite transactionally and preserves other projects', async t => {
  const s = await stack(t, {cfg: {memoryStore: 'sqlite-wal'}});
  assert.equal(s.memory.storeType, 'sqlite-wal-prototype');
  await s.memory.initProject('alpha');
  await s.memory.startMission('alpha', 'remove', {goal: 'erase this mission'});
  await s.memory.appendEvent('alpha', 'remove', 'fixture', {value: 'removed'});
  await s.memory.checkpoint('alpha', 'remove', {tests: {passed: ['fixture']}});
  await s.memory.startMission('alpha', 'keep', {goal: 'project scope will erase this too'});
  await s.memory.initProject('beta');
  await s.memory.startMission('beta', 'keep', {goal: 'preserve neighbor'});

  const preview = await s.tool('memory_erase_preview', {project_id: 'alpha'}, scopes);
  const erased = await s.tool('memory_erase_confirm', {project_id: 'alpha', challenge: preview.challenge}, scopes);
  assert.equal(erased.scope, 'project');
  assert.equal(erased.removed_missions, 2);
  assert.ok(erased.removed_entries >= 4);
  assert.equal(await s.memory.getProject('alpha'), null);
  assert.deepEqual(await s.memory.listMissions('beta'), ['keep']);
});

sqliteTest('SQLite startup recovery completes a guarded mission erase and writes audit before clearing the marker', async t => {
  const s = await stack(t, {cfg: {memoryStore: 'sqlite-wal'}});
  await s.memory.initProject('alpha');
  await s.memory.startMission('alpha', 'remove');
  await s.memory.startMission('alpha', 'keep');
  const markerPath = await activateMemoryErasureGuard(s.memory, 'alpha', 'remove');
  const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
  await fs.writeFile(markerPath, JSON.stringify({...marker, process_started_at: '2000-01-01T00:00:00.000Z'}));

  assert.deepEqual(await recoverStoreErasure(s.memory, null), {recovered: 1});
  assert.equal(await s.memory.getMission('alpha', 'remove'), null);
  assert.ok(await s.memory.getMission('alpha', 'keep'));
  const audit = await fs.readFile(path.join(s.stateDir, 'audit', 'events.jsonl'), 'utf8');
  assert.match(audit, /"recovered_after_restart":true/);
  await assert.rejects(fs.access(markerPath), error => error.code === 'ENOENT');
});
