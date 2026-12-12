import {ToolError} from './errors.js';
import {migrateMission} from './memory-schema.js';
import {settleSQLiteMissionTaskReservation} from './sqlite-budget-reservations.js';
import {applyTerminalMissionTaskReconciliation} from './mission-task-reconciliation.js';

export async function reconcileSQLiteMissionTask(store, record) {
  return store.withProjectLock(record.project_id, record.mission_id, () => store.transaction(() => {
    store.assertProjectId(record.project_id);
    store.assertMissionId(record.project_id, record.mission_id);
    const current = store.read('missions', 'project_id = ? AND mission_id = ?', [record.project_id, record.mission_id]);
    if (!current) throw new ToolError('mission_not_found', 'Mission not found');
    const applied = applyTerminalMissionTaskReconciliation(migrateMission(current), record);
    if (applied.replayed) return applied;
    settleSQLiteMissionTaskReservation(store, record);
    store.db.prepare('UPDATE missions SET data = ? WHERE project_id = ? AND mission_id = ?')
      .run(JSON.stringify(applied.mission), record.project_id, record.mission_id);
    return applied;
  }));
}
