import crypto from 'node:crypto';
import {ToolError, safeText, abortError, throwIfAborted} from './errors.js';
import {toProviderError} from './provider-errors.js';
import {appendProviderAttemptEvent} from './provider-attempt-ledger.js';
import {taskTypeOf} from './routing-stats.js';
import {targetKey} from './targets.js';

function attemptRecord(error, attempt) {
  return {provider: error.provider, model: error.model, attempt, kind: error.kind, retryable: error.retryable,
    ...(error.effectOutcome === 'failed_before_effect' ? {effect_outcome: 'failed_before_effect'} : {}),
    ...(error.status ? {http_status: error.status} : {}), ...(error.retryAfterMs ? {retry_after_ms: error.retryAfterMs} : {}),
    error: safeText(error.message, 200)};
}

async function settleFailedAttempt(router, reservation, details, kind, target, log) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await router.budget.settle(reservation, {...details, status: 'failed', kind});
      return true;
    } catch (failure) {
      if (attempt === 2) {
        router.metrics?.increment('usage_record_failures_total');
        log.error('usage_record_failed_after_provider_error', {provider: target.name, model: target.model,
          code: failure instanceof ToolError ? failure.code : 'memory_write_failed'});
      }
    }
  }
  return false;
}

/** Execute one target's bounded calls while persisting fenced per-call effect outcomes. */
export async function attemptProviderTarget(router, target, messages,
  {project_id, mission_id, role, request_id, task_id, task_attempt_id, task_generation, plan_hash, dag_task_id, log, signal, task_type = taskTypeOf(role), fence, disableRetries = false, maxRetriesOverride, claimProviderDispatch, beforeProviderDispatch}) {
  const attempts = [];
  const startedAt = router.clock();
  const maxTokens = router.cfg.maxOutputTokens || 4096;
  const settleDetails = {target, project_id, mission_id, role, request_id};
  for (let attempt = 1; ; attempt++) {
    throwIfAborted(signal);
    const relatedId = typeof request_id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(request_id) ? request_id : crypto.randomUUID();
    const providerAttempt = {attempt_id: crypto.randomUUID(), job_id: relatedId,
      task_id: typeof task_id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(task_id) ? task_id : mission_id,
      provider_call_id: crypto.randomUUID(), provider: target.name, model: target.model, role,
      ...(task_attempt_id !== undefined ? {task_attempt_id, task_generation, plan_hash, dag_task_id} : {})};
    // Persist the no-dispatch marker before creating a durable budget reservation.
    // A crash can therefore leave either a prepared event without a reservation,
    // or both records, but never an unlinked reservation that recovery could miss.
    await appendProviderAttemptEvent(router.memory, project_id, mission_id, providerAttempt, 'prepared', {fence});
    let admission;
    try {
      admission = await router.budget.admit({project_id, mission_id, target, messages, maxOutputTokens: maxTokens,
        attempt_id: providerAttempt.attempt_id, provider_call_id: providerAttempt.provider_call_id});
    } catch (error) {
      await appendProviderAttemptEvent(router.memory, project_id, mission_id, providerAttempt, 'failed_before_effect', {fence}).catch(failure => {
        log.error('provider_attempt_ledger_failed', {provider: target.name, model: target.model,
          code: failure instanceof ToolError ? failure.code : 'memory_write_failed'});
      });
      throw error;
    }
    if (admission.denied) {
      await appendProviderAttemptEvent(router.memory, project_id, mission_id, providerAttempt, 'failed_before_effect', {fence});
      log.warn('budget_denied', {provider: target.name, model: target.model, reason: admission.denied, estimated_cost_usd: admission.estimated_cost_usd ?? undefined});
      return {ok: false, attempts, startedAt, denied: {target: targetKey(target), reason: admission.denied,
        ...(admission.estimated_cost_usd != null ? {estimated_cost_usd: admission.estimated_cost_usd} : {})}};
    }
    let retainReservation = false;
    try {
      await router.memory.appendEvent(project_id, mission_id, 'agent_attempt', {role, provider: target.name, model: target.model, attempt, request_id}, {fence});
      log.debug('provider_call_started', {provider: target.name, model: target.model, attempt});
      const callStarted = router.clock();
      const attemptSettleDetails = {...settleDetails, attempt_id: providerAttempt.attempt_id, provider_call_id: providerAttempt.provider_call_id};
      let dispatched = false;
      let output;
      const memoryWarnings = [];
      try {
        output = await router.callTarget(target, messages, {timeoutMs: router.cfg.timeoutMs, maxTokens,
          maxResponseBytes: router.cfg.maxResponseBytes || 2 * 1024 * 1024, signal,
          beforeDispatch: async () => {
            if (claimProviderDispatch && !(await claimProviderDispatch({provider: target.name, model: target.model}))) {
              throw new ToolError('provider_dispatch_limit_exceeded', 'Maximum provider dispatches for this task have been reached');
            }
            if (beforeProviderDispatch) await beforeProviderDispatch();
            if (providerAttempt) await appendProviderAttemptEvent(router.memory, project_id, mission_id, providerAttempt, 'submitted', {fence});
            await router.budget.markSubmitted(admission.reservation);
            dispatched = true;
          }});
      } catch (raw) {
        const providerError = dispatched ? toProviderError(raw, target) : null;
        const definitiveRejection = providerError?.effectOutcome === 'failed_before_effect';
        if (providerAttempt) {
          const state = dispatched && !definitiveRejection ? 'unknown' : 'failed_before_effect';
          await appendProviderAttemptEvent(router.memory, project_id, mission_id, providerAttempt, state, {fence}).catch(failure => {
            log.error('provider_attempt_ledger_failed', {provider: target.name, model: target.model, code: failure instanceof ToolError ? failure.code : 'memory_write_failed'});
          });
        }
        if (dispatched && !definitiveRejection) {
          const error = providerError;
          if (signal?.aborted) {
            // Cancellation does not resolve whether a dispatched provider call took effect.
            // Keep its conservative reservation for the same terminal reconciliation path.
            retainReservation = true;
            log.warn('provider_call_cancelled', {provider: target.name, model: target.model, attempt, duration_ms: router.clock() - callStarted});
            const cancellation = abortError(signal);
            cancellation.details = {...(cancellation.details || {}), effect_outcome_unknown: true};
            throw cancellation;
          }
          // Keep the conservative reservation active until an operator reconciles this call.
          // Recording estimated usage here would remove the reservation before reconciliation
          // can atomically settle observed usage or release a confirmed no-effect call.
          retainReservation = true;
          attempts.push(attemptRecord(error, attempt));
          router.stats?.record(target, task_type, {ok: false, kind: error.kind});
          router.metrics?.increment('provider_failures_total', {kind: error.kind});
          log.warn('provider_effect_outcome_unknown', {provider: target.name, model: target.model, attempt, kind: error.kind});
          return {ok: false, error: new ToolError('provider_effect_unknown', 'Provider call outcome is unknown; automatic retry and failover are blocked',
            {provider: target.name, model: target.model, attempt, kind: error.kind}), attempts, startedAt};
        }
        if (raw instanceof ToolError) throw raw;
        if (signal?.aborted) {
          const usageRecorded = await settleFailedAttempt(router, admission.reservation, attemptSettleDetails, 'cancelled', target, log);
          retainReservation = !usageRecorded;
          log.warn('provider_call_cancelled', {provider: target.name, model: target.model, attempt, duration_ms: router.clock() - callStarted});
          const cancellation = abortError(signal);
          if (!usageRecorded) cancellation.details = {usage_record_failed: true};
          throw cancellation;
        }
        const error = toProviderError(raw, target);
        const usageRecorded = await settleFailedAttempt(router, admission.reservation, attemptSettleDetails, error.kind, target, log);
        retainReservation = !usageRecorded;
        attempts.push(attemptRecord(error, attempt));
        router.stats?.record(target, task_type, {ok: false, kind: error.kind});
        router.metrics?.increment('provider_failures_total', {kind: error.kind});
        log.warn('provider_call_failed', {provider: target.name, model: target.model, attempt, duration_ms: router.clock() - callStarted,
          status: 'failed', kind: error.kind, retryable: error.retryable, http_status: error.status, retry_after_ms: error.retryAfterMs || undefined});
        if (!usageRecorded) return {ok: false, error: new ToolError('usage_record_failed', 'Provider failure could not be recorded; its budget reservation remains held',
          {provider: target.name, model: target.model, attempt, usage_record_failed: true}), attempts, startedAt};
        await router.memory.appendEvent(project_id, mission_id, 'provider_failed', {role, provider: target.name, model: target.model, attempt, kind: error.kind,
          retryable: error.retryable, http_status: error.status, retry_after_ms: error.retryAfterMs || 0, request_id, error: safeText(error.message, 300)}, {fence});
        const delay = disableRetries || (Number.isInteger(maxRetriesOverride) && attempt > maxRetriesOverride)
          ? null : router.retryDelay(error, attempt);
        if (delay === null) return {ok: false, error, attempts, startedAt};
        router.metrics?.increment('provider_retries_total', {kind: error.kind});
        await router.sleep(delay, signal);
        continue;
      }
      await appendProviderAttemptEvent(router.memory, project_id, mission_id, providerAttempt, 'succeeded', {fence}).catch(failure => {
        memoryWarnings.push(`provider_attempt:${failure instanceof ToolError ? failure.code : 'memory_write_failed'}`);
        log.error('provider_attempt_ledger_failed', {provider: target.name, model: target.model, code: failure instanceof ToolError ? failure.code : 'memory_write_failed'});
      });
      const latencyMs = router.clock() - callStarted;
      router.stats?.record(target, task_type, {ok: true, latencyMs, rateLimits: output?.rate_limits});
      let usage = null;
      for (let settleAttempt = 1; settleAttempt <= 2 && !usage; settleAttempt++) {
        try { usage = await router.budget.settle(admission.reservation, {...attemptSettleDetails, status: 'success', output}); }
        catch (failure) {
          if (settleAttempt < 2) continue;
          memoryWarnings.push(`usage:${failure instanceof ToolError ? failure.code : 'memory_write_failed'}`);
          retainReservation = true;
          router.metrics?.increment('usage_record_failures_total');
          log.warn('usage_record_failed', {provider: target.name, model: target.model,
            code: failure instanceof ToolError ? failure.code : 'memory_write_failed', error_name: failure?.name});
        }
      }
      log.info('provider_call_completed', {provider: target.name, model: target.model, attempt, duration_ms: latencyMs, status: 'success',
        input_tokens: usage?.input_tokens, output_tokens: usage?.output_tokens, token_source: usage?.token_source,
        estimated_cost_usd: usage?.estimated_cost_usd, cost_source: usage?.cost_source});
      return {ok: true, output, usage, attempts, startedAt, latencyMs, memoryWarnings};
    } finally { if (!retainReservation) await router.budget.release(admission.reservation); }
  }
}
