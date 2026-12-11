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
  return {scope: 'system', total, offset, limit, reservations: items.map(item => ({
    usage_id: item.id, project_id: null, mission_id: null, provider: item.provider, model: item.model, status: item.status,
    calls: item.calls, tokens: item.tokens, reserved_cost_usd: item.cost, created_at: item.created_at,
    updated_at: item.updated_at ?? null,
    provider_attempt_state: null, provider_attempt_at: null, provider_attempt_correlation: 'not_applicable'
  }))};
}
