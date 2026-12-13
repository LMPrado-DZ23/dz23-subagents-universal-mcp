import {COST_POLICIES} from './constants.js';
import {ToolError, ConfigError} from './errors.js';
import {estimateTokens, normalizeUsage, emptyUsage, roundUsd} from './usage.js';
import crypto from 'node:crypto';
import os from 'node:os';
import {MEMORY_STORE_BUDGET_API_VERSION, inspectMemoryStoreBudget} from './memory-store.js';
import {makeSystemProviderAttemptEvent} from './system-provider-attempts.js';
import {effectiveTier} from './targets.js';

const PRICE_KEY = /^[a-z0-9][a-z0-9_-]{0,39}:(?:\*|\S{1,200})$/;
// Failures after which the provider may still have generated (and billed) the answer.
const CHARGED_FAILURES = new Set(['cancelled', 'provider_timeout', 'provider_effect_unknown']);
const DEFAULT_BUDGET = Object.freeze({
  missionCostUsd: null, projectCostUsd: null, dailyCostUsd: null, callCostUsd: null,
  missionTokens: 1_000_000, missionCalls: 1_000, inputTokens: null, policy: 'deny_unknown_cost', prices: {}
});
const PROCESS_INSTANCE_ID = crypto.randomUUID();

/** {"prices": {"provider:model"|"provider:*": {"input_per_million_usd": n, "output_per_million_usd": n}}} */
export function parsePriceTable(value, label = 'price table') {
  const table = value && typeof value === 'object' && 'prices' in value ? value.prices : value;
  if (!table || typeof table !== 'object' || Array.isArray(table)) throw new ConfigError(`${label} must map provider:model keys to prices`);
  const out = {};
  for (const [key, price] of Object.entries(table)) {
    if (!PRICE_KEY.test(key)) throw new ConfigError(`${label} keys must be provider:model or provider:*`);
    const input = price?.input_per_million_usd;
    const output = price?.output_per_million_usd;
    if (![input, output].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0)) {
      throw new ConfigError(`${label} entry ${key} needs non-negative input_per_million_usd and output_per_million_usd`);
    }
    out[key] = {input_per_million_usd: input, output_per_million_usd: output};
  }
  return out;
}

class Mutex {
  constructor() { this.tail = Promise.resolve(); }
  run(fn) {
    const result = this.tail.then(fn, fn);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }
}

function budgetExceeded(limit, details) {
  return new ToolError('budget_exceeded', `Budget limit reached: ${limit}`, {limit, ...details});
}

/**
 * Pre-call admission and post-call settlement of token/cost budgets.
 * Admission and settlement run under one in-process mutex, so concurrent workers in
 * this process see each other's reservations. Separate processes sharing a state
 * directory do not share reservations and can overshoot by their in-flight calls.
 */
export class BudgetLedger {
  constructor(cfg, memory, {clock = Date.now, metrics = null} = {}) {
    const provided = cfg.budget || {};
    // Unknown prices fail closed by default even when no aggregate cost limit is configured.
    this.limits = {...DEFAULT_BUDGET, ...provided, policy: provided.policy || 'deny_unknown_cost'};
    if (!COST_POLICIES.includes(this.limits.policy)) throw new ConfigError(`DZ23_COST_POLICY must be one of: ${COST_POLICIES.join(', ')}`);
    this.memory = memory;
    this.durableReservations = memory?.budgetApiVersion === MEMORY_STORE_BUDGET_API_VERSION && inspectMemoryStoreBudget(memory).ok;
    if (memory?.budgetApiVersion !== undefined && !this.durableReservations) throw new ConfigError('MemoryStore advertises an incomplete or unsupported durable budget capability');
    this.clock = clock;
    this.metrics = metrics;
    this.reserved = new Map();
    this.mutex = new Mutex();
  }

  priceFor(target) {
    return this.limits.prices[`${target.name}:${target.model}`] || this.limits.prices[`${target.name}:*`] || null;
  }

  /** A configured price wins; account providers (subscriptions) otherwise cost nothing per token. */
  estimateCost(target, inputTokens, outputTokens) {
    const price = this.priceFor(target);
    const tier = effectiveTier(target);
    if (!price && tier === 'account') return 0;
    if (!price && tier === 'local') return 0;
    return price ? roundUsd((inputTokens * price.input_per_million_usd + outputTokens * price.output_per_million_usd) / 1e6) : null;
  }

  costSource(target, cost) {
    if (cost === null) return 'unknown';
    if (!this.priceFor(target) && effectiveTier(target) === 'account') return 'subscription';
    if (!this.priceFor(target) && effectiveTier(target) === 'local') return 'local';
    return 'configured_price';
  }

  day() {
    return new Date(this.clock()).toISOString().slice(0, 10);
  }

  reservedFor(key) {
    return this.reserved.get(key) || {calls: 0, tokens: 0, cost: 0};
  }

  /**
   * Returns {reservation} when the call may proceed, {denied} when this target is not
   * allowed (another target might be), or throws budget_exceeded/input_too_large when
   * no target can proceed.
   */
  admit({project_id, mission_id, target, messages, maxOutputTokens, scope = 'mission', attempt_id, provider_call_id, operation}) {
    return this.mutex.run(async () => {
      const limits = this.limits;
      const inputTokens = estimateTokens(messages.map(message => String(message.content ?? '')).join('\n'));
      if (limits.inputTokens !== null && inputTokens > limits.inputTokens) {
        throw new ToolError('input_too_large', 'Estimated input tokens exceed DZ23_MAX_INPUT_TOKENS', {estimated_input_tokens: inputTokens, limit: limits.inputTokens});
      }
      const day = this.day();
      const checks = [{name: 'daily', key: `day:${day}`, used: (await this.memory.getDailyUsage(day)) || emptyUsage(), limit: limits.dailyCostUsd}];
      const requestedTokens = inputTokens + maxOutputTokens;
      if (scope === 'mission') {
        const mission = (await this.memory.getMission(project_id, mission_id))?.usage || emptyUsage();
        const project = (await this.memory.getProject(project_id))?.usage_totals || emptyUsage();
        const missionKey = `mission:${project_id}/${mission_id}`;
        const reserved = this.reservedFor(missionKey);
        if (limits.missionCalls !== null && mission.calls + reserved.calls + 1 > limits.missionCalls) {
          throw budgetExceeded('mission_calls', {used: mission.calls, reserved: reserved.calls, max: limits.missionCalls});
        }
        if (limits.missionTokens !== null && mission.total_tokens + reserved.tokens + requestedTokens > limits.missionTokens) {
          throw budgetExceeded('mission_tokens', {used: mission.total_tokens, reserved: reserved.tokens, requested: requestedTokens, max: limits.missionTokens});
        }
        checks.push({name: 'mission', key: missionKey, used: mission, limit: limits.missionCostUsd}, {name: 'project', key: `project:${project_id}`, used: project, limit: limits.projectCostUsd});
      }
      for (const check of checks) {
        if (check.limit !== null && check.used.cost_usd + this.reservedFor(check.key).cost >= check.limit) {
          throw budgetExceeded(`${check.name}_cost`, {used_usd: check.used.cost_usd, reserved_usd: this.reservedFor(check.key).cost, max_usd: check.limit});
        }
      }
      const estimatedCost = this.estimateCost(target, inputTokens, maxOutputTokens);
      const nonBillableTier = ['account', 'local'].includes(effectiveTier(target));
      // `allow_unknown_cost` cannot authorize a potentially billable target: there is no
      // conservative reservation that can bound an unknown provider price.
      if (estimatedCost === null && !nonBillableTier) return {denied: 'unknown_cost'};
      if (estimatedCost === null && limits.policy === 'deny_unknown_cost') return {denied: 'unknown_cost'};
      if (estimatedCost !== null && limits.callCostUsd !== null && estimatedCost > limits.callCostUsd) return {denied: 'call_cost_limit', estimated_cost_usd: estimatedCost};
      const configuredPrice = this.priceFor(target);
      const potentiallyPositiveCost = configuredPrice && (configuredPrice.input_per_million_usd > 0 || configuredPrice.output_per_million_usd > 0);
      if (potentiallyPositiveCost) {
        const hasAggregateLimit = scope === 'system'
          ? limits.dailyCostUsd !== null
          : [limits.dailyCostUsd, limits.missionCostUsd, limits.projectCostUsd].some(limit => limit !== null);
        if (!hasAggregateLimit) return {denied: 'aggregate_cost_limit_required', estimated_cost_usd: estimatedCost};
      }
      if (estimatedCost !== null) {
        const over = checks.find(check => check.limit !== null && check.used.cost_usd + this.reservedFor(check.key).cost + estimatedCost > check.limit);
        if (over) return {denied: `${over.name}_cost_limit`, estimated_cost_usd: estimatedCost};
      }
      const reservation = {keys: checks.map(check => check.key), calls: 1, tokens: requestedTokens, cost: estimatedCost || 0, inputTokens, scope, operation,
        provider: target.name, model: target.model, released: false, submitted: false, record: null,
        usageId: crypto.randomUUID(), pendingRecord: null, day, project_id: scope === 'mission' ? project_id : null,
        mission_id: scope === 'mission' ? mission_id : null, attempt_id, provider_call_id};
      const persistent = {id: reservation.usageId, usage_id: reservation.usageId, day, scope, calls: 1, tokens: requestedTokens,
        cost: estimatedCost || 0, input_tokens: inputTokens, status: 'reserved', created_at: new Date(this.clock()).toISOString(),
        owner: {host: os.hostname(), pid: process.pid, instance_id: PROCESS_INSTANCE_ID},
        ...(scope === 'mission' ? {project_id, mission_id} : {}), ...(attempt_id ? {attempt_id} : {}), ...(provider_call_id ? {provider_call_id} : {}),
        provider: target.name, model: target.model};
      if (this.durableReservations) {
        const system_provider_attempt_event = scope === 'system' && attempt_id && provider_call_id && operation
          ? makeSystemProviderAttemptEvent({attempt_id, provider_call_id, reservation_id: reservation.usageId, provider: target.name, model: target.model, operation}, 'prepared')
          : undefined;
        const result = await this.memory.reserveBudgetReservation(persistent, limits, system_provider_attempt_event);
        if (!result?.ok) return {denied: result?.denied || 'budget_reservation_conflict', estimated_cost_usd: estimatedCost ?? undefined};
        reservation.persistent = true;
      }
      for (const key of reservation.keys) {
        const current = this.reservedFor(key);
        this.reserved.set(key, {calls: current.calls + 1, tokens: current.tokens + reservation.tokens, cost: roundUsd(current.cost + reservation.cost)});
      }
      return {reservation, estimated_cost_usd: estimatedCost};
    });
  }

  async release(reservation, {persist = true} = {}) {
    if (!reservation || reservation.released) return;
    if (persist && reservation.persistent) {
      const system_provider_attempt_event = reservation.scope === 'system' && !reservation.submitted && reservation.attempt_id && reservation.provider_call_id && reservation.operation
        ? makeSystemProviderAttemptEvent({attempt_id: reservation.attempt_id, provider_call_id: reservation.provider_call_id,
          reservation_id: reservation.usageId, provider: reservation.provider, model: reservation.model, operation: reservation.operation}, 'failed_before_effect')
        : undefined;
      const updated = await this.memory.updateBudgetReservation(reservation.usageId, {day: reservation.day,
        ...(system_provider_attempt_event ? {system_provider_attempt_event} : {})});
      if (!updated) throw new ToolError('memory_integrity', 'Budget reservation disappeared before it could be released', {kind: 'budget_reservation_missing'});
    }
    reservation.released = true;
    for (const key of reservation.keys) {
      const current = this.reservedFor(key);
      const next = {calls: current.calls - 1, tokens: current.tokens - reservation.tokens, cost: roundUsd(current.cost - reservation.cost)};
      if (next.calls <= 0) this.reserved.delete(key); else this.reserved.set(key, next);
    }
  }

  buildRecord(reservation, {status, output, kind, target, role, request_id, attempt_id, provider_call_id}) {
    const base = {schema: 1, usage_id: reservation.usageId, at: new Date(this.clock()).toISOString(), provider: target.name, model: target.model, role, status,
      ...(request_id ? {request_id} : {}), ...(attempt_id ? {attempt_id} : {}), ...(provider_call_id ? {provider_call_id} : {}), ...(kind ? {kind} : {})};
    if (status !== 'success' && CHARGED_FAILURES.has(kind)) {
      // The request was sent and may have been generated and billed: charge the reservation so cancelling or
      // timing out a call can never bypass token or cost limits.
      const input = reservation.inputTokens;
      const output = Math.max(0, reservation.tokens - reservation.inputTokens);
      const cost = this.estimateCost(target, input, output);
      return {...base, input_tokens: input, output_tokens: output, total_tokens: input + output, token_source: 'reserved_estimate',
        estimated_cost_usd: cost, cost_source: this.costSource(target, cost)};
    }
    if (status !== 'success') {
      return {...base, input_tokens: 0, output_tokens: 0, total_tokens: 0, token_source: 'none', estimated_cost_usd: null, cost_source: 'unknown'};
    }
    const usage = normalizeUsage(output?.usage);
    const input = usage ? usage.input_tokens : reservation.inputTokens;
    const out = usage ? usage.output_tokens : estimateTokens(output?.content);
    const tokens = {input_tokens: input, output_tokens: out, total_tokens: usage ? usage.total_tokens : input + out, token_source: usage ? 'provider' : 'estimated'};
    if (usage?.reported_cost_usd !== null && usage?.reported_cost_usd !== undefined) {
      return {...base, ...tokens, estimated_cost_usd: roundUsd(usage.reported_cost_usd), cost_source: 'provider_usage'};
    }
    const cost = this.estimateCost(target, input, out);
    return {...base, ...tokens, estimated_cost_usd: cost, cost_source: this.costSource(target, cost)};
  }

  /** Persist the usage record for a finished attempt (idempotent) and release its reservation. */
  settle(reservation, details) {
    if (reservation.record) return Promise.resolve(reservation.record);
    return this.mutex.run(async () => {
      if (reservation.record) return reservation.record;
      const record = reservation.pendingRecord || this.buildRecord(reservation, details);
      reservation.pendingRecord = record;
      const options = reservation.persistent ? {budget_reservation_id: reservation.usageId,
        ...(details.system_provider_attempt_event ? {system_provider_attempt_event: details.system_provider_attempt_event} : {})} : undefined;
      if (reservation.scope === 'mission') await this.memory.recordUsage(details.project_id, details.mission_id, record, options);
      else await this.memory.recordSystemUsage(record, options);
      // Cache and release only after the write succeeds; failed settlement stays reserved and can be retried.
      reservation.record = record;
      await this.release(reservation, {persist: false});
      this.metrics?.increment('usage_records_total', {status: record.status, cost_source: record.cost_source});
      this.metrics?.increment('tokens_total', {direction: 'input'}, record.input_tokens);
      this.metrics?.increment('tokens_total', {direction: 'output'}, record.output_tokens);
      if (record.estimated_cost_usd !== null) this.metrics?.increment('estimated_cost_usd_total', undefined, record.estimated_cost_usd);
      else if (record.status === 'success') this.metrics?.increment('unknown_cost_calls_total');
      return record;
    });
  }

  async markSubmitted(reservation, system_provider_attempt_event) {
    if (!reservation?.persistent) return;
    const updated = await this.memory.updateBudgetReservation(reservation.usageId, {
      day: reservation.day, status: 'submitted', updated_at: new Date(this.clock()).toISOString(),
      ...(system_provider_attempt_event ? {system_provider_attempt_event} : {})
    });
    if (!updated) throw new ToolError('memory_integrity', 'Budget reservation disappeared before provider dispatch', {kind: 'budget_reservation_missing'});
    reservation.submitted = true;
  }
}
