import crypto from 'node:crypto';
import {ToolError, safeText, throwIfAborted} from './errors.js';
import {assertMissionFence} from './mission-fencing.js';
import {MAX_PROVIDER_DISPATCHES_PER_TASK, NO_FAILOVER_KINDS, ROLES} from './constants.js';
import {buildMessages} from './prompts.js';
import {taskTypeOf} from './routing-stats.js';
import {targetKey} from './targets.js';

const TASK_ATTEMPT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const hashTaskPart = value => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 24);
const logicalTaskId = (requestId, taskId) => {
  const run = typeof requestId === 'string' || typeof requestId === 'number' ? hashTaskPart(requestId) : crypto.randomUUID();
  return `run-${run}-${hashTaskPart(taskId ?? 'delegate')}`;
};
const allowedRoles = new Set(ROLES);
function declaredCapability(cfg, target, taskType) {
  const key = targetKey(target);
  const value = cfg.escalationCapabilities?.[key]?.[taskType];
  return Number.isInteger(value) ? value : null;
}
function compareEscalationCapability(cfg, baseline, escalation, taskType) {
  const baselineRank = declaredCapability(cfg, baseline, taskType);
  const escalationRank = declaredCapability(cfg, escalation, taskType);
  if (baselineRank === null || escalationRank === null) return {ok: false, reason: baselineRank === null ? 'baseline_capability_missing' : 'escalation_capability_missing', baseline_rank: baselineRank, escalation_rank: escalationRank};
  if (escalationRank === baselineRank) return {ok: false, reason: 'capability_equal', baseline_rank: baselineRank, escalation_rank: escalationRank};
  if (escalationRank < baselineRank) return {ok: false, reason: 'capability_lower', baseline_rank: baselineRank, escalation_rank: escalationRank};
  return {ok: true, baseline_rank: baselineRank, escalation_rank: escalationRank};
}
function assertRole(role) {
  if (!allowedRoles.has(role)) throw new ToolError('invalid_request', `Unsupported role: ${safeText(role, 40)}`);
  return role;
}

export async function delegate(router, {project_id = 'default', mission_id = crypto.randomUUID(), goal, prompt, role = 'worker', target = 'auto', metadata = {}, request_id, task_id,
    task_attempt_id, task_generation, plan_hash, independent = false, signal, task_type, fence, claimEscalation, claimProviderDispatch, disableProviderRetries = false,
    forceEscalation = false, escalationTrigger, suppressTaskTypeEscalationAudit = false} = {}) {
    if (!goal && !prompt) throw new ToolError('invalid_request', 'goal or prompt is required');
    const correlationValues = [task_attempt_id, task_generation, plan_hash];
    if (correlationValues.some(value => value !== undefined) &&
        (!TASK_ATTEMPT_UUID.test(task_attempt_id || '') || !Number.isSafeInteger(task_generation) || task_generation < 1 ||
          !SHA256.test(plan_hash || '') || typeof task_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(task_id))) {
      throw new ToolError('invalid_request', 'DAG task correlation must contain a UUID, positive safe generation, full plan hash, and valid DAG task id');
    }
    assertRole(role);
    throwIfAborted(signal);
    const logical_task_id = logicalTaskId(request_id, task_id);
    let localProviderDispatches = 0;
    const claimDispatch = claimProviderDispatch || (async () => {
      if (localProviderDispatches >= MAX_PROVIDER_DISPATCHES_PER_TASK) return false;
      localProviderDispatches++;
      return true;
    });
    const preferred = router.resolvePreferred(target);
    const log = router.logger.child({request_id, project_id, mission_id, role});
    await router.ensureMission(project_id, mission_id, goal || ''); // explicit goal only; prompts never overwrite harness fields
    if (fence) assertMissionFence(await router.memory.getMission(project_id, mission_id), fence);
    await router.memory.assertHeadroom(project_id, mission_id); // a full mission fails before any billable call
    await router.memory.appendEvent(project_id, mission_id, 'delegation_started', {role, target, metadata, request_id}, {fence});
    await router.refreshSharedCooldowns();
    const taskType = taskTypeOf(role, task_type);
    const candidates = [...preferred, ...router.availableTargets(taskType).filter(t => !preferred.some(p => targetKey(p) === targetKey(t)))];
    const escalationTarget = router.cfg.escalationTarget
      ? candidates.find(candidate => targetKey(candidate) === router.cfg.escalationTarget)
      : null;
    const baselineTarget = candidates.find(candidate => targetKey(candidate) !== router.cfg.escalationTarget) || null;
    const escalationCapability = escalationTarget && baselineTarget
      ? compareEscalationCapability(router.cfg, baselineTarget, escalationTarget, taskType)
      : {ok: false, reason: baselineTarget ? 'escalation_target_unavailable' : 'baseline_candidate_missing', baseline_rank: null, escalation_rank: null};
    if (forceEscalation && !escalationTarget) {
      await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_unavailable', {
        task_type: taskType, target: router.cfg.escalationTarget, trigger: escalationTrigger || 'unspecified'
      }, {fence});
      throw new ToolError('escalation_target_unavailable', 'The operator-selected escalation target is not currently eligible for this task type');
    }
    const requiresEscalationTarget = target === 'auto' && Boolean(router.cfg.escalationTarget) && router.cfg.escalationTaskTypes?.includes(taskType);
    if (escalationTarget && (forceEscalation || requiresEscalationTarget) && !escalationCapability.ok) {
      await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_rejected', {
        target: targetKey(escalationTarget), baseline_target: baselineTarget ? targetKey(baselineTarget) : null,
        task_type: taskType, trigger: escalationTrigger || (forceEscalation ? 'forced_escalation' : 'operator_task_type_policy'),
        reason: escalationCapability.reason, baseline_rank: escalationCapability.baseline_rank,
        escalation_rank: escalationCapability.escalation_rank, capability_source: 'operator_declared'
      }, {fence});
      throw new ToolError('escalation_capability_insufficient', 'Configured escalation target lacks a declared capability strictly higher than the default candidate', escalationCapability);
    }
    if (requiresEscalationTarget && !escalationTarget) {
      await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_unavailable', {
        task_type: taskType, target: router.cfg.escalationTarget
      }, {fence});
      throw new ToolError('escalation_target_unavailable', 'The operator-selected escalation target is not currently eligible for this task type');
    }
    const prioritizeEscalation = forceEscalation || (requiresEscalationTarget && Boolean(escalationTarget));
    const escalationWasExplicitlySelected = !forceEscalation && Boolean(escalationTarget && target !== 'auto' && preferred.some(candidate => targetKey(candidate) === router.cfg.escalationTarget));
    const escalationIsSoleCandidate = Boolean(escalationTarget && candidates.length === 1);
    if (escalationTarget) {
      for (let i = candidates.length - 1; i >= 0; i--) if (targetKey(candidates[i]) === router.cfg.escalationTarget) candidates.splice(i, 1);
      if (prioritizeEscalation || escalationWasExplicitlySelected) candidates.unshift(escalationTarget);
      else if (!candidates.length) candidates.push(escalationTarget);
    }
    if (!candidates.length) {
      await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason: 'no_providers', request_id}, {fence});
      throw new ToolError('no_providers', 'No eligible providers are configured or all are cooling down', {cooldowns: router.cooldowns()});
    }
    router.metrics?.increment('delegations_total', {role});
    const assignment = prompt || goal;
    // Independent reviewers (consensus) must not read answers other reviewers stored in the same mission.
    const contextOptions = independent ? {exclude: ['recent_outputs']} : {};
    const attempts = [];
    const denials = [];
    const attemptedTargets = new Set();
    let escalationAttempted = false;
    let context = await router.contextFor(project_id, mission_id, contextOptions);
    for (let index = 0; index < candidates.length; index++) {
      const candidate = candidates[index];
      throwIfAborted(signal);
      const isEscalationTarget = candidate === escalationTarget && !escalationWasExplicitlySelected && (prioritizeEscalation || !escalationIsSoleCandidate);
      if (isEscalationTarget) escalationAttempted = true;
      attemptedTargets.add(targetKey(candidate));
      if (index > 0 && attempts.length) {
        router.metrics?.increment('failovers_total');
        log.info('provider_failover', {provider: candidate.name, model: candidate.model, candidate_index: index});
      }
      const messages = buildMessages(role, context, assignment, {previousTargetFailed: attempts.length > 0});
      const outcome = await router.attemptTarget(candidate, messages, {project_id, mission_id, role, request_id, task_id: logical_task_id,
        ...(task_attempt_id ? {task_attempt_id, task_generation, plan_hash, dag_task_id: task_id} : {}),
        log, signal, task_type: taskType, fence, disableRetries: disableProviderRetries || isEscalationTarget, claimProviderDispatch: claimDispatch,
        ...(isEscalationTarget ? {beforeProviderDispatch: async () => {
          if (suppressTaskTypeEscalationAudit && prioritizeEscalation && !forceEscalation) return;
          if (claimEscalation && !(await claimEscalation({target: router.cfg.escalationTarget, task_type: taskType}))) {
            throw new ToolError('escalation_already_claimed', 'The one-use escalation has already been claimed');
          }
          await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_started', {
            target: targetKey(candidate), task_type: taskType,
            trigger: escalationTrigger || (prioritizeEscalation ? 'operator_task_type_policy' : 'first_provider_failure'), automatic: true,
            baseline_target: baselineTarget ? targetKey(baselineTarget) : null,
            baseline_rank: escalationCapability.baseline_rank, escalation_rank: escalationCapability.escalation_rank,
            capability_source: 'operator_declared'
          }, {fence});
        }} : {}),
        ...(escalationTarget && !isEscalationTarget ? {maxRetriesOverride: Math.min(router.retry.maxRetries, 1)} : {})});
      attempts.push(...outcome.attempts);
      if (outcome.denied) {
        denials.push(outcome.denied);
        router.metrics?.increment('budget_denials_total', {reason: outcome.denied.reason});
        continue;
      }
      if (outcome.ok) return router.completeDelegation({project_id, mission_id, role, candidate, outcome, attempts, denials, request_id, log, fence});
      if (outcome.error.code === 'provider_effect_unknown') {
        await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason: 'provider_effect_unknown', request_id}, {fence});
        throw outcome.error;
      }
      await router.markFailure(candidate, outcome.error);
      if (NO_FAILOVER_KINDS.has(outcome.error.kind)) {
        await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason: outcome.error.kind, request_id}, {fence});
        throw new ToolError('invalid_request', 'Provider rejected the request as invalid; it was not sent to other providers', {attempts});
      }
      if (isEscalationTarget) {
        await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_failed', {
          target: targetKey(candidate), task_type: taskType, reason: outcome.error.kind
        }, {fence});
        break;
      }
      if (!escalationAttempted && escalationTarget && attempts.length > 0 && !attemptedTargets.has(targetKey(escalationTarget))) {
        if (escalationCapability.ok) {
          candidates.splice(index + 1, 0, escalationTarget);
        } else {
          await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_rejected', {
            target: targetKey(escalationTarget), baseline_target: baselineTarget ? targetKey(baselineTarget) : null,
            task_type: taskType, trigger: 'first_provider_failure', reason: escalationCapability.reason,
            baseline_rank: escalationCapability.baseline_rank, escalation_rank: escalationCapability.escalation_rank,
            capability_source: 'operator_declared'
          }, {fence});
        }
        escalationAttempted = true;
      }
      context = await router.contextFor(project_id, mission_id, contextOptions);
    }
    if (!attempts.length && denials.length) {
      await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason: 'budget_exceeded', request_id}, {fence});
      throw new ToolError('budget_exceeded', 'No eligible target fits the configured budget or cost policy', {limit: 'target_policy', denials});
    }
    // Every target said the input is too large: tell the caller to shrink it instead of reporting generic outages.
    const reason = attempts.length && attempts.every(item => item.kind === 'context_length_exceeded') ? 'context_too_large' : 'all_providers_failed';
    await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason, failed_attempts: attempts.length, request_id}, {fence});
    if (reason === 'context_too_large') {
      throw new ToolError('context_too_large', 'Every eligible target rejected the input as too large; shorten the prompt or start a new mission with less context', {attempts});
    }
    throw new ToolError('all_providers_failed', 'All eligible providers failed', {attempts, ...(denials.length ? {budget_denials: denials} : {})});
}
