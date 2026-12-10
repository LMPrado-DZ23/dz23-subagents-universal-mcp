import {eraseUsageAttribution, emptyUsage, missionUsageForErasure, subtractUsageTotals} from './usage.js';
import {migrateProject} from './memory-schema.js';

const countMissionRows = (memory, table, projectId, missionId) =>
  memory.db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE project_id = ? AND mission_id = ?`).get(projectId, missionId).count;

function rewriteDailyUsage(memory, projectId, missionId) {
  const removed = emptyUsage();
  let receiptsRemoved = 0;
  let changed = false;
  for (const row of memory.db.prepare('SELECT day, data FROM usage_daily ORDER BY day').all()) {
    const result = eraseUsageAttribution(JSON.parse(row.data), {projectId, ...(missionId === undefined ? {} : {missionId})});
    for (const field of Object.keys(removed)) removed[field] += result.removed[field];
    if (Object.values(result.removed).some(value => value > 0) || result.receipts_removed > 0) {
      memory.db.prepare('UPDATE usage_daily SET data = ? WHERE day = ?').run(JSON.stringify(result.daily), row.day);
      changed = true;
      receiptsRemoved += result.receipts_removed;
    }
  }
  return {removed, receiptsRemoved, changed};
}

export function eraseSQLiteMission(memory, projectId, missionId) {
  memory.assertProjectId(projectId);
  memory.assertMissionId(projectId, missionId);
  return memory.transaction(() => {
    const project = memory.read('projects', 'project_id = ?', [projectId]);
    const rawMission = memory.read('missions', 'project_id = ? AND mission_id = ?', [projectId, missionId]);
    const removedEntries = rawMission ? 1 + ['events', 'usage_records', 'checkpoints', 'recovery_archive']
      .reduce((count, table) => count + countMissionRows(memory, table, projectId, missionId), 0) : 0;
    const missionUsage = missionUsageForErasure(rawMission, project);
    const usage = rewriteDailyUsage(memory, projectId, missionId);
    let changed = usage.changed;
    if (project && rawMission) {
      const migrated = migrateProject(project);
      const next = {...migrated, usage_totals: subtractUsageTotals(migrated.usage_totals, missionUsage)};
      memory.db.prepare('UPDATE projects SET data = ? WHERE project_id = ?').run(JSON.stringify(next), projectId);
      changed = true;
    }
    if (rawMission) {
      memory.db.prepare('DELETE FROM missions WHERE project_id = ? AND mission_id = ?').run(projectId, missionId);
      changed = true;
    }
    return {erased: changed, scope: 'mission', removed_entries: removedEntries, removed_missions: rawMission ? 1 : 0,
      receipts_removed: usage.receiptsRemoved, usage_removed: usage.removed};
  });
}

export function eraseSQLiteProject(memory, projectId) {
  memory.assertProjectId(projectId);
  return memory.transaction(() => {
    const exists = Boolean(memory.read('projects', 'project_id = ?', [projectId]));
    const missionCount = memory.db.prepare('SELECT COUNT(*) AS count FROM missions WHERE project_id = ?').get(projectId).count;
    const removedEntries = exists ? 1 + missionCount + ['events', 'usage_records', 'checkpoints', 'recovery_archive']
      .reduce((count, table) => count + memory.db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE project_id = ?`).get(projectId).count, 0) : 0;
    const usage = rewriteDailyUsage(memory, projectId, undefined);
    let changed = usage.changed;
    if (exists) {
      memory.db.prepare('DELETE FROM projects WHERE project_id = ?').run(projectId);
      changed = true;
    }
    return {erased: changed, scope: 'project', removed_entries: removedEntries, removed_missions: missionCount,
      receipts_removed: usage.receiptsRemoved, usage_removed: usage.removed};
  });
}
