import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {claimMission, releaseMission} from '../src/coordination.js';
import {ProjectMemory} from '../src/memory.js';
import {updateMissionFenced} from '../src/mission-fencing.js';
import {appendAudit, verifyAudit} from '../src/audit-log.js';

test('mission lease blocks a different harness and releases by token', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-lease-'));
  const cfg = {stateDir:root};
  const memory = new ProjectMemory(root);
  const lease = await claimMission(cfg, {project_id:'p', mission_id:'m', identity:'claude', lease_ms:5000}, memory);
  await assert.rejects(() => claimMission(cfg, {project_id:'p', mission_id:'m', identity:'codex'}, memory), /claimed by another harness/);
  assert.equal((await memory.getMission('p', 'm')).lease_fence.epoch, lease.epoch);
  await updateMissionFenced(memory, 'p', 'm', {summary: 'owner write'}, {epoch: lease.epoch, token: lease.token});
  assert.equal((await releaseMission(cfg, {project_id:'p', mission_id:'m', identity:'claude', token:lease.token}, memory)).released, true);
  await assert.rejects(updateMissionFenced(memory, 'p', 'm', {summary: 'stale write'}, {epoch: lease.epoch, token: lease.token}), {code:'mission_lease_lost'});
  await assert.rejects(claimMission(cfg, {project_id:'p', mission_id:'m', identity:'claude', lease_token:lease.token}, memory), {code:'mission_lease_lost'});
  const next = await claimMission(cfg, {project_id:'p', mission_id:'m', identity:'codex', lease_ms:5000}, memory);
  assert.ok(next.epoch > lease.epoch);
  await assert.rejects(updateMissionFenced(memory, 'p', 'm', {summary: 'old epoch'}, {epoch: lease.epoch, token: lease.token}), {code:'mission_lease_lost'});
  await updateMissionFenced(memory, 'p', 'm', {summary: 'new owner'}, {epoch: next.epoch, token: next.token});
  assert.equal((await releaseMission(cfg, {project_id:'p', mission_id:'m', token:next.token}, memory)).released, true);
  await fs.rm(root, {recursive: true, force: true});
});

test('audit log is redacted and tamper evident', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-audit-'));
  await appendAudit(root, {tool:'delegate', prompt:'secret'}, ['secret']);
  await appendAudit(root, {tool:'workspace_read'}, []);
  assert.equal((await verifyAudit(root)).ok, true);
  const file = path.join(root, 'audit', 'events.jsonl');
  const text = await fs.readFile(file, 'utf8');
  assert.doesNotMatch(text, /secret/);
  await fs.appendFile(file, '{"tampered":true}\n');
  assert.equal((await verifyAudit(root)).ok, false);
});
