import {DatabaseSync} from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {DEFAULT_LOCK_STALE_MS, defaultLockTimeoutFor, withDirLock} from './locks.js';
import {assertNoErasureGuardAt} from './memory-erasure-guard.js';
import {assertMissionFence} from './mission-fencing.js';
import {newProject, newMission, migrateProject, migrateMission} from './memory-schema.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {ToolError} from './errors.js';
import {MEMORY_STORE_API_VERSION, MEMORY_STORE_MAINTENANCE_API_VERSION, MEMORY_STORE_BUDGET_API_VERSION} from './memory-store.js';
import {addUsage, addUsageAttribution, usageAttributionMetadata, validateUsageAttribution, emptyUsage} from './usage.js';
import {buildContext} from './context.js';
import {DEFAULT_MAX_LIST_ITEMS, mergeCheckpointFields} from './memory.js';
import {inspectSQLiteIntegrity, repairSQLiteIntegrity} from './sqlite-memory-integrity.js';
import {backupSQLiteDatabase, restoreSQLiteDatabase} from './sqlite-memory-backup.js';
import {runSQLiteReadTransaction, runSQLiteTransaction} from './sqlite-memory-transactions.js';
import {migrateSQLiteDatabase} from './sqlite-memory-migration.js';
import {reserveSQLiteBudgetReservation, updateSQLiteBudgetReservation, listSQLiteBudgetReservations, listSQLiteSystemBudgetReservations, findSQLiteBudgetReservationDay, assertSQLiteBudgetReservationMatch} from './sqlite-budget-reservations.js';
import {exportSQLiteMemory} from './sqlite-memory-snapshot.js';
import {importSQLiteMemory} from './sqlite-memory-snapshot-import.js';
import {eraseSQLiteMission, eraseSQLiteProject} from './sqlite-memory-erasure.js';
import {publicDailyUsage, dailyTotalsOnly, budgetReservations, systemProviderAttemptReceiptMetadata} from './usage-private-metadata.js';
import {appendSQLiteSystemProviderAttemptEvent, appendSQLiteSystemProviderAttemptSettlementInTransaction, appendSQLiteSystemProviderAppliedReconciliationInTransaction,
  listSQLiteSystemProviderAttemptEvents, appendSQLiteSystemProviderReconciliation, appendSQLiteSystemProviderTerminalReconciliation, listSQLiteSystemProviderReconciliations} from './sqlite-system-provider-attempts.js';
import {withMemoryMissionAdmissionLock} from './mission-admission-lock.js'; import {reconcileSQLiteMissionTask} from './sqlite-mission-task-reconciliation.js';

const ID = /^[a-zA-Z0-9](?:[a-zA-Z0-9._-]{0,118}[a-zA-Z0-9_-])?$/;
const RESERVED_ID = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i;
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
  constructor(file, {busyTimeoutMs = 5000, caseInsensitive, maxJournalBytes = 1024 * 1024, maxStoredOutputChars = 12_000, maxAgentOutputs = 16, maxCheckpoints = 8, maxStateBytes = 4 * 1024 * 1024, maxListItems = DEFAULT_MAX_LIST_ITEMS, lockTimeoutMs, lockStaleMs = DEFAULT_LOCK_STALE_MS} = {}) {
    this.storeApiVersion = MEMORY_STORE_API_VERSION;
    this.maintenanceApiVersion = MEMORY_STORE_MAINTENANCE_API_VERSION;
    this.budgetApiVersion = MEMORY_STORE_BUDGET_API_VERSION;
    this.storeType = 'sqlite-wal-prototype';
    this.storeSchemaVersion = 8;
    this.file = path.resolve(file);
    this.root = path.dirname(this.file);
    this.lockTimeoutMs = lockTimeoutMs ?? defaultLockTimeoutFor(lockStaleMs);
    this.lockStaleMs = lockStaleMs;
    this.transactionActive = false;
    this.caseInsensitive = caseInsensitive ?? this.probeCaseInsensitive(path.dirname(path.resolve(file)));
    if (!Number.isInteger(busyTimeoutMs) || busyTimeoutMs < 0 || busyTimeoutMs > 60_000) throw new TypeError('busyTimeoutMs must be an integer from 0 to 60000');
    if (!Number.isInteger(maxJournalBytes) || maxJournalBytes < 1) throw new TypeError('maxJournalBytes must be a positive integer');
    this.maxJournalBytes = maxJournalBytes;
    this.maxStoredOutputChars = maxStoredOutputChars || 12_000;
    this.maxAgentOutputs = maxAgentOutputs || 16;
    this.maxCheckpoints = maxCheckpoints || 8;
    this.maxStateBytes = maxStateBytes || 4 * 1024 * 1024;
    this.maxListItems = maxListItems || DEFAULT_MAX_LIST_ITEMS;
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
    return migrateSQLiteDatabase(this);
  }

  transaction(fn) {
    return runSQLiteTransaction(this, fn);
  }

  projectDir(projectId) {
    this.assertProjectId(projectId);
    const key = crypto.createHash('sha256').update(projectId).digest('hex');
    return path.join(this.root, 'memory-project-locks', key);
  }
  lockAt(directory, fn) {
    return withDirLock(directory, fn, {timeoutMs: this.lockTimeoutMs, staleMs: this.lockStaleMs});
  }
  withMissionAdmissionLock(callback) { return withMemoryMissionAdmissionLock(this, callback); }
  withProjectLock(projectId, missionId, fn) {
    return this.lockAt(this.projectDir(projectId), async () => {
      await assertNoErasureGuardAt(this.root, projectId, missionId);
      return fn();
    });
  }

  readTransaction(fn) {
    return runSQLiteReadTransaction(this, fn);
  }

  read(table, where, params) {
    const row = this.db.prepare(`SELECT data FROM ${table} WHERE ${where}`).get(...params);
    return row ? JSON.parse(row.data) : null;
  }

  async initProject(projectId, data = {}) {
    return this.withProjectLock(projectId, undefined, () => this.transaction(() => {
      this.assertProjectId(projectId);
      const current = this.read('projects', 'project_id = ?', [projectId]);
      const now = new Date().toISOString();
      const next = {...(current ? migrateProject(current) : newProject(projectId, now)), ...data, updated_at: now};
      this.db.prepare('INSERT INTO projects(project_id, data) VALUES (?, ?) ON CONFLICT(project_id) DO UPDATE SET data = excluded.data').run(projectId, JSON.stringify(next));
      return next;
    }));
  }

  async getProject(projectId) {
    this.assertProjectId(projectId);
    const project = this.read('projects', 'project_id = ?', [projectId]);
    return project && migrateProject(project);
  }

  async startMission(projectId, missionId, data = {}) {
    return this.withProjectLock(projectId, missionId, () => this.transaction(() => {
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
    }));
  }

  async getMission(projectId, missionId) {
    this.assertProjectId(projectId); this.assertMissionId(projectId, missionId);
    const mission = this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
    return mission && migrateMission(mission);
  }

  /** Read mission state while the caller already holds the project's memory lock. */
  getMissionUnlocked(projectId, missionId) {
    return this.getMission(projectId, missionId);
  }

  async updateMission(projectId, missionId, patch = {}) {
    return this.withProjectLock(projectId, missionId, () => this.transaction(() => {
      this.assertProjectId(projectId); this.assertMissionId(projectId, missionId);
      const current = this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
      if (!current) return null;
      const mission = migrateMission(current);
      const next = {...mission, ...patch, sequence: (mission.sequence || 0) + 1, updated_at: new Date().toISOString()};
      this.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run(JSON.stringify(next), projectId, missionId);
      return next;
    }));
  }

  async mutateMission(projectId, missionId, mutate) {
    return this.withProjectLock(projectId, missionId, () => this.transaction(() => {
      this.assertProjectId(projectId); this.assertMissionId(projectId, missionId);
      const raw = this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
      if (!raw) throw new ToolError('mission_not_found', 'Mission not found');
      const next = mutate(migrateMission(raw));
      if (!next || typeof next !== 'object' || Array.isArray(next) || typeof next.then === 'function') throw new TypeError('Mission mutator must return a synchronous object');
      this.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run(JSON.stringify(next), projectId, missionId);
      return next;
    }));
  }

  recordAgentResult(projectId, missionId, agent, output, {fence} = {}) {
    return this.mutateMission(projectId, missionId, current => {
      if (fence) assertMissionFence(current, fence);
      const content = String(output ?? '').slice(0, this.maxStoredOutputChars ?? 100_000);
      const at = new Date().toISOString();
      const max = this.maxAgentOutputs ?? 20;
      return {...current, sequence: (current.sequence || 0) + 1, updated_at: at,
        agents: [...(current.agents || []), {schema: SCHEMA_VERSIONS.agent, ...agent}].slice(-max * 2),
        agent_outputs: [...(current.agent_outputs || []), {schema: SCHEMA_VERSIONS.agent, agent_id: agent.id, role: agent.role, provider: agent.provider, model: agent.model, content, at}].slice(-max),
        last_output: content, last_provider: agent.provider, last_model: agent.model};
    });
  }

  async appendEvent(projectId, missionId, type, payload = {}, {fence} = {}) {
    return this.withProjectLock(projectId, missionId, () => this.transaction(() => {
      this.assertProjectId(projectId); this.assertMissionId(projectId, missionId);
      const mission = this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
      if (!mission) throw new Error('Mission does not exist');
      if (fence) assertMissionFence(migrateMission(mission), fence);
      const row = this.db.prepare('SELECT COALESCE(MAX(sequence), 0) + 1 AS sequence FROM events WHERE project_id = ? AND mission_id = ?').get(projectId, missionId);
      const event = {schema: SCHEMA_VERSIONS.event, seq: row.sequence, id: crypto.randomUUID(), ts: new Date().toISOString(), type, payload};
      this.db.prepare('INSERT INTO events(project_id, mission_id, sequence, data) VALUES (?, ?, ?, ?)').run(projectId, missionId, event.seq, JSON.stringify(event));
      return event;
    }));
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

  async checkpoint(projectId, missionId, extra = {}, {fence, fence_token} = {}) {
    return this.withProjectLock(projectId, missionId, () => this.transaction(() => {
      this.assertProjectId(projectId); this.assertMissionId(projectId, missionId);
      const raw = this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
      if (!raw) throw new ToolError('mission_not_found', 'Mission not found');
      const state = migrateMission(raw), sequence = (state.sequence || 0) + 1;
      if (fence) assertMissionFence(state, fence);
      else if (state.lease_fence && state.lease_fence.released !== true && Date.parse(state.lease_fence.expires_at) > Date.now()) {
        assertMissionFence(state, {epoch: state.lease_fence.epoch, token: fence_token});
      }
      const patch = typeof extra === 'function' ? extra(state) : extra;
      if (patch && typeof patch.then === 'function') throw new TypeError('Checkpoint patch must be synchronous');
      const snapshot = {...state, ...patch, sequence, checkpoint_at: new Date().toISOString(), checkpoint_schema: SCHEMA_VERSIONS.checkpoint};
      const bytes = Buffer.byteLength(JSON.stringify(snapshot));
      if (bytes > this.maxStateBytes) throw new ToolError('memory_limit_exceeded', 'Mission state would exceed DZ23_MAX_STATE_BYTES', {bytes, max_bytes: this.maxStateBytes});
      this.db.prepare('INSERT INTO checkpoints(project_id, mission_id, sequence, data) VALUES (?, ?, ?, ?)').run(projectId, missionId, sequence, JSON.stringify(snapshot));
      this.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run(JSON.stringify(snapshot), projectId, missionId);
      const excess = this.db.prepare('SELECT sequence FROM checkpoints WHERE project_id = ? AND mission_id = ? ORDER BY sequence DESC LIMIT -1 OFFSET ?').all(projectId, missionId, this.maxCheckpoints);
      for (const item of excess) this.db.prepare('DELETE FROM checkpoints WHERE project_id = ? AND mission_id = ? AND sequence = ?').run(projectId, missionId, item.sequence);
      return snapshot;
    }));
  }

  async recordCheckpoint(projectId, missionId, fields = {}, {merge = 'append', fence_token} = {}) {
    if (!await this.getMission(projectId, missionId)) await this.startMission(projectId, missionId, {goal: fields.goal || ''});
    const truncated = {};
    const snapshot = await this.checkpoint(projectId, missionId, state => mergeCheckpointFields(state, fields, merge, this.maxListItems ?? DEFAULT_MAX_LIST_ITEMS, truncated), {fence_token});
    return Object.keys(truncated).length ? {...snapshot, truncated_lists: truncated} : snapshot;
  }

  async recordHandoff(projectId, missionId, handoff, {fence} = {}) {
    try { await this.checkpoint(projectId, missionId, {last_tool_handoff: handoff}, {fence}); return true; }
    catch (error) { if (error?.code !== 'memory_limit_exceeded') throw error; return false; }
  }

  async assertHeadroom(projectId, missionId) {
    this.assertProjectId(projectId); this.assertMissionId(projectId, missionId);
    const mission = this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
    if (mission) {
      const bytes = Buffer.byteLength(JSON.stringify(mission));
      if (bytes >= (this.maxStateBytes ?? 4 * 1024 * 1024)) throw new ToolError('memory_limit_exceeded', 'Mission state reached DZ23_MAX_STATE_BYTES; continue in a new mission', {bytes, max_bytes: this.maxStateBytes ?? 4 * 1024 * 1024});
    }
  }

  async contextBundleDetailed(projectId, missionId, maxChars = 120_000, {exclude = []} = {}) {
    const [project, mission, journal] = await Promise.all([this.getProject(projectId), this.getMission(projectId, missionId), this.readJournal(projectId, missionId, 30)]);
    return buildContext({project, mission, events: journal.events, maxChars, exclude});
  }

  async contextBundle(projectId, missionId, maxChars = 120_000) { return (await this.contextBundleDetailed(projectId, missionId, maxChars)).text; }

  async getProviderStatus() {
    const providers = Object.create(null);
    for (const row of this.db.prepare('SELECT provider, data FROM provider_status ORDER BY provider').all()) Object.defineProperty(providers, row.provider, {value: JSON.parse(row.data), enumerable: true, writable: true, configurable: true});
    return {schema: 1, providers};
  }

  async updateProviderStatus(provider, update) {
    if (typeof provider !== 'string' || !provider) throw new TypeError('provider must be a non-empty string');
    return this.transaction(() => {
      const row = this.db.prepare('SELECT data FROM provider_status WHERE provider = ?').get(provider);
      const next = update(row ? JSON.parse(row.data) : {});
      if (!next || typeof next !== 'object' || Array.isArray(next) || typeof next.then === 'function') throw new TypeError('Provider status updater must return a synchronous object');
      this.db.prepare('INSERT INTO provider_status(provider, data) VALUES (?, ?) ON CONFLICT(provider) DO UPDATE SET data = excluded.data').run(provider, JSON.stringify(next));
      return next;
    });
  }
  inspectIntegrity(options) { return inspectSQLiteIntegrity(this, options); }
  exportSnapshot() { return exportSQLiteMemory(this); }
  importSnapshot(snapshot) { return importSQLiteMemory(this, snapshot); }
  repairIntegrity(report, options) { return repairSQLiteIntegrity(this, report, options); }
  backupTo(destination) {
    if (this.transactionActive || this.db.isTransaction) throw new Error('SQLite backup cannot run inside an open transaction');
    return backupSQLiteDatabase(this, destination);
  }
  static async restoreBackupTo(source, destination, options = {}) {
    return restoreSQLiteDatabase(source, destination, async stagingFile => {
      const restored = new SQLiteMemory(stagingFile, options);
      try {
        const report = await restored.inspectIntegrity();
        if (report.issues.length) throw new Error(`SQLite restore semantic validation failed with ${report.issues.length} issue(s)`);
        const checkpoint = restored.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
        if (checkpoint.busy) throw new Error('Could not checkpoint the restored SQLite copy');
        return {inspection_issues: report.issues.length, state_dir_exists: report.state_dir_exists};
      } finally {
        restored.close();
      }
    });
  }
  async checkIds(projectId, missionId) { this.assertProjectId(projectId); if (missionId !== undefined) this.assertMissionId(projectId, missionId); }
  async listProjects() {
    return this.db.prepare('SELECT project_id FROM projects ORDER BY project_id').all().map(row => row.project_id);
  }
  async listMissions(projectId) {
    this.assertProjectId(projectId);
    return this.db.prepare('SELECT mission_id FROM missions WHERE project_id = ? ORDER BY mission_id').all(projectId).map(row => row.mission_id);
  }

  eraseMission(projectId, missionId) {
    return eraseSQLiteMission(this, projectId, missionId);
  }

  eraseProject(projectId) {
    return eraseSQLiteProject(this, projectId);
  }
  assertUsageSchema(value) {
    if (value && Number.isInteger(value.schema) && value.schema > SCHEMA_VERSIONS.usage) {
      throw new ToolError('memory_integrity', 'Daily usage schema is newer than this implementation supports', {kind: 'future_schema'});
    }
    if (value) validateUsageAttribution(value);
  }

  dailyUsageStored(day) {
    const row = this.db.prepare('SELECT data FROM usage_daily WHERE day = ?').get(day);
    const value = row ? JSON.parse(row.data) : null;
    this.assertUsageSchema(value);
    return value;
  }

  dailyUsage(day) { return publicDailyUsage(this.dailyUsageStored(day)); }
  async reserveBudgetReservation(reservation, limits, system_provider_attempt_event) {
    return reserveSQLiteBudgetReservation(this, reservation, limits, system_provider_attempt_event);
  }
  async updateBudgetReservation(id, update) {
    return updateSQLiteBudgetReservation(this, id, update);
  }
  async listBudgetReservations(projectId, options) { return options?.scope === 'system' ? listSQLiteSystemBudgetReservations(this, options) : (this.assertProjectId(projectId), listSQLiteBudgetReservations(this, projectId, options)); } async appendSystemProviderAttemptEvent(event) { return appendSQLiteSystemProviderAttemptEvent(this, event); } async listSystemProviderAttemptEvents(options) { return listSQLiteSystemProviderAttemptEvents(this, options); }
  async appendSystemProviderReconciliation(record) { return appendSQLiteSystemProviderReconciliation(this, record); }
  async appendSystemProviderTerminalReconciliation(record) { return appendSQLiteSystemProviderTerminalReconciliation(this, record); } async reconcileMissionTask(record) { return reconcileSQLiteMissionTask(this, record); }
  async listSystemProviderReconciliations(options) { return listSQLiteSystemProviderReconciliations(this, options); }
  recordUsageEntry(projectId, missionId, record, {budget_reservation_id, system_provider_attempt_event, system_provider_reconciliation} = {}) {
    const usageId = record.usage_id || crypto.randomUUID();
    const usageRecord = {...record};
    delete usageRecord.usage_id;
    const recordHash = crypto.createHash('sha256').update(JSON.stringify(usageRecord)).digest('hex');
    const day = usageRecord.at.slice(0, 10);
    const daily = this.dailyUsageStored(day);
    const missionRaw = projectId !== null ? this.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]) : null;
    if (projectId !== null && !missionRaw) throw new ToolError('mission_not_found', 'Mission not found');
    const receipt = receiptState(daily, usageId, recordHash);
    if (system_provider_attempt_event) appendSQLiteSystemProviderAttemptSettlementInTransaction(this, system_provider_attempt_event, receipt.duplicate, budget_reservation_id);
    if (system_provider_reconciliation) {
      if (projectId !== null || system_provider_attempt_event) throw new ToolError('invalid_system_provider_reconciliation', 'Terminal provider reconciliation usage must be system-scoped and separate from attempt events');
      appendSQLiteSystemProviderAppliedReconciliationInTransaction(this, system_provider_reconciliation, usageRecord, usageId, recordHash, receipt.duplicate, budget_reservation_id);
    }
    if (receipt.duplicate) {
      return publicDailyUsage(daily);
    }
    const reservationDay = budget_reservation_id ? findSQLiteBudgetReservationDay(this, budget_reservation_id) : null;
    if (budget_reservation_id && !reservationDay) throw new ToolError('memory_integrity', 'Budget reservation is missing during settlement', {kind: 'budget_reservation_missing'});
    const nextDaily = {...addUsage(dailyTotalsOnly(daily), usageRecord), schema: SCHEMA_VERSIONS.usage, day};
    const attribution = projectId === null ? usageAttributionMetadata(daily) : addUsageAttribution(daily, usageId, projectId, missionId, usageRecord);
    const reservations = budgetReservations(daily);
    if (budget_reservation_id) {
      assertSQLiteBudgetReservationMatch(this, budget_reservation_id, reservationDay === day ? null : reservationDay, reservations);
      this.db.prepare('DELETE FROM budget_reservations WHERE reservation_id = ?').run(budget_reservation_id);
    }
    if (budget_reservation_id) delete reservations[budget_reservation_id];
    const storedDaily = {...nextDaily, ...attribution, _usage_receipts: receipt.receipts, _usage_receipt_order: receipt.order,
      ...(Object.keys(reservations).length ? {_budget_reservations: reservations} : {}),
      ...systemProviderAttemptReceiptMetadata(daily, system_provider_attempt_event)};
    this.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data').run(day, JSON.stringify(storedDaily));
    if (reservationDay && reservationDay !== day) {
      const reservationDaily = this.dailyUsageStored(reservationDay);
      const pending = budgetReservations(reservationDaily);
      if (!Object.hasOwn(pending, budget_reservation_id)) throw new ToolError('memory_integrity', 'Budget reservation changed during settlement', {kind: 'budget_reservation_missing'});
      delete pending[budget_reservation_id];
      const {_budget_reservations: _old, ...reservationBase} = reservationDaily;
      const storedReservationDaily = {...reservationBase, ...(Object.keys(pending).length ? {_budget_reservations: pending} : {})};
      this.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data').run(reservationDay, JSON.stringify(storedReservationDaily));
    }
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
  async recordSystemUsage(record, options) {
    return this.transaction(() => this.recordUsageEntry(null, null, record, options));
  }
  async recordUsage(projectId, missionId, record, options) {
    return this.withProjectLock(projectId, missionId, () => this.transaction(() => {
      this.assertProjectId(projectId);
      this.assertMissionId(projectId, missionId);
      return this.recordUsageEntry(projectId, missionId, record, options);
    }));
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
  async recoverErasures() { return []; }
}
