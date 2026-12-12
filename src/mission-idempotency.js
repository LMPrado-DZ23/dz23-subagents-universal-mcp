import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {fullPlanHash, validatePlan} from './mission-dag.js';
import {validateMissionTaskRedriveSpec} from './mission-task-reconciliation.js';

const stableJson = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);

export function missionIdempotencyRecord(args, projectId, missionId, nodes) {
  if (!args.idempotency_key) return null;
  const roles = args.roles?.length ? args.roles : ['architect', 'security', 'qa'];
  const routingStrategy = args.routing_strategy || 'first';
  const maxIterations = nodes ? nodes.length : args.max_iterations || 3;
  return {schema: 1, key_sha256: crypto.createHash('sha256').update(args.idempotency_key).digest('hex'),
    request_sha256: crypto.createHash('sha256').update(stableJson({project_id: projectId, mission_id: missionId,
      goal: args.goal, acceptance_criteria: args.acceptance_criteria || [], roles, routing_strategy: routingStrategy,
      max_iterations: maxIterations, nodes, resume_plan: args.resume_plan === true, redrive: args.redrive || null})).digest('hex')};
}

export function prepareMissionStart(args) {
  if (args.idempotency_key && !args.mission_id) throw new ToolError('invalid_argument', 'mission_id is required when idempotency_key is provided so retries resolve to the same mission');
  const nodes = args.plan ? validatePlan(args.plan) : null;
  if (args.redrive) {
    validateMissionTaskRedriveSpec(args.redrive);
    if (!nodes || fullPlanHash(nodes) !== args.redrive.plan_hash) throw new ToolError('mission_reconciliation_stale', 'Redrive must use the exact original normalized DAG plan');
  }
  const projectId = args.project_id || 'default', missionId = args.mission_id || crypto.randomUUID();
  const roles = args.roles?.length ? args.roles : ['architect', 'security', 'qa'];
  const routingStrategy = args.routing_strategy || 'first', maxIterations = nodes ? nodes.length : args.max_iterations || 3;
  return {projectId, missionId, roles, routingStrategy, maxIterations, nodes,
    idempotency: missionIdempotencyRecord(args, projectId, missionId, nodes)};
}

export function replayMissionStartAdmission(admission, job, jobs) {
  jobs.delete(job.id);
  const active = jobs.get(admission.job_id);
  return {job_id: admission.job_id, project_id: job.project_id, mission_id: job.mission_id,
    status: active?.state || admission.state, max_iterations: active?.max_iterations || job.max_iterations,
    replayed: true, persisted: true};
}

export async function findMissionStartReplay(memory, args = {}, jobs = new Map()) {
  if (!args.idempotency_key) return null;
  if (!args.mission_id) throw new ToolError('invalid_argument', 'mission_id is required when idempotency_key is provided so retries resolve to the same mission');
  const nodes = args.plan ? validatePlan(args.plan) : null;
  const projectId = args.project_id || 'default';
  const idem = missionIdempotencyRecord(args, projectId, args.mission_id, nodes);
  return memory.withMissionAdmissionLock(async () => {
    const mission = await memory.getMission(projectId, args.mission_id);
    const prior = [mission?.job_state, ...(Array.isArray(mission?.job_history) ? mission.job_history : [])]
      .filter(state => state?.idempotency?.key_sha256 === idem.key_sha256);
    if (prior.length > 1) throw new ToolError('memory_integrity', 'Mission has duplicate persisted idempotency records', {kind: 'mission_idempotency_duplicate'});
    if (!prior.length) return null;
    if (prior[0].idempotency.request_sha256 !== idem.request_sha256) {
      throw new ToolError('idempotency_conflict', 'idempotency_key was already used with different mission_start arguments');
    }
    const active = jobs.get(prior[0].job_id);
    return {job_id: prior[0].job_id, project_id: projectId, mission_id: args.mission_id,
      status: active?.state || prior[0].state, max_iterations: active?.max_iterations || prior[0].max_iterations,
      replayed: true, persisted: true};
  });
}
