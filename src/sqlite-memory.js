import {DatabaseSync} from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {newProject, newMission, migrateProject, migrateMission} from './memory-schema.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {ToolError} from './errors.js';
import {MEMORY_STORE_API_VERSION} from './memory-store.js';
import {addUsage} from './usage.js';

const ID = /^[a-zA-Z0-9](?:[a-zA-Z0-9._-]{0,118}[a-zA-Z0-9_-])?$/;
const RESERVED_ID = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i;

function publicDailyUsage(value) {
  if (!value) return value;
  const result = {...value};
  delete result._usage_receipts;
  delete result._usage_receipt_order;
  return result;
}

function dailyTotalsOnly(value) {
  const result = {...(value || {})};
  delete result._usage_receipts;
  delete result._usage_receipt_order;
  return result;
}

function receiptState(value, usageId, recordHash) {
  if (value?._usage_receipts !== undefined && (!value._usage_receipts || typeof value._usage_receipts !== 'object' || Array.isArray(value._usage_receipts))) {
    throw new ToolError('memory_integrity', 'Usage receipts have an invalid shape', {kind: 'usage_receipts_invalid'});
  }
  if (value?._usage_receipt_order !== undefined && !Array.isArray(value._usage_receipt_order)) {
    throw new ToolError('memory_integrity', 'Usage receipt order has an invalid shape', {kind: 'usage_receipts_invalid'});
  }
  const receipts = Object.assign(Object.create(null), value?._usage_receipts || {});
  const order = [...(value?._usage_receipt_order || [])].filter(id => Object.hasOwn(receipts, id));
  if (Object.hasOwn(receipts, usageId)) {
    if (receipts[usageId] !== recordHash) throw new ToolError('idempotency_conflict', 'usage_id was already used with a different record');
    return {duplicate: true, receipts, order};
  }
  receipts[usageId] = recordHash;
  order.push(usageId);
  return {duplicate: false, receipts, order};
}

function enableWal(db, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  const delay = new Int32Array(new SharedArrayBuffer(4));
  while (true) {
    try {
      const mode = db.prepare('PRAGMA journal_mode = WAL').get()?.journal_mode;
      if (mode === 'wal') return;
      if (Date.now() >= deadline) throw new Error(`SQLite WAL is required; database reports journal_mode=${mode}`);
    } catch (error) {
      if (![5, 6].includes(error.errcode) || Date.now() >= deadline) throw error;
    }
    Atomics.wait(delay, 0, 0, Math.min(25, Math.max(1, deadline - Date.now())));
  }
}

function checkId(value) {
  if (typeof value !== 'string' || !ID.test(value) || RESERVED_ID.test(value)) {
    throw new ToolError('invalid_request', 'Invalid memory identifier: use 1-120 letters, digits, dots, underscores or hyphens; start with a letter or digit, do not end with a dot and do not use a Windows device name');
  }
  return value;
}

/** Local SQLite prototype. WAL databases must live on a local filesystem. */
export class SQLiteMemory {
  constructor(file, {busyTimeoutMs = 5000, caseInsensitive, maxJournalBytes = 1024 * 1024} = {}) {
    this.storeApiVersion = MEMORY_STORE_API_VERSION;
    this.storeType = 'sqlite-wal-prototype';
    this.storeSchemaVersion = 2;
    this.caseInsensitive = caseInsensitive ?? this.probeCaseInsensitive(path.dirname(path.resolve(file)));
    if (!Number.isInteger(busyTimeoutMs) || busyTimeoutMs < 0 || busyTimeoutMs > 60_000) throw new TypeError('busyTimeoutMs must be an integer from 0 to 60000');
    if (!Number.isInteger(maxJournalBytes) || maxJournalBytes < 1) throw new TypeError('maxJournalBytes must be a positive integer');
    this.maxJournalBytes = maxJournalBytes;
    this.db = new DatabaseSync(file);
    try {
      this.db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs}`);
      this.db.exec('PRAGMA foreign_keys = ON');
      enableWal(this.db, busyTimeoutMs);
      this.db.exec('PRAGMA synchronous = FULL');
      if (this.db.prepare('PRAGMA foreign_keys').get()?.foreign_keys !== 1) throw new Error('SQLite foreign key enforcement is required');
      this.migrate();
    } catch (error) {
      try { this.db.close(); } catch { /* preserve the initialization failure */ }
      throw error;
    }
  }

  probeCaseInsensitive(dir) {
    const name = `.dz23-case-probe-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
    const file = path.join(dir, name);
    try {
      fs.writeFileSync(file, '');
      return fs.existsSync(path.join(dir, name.toUpperCase()));
    } catch {
      return true;
    } finally {
      try { fs.rmSync(file, {force: true}); } catch { /* do not mask database startup */ }
    }
  }

  assertProjectId(projectId) {
    checkId(projectId);
    if (!this.caseInsensitive) return;
    const collision = this.db.prepare('SELECT project_id FROM projects WHERE lower(project_id) = lower(?) AND project_id <> ? LIMIT 1').get(projectId, projectId);
    if (collision) throw new ToolError('invalid_request', 'Identifier differs from an existing one only by letter case; reuse the existing identifier with its original letter case');
  }

  assertMissionId(projectId, missionId) {
    checkId(missionId);
    if (!this.caseInsensitive) return;
    const collision = this.db.prepare('SELECT mission_id FROM missions WHERE project_id = ? AND lower(mission_id) = lower(?) AND mission_id <> ? LIMIT 1').get(projectId, missionId, missionId);
    if (collision) throw new ToolError('invalid_request', 'Identifier differs from an existing one only by letter case; reuse the existing identifier with its original letter case');
  }

  migrate() {
    this.transaction(() => {
      const version = this.db.prepare('PRAGMA user_version').get().user_version;
      if (version > 2) throw new Error(`Unsupported SQLite memory schema version: ${version}`);
      if (version === 0) this.db.exec(`
        CREATE TABLE projects (
          project_id TEXT PRIMARY KEY,
          data TEXT NOT NULL CHECK (json_valid(data))
        ) STRICT;
        CREATE TABLE missions (
          project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
          mission_id TEXT NOT NULL,
          data TEXT NOT NULL CHECK (json_valid(data)),
          PRIMARY KEY (project_id, mission_id)
        ) STRICT;
        CREATE TABLE events (
          project_id TEXT NOT NULL,
          mission_id TEXT NOT NULL,
          sequence INTEGER NOT NULL,
          data TEXT NOT NULL CHECK (json_valid(data)),
          PRIMARY KEY (project_id, mission_id, sequence),
          FOREIGN KEY (project_id, mission_id) REFERENCES missions(project_id, mission_id) ON DELETE CASCADE
        ) STRICT;
        CREATE INDEX events_mission_sequence ON events(project_id, mission_id, sequence DESC);
      `);
      if (version < 2) this.db.exec(`
        CREATE TABLE usage_daily (
          day TEXT PRIMARY KEY,
          data TEXT NOT NULL CHECK (json_valid(data))
        ) STRICT;
        CREATE TABLE usage_records (
          project_id TEXT NOT NULL,
          mission_id TEXT NOT NULL,
          sequence INTEGER NOT NULL,
          usage_id TEXT NOT NULL,
          data TEXT NOT NULL CHECK (json_valid(data)),
          byte_length INTEGER NOT NULL CHECK (byte_length > 0),
          PRIMARY KEY (project_id, mission_id, sequence),
          UNIQUE (project_id, mission_id, usage_id),
          FOREIGN KEY (project_id, mission_id) REFERENCES missions(project_id, mission_id) ON DELETE CASCADE
        ) STRICT;
        CREATE INDEX usage_records_recent ON usage_records(project_id, mission_id, sequence DESC);
      `);
      if (version < 2) this.db.exec('PRAGMA user_version = 2');
    });
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      if (result && typeof result.then === 'function') throw new TypeError('SQLiteMemory transactions must be synchronous');
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch (rollbackError) { error.rollbackError = rollbackError; }
      throw error;
    }
  }

  read(table, where, params) {
    const row = this.db.prepare(`SELECT data FROM ${table} WHERE ${where}`).get(...params);
    return row ? JSON.parse(row.data) : null;
  }

  async initProject(projectId, data = {}) {
    return this.transaction(() => {
      this.assertProjectId(projectId);
      const current = this.read('projects', 'project_id = ?', [projectId]);
      const now = new Date().toISOString();
      const next = {...(current ? migrateProject(current) : newProject(projectId, now)), ...data, updated_at: now};
      this.db.prepare('INSERT INTO projects(project_id, data) VALUES (?, ?) ON CONFLICT(project_id) DO UPDATE SET data = excluded.data').run(projectId, JSON.stringify(next));
      return next;
    });
  }

  async getProject(projectId) {
    this.assertProjectId(projectId);
    const project = this.read('projects', 'project_id = ?', [projectId]);
    return project && migrateProject(project);
  }

  async startMission(projectId, missionId, data = {}) {
    return this.transaction(() => {
      this.assertProjectId(projectId);
      this.assertMissionId(projectId, missionId);
      let project = this.read('projects', 'project_id = ?', [projectId]);
      if (!project) {
        const now = new Date().toISOString();
        project = newProject(projectId, now);
        this.db.prepare('INSERT INTO projects(project_id, data) VALUES (?, ?)').run(projectId, JSON.stringify(project));
      }
      const existing = this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
      if (existing) return migrateMission(existing);
      const now = new Date().toISOString();
      const mission = {...newMission(projectId, missionId, now), ...data, updated_at: now};
      this.db.prepare('INSERT INTO missions(project_id, mission_id, data) VALUES (?, ?, ?)').run(projectId, missionId, JSON.stringify(mission));
      return mission;
    });
  }

  async getMission(projectId, missionId) {
    this.assertProjectId(projectId); this.assertMissionId(projectId, missionId);
    const mission = this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
    return mission && migrateMission(mission);
  }

  async updateMission(projectId, missionId, patch = {}) {
    return this.transaction(() => {
      this.assertProjectId(projectId); this.assertMissionId(projectId, missionId);
      const current = this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
      if (!current) return null;
      const mission = migrateMission(current);
      const next = {...mission, ...patch, sequence: (mission.sequence || 0) + 1, updated_at: new Date().toISOString()};
      this.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run(JSON.stringify(next), projectId, missionId);
      return next;
    });
  }

  async appendEvent(projectId, missionId, type, payload = {}) {
    return this.transaction(() => {
      this.assertProjectId(projectId); this.assertMissionId(projectId, missionId);
      const mission = this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
      if (!mission) throw new Error('Mission does not exist');
      const row = this.db.prepare('SELECT COALESCE(MAX(sequence), 0) + 1 AS sequence FROM events WHERE project_id = ? AND mission_id = ?').get(projectId, missionId);
      const event = {schema: SCHEMA_VERSIONS.event, seq: row.sequence, id: crypto.randomUUID(), ts: new Date().toISOString(), type, payload};
      this.db.prepare('INSERT INTO events(project_id, mission_id, sequence, data) VALUES (?, ?, ?, ?)').run(projectId, missionId, event.seq, JSON.stringify(event));
      return event;
    });
  }

  async readJournal(projectId, missionId, limit = 50) {
    this.assertProjectId(projectId); this.assertMissionId(projectId, missionId);
    if (!Number.isInteger(limit) || limit < 1) throw new TypeError('limit must be a positive integer');
    const events = this.db.prepare('SELECT data FROM events WHERE project_id = ? AND mission_id = ? ORDER BY sequence DESC LIMIT ?').all(projectId, missionId, limit).reverse().map(row => JSON.parse(row.data));
    const last = this.db.prepare('SELECT COALESCE(MAX(sequence), 0) AS last_seq FROM events WHERE project_id = ? AND mission_id = ?').get(projectId, missionId);
    const count = this.db.prepare('SELECT COUNT(*) AS count FROM events WHERE project_id = ? AND mission_id = ?').get(projectId, missionId);
    return {events, invalid_lines: 0, last_seq: last.last_seq};
  }

  async recentEvents(projectId, missionId, limit = 50) { return (await this.readJournal(projectId, missionId, limit)).events; }

  async checkIds(projectId, missionId) { this.assertProjectId(projectId); if (missionId !== undefined) this.assertMissionId(projectId, missionId); }

  async listProjects() {
    return this.db.prepare('SELECT project_id FROM projects ORDER BY project_id').all().map(row => row.project_id);
  }

  async listMissions(projectId) {
    this.assertProjectId(projectId);
    return this.db.prepare('SELECT mission_id FROM missions WHERE project_id = ? ORDER BY mission_id').all(projectId).map(row => row.mission_id);
  }

  assertUsageSchema(value) {
    if (value && Number.isInteger(value.schema) && value.schema > SCHEMA_VERSIONS.usage) {
      throw new ToolError('memory_integrity', 'Daily usage schema is newer than this implementation supports', {kind: 'future_schema'});
    }
  }

  dailyUsageStored(day) {
    const row = this.db.prepare('SELECT data FROM usage_daily WHERE day = ?').get(day);
    const value = row ? JSON.parse(row.data) : null;
    this.assertUsageSchema(value);
    return value;
  }

  dailyUsage(day) { return publicDailyUsage(this.dailyUsageStored(day)); }

  recordUsageEntry(projectId, missionId, record) {
    const usageId = record.usage_id || crypto.randomUUID();
    const usageRecord = {...record};
    delete usageRecord.usage_id;
    const recordHash = crypto.createHash('sha256').update(JSON.stringify(usageRecord)).digest('hex');
    const day = usageRecord.at.slice(0, 10);
    const daily = this.dailyUsageStored(day);
    const missionRaw = projectId !== null ? this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]) : null;
    if (projectId !== null && !missionRaw) throw new ToolError('mission_not_found', 'Mission not found');
    const receipt = receiptState(daily, usageId, recordHash);
    if (receipt.duplicate) return publicDailyUsage(daily);

    const nextDaily = {...addUsage(dailyTotalsOnly(daily), usageRecord), schema: SCHEMA_VERSIONS.usage, day};
    const storedDaily = {...nextDaily, _usage_receipts: receipt.receipts, _usage_receipt_order: receipt.order};
    this.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data').run(day, JSON.stringify(storedDaily));

    if (projectId !== null) {
      const mission = migrateMission(missionRaw);
      const projectRaw = this.read('projects', 'project_id = ?', [projectId]);
      const project = projectRaw && migrateProject(projectRaw);
      const now = new Date().toISOString();
      const nextMission = {...mission, usage: addUsage(mission.usage, usageRecord), updated_at: now};
      this.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run(JSON.stringify(nextMission), projectId, missionId);
      if (project) {
        const nextProject = {...project, usage_totals: addUsage(project.usage_totals, usageRecord)};
        this.db.prepare('UPDATE projects SET data = ? WHERE project_id = ?').run(JSON.stringify(nextProject), projectId);
      }
      const row = this.db.prepare('SELECT COALESCE(MAX(sequence), 0) + 1 AS sequence FROM usage_records WHERE project_id = ? AND mission_id = ?').get(projectId, missionId);
      const json = JSON.stringify(usageRecord);
      const bytes = Buffer.byteLength(`${json}\n`);
      this.db.prepare('INSERT INTO usage_records(project_id, mission_id, sequence, usage_id, data, byte_length) VALUES (?, ?, ?, ?, ?, ?)').run(projectId, missionId, row.sequence, usageId, json, bytes);
      const current = this.db.prepare('SELECT COALESCE(SUM(byte_length), 0) AS bytes FROM usage_records WHERE project_id = ? AND mission_id = ?').get(projectId, missionId).bytes;
      if (current > this.maxJournalBytes) {
        const rows = this.db.prepare('SELECT sequence, byte_length FROM usage_records WHERE project_id = ? AND mission_id = ? ORDER BY sequence DESC').all(projectId, missionId);
        let keptBytes = 0;
        let firstKept = null;
        for (const usageRow of rows) {
          if (keptBytes + usageRow.byte_length > Math.floor(this.maxJournalBytes * 0.75)) break;
          keptBytes += usageRow.byte_length;
          firstKept = usageRow.sequence;
        }
        if (firstKept === null) this.db.prepare('DELETE FROM usage_records WHERE project_id = ? AND mission_id = ?').run(projectId, missionId);
        else this.db.prepare('DELETE FROM usage_records WHERE project_id = ? AND mission_id = ? AND sequence < ?').run(projectId, missionId, firstKept);
      }
    }
    return nextDaily;
  }

  async getDailyUsage(day) { return this.dailyUsage(day); }

  async recordSystemUsage(record) {
    return this.transaction(() => this.recordUsageEntry(null, null, record));
  }

  async recordUsage(projectId, missionId, record) {
    return this.transaction(() => {
      this.assertProjectId(projectId);
      this.assertMissionId(projectId, missionId);
      return this.recordUsageEntry(projectId, missionId, record);
    });
  }

  async usageRecords(projectId, missionId, limit = 100) {
    this.assertProjectId(projectId);
    this.assertMissionId(projectId, missionId);
    if (Number.isInteger(limit) && limit > 0) {
      return this.db.prepare('SELECT data FROM usage_records WHERE project_id = ? AND mission_id = ? ORDER BY sequence DESC LIMIT ?')
        .all(projectId, missionId, limit).reverse().map(row => JSON.parse(row.data));
    }
    const rows = this.db.prepare('SELECT data FROM usage_records WHERE project_id = ? AND mission_id = ? ORDER BY sequence').all(projectId, missionId);
    return rows.map(row => JSON.parse(row.data)).slice(-limit);
  }

  close() { this.db.close(); }
}
