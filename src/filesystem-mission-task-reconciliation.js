import crypto from 'node:crypto';
import path from 'node:path';
import {withUsageTransactions} from './usage-transactions.js';
import {assertNoErasureGuard} from './memory-erasure-guard.js';
import {prepareFilesystemBudgetSettlementWrite, readFilesystemActiveBudgetLedger} from './memory-budget-reservations.js';
import {applyTerminalMissionTaskReconciliation} from './mission-task-reconciliation.js';
import {migrateMission} from './memory-schema.js';
import {ToolError} from './errors.js';

function assertReservation(reservation, record) {
  if (!reservation || reservation.scope !== 'mission' || reservation.status !== 'submitted' ||
      reservation.project_id !== record.project_id || reservation.mission_id !== record.mission_id ||
      reservation.attempt_id !== record.provider_attempt_id || reservation.provider_call_id !== record.provider_call_id ||
      reservation.provider !== record.provider || reservation.model !== record.model) {
    throw new ToolError('mission_reconciliation_unavailable', 'The active reservation does not match the unknown provider call');
  }
}

export async function reconcileFilesystemMissionTask(memory, record) {
  await memory.checkIds(record.project_id, record.mission_id);
  return withUsageTransactions(memory, async transactions => memory.lockAt(memory.projectDir(record.project_id), async () => {
    await assertNoErasureGuard(memory, record.project_id, record.mission_id);
    const missionFile = memory.missionFile(record.project_id, record.mission_id);
    const current = await memory.readRecord(missionFile, migrateMission);
    if (!current) throw new ToolError('mission_not_found', 'Mission not found');
    const applied = applyTerminalMissionTaskReconciliation(current, record);
    if (applied.replayed) return applied;
    const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
    const matches = Object.values(ledger.reservations).filter(item => item.scope === 'mission' &&
      item.project_id === record.project_id && item.mission_id === record.mission_id &&
      item.attempt_id === record.provider_attempt_id && item.provider_call_id === record.provider_call_id);
    if (matches.length !== 1 || matches[0].id !== record.reservation_id) {
      throw new ToolError('mission_reconciliation_unavailable', 'Exactly one active reservation may match the unknown provider call');
    }
    assertReservation(ledger.reservations[record.reservation_id], record);
    const reservationWrites = await prepareFilesystemBudgetSettlementWrite(memory, record.reservation_id,
      record.at.slice(0, 10), transactions, {alwaysWriteReservationDay: true});
    await transactions.commit(`task-reconcile-${crypto.createHash('sha256').update(record.action_id).digest('hex').slice(0, 40)}`,
      [...reservationWrites, {path: path.relative(memory.root, missionFile), contents: applied.mission}]);
    return applied;
  }, record.mission_id));
}
