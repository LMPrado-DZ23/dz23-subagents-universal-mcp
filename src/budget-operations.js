import {createHash} from 'node:crypto';
import {ForbiddenError, ToolError} from './errors.js';
import {makeTerminalSystemProviderReconciliation, makeUnresolvedSystemProviderReconciliation, systemProviderReconciliationDigest} from './system-provider-reconciliations.js';

/** Read-only view of persisted reservations for an authorized project operator. */
export async function listProjectBudgetReservations(memory, {project_id, limit = 100, offset = 0}) {
  const {total, items} = await memory.listBudgetReservations(project_id, {limit, offset});
  const missions = new Map();
  const reservations = [];
  for (const item of items) {
    let attempt = null;
    let providerAttemptCorrelation = 'not_applicable';
    if (item.mission_id && item.attempt_id) {
      const key = `${item.project_id}\0${item.mission_id}`;
      if (!missions.has(key)) missions.set(key, await memory.getMission(item.project_id, item.mission_id));
      const events = missions.get(key)?.provider_attempt_events || [];
      const candidates = events.filter(event => event.attempt_id === item.attempt_id);
      const latest = candidates.at(-1) || null;
      const matches = latest && latest.project_id === item.project_id && latest.mission_id === item.mission_id &&
        latest.provider_call_id === item.provider_call_id && latest.provider === item.provider && latest.model === item.model;
      attempt = matches ? latest : null;
      providerAttemptCorrelation = !candidates.length ? 'missing' : attempt ? 'matched' : 'mismatch';
    }
    reservations.push({usage_id: item.id, mission_id: item.mission_id ?? null,
      provider: item.provider, model: item.model, status: item.status, calls: item.calls, tokens: item.tokens,
      reserved_cost_usd: item.cost, created_at: item.created_at, updated_at: item.updated_at ?? null,
      attempt_id: item.attempt_id ?? null, provider_attempt_state: attempt?.state ?? null,
      provider_attempt_at: attempt?.at ?? null, provider_attempt_correlation: providerAttemptCorrelation});
  }
  return {project_id, total, offset, limit, reservations};
}
/** Read-only view of system-scope reservations, restricted to inventory operators. */
export async function listSystemBudgetReservations(memory, {limit = 100, offset = 0}) {
  const {total, items} = await memory.listBudgetReservations(null, {scope: 'system', limit, offset});
  const reservations = await Promise.all(items.map(async item => {
    const {events = []} = item.attempt_id
      ? await memory.listSystemProviderAttemptEvents({attempt_id: item.attempt_id, limit: 200}) : {};
    const event = events.at(-1) || null;
    const reconciliation = item.attempt_id ? (await memory.listSystemProviderReconciliations({attempt_id: item.attempt_id, limit: 200})).records.at(-1) || null : null;
    const matches = event && event.reservation_id === item.id && event.provider_call_id === item.provider_call_id &&
      event.provider === item.provider && event.model === item.model;
    return {
    usage_id: item.id, project_id: null, mission_id: null, provider: item.provider, model: item.model, status: item.status,
    calls: item.calls, tokens: item.tokens, reserved_cost_usd: item.cost, created_at: item.created_at,
    updated_at: item.updated_at ?? null,
    provider_attempt_state: matches ? event.state : null,
    provider_attempt_at: matches ? event.at : null,
    provider_attempt_digest: matches ? createHash('sha256').update(JSON.stringify(event), 'utf8').digest('hex') : null,
    reconciliation_state: reconciliation?.decision ?? null,
    reconciliation_action_id: reconciliation?.action_id ?? null,
    reconciliation_digest: reconciliation ? systemProviderReconciliationDigest(reconciliation) : null,
    reconciliation_actor: reconciliation?.actor ?? null,
    reconciliation_evidence_kind: reconciliation?.evidence_kind ?? null,
    reconciliation_evidence_digest: reconciliation?.evidence_digest ?? null,
    provider_attempt_correlation: !item.attempt_id ? 'not_applicable' : !event ? 'missing' : matches ? 'matched' : 'mismatch'
    };
  }));
  return {scope: 'system', total, offset, limit, reservations};
}

export async function reconcileSystemProviderAttempt(memory, args, ctx) {
  if (ctx.authenticated !== true || typeof ctx.identity !== 'string' || !ctx.identity.startsWith('token:')) throw new ForbiddenError(['authenticated_actor']);
  return memory.appendSystemProviderReconciliation(makeUnresolvedSystemProviderReconciliation(args, ctx.identity));
}

export async function decideSystemProviderReconciliation(memory, args, ctx) {
  if (ctx.authenticated !== true || typeof ctx.identity !== 'string' || !ctx.identity.startsWith('token:')) throw new ForbiddenError(['authenticated_actor']);
  if (!(ctx.scopes instanceof Set) || !ctx.scopes.has('budget:reconcile:approve')) throw new ForbiddenError(['budget:reconcile:approve']);
  const {records} = await memory.listSystemProviderReconciliations({attempt_id: args.attempt_id, limit: 200});
  const opening = records.find(item => item.schema === 1 && item.action_id === args.resolves_action_id);
  if (!opening) throw new ToolError('invalid_system_provider_reconciliation', 'The referenced unresolved opening review does not exist for this attempt');
  const replay = records.find(item => item.schema === 2 && item.action_id === args.action_id);
  const record = makeTerminalSystemProviderReconciliation(args, ctx.identity, opening, replay?.at || new Date().toISOString());
  return memory.appendSystemProviderTerminalReconciliation(record);
}
