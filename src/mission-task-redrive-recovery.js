import {ToolError} from './errors.js';
import {fullPlanHash} from './mission-dag.js';
import {assertMissionFence} from './mission-fencing.js';
import {validateMissionTaskReconciliationHistory, validateMissionTaskRedriveSpec} from './mission-task-reconciliation.js';
import {dlqRedrivePayload} from './mission-dlq-redrive.js';
import {appendProviderAttemptEvent} from './provider-attempt-ledger.js';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function samePayload(left, right) {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

function redrivePayload(record) {
  if (record.schema === 4) return dlqRedrivePayload(record);
  return {project_id: record.project_id, mission_id: record.mission_id, action_id: record.action_id,
    resolves_terminal_action_id: record.resolves_terminal_action_id, expected_terminal_digest: record.expected_terminal_digest,
    task_id: record.task_id, task_attempt_id: record.task_attempt_id, task_generation: record.task_generation,
    next_generation: record.next_generation, plan_hash: record.plan_hash, expected_sequence: record.expected_sequence,
    expected_call_set_digest: record.call_set_digest, reason: record.reason, evidence_kind: record.evidence_kind,
    evidence_digest: record.evidence_digest, actor: record.actor};
}

export function validatePreDispatchMissionTaskRedriveRecovery(mission, redrive, jobId, nodes, {expectedFence} = {}) {
  validateMissionTaskRedriveSpec(redrive);
  validateMissionTaskReconciliationHistory(mission?.task_reconciliations);
  const schema = redrive.source_state === 'dead_letter' ? 4 : 3;
  const auth = mission?.task_reconciliations?.find(record => record.schema === schema && record.action_id === redrive.action_id);
  const task = mission?.task_state?.tasks?.[redrive.task_id];
  const starts = (mission?.task_attempts || []).filter(event => event.job_id === jobId && event.task_id === redrive.task_id &&
    event.generation === redrive.next_generation);
  const jobAttempts = (mission?.task_attempts || []).filter(event => event.job_id === jobId);
  const transitions = (mission?.task_transitions || []).filter(event => event.job_id === jobId && event.redrive_action_id === redrive.action_id &&
    event.task_id === redrive.task_id && event.generation === redrive.next_generation && event.from_state === (redrive.source_state || 'uncertain') && event.to_state === 'running');
  const leaseFence = mission?.lease_fence;
  const fenceExpiry = Date.parse(leaseFence?.expires_at || '');
  if (!leaseFence || !Number.isSafeInteger(leaseFence.epoch) || leaseFence.epoch < 1 ||
      !/^[a-f0-9]{64}$/.test(leaseFence.token_hash || '') || !Number.isFinite(fenceExpiry) ||
      (leaseFence.released !== undefined && typeof leaseFence.released !== 'boolean')) {
    throw new ToolError('mission_redrive_recovery_invalid', 'Redrive recovery requires a valid persisted mission fence');
  }
  if (expectedFence) assertMissionFence(mission, expectedFence);
  else if (leaseFence.released !== true && fenceExpiry > Date.now()) {
    throw new ToolError('mission_busy', 'Redrive recovery waits for the prior mission fence to expire');
  }
  const providerEvents = (mission?.provider_attempt_events || []).filter(event => event.job_id === jobId);
  const latestProvider = new Map();
  const providerHistory = new Map();
  const providerTransitions = {prepared: new Set(['failed_before_effect', 'submitted']), submitted: new Set(['failed_before_effect'])};
  let safeNoEffectHistory = true;
  for (const event of providerEvents) {
    const events = providerHistory.get(event.attempt_id) || [];
    const prior = events.at(-1);
    if ((!prior && event.state !== 'prepared') || (prior && (!providerTransitions[prior.state]?.has(event.state) ||
        ['job_id', 'task_id', 'provider_call_id', 'provider', 'model', 'role', 'task_attempt_id', 'task_generation', 'plan_hash', 'dag_task_id']
          .some(key => prior[key] !== event[key])))) safeNoEffectHistory = false;
    events.push(event);
    providerHistory.set(event.attempt_id, events);
    latestProvider.set(event.attempt_id, event);
  }
  if ([...latestProvider.values()].some(event => !['prepared', 'failed_before_effect'].includes(event.state))) safeNoEffectHistory = false;
  const invalid = [];
  if (!auth || auth.redrive_job_id !== jobId || !samePayload(redrivePayload(auth), redrive)) invalid.push('authorization');
  if (!Array.isArray(nodes) || fullPlanHash(nodes) !== redrive.plan_hash) invalid.push('plan');
  if (mission?.job_queue?.job_id !== jobId || mission.job_queue.state !== 'running' || !samePayload(mission.job_queue.spec?.redrive, redrive)) invalid.push('queue');
  if (mission.job_state?.job_id !== jobId || mission.job_state.state !== 'running' || mission.loop_state?.job_id !== jobId || mission.loop_state.status !== 'running') invalid.push('job_state');
  if (!safeNoEffectHistory) invalid.push('provider_dispatch');
  if (task?.state !== 'running' || task.generation !== redrive.next_generation || !starts.length ||
      starts.some(event => event.status !== 'started') || new Set(starts.map(event => event.attempt_id)).size !== starts.length ||
      starts.at(-1)?.attempt_id !== task.attempt_id || task.attempt_id === redrive.task_attempt_id) invalid.push('task_attempt');
  if (transitions.length !== 1) invalid.push('task_transition');
  if (jobAttempts.some(event => event.task_id !== redrive.task_id || event.generation !== redrive.next_generation || event.status !== 'started')) invalid.push('other_attempt');
  if (invalid.length) throw new ToolError('mission_redrive_recovery_invalid', `Redrive recovery proof failed: ${invalid.join(',')}`);
  return auth;
}

export async function closePreparedRedriveProviderAttempts(memory, mission, jobId, fence) {
  const latest = new Map();
  for (const event of mission?.provider_attempt_events || []) if (event.job_id === jobId) latest.set(event.attempt_id, event);
  for (const event of latest.values()) if (event.state === 'prepared') {
    const {attempt_id, job_id, task_id, provider_call_id, provider, model, role, task_attempt_id, task_generation, plan_hash, dag_task_id} = event;
    await appendProviderAttemptEvent(memory, event.project_id, event.mission_id,
      {attempt_id, job_id, task_id, provider_call_id, provider, model, role, task_attempt_id, task_generation, plan_hash, dag_task_id},
      'failed_before_effect', {fence});
  }
}

export async function assertNoActiveMissionReservations(memory, projectId, missionId) {
  if (typeof memory?.listBudgetReservations !== 'function') {
    throw new ToolError('mission_redrive_recovery_invalid', 'Redrive recovery requires a durable budget reservation inventory');
  }
  let offset = 0;
  let total = 0;
  do {
    let page;
    try { page = await memory.listBudgetReservations(projectId, {limit: 200, offset}); }
    catch { throw new ToolError('mission_redrive_recovery_invalid', 'Budget reservation inventory is unavailable; redrive recovery is blocked'); }
    if (!page || !Array.isArray(page.items) || !Number.isSafeInteger(page.total) || page.total < 0) {
      throw new ToolError('mission_redrive_recovery_invalid', 'Budget reservation inventory returned an invalid page; redrive recovery is blocked');
    }
    if (page.items.some(item => item.scope === 'mission' && item.project_id === projectId && item.mission_id === missionId &&
        ['reserved', 'submitted'].includes(item.status))) {
      throw new ToolError('mission_redrive_recovery_invalid', 'An active budget reservation blocks pre-dispatch redrive recovery');
    }
    total = page.total;
    offset += page.items.length;
    if (!page.items.length && offset < total) {
      throw new ToolError('mission_redrive_recovery_invalid', 'Budget reservation pagination did not advance; redrive recovery is blocked');
    }
  } while (offset < total);
}

export function prepareMissionTaskRedriveDag(nodes, dag, redrive, {recovered = false} = {}) {
  const target = dag[redrive.task_id];
  const source = redrive.source_state || 'uncertain';
  if (target.status !== (recovered ? 'uncertain' : source) || target.generation !== (recovered ? redrive.next_generation : redrive.task_generation)) {
    throw new ToolError('mission_redrive_recovery_invalid', `Redrive target is no longer the expected ${source} generation`);
  }
  target.status = 'pending';
  target.generation = redrive.next_generation;
  if (!recovered) target.attempts = 0;
  // This generation has no provider dispatch yet (pre-dispatch recovery validates that fact).
  // Its explicit authorization starts a fresh bounded budget; ordinary task retries keep counts.
  target.provider_dispatches = 0;
  delete target.escalation_claimed;
  for (const key of ['attempt_id', 'attempt_status', 'attempt_effect_outcome', 'error', 'finished_at', 'provider', 'model', 'output']) delete target[key];
  const affected = new Set([redrive.task_id]);
  for (let changed = true; changed;) {
    changed = false;
    for (const node of nodes) if (!affected.has(node.id) && node.depends_on.some(id => affected.has(id))) {
      affected.add(node.id);
      changed = true;
    }
  }
  for (const node of nodes) {
    const entry = dag[node.id];
    if (node.id !== redrive.task_id && affected.has(node.id) && entry.status === 'skipped' && entry.error === 'dependency_failed') {
      entry.status = 'pending';
      entry.attempts = 0;
      delete entry.error;
      delete entry.finished_at;
    }
  }
}
