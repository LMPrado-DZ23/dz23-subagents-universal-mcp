import crypto from 'node:crypto';
import {ForbiddenError, ToolError} from './errors.js';
import {fullPlanHash, validatePlan} from './mission-dag.js';
import {maskSecrets} from './privacy.js';

const ACTION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const HASH = /^[a-f0-9]{64}$/;
const ATTEMPT = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const canonical = value => Array.isArray(value) ? value.map(canonical) : !value || typeof value !== 'object' ? value :
  Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
const digest = value => crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const keys = ['project_id', 'mission_id', 'action_id', 'source_state', 'expected_task_digest', 'task_id', 'task_attempt_id',
  'task_generation', 'next_generation', 'plan_hash', 'expected_sequence', 'expected_call_set_digest', 'actor', 'reason', 'evidence_kind', 'evidence_digest'];
const reconciliationKeys = ['schema', 'action_id', 'project_id', 'mission_id', 'task_id', 'task_attempt_id', 'task_generation',
  'plan_hash', 'expected_sequence', 'call_set_digest', 'provider_call_ids', 'provider_attempt_ids', 'decision', 'actor', 'reason', 'evidence_kind',
  'evidence_digest', 'at', 'source_state', 'source_task_digest', 'redrive_job_id', 'next_generation'];

function invalid(message) { throw new ToolError('invalid_mission_task_reconciliation', message); }
function validSpec(redrive) {
  if (!redrive || Object.getPrototypeOf(redrive) !== Object.prototype || Object.keys(redrive).length !== keys.length ||
      keys.some(key => !Object.hasOwn(redrive, key)) || redrive.source_state !== 'dead_letter' ||
      !ACTION.test(redrive.project_id || '') || !ACTION.test(redrive.mission_id || '') || !ACTION.test(redrive.action_id || '') ||
      !ACTION.test(redrive.task_id || '') || !ATTEMPT.test(redrive.task_attempt_id || '') ||
      !HASH.test(redrive.expected_task_digest || '') || !HASH.test(redrive.expected_call_set_digest || '') ||
      !HASH.test(redrive.plan_hash || '') || !HASH.test(redrive.evidence_digest || '') ||
      !Number.isSafeInteger(redrive.task_generation) || redrive.task_generation < 1 || redrive.next_generation !== redrive.task_generation + 1 ||
      !Number.isSafeInteger(redrive.expected_sequence) || redrive.expected_sequence < 0 ||
      typeof redrive.actor !== 'string' || !/^token:[A-Za-z0-9._:-]{1,128}$/.test(redrive.actor) ||
      typeof redrive.reason !== 'string' || !redrive.reason.trim() || redrive.reason.length > 1000 ||
      /[\u0000-\u001f\u007f]/.test(redrive.reason) || maskSecrets(redrive.reason) !== redrive.reason ||
      typeof redrive.evidence_kind !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(redrive.evidence_kind)) invalid('Dead-letter redrive specification is invalid');
  return redrive;
}

function deadLetterProof(mission, input, nodes) {
  if (!mission || mission.sequence !== input.expected_sequence) throw new ToolError('mission_reconciliation_stale', 'Mission changed; refresh the dead-letter preview');
  const planHash = fullPlanHash(nodes);
  const task = mission.task_state?.tasks?.[input.task_id];
  const node = mission.dag_state?.nodes?.[input.task_id];
  const jobId = mission.dag_state?.job_id;
  const taskTransitions = (mission.task_transitions || []).filter(event => event.job_id === jobId && event.task_id === input.task_id && event.generation === input.task_generation);
  const transition = taskTransitions.at(-1);
  if (taskTransitions.filter(event => event.to_state === 'dead_letter').length !== 1) throw new ToolError('mission_reconciliation_unavailable', 'Dead-letter transition history is ambiguous');
  if (planHash !== input.plan_hash || mission.task_state?.plan_hash !== planHash.slice(0, 16) || mission.dag_state?.plan_hash !== planHash.slice(0, 16) ||
      task?.state !== 'dead_letter' || node?.status !== 'dead_letter' || task.generation !== input.task_generation ||
      task.attempt_id !== input.task_attempt_id || node.attempt_id !== input.task_attempt_id || task.attempts !== task.max_attempts ||
      task.attempt_status !== 'error_returned' || task.attempt_effect_outcome !== 'failed_before_effect' ||
      node.attempt_status !== 'error_returned' || node.attempt_effect_outcome !== 'failed_before_effect' ||
      transition?.from_state !== 'running' || transition.reason !== 'safe_retry_attempts_exhausted' ||
      node.depends_on?.some(id => mission.dag_state.nodes[id]?.status !== 'done')) {
    throw new ToolError('mission_reconciliation_stale', 'Task is not a proven safe, exhausted dead-letter task in the supplied plan');
  }
  const attempts = (mission.task_attempts || []).filter(event => event.job_id === jobId && event.task_id === input.task_id &&
    event.generation === input.task_generation);
  const attemptIds = new Set(attempts.map(event => event.attempt_id));
  const orderedAttempts = [];
  const eventIds = new Set(attempts.map(event => event.event_id));
  let priorVersion = -1;
  if (eventIds.size !== attempts.length || attempts.some(event => !ACTION.test(event.event_id || '') || !Number.isSafeInteger(event.checkpoint_version))) {
    throw new ToolError('mission_reconciliation_unavailable', 'Dead-letter attempt event identifiers or checkpoint versions are invalid');
  }
  for (let number = 1; number <= task.max_attempts; number++) {
    const pair = attempts.filter(event => event.attempt === number);
    if (pair.length !== 2 || pair[0].status !== 'started' || pair[1].status !== 'error_returned' ||
        pair[0].attempt_id !== pair[1].attempt_id || pair[1].effect_outcome !== 'failed_before_effect' ||
        pair[0].checkpoint_version <= priorVersion || pair[1].checkpoint_version <= pair[0].checkpoint_version) {
      throw new ToolError('mission_reconciliation_unavailable', 'Dead-letter attempt sequence is incomplete, reordered or duplicated');
    }
    priorVersion = pair[1].checkpoint_version;
    orderedAttempts.push(...pair);
  }
  if (attempts.length !== task.max_attempts * 2 || attempts.some(event => !attemptIds.has(event.attempt_id))) {
    throw new ToolError('mission_reconciliation_unavailable', 'Dead-letter task attempt history does not prove non-application');
  }
  if (attemptIds.size !== task.max_attempts || [...attemptIds].some(id => attempts.filter(event => event.attempt_id === id).length !== 2)) {
    throw new ToolError('mission_reconciliation_unavailable', 'Dead-letter attempt sequence is incomplete or duplicated');
  }
  const providerEvents = (mission.provider_attempt_events || []).filter(event => event.schema === 2 && attemptIds.has(event.task_attempt_id));
  if (!providerEvents.length || providerEvents.some(event => event.project_id !== input.project_id || event.mission_id !== input.mission_id ||
      event.job_id !== jobId || event.dag_task_id !== input.task_id || event.task_generation !== input.task_generation || event.plan_hash !== planHash)) {
    throw new ToolError('mission_reconciliation_unavailable', 'Provider ledger is missing or does not correlate to the dead-letter task');
  }
  const latest = new Map();
  const allowed = {prepared: new Set(['submitted', 'failed_before_effect']), submitted: new Set(['failed_before_effect'])};
  for (const event of providerEvents) {
    const prior = latest.get(event.attempt_id);
    if ((!prior && event.state !== 'prepared') || (prior && (!allowed[prior.state]?.has(event.state) ||
        ['job_id', 'task_attempt_id', 'task_generation', 'plan_hash', 'provider_call_id', 'provider', 'model'].some(key => prior[key] !== event[key])))) {
      throw new ToolError('mission_reconciliation_unavailable', 'Provider lifecycle does not prove safe terminal failures');
    }
    latest.set(event.attempt_id, event);
  }
  const calls = [...latest.values()].sort((left, right) => left.attempt_id.localeCompare(right.attempt_id));
  if (!calls.length || calls.some(call => call.state !== 'failed_before_effect') ||
      new Set(calls.map(call => call.task_attempt_id)).size !== attemptIds.size || [...attemptIds].some(id => !calls.some(call => call.task_attempt_id === id))) {
    throw new ToolError('mission_reconciliation_unavailable', 'Every provider call for the exhausted attempt must prove failed_before_effect');
  }
  const latestGlobal = new Map();
  for (const event of mission.provider_attempt_events || []) latestGlobal.set(event.attempt_id, event);
  const otherActiveTask = Object.entries(mission.task_state.tasks).some(([id, value]) => id !== input.task_id && ['running', 'uncertain'].includes(value.state));
  const otherActiveCall = [...latestGlobal.values()].some(event => !attemptIds.has(event.task_attempt_id) && ['prepared', 'submitted', 'unknown'].includes(event.state));
  if (otherActiveTask || otherActiveCall) throw new ToolError('mission_reconciliation_stale', 'Another active or uncertain task/provider call blocks selective dead-letter redrive');
  return {task, node, job_id: jobId, attempts: orderedAttempts, attempt_ids: [...attemptIds], provider_attempt_ids: calls.map(call => call.attempt_id),
    calls, call_set_digest: digest(calls), source_task_digest: digest({task, node, transition, attempts, calls})};
}

async function assertNoActiveReservations(memory, input, proof) {
  if (typeof memory.listBudgetReservations !== 'function') throw new ToolError('mission_reconciliation_unavailable', 'Budget reservation inventory is required to verify dead-letter redrive');
  let offset = 0;
  let total = 0;
  do {
    const page = await memory.listBudgetReservations(input.project_id, {limit: 200, offset});
    for (const reservation of page.items) if (reservation.scope === 'mission' && reservation.mission_id === input.mission_id &&
        proof.provider_attempt_ids.includes(reservation.attempt_id) && ['reserved', 'submitted'].includes(reservation.status)) {
      throw new ToolError('mission_reconciliation_unavailable', 'An earlier provider call still has an active budget reservation');
    }
    total = page.total;
    offset += page.items.length;
    if (!page.items.length && offset < total) throw new ToolError('mission_reconciliation_unavailable', 'Budget inventory pagination did not advance');
  } while (offset < total);
}

export function previewMissionDlqRedrive(memory, input, ctx) {
  if (ctx.authenticated !== true || !ctx.scopes?.has('mission:reconcile')) throw new ForbiddenError(['mission:reconcile']);
  if (ctx.projectIds && !ctx.projectIds.has(input.project_id)) throw new ForbiddenError(['project:access']);
  const missionPromise = memory.getMission(input.project_id, input.mission_id);
  return missionPromise.then(mission => {
    const nodes = validatePlan({nodes: input.nodes});
    const proof = deadLetterProof(mission, input, nodes);
    return assertNoActiveReservations(memory, input, proof).then(() => ({project_id: input.project_id, mission_id: input.mission_id, task_id: input.task_id,
      task_attempt_id: input.task_attempt_id, task_generation: input.task_generation, plan_hash: input.plan_hash,
      mission_sequence: mission.sequence, call_set_digest: proof.call_set_digest, source_task_digest: proof.source_task_digest,
      provider_calls: proof.calls.map(({attempt_id, provider_call_id, state}) => ({attempt_id, provider_call_id, state})),
      note: 'Stored failed_before_effect classifications and settled reservations are checked; external evidence authenticity remains a separate dependency.'}));
  });
}

export async function redriveMissionDlqTask(memory, input, ctx, startMission) {
  if (ctx.authenticated !== true || !ctx.scopes?.has('mission:reconcile') || !ctx.scopes.has('mission:reconcile:redrive')) throw new ForbiddenError(['mission:reconcile', 'mission:reconcile:redrive']);
  if (ctx.projectIds && !ctx.projectIds.has(input.project_id)) throw new ForbiddenError(['project:access']);
  if (Object.hasOwn(input, 'lease_token')) throw new ToolError('mission_lease_denied', 'Release the external mission lease before selective dead-letter redrive');
  const nodes = validatePlan({nodes: input.nodes});
  if (!ACTION.test(input.project_id || '') || !ACTION.test(input.mission_id || '') || !ACTION.test(input.task_id || '') ||
      !ATTEMPT.test(input.task_attempt_id || '') || !Number.isSafeInteger(input.task_generation) || input.task_generation < 1 ||
      fullPlanHash(nodes) !== input.plan_hash || !ACTION.test(input.action_id || '') || !HASH.test(input.expected_task_digest || '') ||
      !HASH.test(input.expected_call_set_digest || '') || !HASH.test(input.plan_hash || '') || !HASH.test(input.evidence_digest || '') ||
      !Number.isSafeInteger(input.expected_sequence) || input.expected_sequence < 0 || typeof startMission !== 'function' ||
      typeof ctx.identity !== 'string' || !/^token:[A-Za-z0-9._:-]{1,128}$/.test(ctx.identity) || typeof input.reason !== 'string' ||
      !input.reason.trim() || input.reason.length > 1000 || /[\u0000-\u001f\u007f]/.test(input.reason) || maskSecrets(input.reason) !== input.reason ||
      typeof input.evidence_kind !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(input.evidence_kind)) invalid('Dead-letter redrive fields are invalid');
  const mission = await memory.getMission(input.project_id, input.mission_id);
  if (!mission?.goal) throw new ToolError('mission_not_found', 'Mission goal is unavailable for this redrive');
  const redrive = {project_id: input.project_id, mission_id: input.mission_id, action_id: input.action_id, source_state: 'dead_letter',
    expected_task_digest: input.expected_task_digest, task_id: input.task_id, task_attempt_id: input.task_attempt_id,
    task_generation: input.task_generation, next_generation: input.task_generation + 1, plan_hash: input.plan_hash,
    expected_sequence: input.expected_sequence, expected_call_set_digest: input.expected_call_set_digest, actor: ctx.identity,
    reason: input.reason.trim(), evidence_kind: input.evidence_kind, evidence_digest: input.evidence_digest};
  const existing = (mission.task_reconciliations || []).find(record => record.schema === 4 && record.action_id === input.action_id);
  if (existing) {
    if (!sameRedrivePayload(dlqRedrivePayload(existing), redrive)) throw new ToolError('mission_reconciliation_conflict', 'Dead-letter redrive action id was already used with different data');
    return {authorized: true, replayed: true, job_id: existing.redrive_job_id, next_generation: existing.next_generation};
  }
  const proof = deadLetterProof(mission, redrive, nodes);
  await assertNoActiveReservations(memory, redrive, proof);
  if (proof.call_set_digest !== redrive.expected_call_set_digest || proof.source_task_digest !== redrive.expected_task_digest) {
    throw new ToolError('mission_reconciliation_stale', 'Dead-letter proof does not match the supplied preview digests');
  }
  const result = await startMission({project_id: input.project_id, mission_id: input.mission_id, goal: mission.goal,
    plan: {nodes}, resume_plan: true, redrive, acceptance_criteria: mission.acceptance_criteria,
    idempotency_key: `dz23-dlq:${crypto.createHash('sha256').update(input.action_id).digest('hex')}`});
  return {...result, authorized: true, replayed: false, next_generation: redrive.next_generation};
}

function sameRedrivePayload(left, right) { return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right)); }

export function authorizeMissionDlqRedrive(current, redrive, jobId, nodes, at = new Date().toISOString()) {
  validSpec(redrive);
  if (!current || !Number.isSafeInteger(current.sequence) || current.sequence !== redrive.expected_sequence + 1) throw new ToolError('mission_reconciliation_stale', 'Mission sequence changed beyond the single expected fence-acquisition increment');
  const proof = deadLetterProof(current, {...redrive, expected_sequence: current.sequence}, nodes);
  if (proof.call_set_digest !== redrive.expected_call_set_digest || proof.source_task_digest !== redrive.expected_task_digest ||
      !ACTION.test(jobId || '') || !Number.isFinite(Date.parse(at))) throw new ToolError('mission_reconciliation_stale', 'Dead-letter proof changed before redrive admission');
  const records = current.task_reconciliations || [];
  if (records.some(record => record.task_attempt_id === redrive.task_attempt_id && record.schema === 4)) {
    throw new ToolError('mission_redrive_already_authorized', 'This dead-letter task attempt already has a durable redrive authorization');
  }
  return {schema: 4, action_id: redrive.action_id, project_id: redrive.project_id, mission_id: redrive.mission_id,
    task_id: redrive.task_id, task_attempt_id: redrive.task_attempt_id, task_generation: redrive.task_generation,
    plan_hash: redrive.plan_hash, expected_sequence: redrive.expected_sequence, call_set_digest: proof.call_set_digest,
    provider_call_ids: proof.calls.map(call => call.provider_call_id), provider_attempt_ids: proof.calls.map(call => call.attempt_id), decision: 'redrive_authorized', actor: redrive.actor,
    reason: redrive.reason.trim(), evidence_kind: redrive.evidence_kind, evidence_digest: redrive.evidence_digest, at,
    source_state: 'dead_letter', source_task_digest: proof.source_task_digest, redrive_job_id: jobId, next_generation: redrive.next_generation};
}

export function validMissionDlqRedriveRecord(record) {
  return record?.schema === 4 && Object.keys(record).length === reconciliationKeys.length && reconciliationKeys.every(key => Object.hasOwn(record, key)) &&
    record.decision === 'redrive_authorized' && record.source_state === 'dead_letter' && ACTION.test(record.action_id || '') &&
    ACTION.test(record.project_id || '') && ACTION.test(record.mission_id || '') && ACTION.test(record.task_id || '') &&
    ATTEMPT.test(record.task_attempt_id || '') && ACTION.test(record.redrive_job_id || '') && HASH.test(record.plan_hash || '') &&
    Number.isSafeInteger(record.task_generation) && record.task_generation >= 1 && Number.isSafeInteger(record.expected_sequence) && record.expected_sequence >= 0 &&
    HASH.test(record.call_set_digest || '') && HASH.test(record.source_task_digest || '') && Number.isSafeInteger(record.next_generation) &&
    Number.isSafeInteger(record.next_generation) && record.next_generation === record.task_generation + 1 && Array.isArray(record.provider_call_ids) && record.provider_call_ids.length > 0 &&
    record.provider_call_ids.every(id => ACTION.test(id || '')) && new Set(record.provider_call_ids).size === record.provider_call_ids.length &&
    Array.isArray(record.provider_attempt_ids) && record.provider_attempt_ids.length === record.provider_call_ids.length &&
    record.provider_attempt_ids.every(id => ATTEMPT.test(id || '')) && new Set(record.provider_attempt_ids).size === record.provider_attempt_ids.length &&
    typeof record.actor === 'string' && /^token:[A-Za-z0-9._:-]{1,128}$/.test(record.actor) && typeof record.reason === 'string' &&
    !!record.reason.trim() && record.reason.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(record.reason) && maskSecrets(record.reason) === record.reason && HASH.test(record.evidence_digest || '') &&
    /^[a-z][a-z0-9_]{0,39}$/.test(record.evidence_kind || '') && Number.isFinite(Date.parse(record.at)) && new Date(record.at).toISOString() === record.at;
}

export function dlqRedrivePayload(record) {
  return {project_id: record.project_id, mission_id: record.mission_id, action_id: record.action_id, source_state: record.source_state,
    expected_task_digest: record.source_task_digest, task_id: record.task_id, task_attempt_id: record.task_attempt_id,
    task_generation: record.task_generation, next_generation: record.next_generation, plan_hash: record.plan_hash,
    expected_sequence: record.expected_sequence, expected_call_set_digest: record.call_set_digest, actor: record.actor,
    reason: record.reason, evidence_kind: record.evidence_kind, evidence_digest: record.evidence_digest};
}

export function validateDlqRedriveProviderLedger(mission, record) {
  const sourceTaskAttemptIds = new Set((mission.task_attempts || []).filter(event => event.task_id === record.task_id &&
    event.generation === record.task_generation && event.plan_hash === record.plan_hash.slice(0, 16)).map(event => event.attempt_id));
  const sourceEvents = (mission.provider_attempt_events || []).filter(event => sourceTaskAttemptIds.has(event.task_attempt_id));
  if (new Set(sourceEvents.map(event => event.attempt_id)).size !== record.provider_attempt_ids.length ||
      sourceEvents.some(event => !record.provider_attempt_ids.includes(event.attempt_id)) ||
      record.provider_attempt_ids.some(id => !sourceEvents.some(event => event.attempt_id === id))) return false;
  const linked = new Map();
  for (const event of sourceEvents) {
    if (event.project_id !== record.project_id || event.mission_id !== record.mission_id || !sourceTaskAttemptIds.has(event.task_attempt_id) ||
        event.task_generation !== record.task_generation || event.plan_hash !== record.plan_hash || event.dag_task_id !== record.task_id ||
        record.provider_call_ids[record.provider_attempt_ids.indexOf(event.attempt_id)] !== event.provider_call_id) return false;
    const events = linked.get(event.attempt_id) || [];
    events.push(event);
    linked.set(event.attempt_id, events);
  }
  const allowed = {prepared: new Set(['submitted', 'failed_before_effect']), submitted: new Set(['failed_before_effect'])};
  return linked.size === record.provider_attempt_ids.length && record.provider_attempt_ids.every((attemptId, index) => {
    const events = linked.get(attemptId) || [];
    if (!events.length || events[0].state !== 'prepared' || events.at(-1).state !== 'failed_before_effect' ||
        new Set(events.map(event => event.provider_call_id)).size !== 1 || events[0].provider_call_id !== record.provider_call_ids[index]) return false;
    for (let i = 1; i < events.length; i++) if (!allowed[events[i - 1].state]?.has(events[i].state)) return false;
    return true;
  });
}
