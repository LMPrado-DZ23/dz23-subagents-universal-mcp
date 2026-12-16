import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {atomicJson, readJson} from './fsutil.js';
import {withDirLock} from './locks.js';
import {ForbiddenError, ToolError} from './errors.js';
import {safeRepository, runGit, gitCommandComplete} from './workspace.js';

const TTL_MS = 2 * 60_000;
const MAX_RECORDS = 1000;
const FILE = 'patch-validate-approvals.json';
const LOCK = 'patch-validate-approvals-lock';

export async function patchValidationSnapshot(cfg, workspace) {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-approval-'));
  try {
    const gitConfigGlobalPath = path.join(temporary, 'gitconfig');
    await fs.writeFile(gitConfigGlobalPath, '');
    const sandboxCfg = {...cfg, gitConfigGlobalPath};
    const target = await safeRepository(sandboxCfg, workspace);
    const head = await runGit(sandboxCfg, target.toplevel, ['rev-parse', 'HEAD']);
    const revision = head.stdout.trim();
    if (!gitCommandComplete(head) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision)) {
      throw new ToolError('git_no_commits', 'the repository has no readable commit to approve against');
    }
    return {workspace: target.real, repository: target.toplevel, head: revision};
  } finally {
    await fs.rm(temporary, {recursive: true, force: true, maxRetries: 5, retryDelay: 50});
  }
}

export function patchValidationRunners({router, memory, authorizeWorkspace, resolveWorkspace, snapshotWorkspace, appendAudit, patchValidate}) {
  return {
    patch_validate_approve: async ({workspace, patch, command, timeout_ms, executor_identity}, ctx) => {
      if (!router.cfg?.sandboxCommands?.includes(command)) throw new ToolError('command_not_allowed', 'command must match one entry of DZ23_SANDBOX_COMMANDS exactly');
      const canonicalWorkspace = await authorizeWorkspace(router.cfg, ctx, workspace);
      const {real} = await resolveWorkspace(router.cfg, canonicalWorkspace);
      const workspace_snapshot = await snapshotWorkspace(router.cfg, real);
      const binding = {workspace: real, patch, command, timeout_ms, workspace_snapshot};
      const operationDigest = patchValidationDigest(binding);
      const append = fields => appendAudit(router.cfg?.stateDir, {event: 'sandbox.patch_validate_approval', action: 'issue',
        operation_digest: operationDigest, approver_identity: ctx.identity, executor_identity,
        approver_scopes: ['sandbox:approve'], executor_scopes: ['sandbox:execute'], expires_at: fields?.expires_at || null,
        outcome: fields?.outcome || 'rejected'});
      try {
        const result = await issuePatchValidationApproval(memory, binding, executor_identity, ctx);
        await append({expires_at: result.expires_at, outcome: 'approved'});
        return result;
      } catch (error) {
        await append({outcome: 'rejected'});
        throw error;
      }
    },
    patch_validate: async ({workspace, patch, command, timeout_ms, approval_token}, ctx) => {
      const canonicalWorkspace = await authorizeWorkspace(router.cfg, ctx, workspace);
      const {real} = await resolveWorkspace(router.cfg, canonicalWorkspace);
      let workspace_snapshot;
      try { workspace_snapshot = await snapshotWorkspace(router.cfg, real); }
      catch { throw new ToolError('sandbox_approval_mismatch', 'workspace no longer matches an approved patch validation request'); }
      const binding = {workspace: real, patch, command, timeout_ms, workspace_snapshot};
      let approval;
      try {
        approval = await consumePatchValidationApproval(memory, binding, approval_token, ctx);
      } catch (error) {
        await appendAudit(router.cfg?.stateDir, {event: 'sandbox.patch_validate_approval', action: 'consume',
          operation_digest: patchValidationDigest(binding), approver_identity: null, executor_identity: ctx.identity,
          approver_scopes: ['sandbox:approve'], executor_scopes: ['sandbox:execute'], expires_at: null, outcome: 'rejected'
        });
        throw error;
      }
      await appendAudit(router.cfg?.stateDir, {event: 'sandbox.patch_validate_approval', action: 'consume', ...approval, outcome: 'consumed'});
      return patchValidate(router.cfg, {workspace: real, patch, command, timeout_ms, expectedSnapshot: workspace_snapshot});
    }
  };
}

function requireActor(ctx, scope) {
  if (ctx?.authenticated !== true || typeof ctx.identity !== 'string' || !ctx.identity.startsWith('token:')) {
    throw new ForbiddenError(['authenticated_actor']);
  }
  if (!(ctx.scopes instanceof Set) || !ctx.scopes.has(scope)) throw new ForbiddenError([scope]);
}

export function patchValidationDigest({workspace, patch, command, timeout_ms, workspace_snapshot}) {
  return crypto.createHash('sha256').update(JSON.stringify([
    'dz23.patch_validate.v1', workspace, Buffer.from(patch, 'utf8').toString('base64'), command, timeout_ms,
    workspace_snapshot ?? null
  ]), 'utf8').digest('hex');
}

function storePaths(memory) {
  if (typeof memory?.root !== 'string' || !path.isAbsolute(memory.root)) {
    throw new ToolError('sandbox_approval_store_unavailable', 'Persistent approval storage is unavailable');
  }
  return {file: path.join(memory.root, FILE), lock: path.join(memory.root, LOCK)};
}

async function lockedState(memory, operation) {
  const {file, lock} = storePaths(memory);
  return withDirLock(lock, async () => {
    const state = await readJson(file, {schema: 1, records: []}, {root: memory.root});
    if (state?.schema !== 1 || !Array.isArray(state.records)) {
      throw new ToolError('sandbox_approval_store_corrupt', 'Persistent approval storage is invalid');
    }
    if (state.records.some(record => record?.schema !== 1 || !/^[a-f0-9]{64}$/.test(record.token_digest || '') ||
        !/^[a-f0-9]{64}$/.test(record.operation_digest || '') || typeof record.approver_identity !== 'string' ||
        typeof record.executor_identity !== 'string' || !Number.isSafeInteger(record.expires_at_ms) || typeof record.consumed !== 'boolean' ||
        JSON.stringify(record.approver_scopes) !== '["sandbox:approve"]' || JSON.stringify(record.executor_scopes) !== '["sandbox:execute"]')) {
      throw new ToolError('sandbox_approval_store_corrupt', 'Persistent approval storage is invalid');
    }
    const now = Date.now();
    state.records = state.records.filter(record => record.expires_at_ms > now);
    const result = await operation(state, file, now);
    await atomicJson(file, state, {durable: memory.durable});
    return result;
  });
}

export async function issuePatchValidationApproval(memory, binding, executorIdentity, ctx) {
  requireActor(ctx, 'sandbox:approve');
  if (typeof executorIdentity !== 'string' || !/^token:[A-Za-z0-9._-]{1,120}$/.test(executorIdentity)) {
    throw new ToolError('sandbox_approval_invalid_executor', 'Executor must be an authenticated scoped-token identity');
  }
  if (executorIdentity === ctx.identity) {
    throw new ToolError('sandbox_approval_same_actor', 'The approver and executor must be different identities');
  }
  const operationDigest = patchValidationDigest(binding);
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenDigest = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  const expiresAt = Date.now() + TTL_MS;
  await lockedState(memory, state => {
    if (state.records.length >= MAX_RECORDS) throw new ToolError('sandbox_approval_limit', 'Too many active patch validation approvals');
    state.records.push({schema: 1, token_digest: tokenDigest, operation_digest: operationDigest,
      approver_identity: ctx.identity, executor_identity: executorIdentity,
      approver_scopes: ['sandbox:approve'], executor_scopes: ['sandbox:execute'],
      expires_at_ms: expiresAt, consumed: false});
  });
  return {approval_token: token, operation_digest: operationDigest, approver_identity: ctx.identity,
    executor_identity: executorIdentity, approver_scopes: ['sandbox:approve'], executor_scopes: ['sandbox:execute'],
    expires_at: new Date(expiresAt).toISOString(), expires_in_seconds: TTL_MS / 1000};
}

export async function consumePatchValidationApproval(memory, binding, token, ctx) {
  requireActor(ctx, 'sandbox:execute');
  const operationDigest = patchValidationDigest(binding);
  if (typeof token !== 'string' || token.length < 32 || token.length > 128) {
    throw new ToolError('sandbox_approval_invalid', 'A valid patch validation approval is required');
  }
  const tokenDigest = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  return lockedState(memory, state => {
    const record = state.records.find(item => item.token_digest === tokenDigest);
    if (!record || record.consumed || record.expires_at_ms <= Date.now()) {
      throw new ToolError('sandbox_approval_invalid', 'Approval is missing, expired, or already consumed');
    }
    if (record.executor_identity !== ctx.identity || record.operation_digest !== operationDigest ||
        record.executor_scopes.length !== 1 || record.executor_scopes[0] !== 'sandbox:execute' ||
        !ctx.scopes.has('sandbox:execute')) {
      throw new ToolError('sandbox_approval_mismatch', 'Approval does not match this executor and exact patch validation request');
    }
    record.consumed = true;
    record.consumed_at_ms = Date.now();
    return {operation_digest: operationDigest, approver_identity: record.approver_identity,
      executor_identity: record.executor_identity, approver_scopes: record.approver_scopes,
      executor_scopes: record.executor_scopes, expires_at: new Date(record.expires_at_ms).toISOString()};
  });
}
