import {ToolError} from './errors.js';

const LOOP_TO_JOB_STATE = Object.freeze({
  queued: 'queued',
  running: 'running',
  iteration_completed: 'running',
  retry_wait: 'retry_wait',
  paused: 'paused',
  completed: 'completed',
  awaiting_acceptance: 'awaiting_acceptance',
  failed: 'failed',
  failed_safe: 'failed_safe',
  cancelled: 'cancelled',
  deadline_exceeded: 'deadline_exceeded',
});

const JOB_TRANSITIONS = Object.freeze({
  queued: new Set(['running', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded']),
  running: new Set(['running', 'retry_wait', 'paused', 'completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded']),
  retry_wait: new Set(['retry_wait', 'running', 'paused', 'completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded']),
  paused: new Set(['cancelled', 'superseded']),
  completed: new Set(['completed']),
  awaiting_acceptance: new Set(['awaiting_acceptance']),
  failed: new Set(['failed']),
  failed_safe: new Set(['failed_safe']),
  cancelled: new Set(['cancelled']),
  deadline_exceeded: new Set(['deadline_exceeded']),
});

export function jobStateForLoopStatus(status) {
  const state = LOOP_TO_JOB_STATE[status];
  if (!state) throw new ToolError('invalid_job_state', 'Mission job status is not part of the persisted job state contract', {status});
  return state;
}

export function assertJobTransition(from, to) {
  if (from === undefined && to === 'queued') return;
  if (!JOB_TRANSITIONS[from]?.has(to)) {
    throw new ToolError('invalid_job_transition', 'Mission job state transition is not allowed', {from: from ?? null, to});
  }
}
