import {createHash} from 'node:crypto';
import {ForbiddenError, ToolError} from './errors.js';
import {maskSecrets} from './privacy.js';

const ACTION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TASK_ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const RECORD_KEYS = ['schema', 'action_id', 'project_id', 'mission_id', 'task_id', 'task_attempt_id', 'task_generation', 'plan_hash',
  'expected_sequence', 'call_set_digest', 'provider_call_ids', 'decision', 'actor', 'reason', 'evidence_kind', 'evidence_digest', 'at'];
export const MISSION_TASK_RECONCILIATION_LIMIT = 10_000;

function invalid(message) {
  throw new ToolError('invalid_mission_task_reconciliation', message);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value)), 'utf8').digest('hex');
}

function requireOperator(ctx, scope) {
  if (ctx.authenticated !== true || typeof ctx.identity !== 'string' || !ctx.identity.startsWith('token:')) {
    throw new ForbiddenError(['authenticated_actor']);
  }
  if (!(ctx.scopes instanceof Set) || !ctx.scopes.has(scope)) throw new ForbiddenError([scope]);
}

export function validateMissionTaskReconciliationHistory(records, {integrity = false} = {}) {
  const fail = () => { throw new ToolError(integrity ? 'memory_integrity' : 'mission_reconciliation_unavailable',
    'Mission task reconciliation history has an invalid shape'); };
  if (records === undefined) return [];
  if (!Array.isArray(records) || records.length > MISSION_TASK_RECONCILIATION_LIMIT) fail();
  const actions = new Set();
  const attempts = new Set();
  for (const record of records) {
    if (!record || Object.getPrototypeOf(record) !== Object.prototype || Object.keys(record).length !== RECORD_KEYS.length ||
        RECORD_KEYS.some(key => !Object.hasOwn(record, key)) || record.schema !== 1 || record.decision !== 'unresolved' ||
        !ACTION_ID.test(record.action_id || '') || !ACTION_ID.test(record.project_id || '') || !ACTION_ID.test(record.mission_id || '') ||
        !ACTION_ID.test(record.task_id || '') || !TASK_ATTEMPT_ID.test(record.task_attempt_id || '') ||
        !Number.isSafeInteger(record.task_generation) || record.task_generation < 1 || !SHA256.test(record.plan_hash || '') ||
        !Number.isSafeInteger(record.expected_sequence) || record.expected_sequence < 0 || !SHA256.test(record.call_set_digest || '') ||
        !Array.isArray(record.provider_call_ids) || !record.provider_call_ids.length || record.provider_call_ids.length > 1000 ||
        record.provider_call_ids.some(id => !ACTION_ID.test(id || '')) || new Set(record.provider_call_ids).size !== record.provider_call_ids.length ||
        typeof record.actor !== 'string' || !/^token:[A-Za-z0-9._:-]{1,128}$/.test(record.actor) ||
        typeof record.reason !== 'string' || !record.reason.trim() || record.reason.length > 1000 || /[\u0000-\u001f\u007f]/.test(record.reason) ||
        typeof record.evidence_kind !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(record.evidence_kind) ||
        !SHA256.test(record.evidence_digest || '') || !Number.isFinite(Date.parse(record.at)) || new Date(record.at).toISOString() !== record.at ||
        actions.has(record.action_id) || attempts.has(record.task_attempt_id)) fail();
    actions.add(record.action_id);
    attempts.add(record.task_attempt_id);
  }
  return records;
}

function correlate(mission, input) {
  if (!mission || mission.sequence !== input.expected_sequence) {
    throw new ToolError('mission_reconciliation_stale', 'Mission state changed; refresh status and retry');
  }
  if (!Array.isArray(mission.task_attempts) || !Array.isArray(mission.provider_attempt_events)) {
    throw new ToolError('mission_reconciliation_unavailable', 'Task or provider attempt history is unavailable');
  }
  validateMissionTaskReconciliationHistory(mission.task_reconciliations);
  const task = mission.task_state?.tasks?.[input.task_id];
  const taskAttempts = mission.task_attempts.filter(item => item?.attempt_id === input.task_attempt_id);
  const taskAttempt = taskAttempts.at(-1);
  if (!task || task.state !== 'uncertain' || task.generation !== input.task_generation || task.attempt_id !== input.task_attempt_id ||
      !taskAttempt || taskAttempt.task_id !== input.task_id || taskAttempt.generation !== input.task_generation ||
      taskAttempt.plan_hash !== input.plan_hash || taskAttempt.status !== 'outcome_unknown' ||
      mission.dag_state?.plan_hash !== input.plan_hash || mission.dag_state?.job_id !== taskAttempt.job_id) {
    throw new ToolError('mission_reconciliation_stale', 'Task attempt is not the current uncertain attempt in the supplied plan');
  }
  const correlated = mission.provider_attempt_events.filter(event => event?.schema === 2 && event.task_attempt_id === input.task_attempt_id);
  if (!correlated.length || correlated.some(event => event.project_id !== mission.project_id || event.mission_id !== mission.mission_id ||
      event.job_id !== taskAttempt.job_id || event.dag_task_id !== input.task_id || event.task_generation !== input.task_generation ||
      event.plan_hash !== input.plan_hash || !ACTION_ID.test(event.attempt_id || '') || !ACTION_ID.test(event.provider_call_id || ''))) {
    throw new ToolError('mission_reconciliation_unavailable', 'Provider call history is missing or does not match the task attempt');
  }
  const latest = new Map();
  const transitions = {prepared: new Set(['submitted', 'failed_before_effect']), submitted: new Set(['succeeded', 'failed_before_effect', 'unknown']),
    succeeded: new Set(), failed_before_effect: new Set(), unknown: new Set()};
  const immutable = ['project_id', 'mission_id', 'job_id', 'task_id', 'task_attempt_id', 'task_generation', 'plan_hash', 'dag_task_id',
    'provider_call_id', 'provider', 'model', 'role'];
  for (const event of correlated) {
    const prior = latest.get(event.attempt_id);
    if (!Object.hasOwn(transitions, event.state) || !Number.isFinite(Date.parse(event.at)) || new Date(event.at).toISOString() !== event.at ||
        (!prior && event.state !== 'prepared') || (prior && (immutable.some(key => prior[key] !== event[key]) || !transitions[prior.state].has(event.state)))) {
      throw new ToolError('mission_reconciliation_unavailable', 'Provider call lifecycle history is invalid or incomplete');
    }
    latest.set(event.attempt_id, event);
  }
  const calls = [...latest.values()].sort((a, b) => a.attempt_id.localeCompare(b.attempt_id));
  if (!calls.some(event => event.state === 'unknown') || calls.some(event => !['unknown', 'failed_before_effect', 'succeeded'].includes(event.state))) {
    throw new ToolError('mission_reconciliation_unavailable', 'Task provider calls are not in a reconcilable terminal state');
  }
  return {task, calls, call_set_digest: digest(calls)};
}

export async function previewMissionTaskReconciliation(memory, input, ctx) {
  requireOperator(ctx, 'mission:reconcile');
  const mission = await memory.getMission(input.project_id, input.mission_id);
  const result = correlate(mission, input);
  return {project_id: input.project_id, mission_id: input.mission_id, task_id: input.task_id,
    task_attempt_id: input.task_attempt_id, task_generation: input.task_generation, plan_hash: input.plan_hash,
    mission_sequence: mission.sequence, provider_calls: result.calls.map(({attempt_id, provider_call_id, state}) => ({attempt_id, provider_call_id, state})),
    call_set_digest: result.call_set_digest, note: 'Digest binds the stored call metadata; it does not prove evidence authenticity or completeness outside this ledger.'};
}

function validInput(input) {
  if (!ACTION_ID.test(input.action_id || '') || !ACTION_ID.test(input.task_id || '') ||
      !TASK_ATTEMPT_ID.test(input.task_attempt_id || '') || !Number.isSafeInteger(input.task_generation) || input.task_generation < 1 ||
      !Number.isSafeInteger(input.expected_sequence) || input.expected_sequence < 0 || !SHA256.test(input.plan_hash || '') ||
      !SHA256.test(input.expected_call_set_digest || '') || !/^[a-z][a-z0-9_]{0,39}$/.test(input.evidence_kind || '') ||
      !SHA256.test(input.evidence_digest || '') || typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 1000 ||
      /[\u0000-\u001f\u007f]/.test(input.reason)) invalid('Mission reconciliation fields are invalid');
  if (maskSecrets(input.reason) !== input.reason) invalid('Mission reconciliation reason must not contain secret-like values');
}

function samePayload(left, right) {
  const {at: _leftAt, ...a} = left;
  const {at: _rightAt, ...b} = right;
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export async function openMissionTaskReconciliation(memory, input, ctx) {
  requireOperator(ctx, 'mission:reconcile');
  validInput(input);
  if (ctx.projectIds && !ctx.projectIds.has(input.project_id)) throw new ForbiddenError(['project:access']);
  const at = new Date().toISOString();
  let replayed = false;
  const updated = await memory.mutateMission(input.project_id, input.mission_id, current => {
    const records = current.task_reconciliations ?? [];
    validateMissionTaskReconciliationHistory(records);
    const existing = records.find(record => record.action_id === input.action_id);
    if (existing) {
      const requested = {schema: 1, action_id: input.action_id, project_id: input.project_id, mission_id: input.mission_id,
        task_id: input.task_id, task_attempt_id: input.task_attempt_id, task_generation: input.task_generation, plan_hash: input.plan_hash,
        expected_sequence: input.expected_sequence, decision: 'unresolved', actor: ctx.identity, reason: input.reason.trim(),
        evidence_kind: input.evidence_kind, evidence_digest: input.evidence_digest};
      const {at: _at, call_set_digest: _digest, provider_call_ids: _calls, ...existingPayload} = existing;
      if (!samePayload(existingPayload, requested) || existing.call_set_digest !== input.expected_call_set_digest) {
        throw new ToolError('mission_reconciliation_conflict', 'Action id was already used with different reconciliation data');
      }
      replayed = true;
      return current;
    }
    const {calls, call_set_digest} = correlate(current, input);
    if (call_set_digest !== input.expected_call_set_digest) {
      throw new ToolError('mission_reconciliation_stale', 'Provider call set changed; refresh status and retry');
    }
    if (records.length >= MISSION_TASK_RECONCILIATION_LIMIT) {
      throw new ToolError('mission_reconciliation_ledger_full', 'Mission reconciliation history reached its fixed limit');
    }
    const record = {schema: 1, action_id: input.action_id, project_id: input.project_id, mission_id: input.mission_id,
      task_id: input.task_id, task_attempt_id: input.task_attempt_id, task_generation: input.task_generation, plan_hash: input.plan_hash,
      expected_sequence: input.expected_sequence, call_set_digest, provider_call_ids: calls.map(event => event.provider_call_id),
      decision: 'unresolved', actor: ctx.identity, reason: input.reason.trim(), evidence_kind: input.evidence_kind,
      evidence_digest: input.evidence_digest, at};
    if (records.some(item => item.task_attempt_id === input.task_attempt_id)) {
      throw new ToolError('mission_reconciliation_exists', 'This task attempt already has a reconciliation record');
    }
    return {...current, task_reconciliations: [...records, record], sequence: (current.sequence || 0) + 1, updated_at: at};
  });
  const record = updated.task_reconciliations?.find(item => item.action_id === input.action_id);
  return record ? {opened: true, replayed, record} : {opened: false};
}

export function missionTaskReconciliationRunners(memory) {
  return {
    mission_task_reconciliation_preview: (args, ctx) => previewMissionTaskReconciliation(memory, args, ctx),
    mission_task_reconciliation_open: (args, ctx) => openMissionTaskReconciliation(memory, args, ctx)
  };
}
