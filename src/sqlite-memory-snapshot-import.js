import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {decodePortableFilesystemSnapshot} from './memory-snapshot-filesystem.js';
import {normalizeEvent, migrateMission, migrateProject} from './memory-schema.js';
import {isPlainObject} from './schema.js';
import {withDirLock} from './locks.js';
import {atomicJson} from './fsutil.js';
import {validateMissionTaskRedriveState} from './mission-task-reconciliation.js';

const parse = (text, filename) => {
  try { return JSON.parse(text); }
  catch { throw new TypeError(`Portable snapshot contains invalid JSON: ${filename}`); }
};

function splitRecords(text, filename) {
  if (!text) return [];
  return text.split('\n').filter(line => line.trim()).map((line, index) => parse(line, `${filename}:${index + 1}`));
}

function indexSnapshot(entries) {
  const projects = new Map();
  const missions = new Map();
  const byMission = new Map();
  const daily = new Map();
  let providerStatus = {schema: 1, providers: {}};
  let missionAdmissionPolicy = null;
  let systemProviderAttempts = [];
  let systemProviderReconciliations = [];
  const archives = [];
  const files = new Map(entries.map(entry => [entry.path, entry.content]));
  for (const [filename, content] of files) {
    const parts = filename.split('/');
    if (filename === 'mission-admission/policy.json') missionAdmissionPolicy = parse(content, filename);
    else if (parts[0] === 'projects' && parts.length === 3 && parts[2] === 'project.json') {
      const record = migrateProject(parse(content, filename));
      if (record.project_id !== parts[1]) throw new TypeError(`Project identity mismatch: ${filename}`);
      projects.set(parts[1], content);
    }
  }
  for (const [filename, content] of files) {
    const parts = filename.split('/');
    if (parts[0] !== 'projects' || parts.length < 5) continue;
    const project = parts[1];
    const mission = parts[3];
    const key = `${project}\0${mission}`;
    if (parts.length === 5 && parts[4] === 'state.json') {
      const record = migrateMission(parse(content, filename));
      if (record.project_id !== project || record.mission_id !== mission) throw new TypeError(`Mission identity mismatch: ${filename}`);
      validateMissionTaskRedriveState(record);
      missions.set(key, content);
      if (!byMission.has(key)) byMission.set(key, {project, mission, events: [], usage: [], checkpoints: []});
    } else if (parts.length === 5 && parts[4] === 'journal.jsonl') {
      const records = splitRecords(content, filename);
      for (const [index, raw] of records.entries()) {
        const event = normalizeEvent(raw);
        if (!event || !Number.isInteger(event.seq) || event.seq < 1 || typeof event.type !== 'string' || !isPlainObject(event.payload)) {
          throw new TypeError(`SQLite import requires sequenced journal events: ${filename}:${index + 1}`);
        }
        byMission.set(key, {...(byMission.get(key) || {project, mission, events: [], usage: [], checkpoints: []}), events: [...(byMission.get(key)?.events || []), JSON.stringify({...event, schema: raw.schema ?? event.schema})]});
      }
    } else if (parts.length === 5 && parts[4] === 'usage.jsonl') {
      const records = splitRecords(content, filename);
      if (records.some(record => !isPlainObject(record) || typeof record.at !== 'string' || !Number.isFinite(Date.parse(record.at)))) throw new TypeError(`Usage log contains an invalid record: ${filename}`);
      byMission.set(key, {...(byMission.get(key) || {project, mission, events: [], usage: [], checkpoints: []}), usage: records});
    } else if (parts.length === 6 && parts[4] === 'checkpoints') {
      const record = parse(content, filename);
      if (!Number.isInteger(record.sequence) || Number(parts[5].slice(0, -5)) !== record.sequence) throw new TypeError(`Checkpoint sequence mismatch: ${filename}`);
      byMission.set(key, {...(byMission.get(key) || {project, mission, events: [], usage: [], checkpoints: []}), checkpoints: [...(byMission.get(key)?.checkpoints || []), {sequence: record.sequence, content}]});
    } else if (parts.length === 6 && parts[4] === 'recovery-archives') {
      archives.push(parse(content, filename));
    }
  }
  for (const [filename, content] of files) {
    const parts = filename.split('/');
    if (filename === 'usage/system-provider-attempts.json') systemProviderAttempts = parse(content, filename).events;
    else if (filename === 'usage/system-provider-reconciliations.json') systemProviderReconciliations = parse(content, filename).records;
    else if (parts[0] === 'usage' && parts[1] === 'daily') daily.set(parts[2].slice(0, -5), content);
    else if (filename === 'providers/status.json') providerStatus = parse(content, filename);
  }
  for (const [key, record] of byMission) if (!missions.has(key)) throw new TypeError(`Portable snapshot has mission data without state: ${record.project}/${record.mission}`);
  for (const project of missions.keys()) if (!projects.has(project.split('\0')[0])) throw new TypeError('Portable snapshot has missions without project records');
  return {projects, missions, byMission, daily, providerStatus, systemProviderAttempts, systemProviderReconciliations, archives, files, missionAdmissionPolicy};
}

function receiptIndex(daily) {
  const byHash = new Map();
  for (const [day, text] of daily) {
    const record = parse(text, `usage/daily/${day}.json`);
    for (const id of record._usage_receipt_order || []) {
      const hash = record._usage_receipts?.[id];
      if (typeof hash !== 'string') continue;
      const key = `${day}\0${hash}`;
      byHash.set(key, [...(byHash.get(key) || []), id]);
    }
  }
  return byHash;
}

function archiveMetadata(files, archives, snapshotCreatedAt) {
  const output = [...archives];
  for (const [filename, original_data] of files) {
    if (!/\/state\.json\.corrupt-/.test(filename)) continue;
    const [, project_id, , mission_id] = filename.split('/');
    const archive_id = `fs-${createHash('sha256').update(filename).update(original_data).digest('hex').slice(0, 40)}`;
    const stamp = filename.match(/\.corrupt-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)-[0-9a-f-]+$/i)?.[1];
    const created_at = stamp ? stamp.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z') : snapshotCreatedAt;
    output.push({archive_id, project_id, mission_id, created_at, reason: 'filesystem_recovery_archive', checkpoint_sequence: 0, original_data});
  }
  return output;
}

/** Import a validated portable filesystem-shaped snapshot into a new SQLite database file. */
export async function importSQLiteMemory(memory, snapshot) {
  const entries = decodePortableFilesystemSnapshot(snapshot);
  const indexed = indexSnapshot(entries);
  const parent = path.dirname(path.resolve(memory.file));
  await fs.mkdir(parent, {recursive: true});
  return memory.withMissionAdmissionLock(async admissionDir => {
    if (indexed.missionAdmissionPolicy) await atomicJson(path.join(admissionDir, 'policy.json'), indexed.missionAdmissionPolicy);
    return withDirLock(parent, () => importIndexedSQLiteMemory(memory, snapshot, indexed, parent));
  });
}

async function importIndexedSQLiteMemory(memory, snapshot, indexed, parent) {
  if (!memory.db || !memory.file) throw new TypeError('SQLite import requires an open, empty SQLiteMemory destination');
  if (memory.transactionActive || memory.db.isTransaction) throw new Error('Snapshot import cannot run inside an open SQLite transaction');
  const destination = path.resolve(memory.file);
  const stage = path.join(parent, `.${path.basename(destination)}.import-${randomUUID()}`);
  let imported;
  try {
    imported = new memory.constructor(stage);
    imported.transaction(() => {
      for (const [project, data] of indexed.projects) {
        imported.assertProjectId(project);
        imported.db.prepare('INSERT INTO projects(project_id, data) VALUES (?, ?)').run(project, data);
      }
      for (const [key, data] of indexed.missions) {
        const {project, mission} = indexed.byMission.get(key) || {project: key.split('\0')[0], mission: key.split('\0')[1]};
        imported.assertMissionId(project, mission);
        imported.db.prepare('INSERT INTO missions(project_id, mission_id, data) VALUES (?, ?, ?)').run(project, mission, data);
      }
      const receiptIds = receiptIndex(indexed.daily);
      let syntheticId = 0;
      for (const [key, data] of indexed.byMission) {
        for (const eventText of data.events) {
          const event = parse(eventText, `${data.project}/${data.mission}/journal.jsonl`);
          imported.db.prepare('INSERT INTO events(project_id, mission_id, sequence, data) VALUES (?, ?, ?, ?)').run(data.project, data.mission, event.seq, eventText);
        }
        for (const checkpoint of data.checkpoints) imported.db.prepare('INSERT INTO checkpoints(project_id, mission_id, sequence, data) VALUES (?, ?, ?, ?)').run(data.project, data.mission, checkpoint.sequence, checkpoint.content);
        let sequence = 0;
        for (const usage of data.usage) {
          sequence++;
          const text = JSON.stringify(usage);
          const hash = createHash('sha256').update(text).digest('hex');
          const day = usage.at.slice(0, 10);
          const ids = receiptIds.get(`${day}\0${hash}`) || [];
          const usageId = ids.shift() || `import-${hash.slice(0, 32)}-${++syntheticId}`;
          imported.db.prepare('INSERT INTO usage_records(project_id, mission_id, sequence, usage_id, data, byte_length) VALUES (?, ?, ?, ?, ?, ?)')
            .run(data.project, data.mission, sequence, usageId, text, Buffer.byteLength(`${text}\n`));
        }
      }
      for (const [day, data] of indexed.daily) imported.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?)').run(day, data);
      const addSystemAttempt = imported.db.prepare('INSERT INTO system_provider_attempt_events(attempt_id, state, data) VALUES (?, ?, ?)');
      for (const event of indexed.systemProviderAttempts) addSystemAttempt.run(event.attempt_id, event.state, JSON.stringify(event));
      const addSystemReconciliation = imported.db.prepare('INSERT INTO system_provider_reconciliations(action_id, attempt_id, data) VALUES (?, ?, ?)');
      for (const record of indexed.systemProviderReconciliations) addSystemReconciliation.run(record.action_id, record.attempt_id, JSON.stringify(record));
      const addReservation = imported.db.prepare(`INSERT INTO budget_reservations
        (reservation_id, day, scope, project_id, mission_id, calls, tokens, cost, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const [day, text] of indexed.daily) {
        const bucket = JSON.parse(text)?._budget_reservations || {};
        for (const [id, item] of Object.entries(bucket)) addReservation.run(id, day, item.scope,
          item.project_id ?? null, item.mission_id ?? null, item.calls, item.tokens, item.cost, JSON.stringify(item));
      }
      if (!isPlainObject(indexed.providerStatus) || !isPlainObject(indexed.providerStatus.providers)) throw new TypeError('Portable provider status is invalid');
      for (const [provider, data] of Object.entries(indexed.providerStatus.providers)) imported.db.prepare('INSERT INTO provider_status(provider, data) VALUES (?, ?)').run(provider, JSON.stringify(data));
      for (const archive of archiveMetadata(indexed.files, indexed.archives, snapshot.created_at)) {
        imported.db.prepare('INSERT INTO recovery_archive(archive_id, project_id, mission_id, created_at, reason, checkpoint_sequence, original_data) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(archive.archive_id, archive.project_id, archive.mission_id, archive.created_at, archive.reason, archive.checkpoint_sequence, archive.original_data);
      }
    });
    const stagedReport = imported.inspectIntegrity();
    if (stagedReport.issues.length) throw new Error('Portable snapshot failed SQLite integrity inspection');
    const integrity = imported.db.prepare('PRAGMA integrity_check').all();
    const foreignKeys = imported.db.prepare('PRAGMA foreign_key_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok' || foreignKeys.length) throw new Error('Portable snapshot failed SQLite physical integrity checks');
    imported.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    imported.close();
    imported = null;
    memory.db.prepare('ATTACH DATABASE ? AS snapshot_import').run(stage);
    try {
      memory.transaction(() => {
        const tables = ['projects', 'missions', 'events', 'usage_daily', 'usage_records', 'checkpoints', 'provider_status', 'recovery_archive', 'budget_reservations', 'system_provider_attempt_events', 'system_provider_reconciliations'];
        for (const table of tables) {
          const count = memory.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
          if (count) throw new Error('SQLite snapshot import requires an empty destination store');
        }
        for (const table of tables) memory.db.exec(`INSERT INTO main.${table} SELECT * FROM snapshot_import.${table}`);
        for (const table of tables) {
          const sourceCount = memory.db.prepare(`SELECT COUNT(*) AS count FROM snapshot_import.${table}`).get().count;
          const targetCount = memory.db.prepare(`SELECT COUNT(*) AS count FROM main.${table}`).get().count;
          if (sourceCount !== targetCount) throw new Error(`SQLite snapshot import row count mismatch in ${table}`);
        }
        if (memory.db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('SQLite snapshot import failed foreign key validation');
        const checks = memory.db.prepare('PRAGMA integrity_check').all();
        if (checks.length !== 1 || checks[0].integrity_check !== 'ok') throw new Error('SQLite snapshot import failed database integrity validation');
      });
    } finally {
      memory.db.exec('DETACH DATABASE snapshot_import');
    }
    const destinationReport = memory.inspectIntegrity();
    if (destinationReport.issues.length) throw new Error('SQLite snapshot import failed destination semantic inspection');
    return {imported: true, projects: indexed.projects.size, missions: indexed.missions.size, sha256: snapshot.sha256};
  } finally {
    try { imported?.close(); } catch { /* preserve the import failure */ }
    for (const suffix of ['', '-wal', '-shm']) await fs.rm(`${stage}${suffix}`, {force: true}).catch(() => {});
  }
}
