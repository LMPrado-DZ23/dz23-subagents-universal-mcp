import {SCHEMA_VERSIONS} from './constants.js';
import {migrateProject, migrateMission, normalizeEvent} from './memory-schema.js';
import {isPlainObject} from './schema.js';

/** Read-only, streaming integrity scan for SQLite-backed project memory. */
export function inspectSQLiteIntegrity(memory, {projectId} = {}) {
  if (projectId !== undefined) memory.assertProjectId(projectId);
  return memory.readTransaction(() => {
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
    for (const row of memory.db.prepare('SELECT project_id, mission_id, data FROM missions ORDER BY project_id, mission_id').iterate()) {
      if (projectId !== undefined && row.project_id !== projectId) continue;
      missionsScanned++;
      const fields = {project: row.project_id, mission: row.mission_id, file: `sqlite://projects/${row.project_id}/missions/${row.mission_id}/state.json`};
      const value = parse(row.data, 'corrupt_mission_state', fields);
      if (value === undefined) continue;
      try {
        const mission = migrateMission(value);
        if (mission.project_id !== row.project_id || mission.mission_id !== row.mission_id) throw new Error('identity_mismatch');
      } catch (error) {
        add('corrupt_mission_state', {...fields, detail: error.details?.kind || error.message || 'invalid_shape', action: 'SQLite repair operation is not implemented'});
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
    for (const row of memory.db.prepare('SELECT day, data FROM usage_daily ORDER BY day').iterate()) {
      const value = parse(row.data, 'corrupt_usage', {day: row.day});
      if (value === undefined) continue;
      try { memory.assertUsageSchema(value); if (!isPlainObject(value)) throw new Error('invalid_shape'); }
      catch (error) { add('corrupt_usage', {day: row.day, detail: error.details?.kind || error.message || 'invalid_shape'}); }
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
    return {state_dir_exists: true, projects_scanned: projectsScanned, missions_scanned: missionsScanned, issues};
  });
}
