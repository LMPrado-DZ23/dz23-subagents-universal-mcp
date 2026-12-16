import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {stack, tempDir} from './helpers-410.js';

const approver = {authenticated: true, identity: 'token:approver', scopes: new Set(['sandbox:approve'])};
const executor = {authenticated: true, identity: 'token:executor', scopes: new Set(['sandbox:execute'])};
const patchText = 'diff --git a/value.txt b/value.txt\n--- a/value.txt\n+++ b/value.txt\n@@ -1 +1 @@\n-before\n+after\n';
const command = 'node -e "process.exit(0)"';
const nativeWindowsRuntimeUnavailable = process.platform === 'win32' && !process.env.DZ23_WINDOWS_JOB_ADDON_PATH;
if (nativeWindowsRuntimeUnavailable && process.env.GITHUB_ACTIONS === 'true') {
  throw new Error('Windows sandbox approval integration tests require DZ23_WINDOWS_JOB_ADDON_PATH in CI');
}
const nativeRuntimeOptions = nativeWindowsRuntimeUnavailable
  ? {skip: 'Windows Job Object addon is not built in this local environment'}
  : {};

async function setup(t) {
  const parent = await tempDir(t, 'dz23-u09-');
  const workspace = path.join(parent, 'repo');
  await fs.mkdir(workspace);
  const git = (...args) => {
    const result = spawnSync('git', args, {cwd: workspace, encoding: 'utf8', timeout: 10_000,
      env: {...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null'}});
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout;
  };
  git('init', '-q');
  git('config', 'user.name', 'DZ23 U09 fixture');
  git('config', 'user.email', 'u09@example.invalid');
  await fs.writeFile(path.join(workspace, 'value.txt'), 'before\n');
  git('add', 'value.txt');
  git('commit', '-qm', 'fixture');
  const s = await stack(t, {cfg: {workspaceRoots: [parent], sandboxEnabled: true, sandboxCommands: [command, 'node -e "process.exit(1)"'],
    sandboxMode: 'process', sandboxTimeoutMs: 10_000}});
  return {s, workspace, args: {workspace, patch: patchText, command, timeout_ms: 5000}};
}

async function approve(s, args, actor = approver, executorIdentity = executor.identity) {
  return s.tool('patch_validate_approve', {...args, executor_identity: executorIdentity}, actor);
}

test('U09: only a separate sandbox:approve actor can issue exact, short-lived approval; execution consumes it once', nativeRuntimeOptions, async t => {
  const {s, workspace, args} = await setup(t);
  const hidden = await s.rpc('tools/list');
  assert.equal(hidden.result.tools.some(tool => tool.name === 'patch_validate_approve'), true);
  const onlyExecutor = await approve(s, args, executor);
  assert.ok(onlyExecutor.rpcError, 'sandbox:execute alone cannot invoke the approval capability');
  const self = await approve(s, args, {...approver, identity: executor.identity});
  assert.equal(self.error.code, 'sandbox_approval_same_actor');
  const issued = await approve(s, args);
  assert.equal(issued.executor_identity, executor.identity);
  assert.equal(issued.approver_identity, approver.identity);
  assert.equal(issued.expires_in_seconds, 120);
  const result = await s.tool('patch_validate', {...args, approval_token: issued.approval_token}, executor);
  assert.equal(result.passed, true, JSON.stringify(result));
  assert.equal(result.mode, 'process');
  assert.equal(await fs.readFile(path.join(workspace, 'value.txt'), 'utf8'), 'before\n', 'original workspace remains unchanged');
  const replay = await s.tool('patch_validate', {...args, approval_token: issued.approval_token}, executor);
  assert.equal(replay.error.code, 'sandbox_approval_invalid');
});

test('U09: missing, expired, changed-argument, identity and scope mismatches reject before the sandbox', async t => {
  const {s, args} = await setup(t);
  const missing = await s.tool('patch_validate', args, executor);
  assert.equal(missing.rpcError?.data?.field, 'approval_token', 'the MCP contract requires an approval token before sandbox execution');

  const expired = await approve(s, args);
  const approvalFile = path.join(s.memory.root, 'patch-validate-approvals.json');
  const state = JSON.parse(await fs.readFile(approvalFile, 'utf8'));
  state.records.find(record => record.token_digest).expires_at_ms = Date.now() - 1;
  await fs.writeFile(approvalFile, JSON.stringify(state));
  const expiredResult = await s.tool('patch_validate', {...args, approval_token: expired.approval_token}, executor);
  assert.equal(expiredResult.error.code, 'sandbox_approval_invalid');

  const changed = await approve(s, args);
  const changedResult = await s.tool('patch_validate', {...args, patch: `${args.patch}#altered`, approval_token: changed.approval_token}, executor);
  assert.equal(changedResult.error.code, 'sandbox_approval_mismatch');
  for (const mutation of [
    {command: 'node -e "process.exit(1)"'}, {timeout_ms: args.timeout_ms + 1}, {workspace: path.dirname(args.workspace)}
  ]) {
    const grant = await approve(s, args);
    const denied = await s.tool('patch_validate', {...args, ...mutation, approval_token: grant.approval_token}, executor);
    assert.equal(denied.error.code, 'sandbox_approval_mismatch');
  }
  const wrongIdentity = await s.tool('patch_validate', {...args, approval_token: changed.approval_token},
    {...executor, identity: 'token:other-executor'});
  assert.equal(wrongIdentity.error.code, 'sandbox_approval_mismatch');
  const wrongScope = await s.tool('patch_validate', {...args, approval_token: changed.approval_token},
    {...executor, scopes: new Set(['sandbox:approve'])});
  assert.equal(wrongScope.rpcError?.data?.required_scopes?.includes('sandbox:execute'), true);
});

test('U09: concurrent uses of one approval allow at most one sandbox dispatch', nativeRuntimeOptions, async t => {
  const {s, args} = await setup(t);
  const issued = await approve(s, args);
  const results = await Promise.all([
    s.tool('patch_validate', {...args, approval_token: issued.approval_token}, executor),
    s.tool('patch_validate', {...args, approval_token: issued.approval_token}, executor)
  ]);
  assert.equal(results.filter(result => result.passed === true).length, 1);
  assert.equal(results.filter(result => result.error?.code === 'sandbox_approval_invalid').length, 1);
});

test('U09: approval is bound to the exact repository HEAD observed by the approver', async t => {
  const {s, workspace, args} = await setup(t);
  const issued = await approve(s, args);
  const advanced = spawnSync('git', ['-C', workspace, 'commit', '--allow-empty', '-qm', 'advance approved HEAD'], {encoding: 'utf8'});
  assert.equal(advanced.status, 0, advanced.stderr);
  const changed = await s.tool('patch_validate', {...args, approval_token: issued.approval_token}, executor);
  assert.equal(changed.error?.code, 'sandbox_approval_mismatch');
});

test('U09: approval audit records contain digests and actor metadata, never patch bytes or bearer tokens', nativeRuntimeOptions, async t => {
  const {s, args} = await setup(t);
  const issued = await approve(s, args);
  await s.tool('patch_validate', {...args, approval_token: issued.approval_token}, executor);
  const audit = await fs.readFile(path.join(s.stateDir, 'audit', 'events.jsonl'), 'utf8');
  assert.equal(audit.includes(patchText), false);
  assert.equal(audit.includes(issued.approval_token), false);
  const events = audit.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line).event)
    .filter(event => event.event === 'sandbox.patch_validate_approval');
  assert.equal(events.length, 2);
  for (const event of events) {
    assert.match(event.operation_digest, /^[a-f0-9]{64}$/);
    assert.equal(event.approver_identity, approver.identity);
    assert.equal(event.executor_identity, executor.identity);
    assert.deepEqual(event.approver_scopes, ['sandbox:approve']);
    assert.deepEqual(event.executor_scopes, ['sandbox:execute']);
    assert.equal(Object.hasOwn(event, 'patch'), false);
    assert.equal(Object.hasOwn(event, 'approval_token'), false);
  }
});
