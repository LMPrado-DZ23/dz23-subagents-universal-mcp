import {SCHEMA_VERSIONS} from './constants.js';
import {migrateProject, migrateMission, normalizeEvent} from './memory-schema.js';
import {isPlainObject} from './schema.js';
import {randomUUID} from 'node:crypto';
import {assertSystemProviderAttemptRelations, validateSystemProviderAttemptHistory} from './system-provider-attempts.js';
import {systemProviderAttemptReceipts} from './usage-private-metadata.js';
import {assertTerminalSystemProviderReconciliationIntegrity, assertUnresolvedSystemProviderReconciliation, validateSystemProviderReconciliationHistory} from './system-provider-reconciliations.js';
import {validateMissionTaskRedriveState} from './mission-task-reconciliation.js';

export function createSQLiteRecoveryArchive(db) {
  db.exec(`
    CREATE TABLE recovery_archive (
      archive_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      mission_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      reason TEXT NOT NULL,
      checkpoint_sequence INTEGER NOT NULL,
      original_data TEXT NOT NULL,
      FOREIGN KEY (project_id, mission_id) REFERENCES missions(project_id, mission_id) ON DELETE CASCADE
    ) STRICT;
    CREATE INDEX recovery_archive_mission ON recovery_archive(project_id, mission_id, created_at DESC);
  `);
}

export function latestValidSQLiteCheckpoint(memory, projectId, missionId) {
  for (const row of memory.db.prepare('SELECT sequence, data FROM checkpoints WHERE project_id = ? AND mission_id = ? ORDER BY sequence DESC').iterate(projectId, missionId)) {
    try {
      const value = JSON.parse(row.data);
      if (!isPlainObject(value) || !Number.isInteger(value.checkpoint_schema) || value.checkpoint_schema < 1 || value.checkpoint_schema > SCHEMA_VERSIONS.checkpoint) continue;
      const checkpoint = migrateMission(value);
      if (checkpoint.project_id === projectId && checkpoint.mission_id === missionId && checkpoint.sequence === row.sequence) return {sequence: row.sequence, value: checkpoint};
    } catch { /* Ignore unusable snapshots and try an older one. */ }
  }
  return null;
}

/** Read-only, streaming integrity scan for SQLite-backed project memory. */
export function inspectSQLiteIntegrity(memory, {projectId, inTransaction = false} = {}) {
  if (projectId !== undefined) memory.assertProjectId(projectId);
  const inspect = () => {
    const issues = [];
    const add = (type, fields = {}) => issues.push({type, repairable: false, ...fields});
    try {
      for (const row of memory.db.prepare('PRAGMA integrity_check').all()) {
        if (row.integrity_check !== 'ok') add('sqlite_integrity', {detail: String(row.integrity_check)});
      }
    } catch (error) {
      add('sqlite_integrity', {detail: error.code || 'integrity_check_failed'});
    }
    for (const row of memory.db.prepare('PRAGMA foreign_key_check').all()) {
      add('sqlite_foreign_key', {table: row.table, rowid: row.rowid, parent: row.parent});
    }
    const parse = (text, type, fields) => {
      try { return JSON.parse(text); }
      catch { add(type, {...fields, detail: 'invalid_json'}); return undefined; }
    };
    const projectRows = projectId === undefined
      ? memory.db.prepare('SELECT project_id, data FROM projects ORDER BY project_id').iterate()
      : memory.db.prepare('SELECT project_id, data FROM projects WHERE project_id = ?').iterate(projectId);
    let projectsScanned = 0;
    for (const row of projectRows) {
      projectsScanned++;
      const fields = {project: row.project_id, file: `sqlite://projects/${row.project_id}/project.json`};
      const value = parse(row.data, 'corrupt_project', fields);
      if (value === undefined) continue;
      try {
        const project = migrateProject(value);
        if (project.project_id !== row.project_id) throw new Error('identity_mismatch');
      } catch (error) {
        add('corrupt_project', {...fields, detail: error.details?.kind || error.message || 'invalid_shape'});
      }
    }
    let missionsScanned = 0;
    const activeMissionReservationIds = new Set(memory.db.prepare('SELECT reservation_id FROM budget_reservations').all().map(item => item.reservation_id));
    const activeProviderAttemptIds = new Set();
    for (const reservation of memory.db.prepare('SELECT reservation_id, data FROM budget_reservations').all()) {
      const item = parse(reservation.data, 'corrupt_budget_reservation', {reservation_id: reservation.reservation_id});
      if (item?.scope === 'mission' && ['reserved', 'submitted'].includes(item.status) && item.attempt_id) activeProviderAttemptIds.add(item.attempt_id);
    }
    for (const row of memory.db.prepare('SELECT project_id, mission_id, data FROM missions ORDER BY project_id, mission_id').iterate()) {
      if (projectId !== undefined && row.project_id !== projectId) continue;
      missionsScanned++;
      const fields = {project: row.project_id, mission: row.mission_id, file: `sqlite://projects/${row.project_id}/missions/${row.mission_id}/state.json`};
      let value;
      try { value = JSON.parse(row.data); }
      catch {
        const checkpoint = latestValidSQLiteCheckpoint(memory, row.project_id, row.mission_id);
        add('corrupt_mission_state', {...fields, detail: 'invalid_json', repairable: Boolean(checkpoint),
          ...(checkpoint ? {checkpoint_sequence: checkpoint.sequence} : {action: 'manual: no valid checkpoint available'})});
        continue;
      }
      try {
        const mission = migrateMission(value);
        if (mission.project_id !== row.project_id || mission.mission_id !== row.mission_id) throw new Error('identity_mismatch');
        validateMissionTaskRedriveState(mission, {integrity: true, activeReservationIds: activeMissionReservationIds, activeProviderAttemptIds});
      } catch (error) {
        const futureSchema = error.details?.kind === 'unsupported_schema';
        const checkpoint = futureSchema ? null : latestValidSQLiteCheckpoint(memory, row.project_id, row.mission_id);
        add('corrupt_mission_state', {...fields, detail: error.details?.kind || error.message || 'invalid_shape', repairable: Boolean(checkpoint),
          ...(checkpoint ? {checkpoint_sequence: checkpoint.sequence} : {action: futureSchema ? 'manual: written by a newer version; upgrade instead of restoring' : 'manual: no valid checkpoint available'})});
      }
    }
    for (const row of memory.db.prepare('SELECT project_id, mission_id, sequence, data FROM events ORDER BY project_id, mission_id, sequence').iterate()) {
      if (projectId !== undefined && row.project_id !== projectId) continue;
      const value = parse(row.data, 'corrupt_event', {project: row.project_id, mission: row.mission_id, sequence: row.sequence});
      if (value === undefined) continue;
      const event = normalizeEvent(value);
      if (!event || event.seq !== row.sequence || typeof event.type !== 'string' || !isPlainObject(event.payload)) {
        add('corrupt_event', {project: row.project_id, mission: row.mission_id, sequence: row.sequence, detail: 'invalid_event_shape'});
      }
    }
    for (const row of memory.db.prepare('SELECT project_id, mission_id, sequence, data FROM checkpoints ORDER BY project_id, mission_id, sequence').iterate()) {
      if (projectId !== undefined && row.project_id !== projectId) continue;
      const value = parse(row.data, 'corrupt_checkpoint', {project: row.project_id, mission: row.mission_id, sequence: row.sequence});
      if (value === undefined) continue;
      try {
        if (!Number.isInteger(value.checkpoint_schema) || value.checkpoint_schema < 1 || value.checkpoint_schema > SCHEMA_VERSIONS.checkpoint) throw new Error('unsupported_checkpoint_schema');
        const checkpoint = migrateMission(value);
        if (checkpoint.project_id !== row.project_id || checkpoint.mission_id !== row.mission_id || checkpoint.sequence !== row.sequence) throw new Error('identity_or_sequence_mismatch');
      } catch (error) {
        add('corrupt_checkpoint', {project: row.project_id, mission: row.mission_id, sequence: row.sequence, detail: error.details?.kind || error.message || 'invalid_shape'});
      }
    }
    const reservationMirrors = new Map();
    for (const row of memory.db.prepare('SELECT day, data FROM usage_daily ORDER BY day').iterate()) {
      const value = parse(row.data, 'corrupt_usage', {day: row.day});
      if (value === undefined) continue;
      try { memory.assertUsageSchema(value); if (!isPlainObject(value)) throw new Error('invalid_shape'); }
      catch (error) { add('corrupt_usage', {day: row.day, detail: error.details?.kind || error.message || 'invalid_shape'}); }
      const pending = value?._budget_reservations;
      if (pending !== undefined && (!isPlainObject(pending))) add('corrupt_budget_reservation', {day: row.day, detail: 'invalid_mirror_shape'});
      else for (const [id, item] of Object.entries(pending || {})) reservationMirrors.set(id, {day: row.day, item});
    }
    const indexedReservations = new Map();
    for (const row of memory.db.prepare('SELECT reservation_id, day, scope, project_id, mission_id, calls, tokens, cost, data FROM budget_reservations ORDER BY reservation_id').iterate()) {
      const item = parse(row.data, 'corrupt_budget_reservation', {id: row.reservation_id, day: row.day});
      if (item === undefined) continue;
      indexedReservations.set(row.reservation_id, {day: row.day, item});
      const mirror = reservationMirrors.get(row.reservation_id);
      if (!mirror || mirror.day !== row.day || JSON.stringify(mirror.item) !== JSON.stringify(item) || item.id !== row.reservation_id ||
          item.day !== row.day || item.scope !== row.scope || (item.project_id ?? null) !== row.project_id || (item.mission_id ?? null) !== row.mission_id ||
          item.calls !== row.calls || item.tokens !== row.tokens || item.cost !== row.cost) {
        add('corrupt_budget_reservation', {id: row.reservation_id, day: row.day, detail: 'index_mirror_mismatch'});
      }
    }
    for (const [id, mirror] of reservationMirrors) {
      if (!indexedReservations.has(id)) add('corrupt_budget_reservation', {id, day: mirror.day, detail: 'missing_index_entry'});
    }
    for (const row of memory.db.prepare('SELECT project_id, mission_id, sequence, data FROM usage_records ORDER BY project_id, mission_id, sequence').iterate()) {
      if (projectId !== undefined && row.project_id !== projectId) continue;
      const value = parse(row.data, 'corrupt_usage_record', {project: row.project_id, mission: row.mission_id, sequence: row.sequence});
      if (value !== undefined && !isPlainObject(value)) add('corrupt_usage_record', {project: row.project_id, mission: row.mission_id, sequence: row.sequence, detail: 'invalid_shape'});
    }
    for (const row of memory.db.prepare('SELECT provider, data FROM provider_status ORDER BY provider').iterate()) {
      const value = parse(row.data, 'corrupt_provider_status', {provider: row.provider});
      if (value !== undefined && !isPlainObject(value)) add('corrupt_provider_status', {provider: row.provider, detail: 'invalid_shape'});
    }
    try {
      const attemptEvents = memory.db.prepare('SELECT sequence, attempt_id, state, data FROM system_provider_attempt_events ORDER BY sequence').all();
      const parsedEvents = attemptEvents.map(row => {
        const event = parse(row.data, 'corrupt_system_provider_attempt', {sequence: row.sequence, attempt_id: row.attempt_id});
        if (event && (event.attempt_id !== row.attempt_id || event.state !== row.state)) {
          add('corrupt_system_provider_attempt', {sequence: row.sequence, attempt_id: row.attempt_id, detail: 'index_mismatch'});
        }
        return event;
      }).filter(Boolean);
      validateSystemProviderAttemptHistory(parsedEvents);
      const activeReservations = memory.db.prepare("SELECT data FROM budget_reservations WHERE scope = 'system'").all().map(row => parse(row.data, 'corrupt_budget_reservation', {scope: 'system'})).filter(Boolean);
      const attemptReceipts = new Map();
      const reconciliationUsageReceipts = new Map();
      for (const row of memory.db.prepare('SELECT day, data FROM usage_daily ORDER BY day').iterate()) {
        const daily = parse(row.data, 'corrupt_usage_daily', {day: row.day});
        if (!daily) continue;
        try {
          const entries = systemProviderAttemptReceipts(daily);
          const usageReceipts = daily._usage_receipts;
          if (usageReceipts && (typeof usageReceipts !== 'object' || Array.isArray(usageReceipts))) throw new Error('invalid_usage_receipts');
          for (const [id, hash] of Object.entries(usageReceipts || {})) if (id.startsWith('system-reconcile-')) {
            if (!/^[a-f0-9]{64}$/.test(hash) || reconciliationUsageReceipts.has(id)) throw new Error('invalid_reconciliation_usage_receipt');
            reconciliationUsageReceipts.set(id, hash);
          }
          for (const [id, receipt] of Object.entries(entries)) {
            if (!daily._usage_receipts || typeof daily._usage_receipts !== 'object' || Array.isArray(daily._usage_receipts) ||
                !Object.hasOwn(daily._usage_receipts, id) || attemptReceipts.has(id)) {
              add('corrupt_system_provider_attempt_receipts', {day: row.day, detail: 'missing_or_duplicate_usage_receipt'});
              continue;
            }
            attemptReceipts.set(id, receipt);
          }
        } catch (error) {
          add('corrupt_system_provider_attempt_receipts', {day: row.day, detail: error.details?.kind || 'invalid_shape'});
        }
      }
      let terminalReconciliations = [];
      try {
        const reconciliationRows = memory.db.prepare('SELECT action_id, attempt_id, data FROM system_provider_reconciliations ORDER BY rowid').all();
        const reconciliationRecords = reconciliationRows.map(row => {
          const record = parse(row.data, 'corrupt_system_provider_reconciliation', {action_id: row.action_id});
          if (record && (record.action_id !== row.action_id || record.attempt_id !== row.attempt_id)) {
            add('corrupt_system_provider_reconciliation', {action_id: row.action_id, detail: 'index_mismatch'});
          }
          return record;
        }).filter(Boolean);
        validateSystemProviderReconciliationHistory(reconciliationRecords, {integrity: true});
        const terminalByAttempt = new Map(reconciliationRecords.filter(item => item.schema === 2).map(item => [item.attempt_id, item]));
        terminalReconciliations = [...terminalByAttempt.values()];
        for (const record of reconciliationRecords.filter(item => item.schema === 1)) {
          if (terminalByAttempt.has(record.attempt_id)) continue;
          assertUnresolvedSystemProviderReconciliation(record, parsedEvents, activeReservations,
            reconciliationRecords.filter(item => item.attempt_id !== record.attempt_id));
        }
        for (const record of terminalByAttempt.values()) assertTerminalSystemProviderReconciliationIntegrity(record, parsedEvents, activeReservations,
          reconciliationRecords, reconciliationUsageReceipts);
      } catch (error) {
        add('corrupt_system_provider_reconciliation_ledger', {detail: error.details?.kind || error.code || 'invalid_history'});
      }
      try { assertSystemProviderAttemptRelations(parsedEvents, activeReservations, attemptReceipts, terminalReconciliations); }
      catch (error) { add('corrupt_system_provider_attempt_relations', {detail: error.details?.kind || error.code || 'relation_mismatch'}); }
    } catch (error) {
      add('corrupt_system_provider_attempt_ledger', {detail: error.details?.kind || error.code || 'invalid_history'});
    }
    return {state_dir_exists: true, projects_scanned: projectsScanned, missions_scanned: missionsScanned, issues};
  };
  return inTransaction ? inspect() : memory.readTransaction(inspect);
}

/** Restore corrupt mission records atomically, retaining the original bytes in SQLite. */
export function repairSQLiteIntegrity(memory, report, {apply = false} = {}) {
  const actions = [];
  for (const issue of report.issues.filter(item => item.repairable && item.type === 'corrupt_mission_state')) {
    if (!apply) {
      actions.push({type: issue.type, target: issue.file, status: 'planned', checkpoint_sequence: issue.checkpoint_sequence});
      continue;
    }
    const result = memory.transaction(() => {
      memory.assertProjectId(issue.project);
      memory.assertMissionId(issue.project, issue.mission);
      const row = memory.db.prepare('SELECT data FROM missions WHERE project_id = ? AND mission_id = ?').get(issue.project, issue.mission);
      if (!row) return {status: 'skipped', reason: 'state_missing'};
      let kind;
      try {
        const current = migrateMission(JSON.parse(row.data));
        if (current.project_id === issue.project && current.mission_id === issue.mission) return {status: 'skipped', reason: 'state_no_longer_corrupt'};
        kind = 'identity_mismatch';
      } catch (error) {
        kind = error.details?.kind || 'corrupt_shape';
        if (kind === 'unsupported_schema') return {status: 'skipped', reason: 'state_schema_changed'};
      }
      const checkpoint = latestValidSQLiteCheckpoint(memory, issue.project, issue.mission);
      if (!checkpoint) return {status: 'skipped', reason: 'no_valid_checkpoint'};
      if (issue.checkpoint_sequence && checkpoint.sequence !== issue.checkpoint_sequence) return {status: 'skipped', reason: 'checkpoint_changed'};
      const now = new Date().toISOString();
      const restored = {...checkpoint.value, restored_from_checkpoint: String(checkpoint.sequence), restored_at: now};
      const restoredData = JSON.stringify(restored);
      if (Buffer.byteLength(restoredData) > memory.maxStateBytes) return {status: 'skipped', reason: 'restored_state_too_large'};
      memory.db.prepare(`INSERT INTO recovery_archive(archive_id, project_id, mission_id, created_at, reason, checkpoint_sequence, original_data)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), issue.project, issue.mission, now, kind, checkpoint.sequence, row.data);
      memory.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?').run(restoredData, issue.project, issue.mission);
      const latestEvent = memory.db.prepare('SELECT MAX(sequence) AS sequence FROM events WHERE project_id = ? AND mission_id = ?').get(issue.project, issue.mission).sequence || 0;
      const event = {schema: SCHEMA_VERSIONS.event, seq: latestEvent + 1, id: randomUUID(), ts: now, type: 'memory_restored', payload: {reason: kind, checkpoint: checkpoint.sequence}};
      memory.db.prepare('INSERT INTO events(project_id, mission_id, sequence, data) VALUES (?, ?, ?, ?)').run(issue.project, issue.mission, event.seq, JSON.stringify(event));
      return {status: 'restored', checkpoint_sequence: checkpoint.sequence, archive_preserved: true};
    });
    actions.push({type: issue.type, target: issue.file, ...result});
  }
  return {applied: Boolean(apply), actions, unrepairable: report.issues.filter(issue => !issue.repairable)};
}
