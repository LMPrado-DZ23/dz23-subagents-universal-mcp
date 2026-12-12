import {ToolError} from './errors.js';

export const TASK_TRANSITION_LIMIT = 10_000;

const TASK_TRANSITIONS = Object.freeze({
  blocked: new Set(['blocked', 'ready', 'skipped', 'cancelled']),
  ready: new Set(['ready', 'running', 'skipped', 'cancelled']),
  running: new Set(['running', 'ready', 'retry_wait', 'succeeded', 'failed', 'uncertain', 'dead_letter', 'cancelled']),
  retry_wait: new Set(['retry_wait', 'ready', 'cancelled']),
  succeeded: new Set(['succeeded']),
  failed: new Set(['failed']),
  skipped: new Set(['skipped']),
  uncertain: new Set(['uncertain']),
  dead_letter: new Set(['dead_letter']),
  cancelled: new Set(['cancelled']),
});

export function assertMissionTaskTransition(from, to) {
  if (from === undefined && TASK_TRANSITIONS[to]) return;
  if (!TASK_TRANSITIONS[from]?.has(to)) {
    throw new ToolError('invalid_task_state_transition', 'Mission task state transition is not allowed', {from: from ?? null, to});
  }
}

export function taskTransitionReason(from, to) {
  if (to === 'ready') return from === 'retry_wait' ? 'retry_delay_elapsed' : from === 'running' ? 'attempt_failed_before_limit' : 'dependencies_satisfied';
  return ({
    blocked: 'dependencies_pending', running: 'dispatch_admitted', retry_wait: 'safe_failure_backoff', succeeded: 'provider_returned',
    failed: 'attempts_exhausted', skipped: 'dependency_failed', uncertain: 'effect_outcome_unknown',
    dead_letter: from === 'running' ? 'safe_retry_attempts_exhausted' : 'dead_lettered', cancelled: 'cancelled',
  })[to] || 'state_update';
}
