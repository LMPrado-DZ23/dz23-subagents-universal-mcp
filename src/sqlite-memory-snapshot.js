import path from 'node:path';
import {sealMemorySnapshot, MAX_MEMORY_SNAPSHOT_BYTES} from './memory-snapshot.js';
import {decodePortableFilesystemSnapshot} from './memory-snapshot-filesystem.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {readJson} from './fsutil.js';

function add(entries, pathname, content, budget, reserved = false) {
  if (!reserved) {
    budget.bytes += Buffer.byteLength(content, 'utf8');
    if (budget.bytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('SQLite snapshot exceeds the 256 MiB export limit');
  }
  entries.push({path: pathname, content});
}

function addJsonLines(memory, entries, pathname, query, params, budget) {
  const chunks = [];
  let count = 0;
  for (const row of memory.db.prepare(query).iterate(...params)) {
    const bytes = row.bytes + 1;
    budget.bytes += bytes;
    if (budget.bytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('SQLite snapshot exceeds the 256 MiB export limit');
    chunks.push(row.data);
    count++;
  }
  if (count) add(entries, pathname, `${chunks.join('\n')}\n`, budget, true);
}

/** Read every SQLite table in one transaction and map it to the portable filesystem record layout. */
export async function exportSQLiteMemory(memory) {
  return memory.withMissionAdmissionLock(async admissionDir => {
    const policy = await readJson(path.join(admissionDir, 'policy.json'), null, {root: memory.root});
    return memory.readTransaction(() => {
    const integrity = memory.inspectIntegrity({inTransaction: true});
    if (integrity.issues.length) throw new Error(`SQLite snapshot refused semantic integrity issues (${integrity.issues.length})`);
    const reservationMirrors = new Map();
    for (const row of memory.db.prepare('SELECT day, data FROM usage_daily').iterate()) {
      const pending = JSON.parse(row.data)?._budget_reservations ?? {};
      if (!pending || typeof pending !== 'object' || Array.isArray(pending)) throw new Error('SQLite snapshot refused an invalid budget reservation mirror');
      for (const [id, item] of Object.entries(pending)) reservationMirrors.set(id, {day: row.day, item});
    }
    const indexed = new Set();
    for (const row of memory.db.prepare('SELECT reservation_id, day, scope, project_id, mission_id, calls, tokens, cost, data FROM budget_reservations').iterate()) {
      const item = JSON.parse(row.data);
      const mirror = reservationMirrors.get(row.reservation_id);
      if (!mirror || mirror.day !== row.day || JSON.stringify(mirror.item) !== JSON.stringify(item) || item.id !== row.reservation_id ||
          item.day !== row.day || item.scope !== row.scope || (item.project_id ?? null) !== row.project_id || (item.mission_id ?? null) !== row.mission_id ||
          item.calls !== row.calls || item.tokens !== row.tokens || item.cost !== row.cost) throw new Error('SQLite snapshot refused inconsistent budget reservation metadata');
      indexed.add(row.reservation_id);
    }
    if (indexed.size !== reservationMirrors.size || [...reservationMirrors.keys()].some(id => !indexed.has(id))) {
      throw new Error('SQLite snapshot refused an incomplete budget reservation index');
    }
    const entries = [];
    const budget = {bytes: 0};
    if (policy) add(entries, 'mission-admission/policy.json', JSON.stringify(policy), budget);
    const projects = new Set();
    for (const row of memory.db.prepare('SELECT project_id, data, length(CAST(data AS BLOB)) AS bytes FROM projects ORDER BY project_id').iterate()) {
      budget.bytes += row.bytes;
      if (budget.bytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('SQLite snapshot exceeds the 256 MiB export limit');
      projects.add(row.project_id);
      add(entries, `projects/${row.project_id}/project.json`, row.data, budget, true);
    }
    for (const row of memory.db.prepare('SELECT project_id, mission_id, data, length(CAST(data AS BLOB)) AS bytes FROM missions ORDER BY project_id, mission_id').iterate()) {
      budget.bytes += row.bytes;
      if (budget.bytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('SQLite snapshot exceeds the 256 MiB export limit');
      add(entries, `projects/${row.project_id}/missions/${row.mission_id}/state.json`, row.data, budget, true);
    }
    for (const {project_id: project, mission_id: mission} of memory.db.prepare('SELECT project_id, mission_id FROM missions ORDER BY project_id, mission_id').iterate()) {
      addJsonLines(memory, entries, `projects/${project}/missions/${mission}/journal.jsonl`,
        'SELECT data, length(CAST(data AS BLOB)) AS bytes FROM events WHERE project_id = ? AND mission_id = ? ORDER BY sequence', [project, mission], budget);
      addJsonLines(memory, entries, `projects/${project}/missions/${mission}/usage.jsonl`,
        'SELECT data, length(CAST(data AS BLOB)) AS bytes FROM usage_records WHERE project_id = ? AND mission_id = ? ORDER BY sequence', [project, mission], budget);
      for (const row of memory.db.prepare('SELECT sequence, data, length(CAST(data AS BLOB)) AS bytes FROM checkpoints WHERE project_id = ? AND mission_id = ? ORDER BY sequence').iterate(project, mission)) {
        budget.bytes += row.bytes;
        if (budget.bytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('SQLite snapshot exceeds the 256 MiB export limit');
        add(entries, `projects/${project}/missions/${mission}/checkpoints/${String(row.sequence).padStart(6, '0')}.json`, row.data, budget, true);
      }
    }
    for (const row of memory.db.prepare('SELECT day, data, length(CAST(data AS BLOB)) AS bytes FROM usage_daily ORDER BY day').iterate()) {
      budget.bytes += row.bytes;
      if (budget.bytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('SQLite snapshot exceeds the 256 MiB export limit');
      add(entries, `usage/daily/${row.day}.json`, row.data, budget, true);
    }
    const systemAttemptEvents = [];
    for (const row of memory.db.prepare('SELECT data, length(CAST(data AS BLOB)) AS bytes FROM system_provider_attempt_events ORDER BY sequence').iterate()) {
      budget.bytes += row.bytes;
      if (budget.bytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('SQLite snapshot exceeds the 256 MiB export limit');
      systemAttemptEvents.push(JSON.parse(row.data));
    }
    add(entries, 'usage/system-provider-attempts.json', JSON.stringify({schema: 1, events: systemAttemptEvents}), budget);
    const systemProviderReconciliations = [];
    for (const row of memory.db.prepare('SELECT data, length(CAST(data AS BLOB)) AS bytes FROM system_provider_reconciliations ORDER BY rowid').iterate()) {
      budget.bytes += row.bytes;
      if (budget.bytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('SQLite snapshot exceeds the 256 MiB export limit');
      systemProviderReconciliations.push(JSON.parse(row.data));
    }
    add(entries, 'usage/system-provider-reconciliations.json', JSON.stringify({schema: 1, records: systemProviderReconciliations}), budget);
    const providers = Object.create(null);
    let providerBytes = 0;
    for (const row of memory.db.prepare('SELECT provider, data, length(CAST(data AS BLOB)) AS bytes FROM provider_status ORDER BY provider').iterate()) {
      providerBytes += row.bytes;
      if (budget.bytes + providerBytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('SQLite snapshot exceeds the 256 MiB export limit');
      Object.defineProperty(providers, row.provider, {value: JSON.parse(row.data), enumerable: true, writable: true, configurable: true});
    }
    if (Object.keys(providers).length) add(entries, 'providers/status.json', JSON.stringify({schema: 1, providers}), budget);
    for (const row of memory.db.prepare('SELECT archive_id, project_id, mission_id, created_at, reason, checkpoint_sequence, original_data, length(CAST(original_data AS BLOB)) AS bytes FROM recovery_archive ORDER BY archive_id').iterate()) {
      if (!projects.has(row.project_id) || !memory.db.prepare('SELECT 1 AS found FROM missions WHERE project_id = ? AND mission_id = ?').get(row.project_id, row.mission_id)) {
        throw new Error('SQLite snapshot refused an orphan recovery archive');
      }
      budget.bytes += row.bytes;
      if (budget.bytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('SQLite snapshot exceeds the 256 MiB export limit');
      const archive = {archive_id: row.archive_id, project_id: row.project_id, mission_id: row.mission_id,
        created_at: row.created_at, reason: row.reason, checkpoint_sequence: row.checkpoint_sequence, original_data: row.original_data};
      add(entries, `projects/${row.project_id}/missions/${row.mission_id}/recovery-archives/${row.archive_id}.json`, JSON.stringify(archive), budget, true);
    }
    const snapshot = sealMemorySnapshot({entries}, {adapter: 'sqlite-wal-prototype', schema_version: memory.storeSchemaVersion,
      domain_schema_versions: SCHEMA_VERSIONS});
    decodePortableFilesystemSnapshot(snapshot);
    return snapshot;
    });
  });
}
