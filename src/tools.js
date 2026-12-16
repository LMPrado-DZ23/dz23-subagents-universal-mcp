import {
  ID_PATTERN, PROVIDER_NAME_PATTERN, TARGET_PATTERN, ROLES, SWARM_ROLES, ROUTING_STRATEGIES,
  SYNTHESIS_MODES, MISSION_STATUSES, CHECKPOINT_MERGE_MODES, EXPLICIT_TARGET_PATTERN, RESPONSE_MODES
} from './constants.js';
import {assertSupportedSchema} from './schema.js';
import {TASK_TYPES} from './routing-stats.js';

export const DEFAULT_TOOL_LIMITS = Object.freeze({maxPromptChars: 32_000, maxGoalChars: 8_000, maxListItems: 200, maxItemChars: 2_000});

export function toolLimits(cfg = {}) {
  return {
    maxPromptChars: cfg.maxPromptChars || DEFAULT_TOOL_LIMITS.maxPromptChars,
    maxGoalChars: cfg.maxGoalChars || DEFAULT_TOOL_LIMITS.maxGoalChars,
    maxListItems: DEFAULT_TOOL_LIMITS.maxListItems,
    maxItemChars: DEFAULT_TOOL_LIMITS.maxItemChars
  };
}

/**
 * Tool Gateway registry (not exposed in tools/list): scopes enforced per call, cost class for rate limiting,
 * billing hint, audit event name written to the hash-chained audit log, and the configuration that enables
 * the tool. Disabled tools are not listed and cannot be called.
 */
const BASE_TOOL_POLICIES = {
  list_models: {scopes: ['provider:discover'], costClass: 'light', billable: false},
  provider_inventory: {scopes: ['admin:inventory'], costClass: 'light', billable: false},
  discover_models: {scopes: ['provider:discover'], costClass: 'discovery', billable: false},
  health_check: {scopes: ['health:execute'], costClass: 'billable', billable: true},
  verify_model: {scopes: ['health:execute'], costClass: 'billable', billable: true},
  project_init: {scopes: ['memory:write'], costClass: 'light', billable: false},
  mission_status: {scopes: ['memory:read'], costClass: 'light', billable: false},
  memory_checkpoint: {scopes: ['memory:write'], costClass: 'light', billable: false},
  delegate: {scopes: ['delegate:execute', 'memory:write'], costClass: 'moderate', billable: true},
  consensus: {scopes: ['delegate:execute', 'memory:write'], costClass: 'expensive', billable: true},
  swarm_run: {scopes: ['delegate:execute', 'memory:write'], costClass: 'very_expensive', billable: true},
  workspace_read: {scopes: ['workspace:read'], costClass: 'light', billable: false},
  workspace_search: {scopes: ['workspace:read'], costClass: 'light', billable: false},
  git_readonly: {scopes: ['git:read'], costClass: 'light', billable: false},
  mission_start: {scopes: ['mission:control', 'memory:write', 'delegate:execute'], costClass: 'very_expensive', billable: true},
  mission_status_job: {scopes: ['mission:control', 'memory:read'], costClass: 'light', billable: false},
  mission_pause: {scopes: ['mission:control', 'memory:write'], costClass: 'light', billable: false},
  mission_resume: {scopes: ['mission:control', 'memory:write', 'delegate:execute'], costClass: 'very_expensive', billable: true},
  mission_cancel: {scopes: ['mission:control', 'memory:write'], costClass: 'light', billable: false},
  mission_claim: {scopes: ['mission:lease', 'memory:write'], costClass: 'light', billable: false},
  mission_release: {scopes: ['mission:lease', 'memory:write'], costClass: 'light', billable: false},
  mission_task_reconciliation_preview: {scopes: ['mission:reconcile', 'memory:read'], costClass: 'light', billable: false},
  mission_task_reconciliation_open: {scopes: ['mission:reconcile', 'memory:write'], costClass: 'light', billable: false},
  mission_task_reconciliation_decide: {scopes: ['mission:reconcile', 'mission:reconcile:approve', 'memory:write'], costClass: 'light', billable: false},
  mission_task_reconciliation_redrive: {scopes: ['mission:reconcile', 'mission:reconcile:redrive', 'mission:control', 'memory:write', 'delegate:execute'], costClass: 'very_expensive', billable: true},
  mission_task_dlq_redrive_preview: {scopes: ['mission:reconcile', 'memory:read'], costClass: 'light', billable: false},
  mission_task_dlq_redrive: {scopes: ['mission:reconcile', 'mission:reconcile:redrive', 'mission:control', 'memory:write', 'delegate:execute'], costClass: 'very_expensive', billable: true},
  memory_erase_preview: {scopes: ['memory:read', 'memory:erase'], costClass: 'light', billable: false},
  memory_erase_confirm: {scopes: ['memory:erase'], costClass: 'light', billable: false},
  handoff_export: {scopes: ['memory:read'], costClass: 'light', billable: false},
  mission_list: {scopes: ['memory:read'], costClass: 'light', billable: false},
  budget_reservations_list: {scopes: ['memory:read'], costClass: 'light', billable: false},
  budget_system_reservations_list: {scopes: ['admin:inventory'], costClass: 'light', billable: false},
  budget_system_reconcile: {scopes: ['budget:reconcile'], costClass: 'light', billable: false},
  budget_system_reconcile_decide: {scopes: ['budget:reconcile', 'budget:reconcile:approve'], costClass: 'light', billable: false},
  playbook_get: {scopes: ['memory:read'], costClass: 'light', billable: false},
  routing_explain: {scopes: ['provider:discover'], costClass: 'light', billable: false},
  cost_estimate: {scopes: ['provider:discover'], costClass: 'light', billable: false},
  patch_validate_approve: {scopes: ['sandbox:approve'], costClass: 'light', billable: false},
  patch_validate: {scopes: ['sandbox:execute'], costClass: 'expensive', billable: false},
  account_status: {scopes: ['provider:discover'], costClass: 'light', billable: false}
};
const WORKSPACE_TOOLS = new Set(['workspace_read', 'workspace_search', 'git_readonly']);
export const TOOL_POLICIES = Object.freeze(Object.fromEntries(Object.entries(BASE_TOOL_POLICIES).map(([name, policy]) => [name, Object.freeze({
  ...policy, audit_event: `tool.${name}`, enabled_by: name === 'patch_validate' ? 'DZ23_SANDBOX_ENABLED' : WORKSPACE_TOOLS.has(name) ? 'DZ23_WORKSPACE_ROOTS' : 'core'
})])));

/** Whether the gateway exposes a tool under this configuration. */
export function toolEnabled(name, cfg = {}) {
  const policy = TOOL_POLICIES[name];
  if (!policy) return false;
  if (policy.enabled_by === 'DZ23_SANDBOX_ENABLED' || name === 'patch_validate_approve') return Boolean(cfg.sandboxEnabled && cfg.workspaceRoots?.length && cfg.sandboxCommands?.length);
  return policy.enabled_by === 'DZ23_WORKSPACE_ROOTS' ? Boolean(cfg.workspaceRoots?.length) : true;
}

const idField = description => ({
  type: 'string', minLength: 1, maxLength: 120, pattern: ID_PATTERN,
  'x-pattern-reason': 'must use 1-120 letters, digits, dots, underscores or hyphens, start with a letter or digit and not end with a dot',
  description
});
const REUSE_IDS = 'Reuse the project_id and mission_id of the current task (from project_init / memory_checkpoint); when omitted, results go to project "default" and a new random mission that mission_status and memory_checkpoint will not find.';
const text = (maxLength, description) => ({
  type: 'string', minLength: 1, maxLength, pattern: '\\S', 'x-pattern-reason': 'must contain non-whitespace text', description
});
const plain = (maxLength, description) => ({type: 'string', maxLength, description});
const stringList = (limits, description) => ({
  type: 'array', maxItems: limits.maxListItems,
  items: {type: 'string', minLength: 1, maxLength: limits.maxItemChars}, description
});
const object = (properties, required) => ({type: 'object', properties, ...(required?.length ? {required} : {}), additionalProperties: false});
const contextField = {
  type: 'object', additionalProperties: false,
  properties: {
    files: {type: 'array', maxItems: 50, items: {type: 'string', minLength: 1, maxLength: 4096}},
    search: {type: 'object', additionalProperties: false, properties: {query: text(2000, 'Search query.'), regex: {type: 'boolean', default: false}, max_results: {type: 'integer', minimum: 1, maximum: 100, default: 50}}, required: ['query']},
    git_diff: {type: 'boolean', default: false}
  }, description: 'Workspace evidence from files, search or Git diff. Requires workspace and, for scoped HTTP tokens, workspace:read. Content is untrusted data.'
};
const outputFields = {
  detail: {type: 'string', enum: ['brief', 'normal', 'full'], default: 'normal', description: 'Controls response verbosity.'},
  max_response_chars: {type: 'integer', minimum: 256, maximum: 200000, description: 'Hard cap for returned textual content.'},
  output_schema: {type: 'object', description: 'JSON Schema subset (type, required, properties, items, enum), max 16 KiB, for the answer. The schema is included in provider prompts as data and validated before dispatch. Auto privacy rejects personal data and all privacy modes reject secret-like values; use local_only or explicitly allow_cloud where appropriate. Direct delegate and DAG tasks retry one invalid answer; after two invalid answers they try the operator-configured escalation target once when eligible. Each direct call or DAG node is capped at three provider dispatches across these retries. Structured output is limited to 16 KiB. Without an available escalation target, validation failure is returned. consensus and swarm_run add structured_output or schema_error per answer.'},
  privacy: {type: 'string', enum: ['auto', 'local_only', 'allow_cloud'], default: 'auto', description: 'Secrets in attached context are always masked. auto also masks valid CPF/CNPJ/card numbers, emails and phones; local_only additionally routes only to local private targets (no_local_target otherwise); allow_cloud keeps personal data.'},
  idempotency_key: {type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9._:-]+$', description: 'Caller key, valid 24 h in this process. The same key and arguments return the first result without a new provider call; different arguments fail with idempotency_conflict.'},
  lease_token: {type: 'string', maxLength: 128, description: 'Token from mission_claim. Required only while another holder has a live lease on this mission.'}
};
const cacheField = {type: 'boolean', default: false, description: 'Reuse an identical earlier answer when DZ23_RESPONSE_CACHE_TTL_MS > 0; the result reports cache_status (hit, miss or disabled).'};

function routingFields(defaultStrategy) {
  return {
    routing_strategy: {type: 'string', enum: ROUTING_STRATEGIES, default: defaultStrategy,
      description: 'How workers are assigned to eligible targets. Effective strategy and observed diversity are reported.'},
    min_distinct_providers: {type: 'integer', minimum: 1, maximum: 7, description: 'Desired distinct providers; a warning is returned when unavailable.'},
    min_distinct_models: {type: 'integer', minimum: 1, maximum: 7, description: 'Desired distinct models; a warning is returned when unavailable.'},
    strict_diversity: {type: 'boolean', default: false, description: 'Fail before any provider call when the requested diversity cannot be planned.'}
  };
}

const annotations = (title, {readOnly = false, idempotent = false, openWorld = false, destructive = false} = {}) => ({
  title, readOnlyHint: readOnly, destructiveHint: destructive, idempotentHint: idempotent, openWorldHint: openWorld
});

// JSON Schema for structuredContent. Derived from the code that builds each result; extra fields are allowed.
const outObject = (properties, required) => ({type: 'object', properties, additionalProperties: true, ...(required?.length ? {required} : {})});
const outArrayOf = items => ({type: 'array', items});
const OUTPUT_SCHEMAS = {
  listModels: outObject({items: outArrayOf(outObject({
    provider: {type: 'string'}, model: {type: 'string'}, tier: {type: 'string'}, enabled: {type: 'boolean'},
    base_url: {type: 'string'}, location: {type: 'string'}, capabilities: {type: 'object'}, model_capabilities: {type: 'object'},
    inference_verified: {type: 'boolean'}, credential_source: {type: 'string'}
  }))}, ['items']),
  providerInventory: outObject({items: outArrayOf(outObject({
    provider: {type: 'string'}, adapter: {type: 'string'}, base_url: {type: 'string'},
    credential_configured: {type: 'boolean'}, credential_source: {type: 'string'}, default_model: {type: 'string'},
    tier: {type: 'string'}, local_or_cloud: {type: 'string'}, enabled: {type: 'boolean'}, capabilities: {type: 'object'},
    status: {type: 'string'},
    status_flags: outObject({configured: {type: 'boolean'}, credential_present: {type: 'boolean'}, credential_required: {type: 'boolean'},
      catalog_discovered: {type: 'boolean'}, inference_verified: {type: 'boolean'}})
  }))}, ['items']),
  missionStatus: outObject({
    state: {type: 'object'},
    recent_events: outArrayOf({type: 'object'}),
    journal_integrity: outObject({invalid_lines: {type: 'integer'}, last_seq: {type: 'integer'}})
  }, ['state', 'recent_events', 'journal_integrity']),
  budgetReservations: outObject({project_id: {type: 'string'}, total: {type: 'integer'}, offset: {type: 'integer'}, limit: {type: 'integer'},
    reservations: outArrayOf(outObject({usage_id: {type: 'string'}, mission_id: {type: ['string', 'null']}, provider: {type: 'string'}, model: {type: 'string'},
      status: {type: 'string'}, calls: {type: 'integer'}, tokens: {type: 'integer'}, reserved_cost_usd: {type: 'number'},
      created_at: {type: 'string'}, updated_at: {type: ['string', 'null']}, attempt_id: {type: ['string', 'null']},
      provider_attempt_state: {type: ['string', 'null']}, provider_attempt_at: {type: ['string', 'null']},
      provider_attempt_correlation: {type: 'string', enum: ['matched', 'missing', 'mismatch', 'not_applicable']}}))
  }, ['project_id', 'total', 'offset', 'limit', 'reservations']),
  budgetSystemReservations: outObject({scope: {type: 'string', enum: ['system']}, total: {type: 'integer'}, offset: {type: 'integer'}, limit: {type: 'integer'},
    reservations: outArrayOf(outObject({usage_id: {type: 'string'}, project_id: {type: 'null'}, mission_id: {type: 'null'}, provider: {type: 'string'}, model: {type: 'string'},
      status: {type: 'string'}, calls: {type: 'integer'}, tokens: {type: 'integer'}, reserved_cost_usd: {type: 'number'},
      created_at: {type: 'string'}, updated_at: {type: ['string', 'null']}, provider_attempt_state: {type: ['string', 'null']},
      provider_attempt_at: {type: ['string', 'null']}, provider_attempt_digest: {type: ['string', 'null']},
      reconciliation_state: {type: ['string', 'null']}, reconciliation_action_id: {type: ['string', 'null']}, reconciliation_digest: {type: ['string', 'null']},
      reconciliation_actor: {type: ['string', 'null']}, reconciliation_evidence_kind: {type: ['string', 'null']},
      reconciliation_evidence_digest: {type: ['string', 'null']},
      provider_attempt_correlation: {type: 'string', enum: ['matched', 'missing', 'mismatch', 'not_applicable']}}))
  }, ['scope', 'total', 'offset', 'limit', 'reservations']),
  routingExplain: outObject({
    task_type: {type: 'string'}, policy: {type: 'string'}, adaptive: {type: 'boolean'},
    order: outArrayOf({type: 'string'}), targets: outArrayOf({type: 'object'}),
    requested: {type: 'object'}, note: {type: 'string'}
  }, ['task_type', 'policy', 'adaptive', 'order', 'targets', 'note']),
  costEstimate: outObject({
    tool: {type: 'string'}, calls: {type: 'integer'},
    input_tokens_per_call: {type: 'integer'}, max_output_tokens_per_call: {type: 'integer'}, max_total_tokens: {type: 'integer'},
    targets: outArrayOf({type: 'object'}), max_total_cost_usd: {type: ['number', 'null']}, note: {type: 'string'}
  }, ['tool', 'calls', 'input_tokens_per_call', 'max_output_tokens_per_call', 'max_total_tokens', 'targets', 'note']),
  accountStatus: outObject({
    accounts: outArrayOf(outObject({
      provider: {type: 'string'}, label: {type: 'string'}, installed: {type: 'boolean'}, logged_in: {type: 'boolean'},
      credential_configured: {type: 'boolean'}, credential_verified: {type: 'boolean'},
      method: {type: 'string'}, policy_blocked: {type: 'boolean'}, login: {type: 'string'}, verified_text_response_adapter: {type: 'boolean'}, tier: {type: 'string'},
      selected: {type: 'boolean'}
    }, ['provider', 'label', 'installed', 'logged_in', 'method', 'policy_blocked', 'login', 'verified_text_response_adapter', 'selected'])),
    discovered: outArrayOf(outObject({
      id: {type: 'string'}, aliases: outArrayOf({type: 'string'}), label: {type: 'string'}, category: {type: 'string'}, installed: {type: 'boolean'},
      matches: outArrayOf(outObject({alias: {type: 'string'}, executable: {type: 'string'}}, ['alias', 'executable'])),
      text_response_adapter: {type: 'boolean'}, agent_task_adapter: {type: 'boolean', enum: [false]},
      capability: {type: 'string', enum: ['text_response_only', 'discovery_only']},
      status: {type: 'string', enum: ['agent_execution_unsupported_until_adapter_and_policy_verified']}
    }, ['id', 'aliases', 'label', 'category', 'installed', 'matches', 'text_response_adapter', 'agent_task_adapter', 'capability', 'status'])),
    selection: {type: 'string'},
    gateways: outArrayOf(outObject({provider: {type: 'string'}, configured: {type: 'boolean'}, base_url: {type: 'string'}, tier: {type: 'string'}})),
    order: {type: 'string'}, note: {type: 'string'}
  }, ['accounts', 'discovered', 'selection', 'gateways', 'order', 'note'])
};

export function buildTools(limits = toolLimits()) {
  const projectId = idField('Project memory identifier. Not an authorization boundary.');
  const missionId = idField('Mission identifier inside the project.');
  const workProjectId = {...idField('Project of the current task; defaults to "default".'), default: 'default'};
  const workMissionId = idField('Mission of the current task; omitted creates a new random mission.');
  const tests = object({passed: stringList(limits), failed: stringList(limits), pending: stringList(limits)});
  const tools = [
    {name: 'list_models', title: 'List routing targets',
      description: 'List configured, policy-eligible routing targets with tier and adapter capabilities. No network calls.',
      inputSchema: object({}), outputSchema: OUTPUT_SCHEMAS.listModels, annotations: annotations('List routing targets', {readOnly: true, idempotent: true})},
    {name: 'provider_inventory', title: 'Provider inventory',
      description: 'Inventory every registered provider with configuration status and credential source, never credential values. No network calls.',
      inputSchema: object({}), outputSchema: OUTPUT_SCHEMAS.providerInventory, annotations: annotations('Provider inventory', {readOnly: true, idempotent: true})},
    {name: 'discover_models', title: 'Discover models',
      description: 'Query provider /models catalogs (cached five minutes). A catalog entry does not prove inference access.',
      inputSchema: object({
        provider: {type: 'string', pattern: PROVIDER_NAME_PATTERN, 'x-pattern-reason': 'must be a registered provider name', description: 'Limit discovery to one provider.'},
        refresh: {type: 'boolean', default: false, description: 'Bypass the five-minute catalog cache.'},
        cache_only: {type: 'boolean', default: false, description: 'Return cached catalogs only; never contact a provider.'}
      }), annotations: annotations('Discover models', {readOnly: true, openWorld: true})},
    {name: 'health_check', title: 'Health check (billable)',
      description: 'Run a tiny real generation on every eligible target in parallel. Requires confirm_billable=true; may consume provider quota or credits.',
      inputSchema: object({
        confirm_billable: {type: 'boolean', const: true, description: 'Must be true: acknowledges one billable call per eligible target.'}
      }, ['confirm_billable']), annotations: annotations('Health check (billable)', {openWorld: true})},
    {name: 'verify_model', title: 'Verify model inference (billable)',
      description: 'Run one minimal, non-sensitive generation against provider:model to prove inference access. Requires confirm_billable=true, may consume credits, never runs automatically, never retries or fails over.',
      inputSchema: object({
        target: {type: 'string', pattern: EXPLICIT_TARGET_PATTERN, 'x-pattern-reason': 'must be provider or provider:model', description: 'provider:model to verify; it does not need to be in the rotation.'},
        confirm_billable: {type: 'boolean', const: true, description: 'Must be true: acknowledges that this call may be billed.'},
        timeout_ms: {type: 'integer', minimum: 1000, maximum: 60_000, default: 15_000, description: 'Timeout for the single generation.'},
        max_output_tokens: {type: 'integer', minimum: 1, maximum: 512, default: 128, description: 'Output token cap for the generation. The default leaves enough room for reasoning models to emit their final reply.'}
      }, ['target', 'confirm_billable']), annotations: annotations('Verify model inference (billable)', {openWorld: true})},
    {name: 'project_init', title: 'Initialize project memory',
      description: 'Create or update shared project metadata. Does not clone or read the repository. Use one stable project_id per repository and pass it to every later tool call.',
      inputSchema: object({
        project_id: projectId,
        workspace: plain(1024, 'Workspace path as recorded by the harness.'),
        repository: plain(1024, 'Repository URL or path as recorded by the harness.'),
        branch: plain(255, 'Branch name as recorded by the harness.')
      }, ['project_id']), annotations: annotations('Initialize project memory', {idempotent: true})},
    {name: 'mission_status', title: 'Mission status',
      description: 'Read mission state and recent journal events. Agent outputs are returned as short previews unless include_outputs=true.',
      inputSchema: object({
        project_id: projectId, mission_id: missionId,
        events_limit: {type: 'integer', minimum: 1, maximum: 200, default: 40, description: 'Recent journal events to return.'},
        include_outputs: {type: 'boolean', default: false, description: 'Return full stored agent outputs instead of previews (can be very large).'}
      }, ['project_id', 'mission_id']), outputSchema: OUTPUT_SCHEMAS.missionStatus, annotations: annotations('Mission status', {readOnly: true, idempotent: true})},
    {name: 'memory_checkpoint', title: 'Memory checkpoint',
      description: 'Persist a structured handoff checkpoint for another harness or agent. Creates the mission when absent. Use the same project_id and mission_id the task used for delegate, consensus and swarm_run.',
      inputSchema: object({
        project_id: projectId, mission_id: missionId,
        next_action: plain(4000, 'Concrete next step for whoever resumes.'),
        lease_token: outputFields.lease_token,
        status: {type: 'string', enum: MISSION_STATUSES, description: 'Mission status. Omit to keep the current status.'},
        summary: plain(8000, 'Short factual summary of progress.'),
        goal: plain(limits.maxGoalChars, 'Mission goal.'),
        acceptance_criteria: stringList(limits, 'Objective acceptance criteria.'),
        decisions: stringList(limits, 'Decisions taken.'),
        invariants: stringList(limits, 'Constraints that must remain true.'),
        completed_tasks: stringList(limits), active_tasks: stringList(limits), blocked_tasks: stringList(limits), next_tasks: stringList(limits),
        known_failures: stringList(limits), files_read: stringList(limits), files_changed: stringList(limits), artifacts: stringList(limits),
        tests,
        merge: {type: 'string', enum: CHECKPOINT_MERGE_MODES, default: 'append', description: 'append adds new list items; replace overwrites provided lists.'}
      }, ['project_id', 'mission_id']), annotations: annotations('Memory checkpoint')},
    {name: 'delegate', title: 'Delegate advisory task',
      description: `Delegate one advisory text task with bounded retries, failover and mission context. May consume provider credits. ${REUSE_IDS}`,
      inputSchema: object({
        project_id: workProjectId, mission_id: workMissionId,
        goal: plain(limits.maxGoalChars, 'Mission goal recorded when the mission is created.'),
        prompt: text(limits.maxPromptChars, 'The assignment for the subagent.'),
        role: {type: 'string', enum: ROLES, default: 'worker', description: 'Specialist role instruction.'},
        task_type: {type: 'string', enum: TASK_TYPES, description: 'Kind of task for adaptive model choice; defaults from role (backend/frontend=code, reviewer=review, qa=testing...).'},
        target: {type: 'string', pattern: TARGET_PATTERN, default: 'auto', 'x-pattern-reason': 'must be auto or provider:model', description: 'auto or provider:model.'},
        workspace: {type: 'string', maxLength: 4096, description: 'Configured workspace root for context.'},
        context: contextField,
        ...outputFields,
        cache: cacheField
      }, ['prompt']), annotations: annotations('Delegate advisory task', {openWorld: true})},
    {name: 'consensus', title: 'Consensus review',
      description: `Ask 2-5 independent reviewers and return responses, observed diversity and an optional heuristic synthesis. May consume provider credits. ${REUSE_IDS}`,
      inputSchema: object({
        project_id: workProjectId, mission_id: workMissionId,
        prompt: text(limits.maxPromptChars, 'Question or artifact to review.'),
        models: {type: 'integer', minimum: 2, maximum: 5, default: 3, description: 'Number of independent reviewers to request (a count, not model names).'},
        ...routingFields('round_robin'),
        synthesis: {type: 'string', enum: SYNTHESIS_MODES, default: 'heuristic', description: 'none, heuristic (no extra call) or model (one extra reviewer call).'},
        workspace: {type: 'string', maxLength: 4096, description: 'Configured workspace root for context.'},
        context: contextField,
        ...outputFields
      }, ['prompt']), annotations: annotations('Consensus review', {openWorld: true})},
    {name: 'swarm_run', title: 'Parallel specialist swarm',
      description: `Run up to seven advisory specialists in parallel, then one integrating reviewer. May consume provider credits and take minutes. ${REUSE_IDS}`,
      inputSchema: object({
        project_id: workProjectId, mission_id: workMissionId,
        goal: text(limits.maxGoalChars, 'Project goal for every specialist.'),
        roles: {type: 'array', minItems: 1, maxItems: 7, items: {type: 'string', enum: SWARM_ROLES}, default: [...SWARM_ROLES],
          description: 'Specialist roles; workers cycle through this list.'},
        max_agents: {type: 'integer', minimum: 1, maximum: 7, description: 'Number of workers; defaults to one per role, capped by DZ23_MAX_CONCURRENCY.'},
        ...routingFields('first'),
        avoid_reviewer_target: {type: 'boolean', default: false, description: 'Prefer an integrating reviewer target not used by any worker.'},
        response_mode: {type: 'string', enum: RESPONSE_MODES, default: 'summary',
          description: 'summary returns the full integration plus a short excerpt per worker; full returns every worker output.'},
        workspace: {type: 'string', maxLength: 4096, description: 'Configured workspace root for context.'},
        context: contextField,
        ...outputFields
      }, ['goal']), annotations: annotations('Parallel specialist swarm', {openWorld: true})},
    {name: 'workspace_read', title: 'Read allowed workspace',
      description: 'Read a directory or bounded UTF-8 file only below DZ23_WORKSPACE_ROOTS. Protected files, .env, keys, .ssh, .git and symlink escapes are blocked.',
      inputSchema: object({workspace: text(4096, 'Absolute configured workspace root or child path.'), path: {type: 'string', maxLength: 4096, default: '.'}}, ['workspace']),
      annotations: annotations('Read allowed workspace', {readOnly: true, idempotent: true})},
    {name: 'workspace_search', title: 'Search allowed workspace',
      description: 'Search text or regular expressions in bounded files below DZ23_WORKSPACE_ROOTS. Protected files and symlinks are skipped.',
      inputSchema: object({workspace: text(4096, 'Absolute configured workspace root.'), query: text(2000, 'Text or regular expression.'), regex: {type: 'boolean', default: false}, max_results: {type: 'integer', minimum: 1, maximum: 200, default: 50}}, ['workspace', 'query']),
      annotations: annotations('Search allowed workspace', {readOnly: true, idempotent: true})},
    {name: 'git_readonly', title: 'Read Git state',
      description: 'Run only status, diff, log or show in an allowed workspace. No writes, hooks, network, commit, checkout or push.',
      inputSchema: object({workspace: text(4096, 'Absolute configured workspace root.'), operation: {type: 'string', enum: ['status', 'diff', 'log', 'show'], default: 'status'}}, ['workspace']),
      annotations: annotations('Read Git state', {readOnly: true, idempotent: true})},
    {name: 'mission_start', title: 'Start asynchronous mission',
      description: `Start a mission in the background and return a job_id and lease_token immediately. The token fences writes from stale workers; use it for memory_checkpoint while this job is active. With plan, runs a task graph: nodes whose depends_on are done run in parallel (dependency results passed as untrusted data), failed nodes retry up to max_attempts, nodes after a failure are skipped, progress is saved in dag_state and resume_plan: true skips nodes already done (also after a restart). Without plan, runs a loop where each iteration runs swarm_run with the previous integration as diagnosis; near-identical results switch routing strategy and then stop as failed_safe. Progress is kept in the mission loop_state, never in status, next_action or goal. The job ends completed only when the harness recorded new passing tests (memory_checkpoint) during the job; otherwise awaiting_acceptance. May consume provider credits. ${REUSE_IDS}`,
      inputSchema: object({project_id: workProjectId, mission_id: workMissionId, goal: text(limits.maxGoalChars, 'Mission goal.'),
        idempotency_key: {type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9._:-]+$', description: 'Optional durable submission key; requires mission_id. Reusing it with the same arguments returns the original job_id without another dispatch; different arguments fail with idempotency_conflict. The key is stored as a SHA-256 digest.'},
        acceptance_criteria: stringList(limits, 'Objective criteria the harness must prove with evidence.'), roles: {type: 'array', maxItems: 7, items: {type: 'string', enum: SWARM_ROLES}},
        routing_strategy: {type: 'string', enum: ROUTING_STRATEGIES, default: 'first'}, max_iterations: {type: 'integer', minimum: 1, maximum: 20, default: 3},
        plan: {type: 'object', additionalProperties: false, required: ['nodes'], description: 'Task graph (up to 30 nodes).', properties: {nodes: {type: 'array', minItems: 1, maxItems: 30, items: {
          type: 'object', additionalProperties: false, required: ['id', 'prompt'], properties: {
            id: {type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$', description: 'Unique node id.'}, title: plain(200, 'Short title.'),
            role: {type: 'string', enum: ROLES, default: 'worker'}, prompt: text(limits.maxPromptChars, 'Task for this node.'),
            depends_on: {type: 'array', maxItems: 30, uniqueItems: true, items: {type: 'string', maxLength: 64}}, task_type: {type: 'string', enum: TASK_TYPES},
            output_schema: outputFields.output_schema,
            max_attempts: {type: 'integer', minimum: 1, maximum: 3, default: 2}}}}}},
        resume_plan: {type: 'boolean', default: false, description: 'Reuse nodes already done in this mission dag_state when the plan is identical.'},
        lease_token: outputFields.lease_token}, ['goal']), annotations: annotations('Start asynchronous mission', {openWorld: true})},
    {name: 'mission_status_job', title: 'Asynchronous mission status',
      description: 'Status of a mission job. After a server restart pass project_id and mission_id: queued work is reported as orphaned but not dispatched; work that was running is reported as orphaned with effect_outcome=unknown and reconciliation_required=true. Unknown effects are never automatically replayed.',
      inputSchema: object({job_id: text(128, 'Job id.'), project_id: idField('Project of the job (for persisted status).'), mission_id: idField('Mission of the job (for persisted status).')}, ['job_id']),
      annotations: annotations('Asynchronous mission status', {readOnly: true, idempotent: true})},
    {name: 'mission_pause', title: 'Pause asynchronous mission', description: 'Request a pause; the job stops after the current iteration and can be resumed. Supply lease_token when the mission is claimed by another harness.',
      inputSchema: object({job_id: text(128, 'Job id.'), lease_token: outputFields.lease_token}, ['job_id']), annotations: annotations('Pause asynchronous mission')},
    {name: 'mission_resume', title: 'Resume asynchronous mission', description: 'Resume a paused job as a new job_id with the same goal, roles, criteria and remaining iterations. Supply lease_token when the mission is claimed by another harness.',
      inputSchema: object({job_id: text(128, 'Paused job id.'), lease_token: outputFields.lease_token}, ['job_id']), annotations: annotations('Resume asynchronous mission', {openWorld: true})},
    {name: 'mission_cancel', title: 'Cancel asynchronous mission', description: 'Cancel a running or paused job. A finished job keeps its final status. Supply lease_token when the mission is claimed by another harness.',
      inputSchema: object({job_id: text(128, 'Job id.'), lease_token: outputFields.lease_token}, ['job_id']), annotations: annotations('Cancel asynchronous mission')},
    {name: 'mission_task_reconciliation_preview', title: 'Preview uncertain DAG task reconciliation',
      description: 'Read-only, authenticated project-scoped preview of the current uncertain task attempt and every correlated provider-call record. Returns a digest for compare-and-swap opening of an unresolved review. A digest binds stored metadata; it does not prove evidence authenticity or ledger completeness.',
      inputSchema: object({project_id: projectId, mission_id: missionId, task_id: idField('DAG task identifier.'),
        task_attempt_id: text(36, 'Current uncertain task attempt UUID.'), task_generation: {type: 'integer', minimum: 1},
        plan_hash: {type: 'string', pattern: '^[a-f0-9]{64}$'}, expected_sequence: {type: 'integer', minimum: 0}},
      ['project_id', 'mission_id', 'task_id', 'task_attempt_id', 'task_generation', 'plan_hash', 'expected_sequence']),
      annotations: annotations('Preview mission task reconciliation', {readOnly: true, idempotent: true})},
    {name: 'mission_task_reconciliation_open', title: 'Record unresolved DAG task review',
      description: 'Append an authenticated, project-scoped unresolved operator review for an uncertain DAG task attempt. CAS-binds mission sequence and all stored provider-call outcomes. Does not change task state, settle budget, release dependents, or dispatch work. Evidence digests do not establish authenticity.',
      inputSchema: object({project_id: projectId, mission_id: missionId, action_id: idField('Stable idempotency key for this opening review.'),
        task_id: idField('DAG task identifier.'), task_attempt_id: text(36, 'Current uncertain task attempt UUID.'),
        task_generation: {type: 'integer', minimum: 1}, plan_hash: {type: 'string', pattern: '^[a-f0-9]{64}$'},
        expected_sequence: {type: 'integer', minimum: 0}, expected_call_set_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'},
        reason: text(1000, 'Operator reason; do not include prompts, provider bodies or secrets.'),
        evidence_kind: {type: 'string', pattern: '^[a-z][a-z0-9_]{0,39}$'}, evidence_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'}},
      ['project_id', 'mission_id', 'action_id', 'task_id', 'task_attempt_id', 'task_generation', 'plan_hash', 'expected_sequence',
        'expected_call_set_digest', 'reason', 'evidence_kind', 'evidence_digest']),
      annotations: annotations('Record unresolved task review', {idempotent: true})},
    {name: 'mission_task_reconciliation_decide', title: 'Confirm uncertain DAG call was not applied',
      description: 'Append an authenticated project-scoped terminal confirmed_not_applied decision resolving an existing unresolved review. Requires mission:reconcile:approve and a different token identity than the opener. Atomically releases the one matching submitted reservation while keeping the DAG task uncertain; does not mark success, unblock dependents, dispatch or redrive. Evidence digest does not prove source authenticity.',
      inputSchema: object({project_id: projectId, mission_id: missionId, action_id: idField('Stable idempotency key for the terminal decision.'),
        resolves_action_id: idField('Action id of the existing unresolved review.'), expected_open_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'},
        decision: {type: 'string', enum: ['confirmed_not_applied']}, task_id: idField('DAG task identifier.'),
        task_attempt_id: text(36, 'Current uncertain task attempt UUID.'), task_generation: {type: 'integer', minimum: 1},
        plan_hash: {type: 'string', pattern: '^[a-f0-9]{64}$'}, expected_sequence: {type: 'integer', minimum: 0},
        expected_call_set_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'}, reason: text(1000, 'Operator decision rationale; do not include prompts, provider bodies or secrets.'),
        evidence_kind: {type: 'string', pattern: '^[a-z][a-z0-9_]{0,39}$'}, evidence_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'}},
      ['project_id', 'mission_id', 'action_id', 'resolves_action_id', 'expected_open_digest', 'decision', 'task_id', 'task_attempt_id',
        'task_generation', 'plan_hash', 'expected_sequence', 'expected_call_set_digest', 'reason', 'evidence_kind', 'evidence_digest']),
      annotations: annotations('Confirm uncertain DAG call was not applied', {idempotent: true})},
    {name: 'mission_task_reconciliation_redrive', title: 'Authorize a new generation for a confirmed non-application',
      description: 'After an independent terminal confirmed_not_applied decision, admit a new internally fenced and durably recoverable mission job for the exact same plan and uncertain task. Requires a third distinct token identity and mission:reconcile:redrive, mission:control and delegate:execute. A live external mission lease must be released before redrive; external lease tokens are not accepted because they disable durable queue recovery. This action may make billable provider calls; each new provider attempt obtains fresh budget admission. It never replays the prior attempt id. Unknown effects from the new generation remain blocked for reconciliation. Token identities do not prove distinct human reviewers.',
      inputSchema: object({project_id: projectId, mission_id: missionId, action_id: idField('Stable idempotency key for this redrive authorization.'),
        resolves_terminal_action_id: idField('Action id of the confirmed_not_applied terminal decision.'), expected_terminal_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'},
        task_id: idField('Uncertain DAG task authorized for redrive.'), task_attempt_id: text(36, 'Previous uncertain task attempt UUID.'), task_generation: {type: 'integer', minimum: 1},
        plan_hash: {type: 'string', pattern: '^[a-f0-9]{64}$'}, expected_sequence: {type: 'integer', minimum: 0},
        expected_call_set_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'},
        nodes: {type: 'array', minItems: 1, maxItems: 30, items: {type: 'object', additionalProperties: false, required: ['id', 'prompt'], properties: {
          id: {type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'}, title: plain(200, 'Short title.'),
          role: {type: 'string', enum: ROLES, default: 'worker'}, prompt: text(limits.maxPromptChars, 'Original task prompt.'),
          depends_on: {type: 'array', maxItems: 30, uniqueItems: true, items: {type: 'string', maxLength: 64}},
          task_type: {type: 'string', enum: TASK_TYPES}, max_attempts: {type: 'integer', minimum: 1, maximum: 3, default: 2}}}},
        reason: text(1000, 'Operator rationale; do not include secrets or provider bodies.'),
        evidence_kind: {type: 'string', pattern: '^[a-z][a-z0-9_]{0,39}$'}, evidence_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'}},
      ['project_id', 'mission_id', 'action_id', 'resolves_terminal_action_id', 'expected_terminal_digest', 'task_id', 'task_attempt_id',
        'task_generation', 'plan_hash', 'expected_sequence', 'expected_call_set_digest', 'nodes', 'reason', 'evidence_kind', 'evidence_digest']),
      annotations: annotations('Authorize a new billable DAG task generation', {openWorld: true})},
    {name: 'mission_task_dlq_redrive_preview', title: 'Preview safe dead-letter task redrive',
      description: 'Read-only authenticated preview for a dead-letter task whose complete stored attempt and provider ledger prove every call ended failed_before_effect after retry exhaustion. Requires the exact original full plan. This verifies stored classifications only; it cannot prove external evidence authenticity.',
      inputSchema: object({project_id: projectId, mission_id: missionId, task_id: idField('Dead-letter DAG task.'),
        task_attempt_id: text(36, 'Current exhausted task attempt UUID.'), task_generation: {type: 'integer', minimum: 1},
        plan_hash: {type: 'string', pattern: '^[a-f0-9]{64}$'}, expected_sequence: {type: 'integer', minimum: 0},
        nodes: {type: 'array', minItems: 1, maxItems: 30, items: {type: 'object', additionalProperties: false, required: ['id', 'prompt'], properties: {
          id: {type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'}, title: plain(200, 'Short title.'), role: {type: 'string', enum: ROLES, default: 'worker'},
          prompt: text(limits.maxPromptChars, 'Original task prompt.'), depends_on: {type: 'array', maxItems: 30, uniqueItems: true, items: {type: 'string', maxLength: 64}},
          task_type: {type: 'string', enum: TASK_TYPES}, max_attempts: {type: 'integer', minimum: 1, maximum: 3, default: 2}}}}},
      ['project_id', 'mission_id', 'task_id', 'task_attempt_id', 'task_generation', 'plan_hash', 'expected_sequence', 'nodes']),
      annotations: annotations('Preview safe dead-letter task redrive', {readOnly: true, idempotent: true})},
    {name: 'mission_task_dlq_redrive', title: 'Authorize safe dead-letter task redrive',
      description: 'After preview, authorize one fresh fenced generation for an exhausted dead-letter task only when TaskState, DAG, transition history, task attempts and every provider call prove failed_before_effect; requires exact plan/digest/sequence CAS, operator rationale/evidence, no competing active task, new budget admission and no external lease. Does not replay any previous provider attempt. Can make billable calls.',
      inputSchema: object({project_id: projectId, mission_id: missionId, action_id: idField('Stable idempotency key.'),
        expected_task_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'}, task_id: idField('Dead-letter DAG task.'), task_attempt_id: text(36, 'Current exhausted task attempt UUID.'),
        task_generation: {type: 'integer', minimum: 1}, plan_hash: {type: 'string', pattern: '^[a-f0-9]{64}$'}, expected_sequence: {type: 'integer', minimum: 0},
        expected_call_set_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'}, nodes: {type: 'array', minItems: 1, maxItems: 30, items: {type: 'object', additionalProperties: false, required: ['id', 'prompt'], properties: {
          id: {type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'}, title: plain(200, 'Short title.'), role: {type: 'string', enum: ROLES, default: 'worker'},
          prompt: text(limits.maxPromptChars, 'Original task prompt.'), depends_on: {type: 'array', maxItems: 30, uniqueItems: true, items: {type: 'string', maxLength: 64}},
          task_type: {type: 'string', enum: TASK_TYPES}, max_attempts: {type: 'integer', minimum: 1, maximum: 3, default: 2}}}},
        reason: text(1000, 'Operator rationale; no secrets or provider bodies.'), evidence_kind: {type: 'string', pattern: '^[a-z][a-z0-9_]{0,39}$'},
        evidence_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'}},
      ['project_id', 'mission_id', 'action_id', 'expected_task_digest', 'task_id', 'task_attempt_id', 'task_generation', 'plan_hash', 'expected_sequence',
        'expected_call_set_digest', 'nodes', 'reason', 'evidence_kind', 'evidence_digest']), annotations: annotations('Authorize billable dead-letter redrive', {openWorld: true})},
    {name: 'mission_claim', title: 'Claim mission lease',
      description: 'Claim a mission for one harness with expiry. While the lease is live, memory_checkpoint, delegate, consensus, swarm_run and mission_start on that mission need its token; others receive mission_busy. Renew by claiming again with lease_token. Leases coordinate cooperating harnesses; they are not authentication.',
      inputSchema: object({project_id: projectId, mission_id: missionId, identity: text(128, 'Harness identity, e.g. claude-code or codex.'),
        lease_ms: {type: 'integer', minimum: 1000, maximum: 3600000, default: 300000}, lease_token: outputFields.lease_token}, ['project_id', 'mission_id', 'identity']),
      annotations: annotations('Claim mission lease')},
    {name: 'mission_release', title: 'Release mission lease', description: 'Release a lease with the token returned by mission_claim.',
      inputSchema: object({project_id: projectId, mission_id: missionId, identity: plain(128, 'Harness identity (informational).'), token: text(128, 'Lease token.')}, ['project_id', 'mission_id', 'token']),
      annotations: annotations('Release mission lease')},
    {name: 'memory_erase_preview', title: 'Preview memory erasure',
      description: 'Read-only preview for explicitly deleting one mission or a whole project. Requires memory:read and memory:erase. Returns a one-use confirmation challenge; live jobs/leases and orphaned active state block confirmation until manually cancelled or released.',
      inputSchema: object({project_id: projectId, mission_id: missionId}, ['project_id']),
      annotations: annotations('Preview memory erasure', {readOnly: true})},
    {name: 'memory_erase_confirm', title: 'Confirm memory erasure',
      description: 'Permanently deletes the exact project or mission bound to a fresh preview challenge, removes its attributed usage, and rewrites configured automatic backups. Requires memory:erase. Manual backups outside the configured directory cannot be discovered.',
      inputSchema: object({project_id: projectId, mission_id: missionId, challenge: text(128, 'Single-use challenge from memory_erase_preview.')}, ['project_id', 'challenge']),
      annotations: annotations('Confirm memory erasure', {destructive: true})},
    {name: 'handoff_export', title: 'Export mission handoff', description: 'Return a compact Markdown briefing for another harness.', inputSchema: object({project_id: projectId, mission_id: missionId}, ['project_id','mission_id']), annotations: annotations('Export mission handoff', {readOnly:true, idempotent:true})},
    {name: 'mission_list', title: 'List missions', description: 'Missions with status, goal, next action, loop/graph progress and resource URI. Same data as MCP resources, for harnesses without resources support.',
      inputSchema: object({project_id: idField('Only this project (optional).'), limit: {type: 'integer', minimum: 1, maximum: 200, default: 50}, cursor: {type: 'string', maxLength: 16, pattern: '^[0-9]+$'}}),
      annotations: annotations('List missions', {readOnly: true, idempotent: true})},
    {name: 'budget_reservations_list', title: 'List active budget reservations',
      description: 'Read-only, project-scoped list of unsettled provider-call reservations with their latest persisted provider-attempt state. Use it to identify calls requiring operator reconciliation after a restart. Results are not a snapshot and may shift while other calls settle. Does not release or settle reservations.',
      inputSchema: object({project_id: idField('Project to inspect.'), limit: {type: 'integer', minimum: 1, maximum: 200, default: 100}, offset: {type: 'integer', minimum: 0, maximum: 99999, default: 0}}, ['project_id']),
      outputSchema: OUTPUT_SCHEMAS.budgetReservations,
      annotations: annotations('List active budget reservations', {readOnly: true, idempotent: true})},
    {name: 'budget_system_reservations_list', title: 'List active system budget reservations',
      description: 'Read-only inventory of unsettled system-scope calls such as health_check and verify_model. Requires admin:inventory. Results are not a snapshot. Does not release or settle reservations; use the regular reconciliation process.',
      inputSchema: object({limit: {type: 'integer', minimum: 1, maximum: 200, default: 100}, offset: {type: 'integer', minimum: 0, maximum: 99999, default: 0}}),
      outputSchema: OUTPUT_SCHEMAS.budgetSystemReservations,
      annotations: annotations('List active system reservations', {readOnly: true, idempotent: true})},
    {name: 'budget_system_reconcile', title: 'Record an unresolved system call review',
      description: 'Append an authenticated operator review for an uncertain system provider call. This first decision type keeps its budget reservation active and never retries the provider call.',
      inputSchema: object({action_id: idField('Stable idempotency key for this review.'), attempt_id: idField('System provider attempt identifier.'),
        provider_call_id: idField('Provider call identifier from the inventory.'), reservation_id: idField('Active system reservation identifier.'),
        expected_event_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'}, evidence_kind: {type: 'string', pattern: '^[a-z][a-z0-9_]{0,39}$'},
        evidence_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'}},
      ['action_id', 'attempt_id', 'provider_call_id', 'reservation_id', 'expected_event_digest', 'evidence_kind', 'evidence_digest']),
      annotations: annotations('Record unresolved reconciliation review', {idempotent: true})},
    {name: 'budget_system_reconcile_decide', title: 'Confirm a system call had no provider effect',
      description: 'Append a distinct authenticated approver decision for an unresolved system call. confirmed_not_applied releases the reservation without usage; confirmed_applied records provider-reported usage and releases the reservation atomically. Neither decision retries the call. Requires budget:reconcile and budget:reconcile:approve.',
      inputSchema: object({action_id: idField('Stable idempotency key for this decision.'), resolves_action_id: idField('Action id of the opening unresolved review.'),
        attempt_id: idField('System provider attempt identifier.'), provider_call_id: idField('Provider call identifier from the inventory.'),
        reservation_id: idField('Reservation identifier from the inventory.'), expected_event_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'},
        expected_open_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'}, decision: {type: 'string', enum: ['confirmed_not_applied', 'confirmed_applied']},
        evidence_kind: {type: 'string', pattern: '^[a-z][a-z0-9_]{0,39}$'}, evidence_digest: {type: 'string', pattern: '^[a-f0-9]{64}$'},
        usage: object({input_tokens: {type: 'integer', minimum: 0}, output_tokens: {type: 'integer', minimum: 0}, total_tokens: {type: 'integer', minimum: 0},
          reported_cost_usd: {type: ['number', 'null'], minimum: 0}, cost_source: {type: 'string', enum: ['provider_usage', 'unknown']}},
        ['input_tokens', 'output_tokens', 'total_tokens', 'reported_cost_usd', 'cost_source'])},
      ['action_id', 'resolves_action_id', 'attempt_id', 'provider_call_id', 'reservation_id', 'expected_event_digest', 'expected_open_digest', 'decision', 'evidence_kind', 'evidence_digest']),
      annotations: annotations('Confirm no provider effect', {idempotent: true})},
    {name: 'playbook_get', title: 'Get playbook', description: 'Without name: list the playbooks (the MCP prompts). With name and arguments: the rendered instructions. For harnesses without MCP prompts support.',
      inputSchema: object({name: {type: 'string', maxLength: 64}, arguments: {type: 'object', additionalProperties: {type: 'string', maxLength: 8000}}}),
      annotations: annotations('Get playbook', {readOnly: true, idempotent: true})},
    {name: 'routing_explain', title: 'Explain model routing', description: 'Which models the server would use for a task type right now, in order, and why others are skipped: cost tier, eligibility, cooldowns, observed success and latency, quota from provider headers. No provider calls.',
      inputSchema: object({task_type: {type: 'string', enum: TASK_TYPES}, role: {type: 'string', enum: ROLES, default: 'worker'}, target: {type: 'string', pattern: TARGET_PATTERN, default: 'auto'}}),
      outputSchema: OUTPUT_SCHEMAS.routingExplain,
      annotations: annotations('Explain model routing', {readOnly: true, idempotent: true})},
    {name: 'cost_estimate', title: 'Estimate call cost', description: 'Upper bound of calls, tokens and cost (when DZ23_PRICES_FILE has prices) for delegate, consensus or swarm_run before running it. No provider calls.',
      inputSchema: object({tool: {type: 'string', enum: ['delegate', 'consensus', 'swarm_run'], default: 'delegate'}, prompt: plain(limits.maxPromptChars, 'Prompt or goal to size.'),
        prompt_chars: {type: 'integer', minimum: 0, maximum: 1000000}, models: {type: 'integer', minimum: 2, maximum: 5, default: 3}, roles: {type: 'array', maxItems: 7, items: {type: 'string', enum: SWARM_ROLES}},
        max_agents: {type: 'integer', minimum: 1, maximum: 7}, synthesis: {type: 'string', enum: SYNTHESIS_MODES, default: 'heuristic'}, task_type: {type: 'string', enum: TASK_TYPES}}),
      outputSchema: OUTPUT_SCHEMAS.costEstimate,
      annotations: annotations('Estimate call cost', {readOnly: true, idempotent: true})},
    {name: 'account_status', title: 'Account providers status',
      description: 'Which AI CLIs (Claude Code, Codex, Gemini CLI, Qwen Code, Copilot CLI, OpenCode, Cursor Agent) are installed, authenticated, or have an explicitly configured but unverified key, and the setup command for each. No model calls.',
      inputSchema: object({refresh: {type: 'boolean', default: false, description: 'Re-check now instead of using the 5-minute cache.'}}),
      outputSchema: OUTPUT_SCHEMAS.accountStatus,
      annotations: annotations('Account providers status', {readOnly: true, idempotent: true})},
    {name: 'patch_validate_approve', title: 'Approve patch validation',
      description: 'Issue a short-lived, one-use approval bound to the exact canonical workspace, patch, command and timeout for a different authenticated scoped-token executor. Requires sandbox:approve; the executor separately requires sandbox:execute.',
      inputSchema: object({workspace: text(4096, 'Configured workspace root (git repository).'), patch: text(1_000_000, 'Exact unified diff bytes to approve.'),
        command: text(500, 'One command from DZ23_SANDBOX_COMMANDS.'), timeout_ms: {type: 'integer', minimum: 5000, maximum: 1800000},
        executor_identity: {type: 'string', minLength: 7, maxLength: 126, pattern: '^token:[A-Za-z0-9._-]{1,120}$'}},
      ['workspace', 'patch', 'command', 'timeout_ms', 'executor_identity']),
      annotations: annotations('Approve exact patch validation for a different actor', {openWorld: true})},
    {name: 'patch_validate', title: 'Validate patch in sandbox',
      description: 'Requires a short-lived one-use approval bound to the exact workspace, patch, command and timeout, issued by a different authenticated actor with sandbox:approve. Apply the diff to a throwaway copy at HEAD and run one allowlisted command. The original working tree is never modified; nothing is committed or pushed. Process mode does not isolate the network; docker mode runs with --network none. Returns exit code, timeout flag and masked output tails.',
      inputSchema: object({workspace: text(4096, 'Configured workspace root (git repository).'), patch: text(1_000_000, 'Unified diff (git diff format).'),
        command: text(500, 'One command from DZ23_SANDBOX_COMMANDS.'), timeout_ms: {type: 'integer', minimum: 5000, maximum: 1800000},
        approval_token: {type: 'string', minLength: 32, maxLength: 128, pattern: '^[A-Za-z0-9_-]+$'}}, ['workspace', 'patch', 'command', 'timeout_ms', 'approval_token']),
      annotations: annotations('Validate patch in sandbox', {openWorld: true})}
  ];
  for (const tool of tools) assertSupportedSchema(tool.inputSchema, tool.name);
  return tools;
}
