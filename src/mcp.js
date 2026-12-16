import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  SERVER_NAME, SERVER_VERSION, SERVER_DESCRIPTION, SUPPORTED_PROTOCOL_VERSIONS, LEGACY_PROTOCOL_VERSIONS, LATEST_LEGACY_PROTOCOL_VERSION,
  VALIDATION_AS_TOOL_ERROR_VERSIONS, CACHE_HINT_VERSIONS, MAX_PROVIDER_DISPATCHES_PER_TASK, RPC_ERRORS
} from './constants.js';
import {validate, ValidationError, isPlainObject} from './schema.js';
import {buildTools, toolLimits, toolEnabled, TOOL_POLICIES} from './tools.js';
import {RpcError, ToolError, ForbiddenError, RateLimitError, safeText} from './errors.js';
import {nullLogger} from './logger.js';
import {readWorkspace, searchWorkspace, gitReadonly, resolveWorkspace} from './workspace.js';
import {attachProjectContext} from './context-attachment.js';
import {missionStart, missionStartReplay, missionStatus, missionPause, missionResume, missionCancel, missionProject, missionJobsForScope, assertMissionJobLease} from './mission-manager.js';
import {claimMission, releaseMission, exportHandoff, assertLease, activeLeasesForScope, clearExpiredLeasesForScope, withMissionLeaseGuard} from './coordination.js';
import {scrubAutomaticMemoryBackupsUnlocked} from './memory-erasure-backups.js';
import {withMemoryBackupLock} from './memory-backup-lock.js';
import {activateMemoryErasureGuard, assertNoErasureGuard, clearMemoryErasureGuard, withMissionStartGuard, withProjectMemoryLock} from './memory-erasure-guard.js';
import {appendAudit} from './audit-log.js';
import {parseStructured, structuredField, limitResult, limitText, withIdempotency, cacheKey, cacheGet, cacheSet, localOnlyRouter, delegateStructured, withOutputSchemaInstruction} from './tool-extensions.js';
import {listResources, listResourceTemplates, readResource, listPrompts, getPrompt} from './mcp-resources.js';
import {explainRouting, estimateCost, listMissionsTool, playbook, accountStatus, listProjectBudgetReservations, listSystemBudgetReservations} from './insight-tools.js';
import {patchValidate} from './sandbox.js';
import {patchValidationRunners, patchValidationSnapshot} from './sandbox-approval.js';
import {decideSystemProviderReconciliation, reconcileSystemProviderAttempt} from './budget-operations.js';
import {missionTaskReconciliationRunners} from './mission-task-reconciliation.js';
import {withDelegationRoot} from './delegation-depth.js';
const DATE_VERSION = /^\d{4}-\d{2}-\d{2}$/;
const JSON_ONLY = '\n\nReturn ONLY JSON matching the requested schema, without markdown or commentary.';
/** Legacy initialize negotiates only revisions that define the handshake. */
export function negotiateProtocolVersion(requested) {
  if (typeof requested !== 'string' || !DATE_VERSION.test(requested)) {
    throw new RpcError(RPC_ERRORS.INVALID_PARAMS, 'Unsupported protocol version', {
      supported: [...LEGACY_PROTOCOL_VERSIONS],
      requested: typeof requested === 'string' ? safeText(requested, 64) : null
    });
  }
  return LEGACY_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_LEGACY_PROTOCOL_VERSION;
}
export function toolDefinitions(cfg = {}) {
  return buildTools(toolLimits(cfg));
}
// Cache hints (spec 2026-07-28). ttlMs=0 means "do not reuse"; prompts are static, so they may be cached publicly.
const CACHE_HINTS = Object.freeze({
  'tools/list': {ttlMs: 30_000, cacheScope: 'private'},
  'resources/list': {ttlMs: 60_000, cacheScope: 'private'},
  'prompts/list': {ttlMs: 60_000, cacheScope: 'public'},
  'resources/read': {ttlMs: 0, cacheScope: 'private'}
});
/** Attach ttlMs/cacheScope only for revisions that define them; older clients keep the plain result. */
function withCacheHints(method, result, ctx) {
  const version = ctx?.protocolVersion || ctx?.session?.protocolVersion;
  if (!version || !CACHE_HINT_VERSIONS.has(version)) return result;
  return result && typeof result === 'object' ? {...result, ...CACHE_HINTS[method]} : result;
}

// Compact JSON: indentation roughly doubled every result that callers pay to read.
function successResult(value) {
  return {
    content: [{type: 'text', text: JSON.stringify(value)}],
    structuredContent: isPlainObject(value) ? value : {items: value}
  };
}

const PREVIEW_CHARS = 400;
const EXCERPT_CHARS = 600;
const shorten = (text, max) => {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max)}…` : value;
};

/** Mission state without full agent outputs, which can reach hundreds of kilobytes. */
export function compactMission(state) {
  if (!state) return state;
  const outputs = (state.agent_outputs || []).map(({content, ...rest}) => ({...rest, chars: String(content ?? '').length, preview: shorten(content, PREVIEW_CHARS)}));
  return {...state, agent_outputs: outputs,
    ...(state.last_output !== undefined ? {last_output: shorten(state.last_output, PREVIEW_CHARS), last_output_chars: String(state.last_output ?? '').length} : {})};
}

/** Swarm result for the calling harness: the integration answer in full, each worker as a short excerpt with its cost data. */
export function summarizeSwarm(result) {
  return {...result, workers: result.workers.map(worker => (worker.ok
    ? {ok: true, role: worker.role, provider: worker.provider, model: worker.model, output_chars: worker.content.length, excerpt: shorten(worker.content, EXCERPT_CHARS),
      usage: worker.usage ?? null, failed_attempts: (worker.attempts || []).length,
      ...(worker.structured_output !== undefined ? {structured_output: worker.structured_output} : {}),
      ...(worker.schema_error !== undefined ? {schema_error: worker.schema_error} : {}),
      ...(worker.budget_denials ? {budget_denials: worker.budget_denials} : {}), ...(worker.memory_warnings ? {memory_warnings: worker.memory_warnings} : {})}
    : worker))};
}

/**
 * Runs a billable call with transport cancellation combined with the DZ23_DELEGATE_DEADLINE_MS deadline.
 * AbortSignal.timeout does not keep the event loop alive, so a call waiting only on the deadline could be
 * dropped; a regular timer, cleared when the call settles, is used instead.
 */
async function withCallSignal(signal, deadlineMs, run) {
  if (!deadlineMs) return run(signal);
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(new DOMException('The operation timed out.', 'TimeoutError')), deadlineMs);
  try {
    return await run(signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal);
  } finally {
    clearTimeout(timer);
  }
}
export function toolErrorPayload(error, ctx = {}) {
  return {error: {
    code: error.code || 'tool_error',
    message: safeText(error.message, 500),
    ...(ctx.requestId ? {request_id: ctx.requestId} : {}),
    ...(error.details !== undefined ? {details: error.details} : {})
  }};
}

function errorResult(error, ctx) {
  const payload = toolErrorPayload(error, ctx);
  return {content: [{type: 'text', text: JSON.stringify(payload)}], structuredContent: payload, isError: true};
}

function argumentErrorsAsToolResult(mode, ctx) {
  if (mode === 'tool_result') return true;
  if (mode === 'jsonrpc') return false;
  const version = ctx.session?.protocolVersion || ctx.protocolVersion;
  return VALIDATION_AS_TOOL_ERROR_VERSIONS.has(version);
}

function authorize(ctx, policy) {
  if (!ctx.scopes) return;
  const missing = policy.scopes.filter(scope => !ctx.scopes.has(scope));
  if (missing.length) throw new ForbiddenError(policy.scopes);
}
const PROJECT_TOOLS = new Set(['project_init', 'mission_status', 'memory_checkpoint', 'delegate', 'consensus', 'swarm_run', 'mission_start', 'mission_claim', 'mission_release', 'mission_task_reconciliation_preview', 'mission_task_reconciliation_open', 'mission_task_reconciliation_decide', 'mission_task_reconciliation_redrive', 'mission_task_dlq_redrive_preview', 'mission_task_dlq_redrive', 'handoff_export', 'memory_erase_preview', 'memory_erase_confirm', 'budget_reservations_list']);
function authorizeProject(ctx, projectId) {
  if (ctx.projectIds && (!projectId || !ctx.projectIds.has(projectId))) throw new ForbiddenError(['project:access']);
}
async function authorizeWorkspace(cfg, ctx, requested) {
  // A token that is bounded by either project IDs or filesystem roots must
  // satisfy the workspace boundary. Root-only tokens are valid on loopback.
  if (!ctx.projectIds && !ctx.workspaceRoots) return requested;
  if (!ctx.workspaceRoots?.length) throw new ForbiddenError(['workspace:root']);
  let base;
  try { base = await resolveWorkspace(cfg, requested); } catch { throw new ForbiddenError(['workspace:root']); }
  const allowed = await Promise.all(ctx.workspaceRoots.map(root => fs.realpath(path.resolve(root)).catch(() => null)));
  const equal = root => process.platform === 'win32' ? root?.toLowerCase() === base.root.toLowerCase() : root === base.root;
  if (!allowed.some(equal)) throw new ForbiddenError(['workspace:root']);
  // Pass the canonical target on to the read. Re-resolving the caller's
  // original symlink/junction would permit it to be swapped after this check.
  return base.real;
}
function authorizeMissionJob(ctx, jobId) {
  if (!ctx.projectIds) return;
  const projectId = missionProject(jobId);
  if (!projectId || !ctx.projectIds.has(projectId)) throw new ToolError('job_not_found', 'Mission job was not found in this process');
}

const SUMMARY_LISTS = ['acceptance_criteria', 'decisions', 'invariants', 'completed_tasks', 'active_tasks', 'blocked_tasks', 'next_tasks', 'known_failures', 'files_read', 'files_changed', 'artifacts'];
/** Checkpoint acknowledgement without echoing the whole (possibly large) mission state. */
function checkpointSummary(snapshot) {
  const counts = Object.fromEntries(SUMMARY_LISTS.map(key => [key, Array.isArray(snapshot[key]) ? snapshot[key].length : 0]));
  const tests = Object.fromEntries(['passed', 'failed', 'pending'].map(key => [key, snapshot.tests?.[key]?.length || 0]));
  return {project_id: snapshot.project_id, mission_id: snapshot.mission_id, sequence: snapshot.sequence, status: snapshot.status,
    next_action: snapshot.next_action || '', checkpoint_at: snapshot.checkpoint_at, goal_set: Boolean(snapshot.goal), counts, tests,
    ...(snapshot.truncated_lists ? {truncated_lists: snapshot.truncated_lists} : {})};
}

function toolRunner(router, memory) {
  const erasureChallenges = new Map();
  const withRequest = (args, ctx) => ({...args, request_id: ctx.requestId});
  const billable = (call, args, ctx) => withCallSignal(ctx.signal, router?.cfg?.delegateDeadlineMs,
    signal => call({...args, request_id: ctx.requestId, signal}));
  /** Lease check, workspace context and privacy routing shared by the three advisory tools. */
  const prepare = async ({context, workspace, privacy = 'auto', lease_token, ...rest}, ctx) => {
    const fence = await assertLease(router.cfg, {project_id: rest.project_id, mission_id: rest.mission_id, lease_token}, memory);
    if (context && (context.files?.length || context.search || context.git_diff)) {
      authorize(ctx, {scopes: ['workspace:read']});
      workspace = await authorizeWorkspace(router.cfg, ctx, workspace);
    }
    const scoped = privacy === 'local_only' ? localOnlyRouter(router) : router;
    const attachment = await attachProjectContext(router.cfg, {context, workspace, privacy});
    if (attachment && rest.prompt) rest.prompt += attachment;
    else if (attachment && rest.goal) rest.goal += attachment;
    return {input: {...rest, ...(fence ? {fence} : {})}, scoped};
  };
  const idempotent = (tool, args, ctx, run) => withIdempotency({tool, identity: ctx.identity, key: args.idempotency_key, args}, run);
  return {
    list_models: async () => { await router.loadProviderStatus?.(); return router.listModels(); },
    provider_inventory: async () => { await router.loadProviderStatus?.(); return router.inventory(); },
    discover_models: args => router.discover(args),
    health_check: (_args, ctx) => router.healthCheck({request_id: ctx.requestId}),
    verify_model: (args, ctx) => router.verifyModel(withRequest(args, ctx)),
    project_init: ({project_id, ...fields}) => memory.initProject(project_id, fields),
    mission_status: async ({project_id, mission_id, events_limit, include_outputs}) => {
      const journal = await memory.readJournal(project_id, mission_id, events_limit);
      const state = await memory.getMission(project_id, mission_id);
      return {state: include_outputs ? state : compactMission(state), recent_events: journal.events,
        journal_integrity: {invalid_lines: journal.invalid_lines, last_seq: journal.last_seq}};
    },
    memory_checkpoint: async ({project_id, mission_id, merge, lease_token, ...fields}) => {
      await assertLease(router.cfg, {project_id, mission_id, lease_token}, memory);
      return checkpointSummary(await memory.recordCheckpoint(project_id, mission_id, fields, {merge, fence_token: lease_token}));
    },
    delegate: (args, ctx) => idempotent('delegate', args, ctx, async () => {
      const {detail, max_response_chars, output_schema, cache, idempotency_key: _key, ...rest} = args;
      const {input, scoped} = await prepare(rest, ctx);
      const ttl = router.cfg?.responseCacheTtlMs || 0;
      const key = cache && ttl > 0 ? cacheKey(ctx.identity, {...input, output_schema, privacy: rest.privacy}) : null;
      const hit = key ? cacheGet(key) : undefined;
      const result = hit || await billable(args => delegateStructured({input, outputSchema: output_schema,
        maxProviderDispatches: MAX_PROVIDER_DISPATCHES_PER_TASK, retryInstruction: JSON_ONLY, escalationTarget: router.cfg?.escalationTarget, privacy: rest.privacy || 'auto',
        call: value => scoped.delegate({...value, request_id: args.request_id, signal: args.signal})}), input, ctx);
      if (key && !hit) cacheSet(key, result, ttl);
      return {...limitResult(result, {detail, max_response_chars}), ...(cache ? {cache_status: !key ? 'disabled' : hit ? 'hit' : 'miss'} : {})};
    }),
    consensus: (args, ctx) => idempotent('consensus', args, ctx, async () => {
      const {detail, max_response_chars, output_schema, idempotency_key: _key, ...rest} = args;
      const {input, scoped} = await prepare(rest, ctx);
      const structuredInput = output_schema ? withOutputSchemaInstruction(input, output_schema, {privacy: rest.privacy || 'auto'}) : input;
      const result = await billable(value => scoped.consensus(value), structuredInput, ctx);
      const responses = result.responses.map(r => (r.ok ? {...limitResult(r, {detail, max_response_chars}), ...(output_schema ? structuredField(r.content, output_schema) : {})} : r));
      return {...result, responses};
    }),
    swarm_run: (args, ctx) => idempotent('swarm_run', args, ctx, async () => {
      const {response_mode, detail, max_response_chars, output_schema, idempotency_key: _key, ...rest} = args;
      const {input, scoped} = await prepare(rest, ctx);
      const structuredInput = output_schema ? withOutputSchemaInstruction(input, output_schema, {privacy: rest.privacy || 'auto'}) : input;
      const result = await billable(value => scoped.swarmRun(value), structuredInput, ctx);
      if (output_schema) result.workers = result.workers.map(worker => worker.ok
        ? {...worker, ...structuredField(worker.content, output_schema)} : worker);
      const value = response_mode === 'full' ? result : summarizeSwarm(result);
      if (value.integration?.ok && typeof value.integration.content === 'string') {
        const structured = output_schema ? structuredField(value.integration.content, output_schema) : {};
        const {text, truncated} = limitText(value.integration.content, {detail, max_response_chars});
        value.integration = {...value.integration, content: text, ...(truncated ? {truncated: true} : {}), ...structured};
      }
      return value;
    }),
    workspace_read: async (args, ctx) => { const workspace = await authorizeWorkspace(router.cfg, ctx, args.workspace); return readWorkspace(router.cfg, {...args, workspace}); },
    workspace_search: async (args, ctx) => { const workspace = await authorizeWorkspace(router.cfg, ctx, args.workspace); return searchWorkspace(router.cfg, {...args, workspace}); },
    git_readonly: async (args, ctx) => { const workspace = await authorizeWorkspace(router.cfg, ctx, args.workspace); return gitReadonly(router.cfg, {...args, workspace}); },
    mission_start: async ({lease_token, ...args}) => {
      const projectId = args.project_id || 'default', missionId = args.mission_id;
      return withMissionStartGuard(memory, projectId, async () => {
        await assertNoErasureGuard(memory, projectId, missionId);
        const replay = await missionStartReplay(memory, args);
        if (replay) return replay;
        await assertLease(router.cfg, {project_id: args.project_id, mission_id: args.mission_id, lease_token}, memory);
        return missionStart({router, memory}, {...args, fence_token: lease_token || crypto.randomUUID(), external_fence: Boolean(lease_token)});
      });
    },
    mission_status_job: async (args, ctx) => {
      if (!ctx.projectIds) return missionStatus(memory, args);
      const activeProjectId = missionProject(args.job_id);
      // Authorize before missionStatus can inspect persisted mission state. For an in-process job,
      // its owner is already available without a storage read. For a recovered job, require the
      // caller to provide an allowed project and mission pair before loading the persisted record.
      if (activeProjectId ? !ctx.projectIds.has(activeProjectId)
        : !args.project_id || !args.mission_id || !ctx.projectIds.has(args.project_id)) {
        throw new ToolError('job_not_found', 'Mission job was not found in this process');
      }
      return missionStatus(memory, args);
    },
    mission_pause: async ({job_id, lease_token}, ctx) => { authorizeMissionJob(ctx, job_id); await assertMissionJobLease(router.cfg, job_id, lease_token); return missionPause(job_id); },
    mission_resume: async ({job_id, lease_token}, ctx) => {
      authorizeMissionJob(ctx, job_id);
      const scope = await assertMissionJobLease(router.cfg, job_id, lease_token);
      if (!scope) throw new ToolError('job_not_found', 'Mission job was not found');
      return withMissionStartGuard(memory, scope.project_id, async () => {
        await assertNoErasureGuard(memory, scope.project_id, scope.mission_id);
        return missionResume({router, memory}, job_id, {fence_token: lease_token, external_fence: Boolean(lease_token)});
      });
    },
    mission_cancel: async ({job_id, lease_token}, ctx) => {
      authorizeMissionJob(ctx, job_id);
      const scope = await assertMissionJobLease(router.cfg, job_id, lease_token);
      if (!scope) return missionCancel(memory, job_id);
      return missionCancel(memory, job_id, {fence_token: lease_token, external_fence: Boolean(lease_token),
        withLeaseGuard: fn => withMissionLeaseGuard(router.cfg, scope.project_id, async () => {
          await assertMissionJobLease(router.cfg, job_id, lease_token);
          return fn();
        })});
    },
    mission_claim: args => claimMission(router.cfg, args, memory),
    mission_release: args => releaseMission(router.cfg, args, memory),
    ...missionTaskReconciliationRunners(memory, {startMission: async ({lease_token, ...args}) => (await assertLease(router.cfg, {project_id: args.project_id, mission_id: args.mission_id, lease_token}, memory), withMissionStartGuard(memory, args.project_id, async () => {await assertNoErasureGuard(memory, args.project_id, args.mission_id); return missionStart({router, memory}, {...args, fence_token: lease_token || crypto.randomUUID(), external_fence: Boolean(lease_token)});}))}),
    memory_erase_preview: async ({project_id, mission_id}) => {
      await memory.checkIds(project_id, mission_id);
      const [missions, leases] = await Promise.all([
        mission_id === undefined ? memory.listMissions(project_id) : [mission_id],
        activeLeasesForScope(router.cfg, project_id, mission_id)
      ]);
      const activeJobs = missionJobsForScope(project_id, mission_id);
      const persistedActive = [];
      for (const id of missions) {
        const state = await memory.getMission(project_id, id);
        if (['queued', 'running', 'iteration_completed', 'paused'].includes(state?.loop_state?.status)) persistedActive.push(id);
      }
      const challenge = crypto.randomBytes(24).toString('base64url');
      for (const [key, value] of erasureChallenges) if (value.expires_at <= Date.now()) erasureChallenges.delete(key);
      erasureChallenges.set(challenge, {project_id, mission_id, expires_at: Date.now() + 5 * 60_000});
      return {scope: mission_id === undefined ? 'project' : 'mission', challenge, expires_in_seconds: 300,
        missions_checked: missions.length, live_leases: leases.length, active_jobs: activeJobs.length,
        orphaned_active_state: persistedActive.length > 0, blocked: leases.length > 0 || activeJobs.length > 0 || persistedActive.length > 0,
        automatic_backups: router.cfg?.memoryBackupDir ? 'configured; will be validated and rewritten on confirmation' : 'not_configured',
        external_manual_backups: 'NOT_VERIFIED'};
    },
    memory_erase_confirm: async ({project_id, mission_id, challenge}) => {
      const grant = erasureChallenges.get(challenge);
      erasureChallenges.delete(challenge);
      if (!grant || grant.expires_at <= Date.now() || grant.project_id !== project_id || grant.mission_id !== mission_id) {
        throw new ToolError('memory_erasure_challenge_invalid', 'Preview again; the confirmation challenge is invalid, expired, or already used');
      }
      await memory.checkIds(project_id, mission_id);
      const operationId = crypto.randomUUID();
      const perform = async () => {
        const missions = mission_id === undefined ? await memory.listMissions(project_id) : [mission_id];
        const leases = await activeLeasesForScope(router.cfg, project_id, mission_id);
        const jobs = missionJobsForScope(project_id, mission_id);
        let persistedActive = false;
        for (const id of missions) {
          const state = await memory.getMission(project_id, id);
          if (['queued', 'running', 'iteration_completed', 'paused'].includes(state?.loop_state?.status)) persistedActive = true;
        }
        if (leases.length || jobs.length || persistedActive) throw new ToolError('memory_erasure_active_work', 'Cancel active jobs and release live leases manually, then create a new preview');
        const expiredLeasesRemoved = await clearExpiredLeasesForScope(router.cfg, project_id, mission_id);
        let backups = {status: 'not_configured', files_seen: 0, files_rewritten: 0};
        if (router.cfg?.memoryBackupDir) backups = await scrubAutomaticMemoryBackupsUnlocked(router.cfg.memoryBackupDir, {projectId: project_id, ...(mission_id === undefined ? {} : {missionId: mission_id})});
        let erased;
        try { erased = mission_id === undefined ? await memory.eraseProject(project_id) : await memory.eraseMission(project_id, mission_id); }
        catch (error) {
          if (error?.code === 'memory_erasure_partial' || error?.code === 'memory_erasure_active_state_unknown') throw error;
          throw new ToolError('memory_erasure_partial', 'Confirmed erasure is pending recovery; keep the project blocked until the primary store is verified', {
            kind: 'primary_erasure_failed', cause_code: error?.code
          });
        }
        return {...erased, expired_lease_records_removed: expiredLeasesRemoved,
          automatic_backups: {status: backups.status, files_seen: backups.files_seen, files_rewritten: backups.files_rewritten},
          external_manual_backups: 'NOT_VERIFIED'};
      };
      return withMissionLeaseGuard(router.cfg, project_id, async () => {
        let marker;
        await withMissionStartGuard(memory, project_id, () => withProjectMemoryLock(memory, project_id, async () => {
            const missions = mission_id === undefined ? await memory.listMissions(project_id) : [mission_id];
            const leases = await activeLeasesForScope(router.cfg, project_id, mission_id);
            const jobs = missionJobsForScope(project_id, mission_id);
            let persistedActive = false;
            for (const id of missions) {
              const state = await (memory.getMissionUnlocked || memory.getMission).call(memory, project_id, id);
              if (['queued', 'running', 'iteration_completed', 'paused'].includes(state?.loop_state?.status)) persistedActive = true;
            }
            if (leases.length || jobs.length || persistedActive) throw new ToolError('memory_erasure_active_work', 'Cancel active jobs and release live leases manually, then create a new preview');
            marker = await activateMemoryErasureGuard(memory, project_id, mission_id, router.cfg?.memoryBackupDir || null, operationId);
          }));
        try {
          const guarded = () => router.cfg?.memoryBackupDir
            ? withMemoryBackupLock(router.cfg.memoryBackupDir, perform)
            : perform();
          const result = await guarded();
          let auditRecorded = false;
          try {
            await appendAudit(router.cfg?.stateDir, {event: 'memory.erasure.completed', operation_id: operationId, scope: result.scope,
              removed_entries: result.removed_entries, removed_missions: result.removed_missions, receipts_removed: result.receipts_removed,
              expired_lease_records_removed: result.expired_lease_records_removed,
              automatic_backups_rewritten: result.automatic_backups?.files_rewritten || 0});
            auditRecorded = true;
          } catch {
            throw new ToolError('memory_erasure_audit_pending', 'Erasure completed; its completion audit is pending recovery. Keep the project blocked and restart the server to recover it');
          }
          await clearMemoryErasureGuard(marker);
          return {...result, audit_recorded: auditRecorded};
        } catch (error) {
          if (!['memory_erasure_partial', 'memory_erasure_active_state_unknown', 'memory_erasure_audit_pending'].includes(error?.code)) await clearMemoryErasureGuard(marker).catch(() => {});
          throw error;
        }
      });
    },
    handoff_export: args => exportHandoff(memory, args),
    mission_list: (args, ctx) => listMissionsTool(memory, args, ctx.projectIds), budget_reservations_list: args => listProjectBudgetReservations(memory, args), budget_system_reservations_list: args => listSystemBudgetReservations(memory, args),
    budget_system_reconcile: (args, ctx) => reconcileSystemProviderAttempt(memory, args, ctx),
    budget_system_reconcile_decide: (args, ctx) => decideSystemProviderReconciliation(memory, args, ctx),
    ...patchValidationRunners({router, memory, authorizeWorkspace, resolveWorkspace, snapshotWorkspace: patchValidationSnapshot,
      appendAudit, patchValidate}),
    playbook_get: args => playbook(args),
    routing_explain: args => explainRouting(router, args),
    cost_estimate: args => estimateCost(router, args),
    account_status: args => accountStatus(router, args)
  };
}

/**
 * MCP method handler shared by stdio and HTTP. Returns the JSON-RPC `result`,
 * `null` for notifications, or throws RpcError / ForbiddenError / RateLimitError.
 */
export function createMcpHandler(router, memory, options = {}) {
  const tools = buildTools(toolLimits(options.limits || router?.cfg || {})).filter(tool => toolEnabled(tool.name, router?.cfg || {}));
  const byName = new Map(tools.map(tool => [tool.name, tool]));
  const runners = toolRunner(router, memory);
  const argumentErrorMode = options.argumentErrors || router?.cfg?.toolArgumentErrors || 'auto';
  const logger = options.logger || nullLogger;
  const metrics = options.metrics || null;

  function parseArguments(tool, rawArgs) {
    try {
      if (rawArgs !== undefined && !isPlainObject(rawArgs)) throw new ValidationError('arguments', 'must be an object');
      return validate(tool.inputSchema, rawArgs ?? {});
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      throw new RpcError(RPC_ERRORS.INVALID_PARAMS, 'Invalid tool arguments', {field: error.field, reason: error.reason});
    }
  }

  function listTools(ctx = {}) {
    if (!ctx.scopes) return tools;
    return tools.filter(tool => (TOOL_POLICIES[tool.name]?.scopes || []).every(scope => ctx.scopes.has(scope)));
  }
  /** Validates, authorizes, rate-limits and executes one tool. Used by MCP and REST. */
  async function executeTool(name, rawArgs, ctx = {}) {
    const tool = typeof name === 'string' ? byName.get(name) : undefined;
    if (!tool) throw new RpcError(RPC_ERRORS.INVALID_PARAMS, 'Unknown tool', {tool: safeText(name, 64).replace(/[^A-Za-z0-9_.-]/g, '?')});
    const started = Date.now();
    let status = 'error';
    let errorCode;
    try {
      let args;
      try { args = parseArguments(tool, rawArgs); } catch (error) { status = 'invalid_arguments'; throw error; }
      const policy = TOOL_POLICIES[tool.name];
      authorize(ctx, policy);
      if (PROJECT_TOOLS.has(tool.name)) authorizeProject(ctx, args.project_id || (tool.name === 'mission_start' ? 'default' : null));
      const release = ctx.beforeToolCall ? await ctx.beforeToolCall(tool.name, policy) : undefined;
      try {
        const value = await runners[tool.name](args, ctx);
        status = 'ok';
        return {ok: true, value};
      } catch (error) {
        if (!(error instanceof ToolError)) throw error;
        status = 'tool_error';
        errorCode = error.code;
        return {ok: false, error};
      } finally {
        if (typeof release === 'function') release();
      }
    } catch (error) {
      if (error instanceof ForbiddenError) status = 'forbidden';
      else if (error instanceof RateLimitError) status = 'rate_limited';
      throw error;
    } finally {
      const fields = {request_id: ctx.requestId, tool: tool.name, transport: ctx.transport, identity: ctx.identity, duration_ms: Date.now() - started, status, error_code: errorCode};
      if (status === 'ok') logger.info('tool_call_completed', fields); else logger.warn('tool_call_completed', fields);
      metrics?.increment('tool_calls_total', {tool: tool.name, status});
      await appendAudit(router?.cfg?.stateDir, {event: TOOL_POLICIES[tool.name]?.audit_event, ...fields}).catch(error => logger.warn('audit_append_failed', {request_id: ctx.requestId, error_name: error?.name}));
    }
  }
  async function callTool(params, ctx) {
    if (!isPlainObject(params)) throw new RpcError(RPC_ERRORS.INVALID_PARAMS, 'Invalid params', {field: 'params', reason: 'must be an object'});
    if (typeof params.name !== 'string' || !params.name) throw new RpcError(RPC_ERRORS.INVALID_PARAMS, 'Invalid params', {field: 'name', reason: 'must be a non-empty string'});
    try {
      const outcome = await withDelegationRoot(() => executeTool(params.name, params.arguments, ctx));
      return outcome.ok ? successResult(outcome.value) : errorResult(outcome.error, ctx);
    } catch (error) {
      const invalidArguments = error instanceof RpcError && error.message === 'Invalid tool arguments';
      if (invalidArguments && argumentErrorsAsToolResult(argumentErrorMode, ctx)) {
        return errorResult(new ToolError('invalid_arguments', 'Invalid tool arguments', error.data), ctx);
      }
      throw error;
    }
  }
  async function handler(msg, ctx = {}) {
    const method = msg?.method;
    if (method === 'server/discover') {
      if (ctx.protocolVersion !== '2026-07-28') throw new RpcError(RPC_ERRORS.INVALID_REQUEST, 'server/discover requires modern per-request metadata');
      return {resultType: 'complete', supportedVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
        capabilities: {tools: {}, resources: {}, prompts: {}},
        _meta: {'io.modelcontextprotocol/serverInfo': {name: SERVER_NAME, version: SERVER_VERSION}},
        instructions: SERVER_DESCRIPTION, ttlMs: 60_000, cacheScope: 'public'};
    }
    if (method === 'initialize') {
      const params = isPlainObject(msg.params) ? msg.params : {};
      if (params.protocolVersion === '2026-07-28') throw new RpcError(RPC_ERRORS.UNSUPPORTED_PROTOCOL_VERSION, 'Modern protocol versions do not use initialize; send per-request metadata', {supported: [...SUPPORTED_PROTOCOL_VERSIONS], requested: params.protocolVersion});
      const protocolVersion = negotiateProtocolVersion(params.protocolVersion);
      if (ctx.session) ctx.session.protocolVersion = protocolVersion;
      const serverInfo = {name: SERVER_NAME, version: SERVER_VERSION};
      if (protocolVersion === '2025-11-25') serverInfo.description = SERVER_DESCRIPTION;
      return {protocolVersion, capabilities: {tools: {listChanged: false}, resources: {subscribe:false, listChanged:false}, prompts: {listChanged:false}}, serverInfo};
    }
    if (typeof method === 'string' && method.startsWith('notifications/')) return null;
    if (method === 'ping') return {};
    if (method === 'tools/list') return withCacheHints('tools/list', {tools: listTools(ctx)}, ctx);
    if (method === 'resources/list') return withCacheHints('resources/list', await listResources(memory, msg.params, ctx), ctx);
    if (method === 'resources/templates/list') return listResourceTemplates(ctx);
    if (method === 'resources/read') return withCacheHints('resources/read', await readResource(memory, msg.params, ctx, compactMission), ctx);
    if (method === 'prompts/list') return withCacheHints('prompts/list', listPrompts(), ctx);
    if (method === 'prompts/get') return getPrompt(msg.params);
    if (method === 'tools/call') return callTool(msg.params, ctx);
    throw new RpcError(RPC_ERRORS.METHOD_NOT_FOUND, 'Method not found', {method: safeText(method, 64)});
  }
  handler.tools = tools;
  handler.listTools = listTools;
  handler.executeTool = executeTool;
  return handler;
}
