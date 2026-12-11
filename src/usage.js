import {ToolError} from './errors.js';
import {isPlainObject} from './schema.js';

/** Token and cost accounting helpers. Estimates are heuristics and always labeled as such. */

export const roundUsd = value => Math.round(value * 1e8) / 1e8;

/** Rough estimate (~4 characters per token). Used only when a provider reports no usage. */
export const estimateTokens = text => Math.ceil(String(text ?? '').length / 4);

export function emptyUsage() {
  return {calls: 0, failed_calls: 0, input_tokens: 0, output_tokens: 0, total_tokens: 0, cost_usd: 0, unknown_cost_calls: 0};
}

const count = value => (Number.isFinite(value) && value >= 0 ? value : null);

/** Normalize OpenAI-compatible and Anthropic usage objects; null when nothing usable is reported. */
export function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let input = count(raw.prompt_tokens);
  if (input === null && count(raw.input_tokens) !== null) {
    input = raw.input_tokens + (count(raw.cache_creation_input_tokens) ?? 0) + (count(raw.cache_read_input_tokens) ?? 0);
  }
  const output = count(raw.completion_tokens) ?? count(raw.output_tokens);
  if (input === null && output === null) return null;
  const inputTokens = input ?? 0;
  const outputTokens = output ?? 0;
  return {input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: count(raw.total_tokens) ?? inputTokens + outputTokens, reported_cost_usd: count(raw.cost)};
}

/** Add one usage record to running totals. Failed calls count as calls, never as unknown-cost spend. */
export function addUsage(totals, record) {
  const next = {...emptyUsage(), ...(totals || {})};
  next.calls += 1;
  if (record.status !== 'success') next.failed_calls += 1;
  next.input_tokens += record.input_tokens || 0;
  next.output_tokens += record.output_tokens || 0;
  next.total_tokens += record.total_tokens || 0;
  if (record.estimated_cost_usd === null || record.estimated_cost_usd === undefined) {
    if (record.status === 'success') next.unknown_cost_calls += 1;
  } else {
    next.cost_usd = roundUsd(next.cost_usd + record.estimated_cost_usd);
  }
  return next;
}

function metadataMap(value, field) {
  if (value === undefined) return Object.create(null);
  if (!isPlainObject(value)) throw new ToolError('memory_integrity', 'Daily usage attribution has an invalid shape', {kind: `${field}_invalid`});
  return Object.assign(Object.create(null), value);
}

/** Private project/mission totals and receipt ownership used by authorized erasure. */
export function usageAttributionMetadata(value) {
  const attribution = metadataMap(value?._usage_attribution, 'usage_attribution');
  const receiptAttribution = metadataMap(value?._usage_receipt_attribution, 'usage_receipt_attribution');
  for (const [projectId, missionsValue] of Object.entries(attribution)) {
    if (!projectId) throw new ToolError('memory_integrity', 'Daily usage attribution has an invalid project id', {kind: 'usage_attribution_invalid'});
    const missions = metadataMap(missionsValue, 'usage_attribution_project');
    for (const [missionId, totals] of Object.entries(missions)) {
      if (!missionId || !isPlainObject(totals) || ['calls', 'failed_calls', 'input_tokens', 'output_tokens', 'total_tokens', 'cost_usd', 'unknown_cost_calls']
        .some(field => !Number.isFinite(totals[field]) || totals[field] < 0)) {
        throw new ToolError('memory_integrity', 'Daily usage attribution totals are invalid', {kind: 'usage_attribution_invalid'});
      }
    }
  }
  const receipts = value?._usage_receipts;
  for (const [usageId, owner] of Object.entries(receiptAttribution)) {
    if (!usageId || !isPlainObject(owner) || typeof owner.project_id !== 'string' || !owner.project_id ||
        typeof owner.mission_id !== 'string' || !owner.mission_id || !isPlainObject(receipts) || !Object.hasOwn(receipts, usageId)) {
      throw new ToolError('memory_integrity', 'Daily usage receipt attribution is invalid', {kind: 'usage_receipt_attribution_invalid'});
    }
  }
  return {
    _usage_attribution: attribution,
    _usage_receipt_attribution: receiptAttribution
  };
}

/** Attribute one already-deduplicated mission usage record without exposing IDs in daily summaries. */
export function addUsageAttribution(value, usageId, projectId, missionId, record) {
  if (![usageId, projectId, missionId].every(item => typeof item === 'string' && item.length > 0)) {
    throw new ToolError('memory_integrity', 'Usage attribution identifiers are invalid', {kind: 'usage_attribution_invalid'});
  }
  const {_usage_attribution, _usage_receipt_attribution} = usageAttributionMetadata(value);
  const projectUsage = metadataMap(_usage_attribution[projectId], 'usage_attribution_project');
  projectUsage[missionId] = addUsage(projectUsage[missionId], record);
  _usage_attribution[projectId] = projectUsage;
  const previousOwner = _usage_receipt_attribution[usageId];
  if (previousOwner && (!isPlainObject(previousOwner) || previousOwner.project_id !== projectId || previousOwner.mission_id !== missionId)) {
    throw new ToolError('memory_integrity', 'Usage receipt attribution conflicts with its existing owner', {kind: 'usage_receipt_attribution_conflict'});
  }
  _usage_receipt_attribution[usageId] = {project_id: projectId, mission_id: missionId};
  return {_usage_attribution, _usage_receipt_attribution};
}

export function validateUsageAttribution(value) {
  usageAttributionMetadata(value);
}

export function subtractUsageTotals(current, removed) {
  const next = {...(current || {})};
  for (const field of Object.keys(emptyUsage())) {
    for (const [label, value] of [['aggregate', current?.[field]], ['removed attribution', removed?.[field]]]) {
      if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
        throw new ToolError('memory_integrity', `Daily usage ${label} is invalid; erasure refused`, {kind: 'usage_erasure_aggregate_invalid'});
      }
    }
    const difference = Number(current?.[field] || 0) - Number(removed?.[field] || 0);
    const rounded = field === 'cost_usd' ? roundUsd(difference) : difference;
    if (rounded < 0) throw new ToolError('memory_integrity', 'Attributed usage exceeds its aggregate; erasure refused', {kind: 'usage_erasure_aggregate_mismatch'});
    next[field] = rounded;
  }
  return next;
}

export function missionUsageForErasure(mission, project) {
  const fields = Object.keys(emptyUsage());
  const usage = mission?.usage;
  const complete = usage && fields.every(field => Number.isFinite(usage[field]) && usage[field] >= 0);
  const projectHasUsage = project?.usage_totals && Object.values(project.usage_totals).some(value => typeof value === 'number' && value > 0);
  if (usage !== undefined && !complete) {
    throw new ToolError('memory_integrity', 'Mission usage is malformed; erasure refused', {kind: 'usage_erasure_mission_usage_invalid'});
  }
  if (!complete && projectHasUsage) {
    throw new ToolError('memory_integrity', 'Mission usage cannot be reconciled with the project aggregate; erasure refused', {kind: 'usage_erasure_project_aggregate_ambiguous'});
  }
  return complete ? usage : emptyUsage();
}

/** Remove only attributable usage from a daily projection; legacy/unowned totals remain intact. */
export function eraseUsageAttribution(value, {projectId, missionId} = {}) {
  if (typeof projectId !== 'string' || !projectId || missionId !== undefined && (typeof missionId !== 'string' || !missionId)) {
    throw new TypeError('A project id and optional mission id are required for usage erasure');
  }
  const current = value || {};
  const budgetReservations = current._budget_reservations;
  if (budgetReservations !== undefined && (!budgetReservations || typeof budgetReservations !== 'object' || Array.isArray(budgetReservations))) {
    throw new ToolError('memory_integrity', 'Budget reservations have an invalid shape', {kind: 'budget_reservations_invalid'});
  }
  for (const reservation of Object.values(budgetReservations || {})) {
    if (!reservation || !['mission', 'system'].includes(reservation.scope)) {
      throw new ToolError('memory_integrity', 'Budget reservation entry has an invalid shape', {kind: 'budget_reservation_invalid'});
    }
    if (reservation.scope === 'system') continue;
    if (typeof reservation.project_id !== 'string' || typeof reservation.mission_id !== 'string') throw new ToolError('memory_integrity', 'Budget reservation entry has an invalid shape', {kind: 'budget_reservation_invalid'});
    if (reservation.project_id === projectId && (missionId === undefined || reservation.mission_id === missionId)) {
      throw new ToolError('memory_erasure_active_work', 'Release active budget reservations manually, then create a new erasure preview');
    }
  }
  const metadata = usageAttributionMetadata(current);
  const attribution = Object.assign(Object.create(null), metadata._usage_attribution);
  const projectUsage = Object.assign(Object.create(null), attribution[projectId] || {});
  const removed = emptyUsage();
  const selectedMissions = missionId === undefined ? Object.keys(projectUsage) : [missionId];
  for (const id of selectedMissions) {
    const totals = projectUsage[id];
    if (!totals) continue;
    for (const field of Object.keys(removed)) removed[field] += totals[field];
    delete projectUsage[id];
  }
  if (Object.keys(projectUsage).length) attribution[projectId] = projectUsage;
  else delete attribution[projectId];

  const receiptAttribution = Object.assign(Object.create(null), metadata._usage_receipt_attribution);
  const receipts = Object.assign(Object.create(null), current._usage_receipts || {});
  const removedReceipts = new Set();
  for (const [id, owner] of Object.entries(receiptAttribution)) {
    if (owner.project_id === projectId && (missionId === undefined || owner.mission_id === missionId)) {
      removedReceipts.add(id);
      delete receiptAttribution[id];
      delete receipts[id];
    }
  }
  const receiptOrder = Array.isArray(current._usage_receipt_order)
    ? current._usage_receipt_order.filter(id => Object.hasOwn(receipts, id))
    : Object.keys(receipts);

  const totals = {...emptyUsage(), ...current};
  const nextTotals = subtractUsageTotals(totals, removed);
  const allAttributed = emptyUsage();
  for (const missions of Object.values(attribution)) for (const missionTotals of Object.values(missions)) {
    for (const field of Object.keys(allAttributed)) allAttributed[field] += missionTotals[field];
  }
  const unattributed = emptyUsage();
  for (const field of Object.keys(unattributed)) {
    const difference = Number(nextTotals[field] || 0) - allAttributed[field];
    const rounded = field === 'cost_usd' ? roundUsd(difference) : difference;
    if (rounded < 0) throw new ToolError('memory_integrity', 'Attributed usage exceeds its daily aggregate; erasure refused', {kind: 'usage_erasure_aggregate_mismatch'});
    unattributed[field] = rounded;
  }
  return {daily: {...nextTotals,
    _usage_attribution: attribution,
    _usage_receipt_attribution: receiptAttribution,
    _usage_receipts: receipts,
    _usage_receipt_order: receiptOrder,
    ...(current?._system_provider_attempt_receipts ? {_system_provider_attempt_receipts: current._system_provider_attempt_receipts} : {})},
  removed, unattributed, receipts_removed: removedReceipts.size};
}
