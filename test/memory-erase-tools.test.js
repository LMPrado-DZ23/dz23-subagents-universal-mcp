import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {stack} from './helpers-410.js';
import {activateMemoryErasureGuard, clearMemoryErasureGuard} from '../src/memory-erasure-guard.js';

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
  assert.equal(audit.includes('alpha'), false, 'erasure audit stores a pseudonymous target digest, not project id');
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
  const marker = await activateMemoryErasureGuard(s.memory, 'alpha');
  try {
    const result = await s.tool('mission_start', {project_id: 'alpha', mission_id: 'new-work', goal: 'should not start'});
    assert.equal(result.error.code, 'memory_erasure_in_progress');
    assert.equal(await s.memory.getMission('alpha', 'new-work'), null);
  } finally { await clearMemoryErasureGuard(marker); }
});
