import {ProjectMemory} from '../src/memory.js';
import {SQLiteMemory} from '../src/sqlite-memory.js';

const [backend, location, id, day] = process.argv.slice(2);
const store = backend === 'sqlite' ? new SQLiteMemory(location) : new ProjectMemory(location);
try {
  const result = await store.reserveBudgetReservation({id, usage_id: id, day, scope: 'mission', calls: 1, tokens: 10, cost: 0.1,
    input_tokens: 2, status: 'reserved', created_at: new Date().toISOString(), project_id: 'p', mission_id: 'm',
    attempt_id: `attempt-${id}`, provider_call_id: `call-${id}`, provider: 'fixture', model: 'fixture-model'},
  {dailyCostUsd: 1, projectCostUsd: 1, missionCostUsd: 1, missionCalls: 1, missionTokens: 100});
  process.stdout.write(JSON.stringify(result));
} finally { store.close?.(); }
