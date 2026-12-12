import path from 'node:path';
import {ToolError} from './errors.js';
import {atomicJson, readJson} from './fsutil.js';

const POLICY_SCHEMA = 1;

function jobStates(mission) {
  const states = [];
  const persisted = mission?.job_state;
  if (persisted?.job_id) states.push({id: persisted.job_id, state: persisted.state});
  const loop = mission?.loop_state;
  if (loop?.job_id && !states.some(item => item.id === loop.job_id)) {
    const state = loop.status === 'iteration_completed' ? 'running' : loop.status;
    states.push({id: loop.job_id, state});
  }
  return states;
}

const terminalJobState = state => ['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'superseded'].includes(state);

function validatePolicy(policy) {
  if (!policy || policy.schema !== POLICY_SCHEMA || !Number.isInteger(policy.global_limit) || policy.global_limit < 1 || policy.global_limit > 16 ||
      !Number.isInteger(policy.project_limit) || policy.project_limit < 1 || policy.project_limit > 16) {
    throw new ToolError('memory_integrity', 'Persisted mission admission policy is invalid', {kind: 'mission_admission_policy_invalid'});
  }
  return policy;
}

/** Serialize admission decisions across processes sharing one configured MemoryStore. */
export async function withMissionAdmission(memory, job, cfg, admit) {
  const globalLimit = cfg.maxMissionJobs || 2;
  const projectLimit = cfg.maxMissionJobsPerProject || globalLimit;
  return memory.withMissionAdmissionLock(async directory => {
    const policyFile = path.join(directory, 'policy.json');
    const currentPolicy = validatePolicy(await readJson(policyFile, {
      schema: POLICY_SCHEMA, global_limit: globalLimit, project_limit: projectLimit
    }, {root: memory.root}));
    if (currentPolicy.global_limit !== globalLimit || currentPolicy.project_limit !== projectLimit) {
      throw new ToolError('mission_admission_config_mismatch', 'Mission admission limits differ from the policy already registered for this memory store', {
        global_limit: currentPolicy.global_limit, project_limit: currentPolicy.project_limit
      });
    }
    // Persist the policy before the first admission so a process restart or a
    // second harness cannot silently use a more permissive limit.
    await atomicJson(policyFile, currentPolicy);
    if (job.idempotency) {
      const mission = await memory.getMission(job.project_id, job.mission_id);
      const prior = [mission?.job_state, ...(Array.isArray(mission?.job_history) ? mission.job_history : [])]
        .filter(state => state?.idempotency?.key_sha256 === job.idempotency.key_sha256);
      if (prior.length > 1) throw new ToolError('memory_integrity', 'Mission has duplicate persisted idempotency records', {kind: 'mission_idempotency_duplicate'});
      if (prior.length) {
        const previous = prior[0];
        if (previous.idempotency.request_sha256 !== job.idempotency.request_sha256) {
          throw new ToolError('idempotency_conflict', 'idempotency_key was already used with different mission_start arguments');
        }
        return {replayed: true, job_id: previous.job_id, state: previous.state};
      }
    }
    let globalCount = 0;
    let projectCount = 0;
    for (const projectId of await memory.listProjects()) {
      for (const missionId of await memory.listMissions(projectId)) {
        const mission = await memory.getMission(projectId, missionId);
        const activeStates = jobStates(mission).filter(item => !terminalJobState(item.state));
        if (!activeStates.length) continue;
        // Recovery reattaches to an existing admission; resuming replaces the
        // paused predecessor in the same mission and does not consume a slot.
        if (projectId === job.project_id && missionId === job.mission_id &&
            activeStates.every(item => item.id === job.id || (job.resumes_job_id && item.id === job.resumes_job_id))) continue;
        globalCount++;
        if (projectId === job.project_id) projectCount++;
      }
    }
    // The current job's persisted record is excluded above for idempotent
    // recovery/resume accounting, then added back for the capacity decision.
    if (globalCount + 1 > globalLimit || projectCount + 1 > projectLimit) {
      throw new ToolError('mission_jobs_busy', 'Mission admission capacity is full; retry after an existing job reaches a terminal state', {
        global_active: globalCount, global_limit: globalLimit,
        project_active: projectCount, project_limit: projectLimit
      });
    }
    return admit();
  });
}
