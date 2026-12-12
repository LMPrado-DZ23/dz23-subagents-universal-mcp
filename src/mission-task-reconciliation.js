import {createHash} from 'node:crypto';
import {ForbiddenError, ToolError} from './errors.js';
import {maskSecrets} from './privacy.js';
import {fullPlanHash, validatePlan} from './mission-dag.js';
import {authorizeMissionDlqRedrive, dlqRedrivePayload, previewMissionDlqRedrive, redriveMissionDlqTask, validMissionDlqRedriveRecord,
  validateDlqRedriveProviderLedger} from './mission-dlq-redrive.js';

const ACTION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TASK_ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const RECORD_KEYS = ['schema', 'action_id', 'project_id', 'mission_id', 'task_id', 'task_attempt_id', 'task_generation', 'plan_hash',
  'expected_sequence', 'call_set_digest', 'provider_call_ids', 'decision', 'actor', 'reason', 'evidence_kind', 'evidence_digest', 'at'];
const TERMINAL_RECORD_KEYS = [...RECORD_KEYS, 'resolves_action_id', 'expected_open_digest', 'provider_attempt_id', 'provider_call_id', 'reservation_id', 'provider', 'model'];
const REDRIVE_RECORD_KEYS = [...TERMINAL_RECORD_KEYS, 'resolves_terminal_action_id', 'expected_terminal_digest', 'redrive_job_id', 'next_generation'];
const DLQ_REDRIVE_RECORD_KEYS = ['schema', 'action_id', 'project_id', 'mission_id', 'task_id', 'task_attempt_id', 'task_generation',
  'plan_hash', 'expected_sequence', 'call_set_digest', 'provider_call_ids', 'provider_attempt_ids', 'decision', 'actor', 'reason', 'evidence_kind',
  'evidence_digest', 'at', 'source_state', 'source_task_digest', 'redrive_job_id', 'next_generation'];
export const MISSION_TASK_RECONCILIATION_LIMIT = 10_000;

function invalid(message) { throw new ToolError('invalid_mission_task_reconciliation', message); }

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function digest(value) { return createHash('sha256').update(JSON.stringify(canonical(value)), 'utf8').digest('hex'); }

function requireOperator(ctx, scope) {
  if (ctx.authenticated !== true || typeof ctx.identity !== 'string' || !ctx.identity.startsWith('token:')) {
    throw new ForbiddenError(['authenticated_actor']);
  }
  if (!(ctx.scopes instanceof Set) || !ctx.scopes.has(scope)) throw new ForbiddenError([scope]);
}

export function validateMissionTaskReconciliationHistory(records, {integrity = false, activeReservationIds, activeProviderAttemptIds} = {}) {
  const fail = () => { throw new ToolError(integrity ? 'memory_integrity' : 'mission_reconciliation_unavailable',
    'Mission task reconciliation history has an invalid shape'); };
  if (records === undefined) return [];
  if (!Array.isArray(records) || records.length > MISSION_TASK_RECONCILIATION_LIMIT) fail();
  const actions = new Set();
  const attempts = new Map();
  for (const record of records) {
    const expectedKeys = record?.schema === 1 ? RECORD_KEYS : record?.schema === 2 ? TERMINAL_RECORD_KEYS : record?.schema === 3 ? REDRIVE_RECORD_KEYS : record?.schema === 4 ? DLQ_REDRIVE_RECORD_KEYS : [];
    if (!record || Object.getPrototypeOf(record) !== Object.prototype || Object.keys(record).length !== expectedKeys.length ||
        expectedKeys.some(key => !Object.hasOwn(record, key)) || ![1, 2, 3, 4].includes(record.schema) ||
        (record.schema === 4 && !validMissionDlqRedriveRecord(record)) ||
        (record.schema === 1 ? record.decision !== 'unresolved' : record.schema === 2 ? record.decision !== 'confirmed_not_applied' : record.decision !== 'redrive_authorized') ||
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
        actions.has(record.action_id) || (record.schema >= 2 && record.schema <= 3 && (!ACTION_ID.test(record.resolves_action_id || '') ||
          !SHA256.test(record.expected_open_digest || '') || !ACTION_ID.test(record.provider_attempt_id || '') ||
          !ACTION_ID.test(record.provider_call_id || '') || !ACTION_ID.test(record.reservation_id || '') ||
          typeof record.provider !== 'string' || !record.provider.trim() || typeof record.model !== 'string' || !record.model.trim())) ||
        (record.schema === 3 && (!ACTION_ID.test(record.resolves_terminal_action_id || '') || !SHA256.test(record.expected_terminal_digest || '') ||
          !ACTION_ID.test(record.redrive_job_id || '') || !Number.isSafeInteger(record.next_generation) || record.next_generation !== record.task_generation + 1))) fail();
    const history = attempts.get(record.task_attempt_id) || [];
    if (record.schema === 4 && (history.length !== 0 || record.expected_sequence < 0)) fail();
    if ((record.schema === 1 && history.length !== 0) || (record.schema === 2 && (history.length !== 1 ||
        history[0].schema !== 1 || history[0].action_id !== record.resolves_action_id ||
        digest(history[0]) !== record.expected_open_digest || history[0].actor === record.actor ||
        history[0].project_id !== record.project_id || history[0].mission_id !== record.mission_id ||
        history[0].task_id !== record.task_id || history[0].task_attempt_id !== record.task_attempt_id ||
        history[0].task_generation !== record.task_generation || history[0].plan_hash !== record.plan_hash ||
        history[0].call_set_digest !== record.call_set_digest ||
        JSON.stringify(history[0].provider_call_ids) !== JSON.stringify(record.provider_call_ids) ||
        !record.provider_call_ids.includes(record.provider_call_id) || Date.parse(record.at) < Date.parse(history[0].at))) ||
        (record.schema === 3 && (history.length !== 2 || history[0].schema !== 1 || history[1].schema !== 2 ||
          history[1].action_id !== record.resolves_terminal_action_id || digest(history[1]) !== record.expected_terminal_digest ||
          history[0].actor === record.actor || history[1].actor === record.actor ||
          ['project_id', 'mission_id', 'task_id', 'task_attempt_id', 'task_generation', 'plan_hash', 'call_set_digest'].some(key => history[1][key] !== record[key]) ||
          JSON.stringify(history[1].provider_call_ids) !== JSON.stringify(record.provider_call_ids) ||
          history[1].resolves_action_id !== record.resolves_action_id || history[1].expected_open_digest !== record.expected_open_digest ||
          history[1].provider_attempt_id !== record.provider_attempt_id || history[1].provider_call_id !== record.provider_call_id ||
          history[1].reservation_id !== record.reservation_id || history[1].provider !== record.provider || history[1].model !== record.model ||
          record.expected_sequence < history[1].expected_sequence + 1 || Date.parse(record.at) < Date.parse(history[1].at)))) fail();
    actions.add(record.action_id);
    history.push(record);
    attempts.set(record.task_attempt_id, history);
  }
  if (activeReservationIds && records.some(record => record.schema >= 2 && record.schema <= 3 && activeReservationIds.has(record.reservation_id))) fail();
  if (activeProviderAttemptIds && records.some(record => record.schema === 4 && record.provider_attempt_ids.some(id => activeProviderAttemptIds.has(id)))) fail();
  return records;
}

function redrivePayload(record) {
  if (record.schema === 4) return dlqRedrivePayload(record);
  return {project_id: record.project_id, mission_id: record.mission_id, action_id: record.action_id, resolves_terminal_action_id: record.resolves_terminal_action_id,
    expected_terminal_digest: record.expected_terminal_digest, task_id: record.task_id, task_attempt_id: record.task_attempt_id,
    task_generation: record.task_generation, next_generation: record.next_generation, plan_hash: record.plan_hash,
    expected_sequence: record.expected_sequence, expected_call_set_digest: record.call_set_digest,
    reason: record.reason, evidence_kind: record.evidence_kind, evidence_digest: record.evidence_digest, actor: record.actor};
}

export function validateMissionTaskRedriveSpec(redrive) {
  if (redrive?.source_state === 'dead_letter') {
    const expected = ['project_id', 'mission_id', 'action_id', 'source_state', 'expected_task_digest', 'task_id', 'task_attempt_id',
      'task_generation', 'next_generation', 'plan_hash', 'expected_sequence', 'expected_call_set_digest', 'actor', 'reason', 'evidence_kind', 'evidence_digest'];
    if (Object.getPrototypeOf(redrive) !== Object.prototype || Object.keys(redrive).length !== expected.length ||
        expected.some(key => !Object.hasOwn(redrive, key)) || !/^[a-f0-9]{64}$/.test(redrive.expected_task_digest || '') ||
        !/^[a-f0-9]{64}$/.test(redrive.expected_call_set_digest || '') || redrive.next_generation !== redrive.task_generation + 1) invalid('Persisted dead-letter redrive specification is invalid');
    const {expected_task_digest, source_state, ...rest} = redrive;
    validInput({...rest, resolves_action_id: 'dlq-redrive', expected_open_digest: redrive.expected_task_digest});
    if (source_state !== 'dead_letter') invalid('Persisted dead-letter redrive source is invalid');
    return redrive;
  }
  const keys = ['project_id', 'mission_id', 'action_id', 'resolves_terminal_action_id', 'expected_terminal_digest', 'task_id',
    'task_attempt_id', 'task_generation', 'next_generation', 'plan_hash', 'expected_sequence', 'expected_call_set_digest',
    'actor', 'reason', 'evidence_kind', 'evidence_digest'];
  if (!redrive || Object.getPrototypeOf(redrive) !== Object.prototype || Object.keys(redrive).length !== keys.length ||
      keys.some(key => !Object.hasOwn(redrive, key)) || !ACTION_ID.test(redrive.resolves_terminal_action_id || '') ||
      !SHA256.test(redrive.expected_terminal_digest || '') || !SHA256.test(redrive.expected_call_set_digest || '') ||
      redrive.next_generation !== redrive.task_generation + 1) {
    invalid('Persisted task redrive specification is invalid');
  }
  validInput({...redrive, expected_call_set_digest: redrive.expected_call_set_digest});
  if (typeof redrive.actor !== 'string' || !/^token:[A-Za-z0-9._:-]{1,128}$/.test(redrive.actor)) invalid('Persisted task redrive actor is invalid');
  return redrive;
}

export function authorizeMissionTaskRedrive(current, redrive, jobId, nodes, at = new Date().toISOString()) {
  validateMissionTaskRedriveSpec(redrive);
  if (redrive.source_state === 'dead_letter') return authorizeMissionDlqRedrive(current, redrive, jobId, nodes, at);
  validateMissionTaskReconciliationHistory(current?.task_reconciliations);
  const records = current.task_reconciliations || [];
  const terminal = records.find(record => record.schema === 2 && record.action_id === redrive.resolves_terminal_action_id &&
    record.task_attempt_id === redrive.task_attempt_id);
  if (!terminal || digest(terminal) !== redrive.expected_terminal_digest || terminal.decision !== 'confirmed_not_applied' ||
      terminal.actor === redrive.actor || terminal.task_id !== redrive.task_id || terminal.task_generation !== redrive.task_generation ||
      terminal.plan_hash !== redrive.plan_hash || terminal.call_set_digest !== redrive.expected_call_set_digest ||
      redrive.expected_sequence < terminal.expected_sequence + 1) {
    throw new ToolError('mission_reconciliation_stale', 'Redrive authorization does not match the current terminal decision');
  }
  const opening = records.find(record => record.schema === 1 && record.action_id === terminal.resolves_action_id &&
    record.task_attempt_id === terminal.task_attempt_id);
  if (!opening || opening.actor === redrive.actor || opening.actor === terminal.actor) {
    throw new ForbiddenError(['mission:reconcile:redrive_distinct_actor']);
  }
  if (redrive.expected_sequence > current.sequence) {
    throw new ToolError('mission_reconciliation_stale', 'Redrive admission sequence is ahead of the current mission');
  }
  // The public request was checked against the exact pre-launch sequence. Acquiring
  // the mission fence advances sequence once before the queued authorization CAS.
  const correlated = correlate(current, {...redrive, expected_sequence: current.sequence});
  if (correlated.call_set_digest !== terminal.call_set_digest || correlated.calls.some(call =>
    !terminal.provider_call_ids.includes(call.provider_call_id))) {
    throw new ToolError('mission_reconciliation_stale', 'Provider call history changed since the terminal decision');
  }
  if (records.some(record => record.schema === 3 && record.task_attempt_id === redrive.task_attempt_id)) {
    throw new ToolError('mission_redrive_already_authorized', 'This uncertain task attempt already has a durable redrive authorization');
  }
  const task = current.task_state.tasks[redrive.task_id];
  const targetNode = nodes?.find(node => node.id === redrive.task_id);
  if (!targetNode || fullPlanHash(nodes) !== redrive.plan_hash || targetNode.depends_on.some(id => current.dag_state?.nodes?.[id]?.status !== 'done')) {
    throw new ToolError('mission_reconciliation_stale', 'Redrive plan or prerequisite task state does not match the original task');
  }
  const othersActive = Object.entries(current.task_state.tasks).some(([id, value]) => id !== redrive.task_id &&
    ['running', 'uncertain'].includes(value?.state));
  const latestProvider = new Map();
  for (const event of current.provider_attempt_events || []) latestProvider.set(event.attempt_id, event);
  const otherCallsActive = [...latestProvider.values()].some(event => event.task_attempt_id !== redrive.task_attempt_id &&
    ['prepared', 'submitted', 'unknown'].includes(event.state));
  if (task?.state !== 'uncertain' || task.attempt_id !== redrive.task_attempt_id || task.generation !== redrive.task_generation ||
      othersActive || otherCallsActive || !ACTION_ID.test(jobId || '') || !Number.isFinite(Date.parse(at))) {
    throw new ToolError('mission_reconciliation_stale', 'Mission no longer matches the isolated uncertain task eligible for redrive');
  }
  return {schema: 3, action_id: redrive.action_id, project_id: redrive.project_id, mission_id: redrive.mission_id,
    task_id: redrive.task_id, task_attempt_id: redrive.task_attempt_id, task_generation: redrive.task_generation,
    plan_hash: redrive.plan_hash, expected_sequence: redrive.expected_sequence, call_set_digest: terminal.call_set_digest,
    provider_call_ids: [...terminal.provider_call_ids], decision: 'redrive_authorized', actor: redrive.actor,
    reason: redrive.reason.trim(), evidence_kind: redrive.evidence_kind, evidence_digest: redrive.evidence_digest, at,
    resolves_action_id: terminal.resolves_action_id, expected_open_digest: terminal.expected_open_digest,
    provider_attempt_id: terminal.provider_attempt_id, provider_call_id: terminal.provider_call_id,
    reservation_id: terminal.reservation_id, provider: terminal.provider, model: terminal.model,
    resolves_terminal_action_id: terminal.action_id, expected_terminal_digest: digest(terminal), redrive_job_id: jobId,
    next_generation: redrive.task_generation + 1};
}

export function validateQueuedMissionTaskRedrive(mission, redrive, jobId, nodes) {
  if (!redrive) return null;
  validateMissionTaskRedriveSpec(redrive);
  validateMissionTaskReconciliationHistory(mission?.task_reconciliations);
  if (!Array.isArray(nodes) || fullPlanHash(nodes) !== redrive.plan_hash || mission?.job_queue?.job_id !== jobId ||
      !['queued', 'claimed'].includes(mission.job_queue.state) || mission.job_state?.job_id !== jobId || mission.job_state.state !== 'queued') {
    throw new ToolError('mission_redrive_recovery_invalid', 'Queued redrive job metadata is inconsistent');
  }
  const schema = redrive.source_state === 'dead_letter' ? 4 : 3;
  const auth = mission.task_reconciliations.find(record => record.schema === schema && record.action_id === redrive.action_id);
  if (!auth || auth.redrive_job_id !== jobId || !samePayload(redrivePayload(auth), redrive) ||
      !samePayload(mission.job_queue.spec?.redrive, redrive) ||
      mission.task_state?.plan_hash !== redrive.plan_hash.slice(0, 16) || mission.dag_state?.plan_hash !== redrive.plan_hash.slice(0, 16)) {
    throw new ToolError('mission_redrive_recovery_invalid', 'Queued redrive authorization does not match its durable audit record');
  }
  const task = mission.task_state.tasks?.[redrive.task_id];
  const source = redrive.source_state || 'uncertain';
  if (task?.state !== source || task.attempt_id !== redrive.task_attempt_id || task.generation !== redrive.task_generation ||
      (mission.task_attempts || []).some(event => event.job_id === jobId) ||
      (mission.provider_attempt_events || []).some(event => event.job_id === jobId)) {
    throw new ToolError('mission_redrive_recovery_invalid', 'A queued redrive already has task/provider execution evidence');
  }
  return auth;
}

export function validateMissionTaskRedriveState(mission, options = {}) {
  const records = validateMissionTaskReconciliationHistory(mission?.task_reconciliations, options);
  for (const auth of records.filter(record => record.schema === 3 || record.schema === 4)) {
    if (auth.schema === 4) {
      if (!validateDlqRedriveProviderLedger(mission, auth)) throw new ToolError(options.integrity ? 'memory_integrity' : 'mission_reconciliation_unavailable',
        'Dead-letter redrive provider-attempt identifiers are not linked to complete safe-failure events');
    }
    const taskAttempts = (mission.task_attempts || []).filter(event => event.job_id === auth.redrive_job_id &&
      event.task_id === auth.task_id && event.generation === auth.next_generation);
    if (taskAttempts.some(event => !['started', 'returned', 'error_returned', 'outcome_unknown'].includes(event.status)) ||
        new Set(taskAttempts.map(event => event.event_id)).size !== taskAttempts.length) {
      throw new ToolError(options.integrity ? 'memory_integrity' : 'mission_reconciliation_unavailable',
        'Task redrive attempt history is invalid');
    }
    const jobExists = mission.job_state?.job_id === auth.redrive_job_id ||
      (mission.job_history || []).some(job => job.job_id === auth.redrive_job_id);
    if (!jobExists) throw new ToolError(options.integrity ? 'memory_integrity' : 'mission_reconciliation_unavailable',
      'Task redrive job is missing from mission history');
    if (taskAttempts.length) {
      const attemptIds = new Set(taskAttempts.map(event => event.attempt_id));
      const started = taskAttempts.find(event => event.status === 'started');
      const starts = taskAttempts.filter(event => event.status === 'started');
      const transition = (mission.task_transitions || []).filter(event => event.redrive_action_id === auth.action_id &&
        event.job_id === auth.redrive_job_id && event.task_id === auth.task_id && event.generation === auth.next_generation &&
        event.from_state === (auth.source_state || 'uncertain') && event.to_state === 'running');
      const providerEvents = (mission.provider_attempt_events || []).filter(event => attemptIds.has(event.task_attempt_id));
      if (!started || starts.length !== attemptIds.size || started.attempt_id === auth.task_attempt_id || transition.length !== 1 || providerEvents.some(event =>
        event.job_id !== auth.redrive_job_id || event.task_generation !== auth.next_generation || event.plan_hash !== auth.plan_hash)) {
        throw new ToolError(options.integrity ? 'memory_integrity' : 'mission_reconciliation_unavailable',
          'Task redrive generation is not linked consistently to its fenced job and provider history');
      }
    }
    if (mission.job_queue?.job_id === auth.redrive_job_id && ['queued', 'claimed', 'running', 'retry_wait', 'recovery_blocked'].includes(mission.job_queue.state) &&
        (!mission.job_queue.spec?.redrive || !samePayload(redrivePayload(auth), mission.job_queue.spec.redrive))) {
      throw new ToolError(options.integrity ? 'memory_integrity' : 'mission_reconciliation_unavailable',
        'Task redrive queue specification does not match its audit record');
    }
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

export async function redriveMissionTask(memory, input, ctx, startMission) {
  requireOperator(ctx, 'mission:reconcile');
  requireOperator(ctx, 'mission:reconcile:redrive');
  if (ctx.projectIds && !ctx.projectIds.has(input.project_id)) throw new ForbiddenError(['project:access']);
  if (Object.hasOwn(input, 'lease_token')) throw new ToolError('mission_lease_denied', 'Release the external mission lease and retry redrive without a lease token so durable recovery can be enabled');
  validInput(input);
  if (!ACTION_ID.test(input.resolves_terminal_action_id || '') || !SHA256.test(input.expected_terminal_digest || '') ||
      !Array.isArray(input.nodes) || typeof startMission !== 'function') invalid('Mission task redrive fields are invalid');
  const nodes = validatePlan({nodes: input.nodes});
  if (fullPlanHash(nodes) !== input.plan_hash) throw new ToolError('mission_reconciliation_stale', 'Redrive plan does not match the original full plan digest');
  const mission = await memory.getMission(input.project_id, input.mission_id);
  if (!mission?.goal) throw new ToolError('mission_not_found', 'Mission goal is unavailable for this redrive');
  const redrive = {project_id: input.project_id, mission_id: input.mission_id, action_id: input.action_id,
    resolves_terminal_action_id: input.resolves_terminal_action_id, expected_terminal_digest: input.expected_terminal_digest,
    task_id: input.task_id, task_attempt_id: input.task_attempt_id, task_generation: input.task_generation,
    next_generation: input.task_generation + 1, plan_hash: input.plan_hash, expected_sequence: input.expected_sequence,
    expected_call_set_digest: input.expected_call_set_digest, actor: ctx.identity, reason: input.reason.trim(),
    evidence_kind: input.evidence_kind, evidence_digest: input.evidence_digest};
  const existing = (mission.task_reconciliations || []).find(record => record.schema === 3 && record.action_id === input.action_id);
  if (existing) {
    if (!samePayload(redrivePayload(existing), redrive)) throw new ToolError('mission_reconciliation_conflict', 'Redrive action id was already used with different data');
    return {authorized: true, replayed: true, job_id: existing.redrive_job_id, next_generation: existing.next_generation,
      note: 'This redrive action is already durably authorized; inspect its job status before taking another action.'};
  }
  authorizeMissionTaskRedrive(mission, redrive, 'job-redrive-preflight', nodes);
  const result = await startMission({project_id: input.project_id, mission_id: input.mission_id, goal: mission.goal,
    plan: {nodes}, resume_plan: true, redrive, acceptance_criteria: mission.acceptance_criteria, lease_token: input.lease_token});
  return {...result, authorized: true, replayed: false, next_generation: redrive.next_generation,
    note: 'A fresh queued mission job was admitted. Its first fenced DAG checkpoint consumes the authorization and starts the new generation; provider calls still require fresh budget admission.'};
}

export function missionTaskReconciliationRunners(memory, {startMission} = {}) {
  return {
    mission_task_reconciliation_preview: (args, ctx) => previewMissionTaskReconciliation(memory, args, ctx),
    mission_task_reconciliation_open: (args, ctx) => openMissionTaskReconciliation(memory, args, ctx),
    mission_task_reconciliation_decide: (args, ctx) => decideMissionTaskReconciliation(memory, args, ctx),
    mission_task_reconciliation_redrive: (args, ctx) => redriveMissionTask(memory, args, ctx, startMission),
    mission_task_dlq_redrive_preview: (args, ctx) => previewMissionDlqRedrive(memory, args, ctx),
    mission_task_dlq_redrive: (args, ctx) => redriveMissionDlqTask(memory, args, ctx, startMission)
  };
}
