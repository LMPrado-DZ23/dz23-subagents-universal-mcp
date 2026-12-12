import {createHash} from 'node:crypto';
import {ForbiddenError, ToolError} from './errors.js';
import {maskSecrets} from './privacy.js';

const ACTION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TASK_ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const RECORD_KEYS = ['schema', 'action_id', 'project_id', 'mission_id', 'task_id', 'task_attempt_id', 'task_generation', 'plan_hash',
  'expected_sequence', 'call_set_digest', 'provider_call_ids', 'decision', 'actor', 'reason', 'evidence_kind', 'evidence_digest', 'at'];
const TERMINAL_RECORD_KEYS = [...RECORD_KEYS, 'resolves_action_id', 'expected_open_digest', 'provider_attempt_id', 'provider_call_id', 'reservation_id', 'provider', 'model'];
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

export function validateMissionTaskReconciliationHistory(records, {integrity = false, activeReservationIds} = {}) {
  const fail = () => { throw new ToolError(integrity ? 'memory_integrity' : 'mission_reconciliation_unavailable',
    'Mission task reconciliation history has an invalid shape'); };
  if (records === undefined) return [];
  if (!Array.isArray(records) || records.length > MISSION_TASK_RECONCILIATION_LIMIT) fail();
  const actions = new Set();
  const attempts = new Map();
  for (const record of records) {
    const expectedKeys = record?.schema === 1 ? RECORD_KEYS : record?.schema === 2 ? TERMINAL_RECORD_KEYS : [];
    if (!record || Object.getPrototypeOf(record) !== Object.prototype || Object.keys(record).length !== expectedKeys.length ||
        expectedKeys.some(key => !Object.hasOwn(record, key)) || ![1, 2].includes(record.schema) ||
        (record.schema === 1 ? record.decision !== 'unresolved' : record.decision !== 'confirmed_not_applied') ||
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
        actions.has(record.action_id) || (record.schema === 2 && (!ACTION_ID.test(record.resolves_action_id || '') ||
          !SHA256.test(record.expected_open_digest || '') || !ACTION_ID.test(record.provider_attempt_id || '') ||
          !ACTION_ID.test(record.provider_call_id || '') || !ACTION_ID.test(record.reservation_id || '') ||
          typeof record.provider !== 'string' || !record.provider.trim() || typeof record.model !== 'string' || !record.model.trim()))) fail();
    const history = attempts.get(record.task_attempt_id) || [];
    if ((record.schema === 1 && history.length !== 0) || (record.schema === 2 && (history.length !== 1 ||
        history[0].schema !== 1 || history[0].action_id !== record.resolves_action_id ||
        digest(history[0]) !== record.expected_open_digest || history[0].actor === record.actor ||
        history[0].project_id !== record.project_id || history[0].mission_id !== record.mission_id ||
        history[0].task_id !== record.task_id || history[0].task_attempt_id !== record.task_attempt_id ||
        history[0].task_generation !== record.task_generation || history[0].plan_hash !== record.plan_hash ||
        history[0].call_set_digest !== record.call_set_digest ||
        JSON.stringify(history[0].provider_call_ids) !== JSON.stringify(record.provider_call_ids) ||
        !record.provider_call_ids.includes(record.provider_call_id) || Date.parse(record.at) < Date.parse(history[0].at)))) fail();
    actions.add(record.action_id);
    history.push(record);
    attempts.set(record.task_attempt_id, history);
  }
  if (activeReservationIds && records.some(record => record.schema === 2 && activeReservationIds.has(record.reservation_id))) fail();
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
  const taskCheckpointPlanHash = input.plan_hash.slice(0, 16);
  if (!task || task.state !== 'uncertain' || task.generation !== input.task_generation || task.attempt_id !== input.task_attempt_id ||
      !taskAttempt || taskAttempt.task_id !== input.task_id || taskAttempt.generation !== input.task_generation ||
      taskAttempt.plan_hash !== taskCheckpointPlanHash || taskAttempt.status !== 'outcome_unknown' ||
      mission.task_state?.plan_hash !== taskCheckpointPlanHash ||
      mission.dag_state?.plan_hash !== taskCheckpointPlanHash || mission.dag_state?.job_id !== taskAttempt.job_id) {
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
  validateMissionTaskReconciliationHistory(mission?.task_reconciliations);
  const result = correlate(mission, input);
  const opened = (mission.task_reconciliations || []).find(record => record.task_attempt_id === input.task_attempt_id && record.schema === 1);
  return {project_id: input.project_id, mission_id: input.mission_id, task_id: input.task_id,
    task_attempt_id: input.task_attempt_id, task_generation: input.task_generation, plan_hash: input.plan_hash,
    mission_sequence: mission.sequence, provider_calls: result.calls.map(({attempt_id, provider_call_id, state}) => ({attempt_id, provider_call_id, state})),
    call_set_digest: result.call_set_digest, ...(opened ? {open_action_id: opened.action_id, open_record_digest: digest(opened)} : {}),
    note: 'Digests bind stored metadata; they do not prove evidence authenticity or completeness outside this ledger.'};
}

export function applyTerminalMissionTaskReconciliation(current, record) {
  const records = current.task_reconciliations ?? [];
  validateMissionTaskReconciliationHistory(records);
  const existing = records.find(item => item.action_id === record.action_id);
  if (existing) {
    if (!samePayload(existing, record)) throw new ToolError('mission_reconciliation_conflict', 'Action id was already used with different reconciliation data');
    return {mission: current, replayed: true, record: existing};
  }
  const opened = records.find(item => item.schema === 1 && item.action_id === record.resolves_action_id && item.task_attempt_id === record.task_attempt_id);
  if (!opened || digest(opened) !== record.expected_open_digest || opened.actor === record.actor) {
    throw new ToolError('mission_reconciliation_conflict', 'Terminal decision must resolve an open review with a distinct authenticated actor');
  }
  const result = correlate(current, record);
  if (result.call_set_digest !== record.call_set_digest || result.calls.filter(call => call.state === 'unknown').length !== 1 ||
      result.calls.some(call => !['unknown', 'failed_before_effect'].includes(call.state))) {
    throw new ToolError('mission_reconciliation_stale', 'Task provider calls are not exclusively one unknown call plus proven pre-effect failures');
  }
  const unknown = result.calls.find(call => call.state === 'unknown');
  if (unknown.attempt_id !== record.provider_attempt_id || unknown.provider_call_id !== record.provider_call_id ||
      unknown.provider !== record.provider || unknown.model !== record.model ||
      records.some(item => item.task_attempt_id === record.task_attempt_id && item.schema === 2)) {
    throw new ToolError('mission_reconciliation_stale', 'Unknown provider call or terminal state changed; refresh status');
  }
  const next = {...current, task_reconciliations: [...records, record], sequence: (current.sequence || 0) + 1, updated_at: record.at};
  return {mission: next, replayed: false, record};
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

async function allMissionReservations(memory, projectId) {
  const items = [];
  let offset = 0;
  let total = 0;
  do {
    const page = await memory.listBudgetReservations(projectId, {limit: 200, offset});
    items.push(...page.items);
    total = page.total;
    offset += page.items.length;
    if (!page.items.length && offset < total) throw new ToolError('mission_reconciliation_unavailable', 'Budget reservation inventory pagination did not advance');
  } while (offset < total);
  return items;
}

export async function decideMissionTaskReconciliation(memory, input, ctx) {
  requireOperator(ctx, 'mission:reconcile:approve');
  requireOperator(ctx, 'mission:reconcile');
  if (ctx.projectIds && !ctx.projectIds.has(input.project_id)) throw new ForbiddenError(['project:access']);
  validInput(input);
  if (!ACTION_ID.test(input.resolves_action_id || '') || !SHA256.test(input.expected_open_digest || '') ||
      input.decision !== 'confirmed_not_applied') invalid('Only confirmed_not_applied is supported by this decision operation');
  const mission = await memory.getMission(input.project_id, input.mission_id);
  const previous = mission?.task_reconciliations?.find(record => record.action_id === input.action_id);
  if (previous) {
    const same = previous.schema === 2 && previous.actor === ctx.identity && previous.resolves_action_id === input.resolves_action_id &&
      previous.expected_open_digest === input.expected_open_digest && previous.task_id === input.task_id &&
      previous.task_attempt_id === input.task_attempt_id && previous.task_generation === input.task_generation &&
      previous.plan_hash === input.plan_hash && previous.expected_sequence === input.expected_sequence &&
      previous.call_set_digest === input.expected_call_set_digest && previous.decision === input.decision &&
      previous.reason === input.reason.trim() && previous.evidence_kind === input.evidence_kind && previous.evidence_digest === input.evidence_digest;
    if (!same) throw new ToolError('mission_reconciliation_conflict', 'Action id was already used with different reconciliation data');
    return {decided: true, replayed: true, record: previous, task_state: 'uncertain', reservation_released: true};
  }
  const opened = mission?.task_reconciliations?.find(record => record.schema === 1 && record.action_id === input.resolves_action_id && record.task_attempt_id === input.task_attempt_id);
  if (!opened || digest(opened) !== input.expected_open_digest || opened.actor === ctx.identity) {
    throw new ToolError('mission_reconciliation_conflict', 'An unresolved opening and a distinct authenticated approver are required');
  }
  const correlated = correlate(mission, input);
  if (correlated.call_set_digest !== input.expected_call_set_digest || correlated.calls.filter(call => call.state === 'unknown').length !== 1 ||
      correlated.calls.some(call => !['unknown', 'failed_before_effect'].includes(call.state))) {
    throw new ToolError('mission_reconciliation_unavailable', 'Decision requires exactly one unknown call and only proven pre-effect failures otherwise');
  }
  const unknown = correlated.calls.find(call => call.state === 'unknown');
  const reservations = await allMissionReservations(memory, input.project_id);
  const matches = reservations.filter(item => item.scope === 'mission' && item.project_id === input.project_id && item.mission_id === input.mission_id &&
    item.status === 'submitted' && item.attempt_id === unknown.attempt_id && item.provider_call_id === unknown.provider_call_id &&
    item.provider === unknown.provider && item.model === unknown.model);
  if (matches.length !== 1) throw new ToolError('mission_reconciliation_unavailable', 'Exactly one active reservation must match the unknown provider call');
  const at = new Date().toISOString();
  const record = {schema: 2, action_id: input.action_id, project_id: input.project_id, mission_id: input.mission_id,
    task_id: input.task_id, task_attempt_id: input.task_attempt_id, task_generation: input.task_generation, plan_hash: input.plan_hash,
    expected_sequence: input.expected_sequence, call_set_digest: correlated.call_set_digest,
    provider_call_ids: correlated.calls.map(call => call.provider_call_id), decision: 'confirmed_not_applied',
    actor: ctx.identity, reason: input.reason.trim(), evidence_kind: input.evidence_kind, evidence_digest: input.evidence_digest, at,
    resolves_action_id: opened.action_id, expected_open_digest: digest(opened), provider_attempt_id: unknown.attempt_id,
    provider_call_id: unknown.provider_call_id, reservation_id: matches[0].id, provider: unknown.provider, model: unknown.model};
  const result = await memory.reconcileMissionTask(record);
  return {decided: true, replayed: result.replayed, record: result.record, task_state: 'uncertain', reservation_released: true,
    note: 'This decision releases the matching reservation only; it does not establish provider evidence authenticity, succeed the task, release dependents or dispatch work.'};
}

export function missionTaskReconciliationRunners(memory) {
  return {
    mission_task_reconciliation_preview: (args, ctx) => previewMissionTaskReconciliation(memory, args, ctx),
    mission_task_reconciliation_open: (args, ctx) => openMissionTaskReconciliation(memory, args, ctx),
    mission_task_reconciliation_decide: (args, ctx) => decideMissionTaskReconciliation(memory, args, ctx)
  };
}
