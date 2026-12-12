import fs from 'node:fs/promises';
import path from 'node:path';
import {ToolError} from './errors.js';
import {readJson} from './fsutil.js';
import {withUsageTransactions} from './usage-transactions.js';
import {assertSystemProviderAttemptRelations, validateSystemProviderAttemptHistory, SYSTEM_PROVIDER_ATTEMPT_LIMIT} from './system-provider-attempts.js';
import {systemProviderAttemptReceipts} from './usage-private-metadata.js';
import {assertTerminalSystemProviderReconciliationIntegrity, assertUnresolvedSystemProviderReconciliation,
  validateSystemProviderReconciliationHistory} from './system-provider-reconciliations.js';

export async function listFilesystemSystemProviderReconciliations(memory, {attempt_id, limit = 100} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || (attempt_id !== undefined && (typeof attempt_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(attempt_id)))) {
    throw new ToolError('invalid_system_provider_reconciliation_page', 'System provider reconciliation query is outside its supported bounds');
  }
  return withUsageTransactions(memory, async () => {
    const ledger = await readJson(path.join(memory.root, 'usage', 'system-provider-reconciliations.json'), {schema: 1, records: []}, {root: memory.root});
    if (!ledger || ledger.schema !== 1 || !Array.isArray(ledger.records)) throw new ToolError('memory_integrity', 'System provider reconciliation ledger has an invalid shape', {kind: 'system_provider_reconciliation_ledger_invalid'});
    validateSystemProviderReconciliationHistory(ledger.records, {integrity: true});
    const records = attempt_id === undefined ? ledger.records : ledger.records.filter(item => item.attempt_id === attempt_id);
    return {total: records.length, records: records.slice(-limit)};
  });
}

export async function assertFilesystemSystemProviderAttemptsConsistent(memory, {allBudgetReservations, readSystemProviderAttemptLedger, assertUsageSchema}) {
  const attemptLedger = await readSystemProviderAttemptLedger(memory);
  const reservations = await allBudgetReservations(memory);
  const receipts = new Map();
  const reconciliationUsageReceipts = new Map();
  let names;
  try { names = await fs.readdir(memory.usageDir()); }
  catch (error) { if (error.code === 'ENOENT') names = []; else throw error; }
  for (const name of names.filter(item => /^\d{4}-\d{2}-\d{2}\.json$/.test(item))) {
    const daily = await readJson(path.join(memory.usageDir(), name), null, {root: memory.root});
    assertUsageSchema(daily);
    const values = systemProviderAttemptReceipts(daily);
    const usageReceipts = daily?._usage_receipts;
    if (usageReceipts && (typeof usageReceipts !== 'object' || Array.isArray(usageReceipts))) {
      throw new ToolError('memory_integrity', 'Daily usage receipts have an invalid shape', {kind: 'system_provider_reconciliation_usage_receipt_invalid'});
    }
    for (const [id, hash] of Object.entries(usageReceipts || {})) if (id.startsWith('system-reconcile-')) {
      if (!/^[a-f0-9]{64}$/.test(hash) || reconciliationUsageReceipts.has(id)) {
        throw new ToolError('memory_integrity', 'System reconciliation usage receipt is invalid or duplicated', {kind: 'system_provider_reconciliation_usage_receipt_invalid'});
      }
      reconciliationUsageReceipts.set(id, hash);
    }
    for (const [id, receipt] of Object.entries(values)) {
      if (!usageReceipts || !Object.hasOwn(usageReceipts, id) || receipts.has(id)) {
        throw new ToolError('memory_integrity', 'System provider attempt receipt is missing, duplicated or lacks its usage receipt', {kind: 'system_provider_attempt_receipt_invalid'});
      }
      receipts.set(id, receipt);
    }
  }
  const ledger = await readJson(path.join(memory.root, 'usage', 'system-provider-reconciliations.json'), {schema: 1, records: []}, {root: memory.root});
  if (!ledger || ledger.schema !== 1 || !Array.isArray(ledger.records)) {
    throw new ToolError('memory_integrity', 'System provider reconciliation ledger has an invalid shape', {kind: 'system_provider_reconciliation_ledger_invalid'});
  }
  validateSystemProviderReconciliationHistory(ledger.records, {integrity: true});
  const systemReservations = reservations.filter(item => item.scope === 'system');
  const terminalByAttempt = new Map(ledger.records.filter(item => item.schema === 2).map(item => [item.attempt_id, item]));
  for (const record of ledger.records.filter(item => item.schema === 1)) {
    if (terminalByAttempt.has(record.attempt_id)) continue;
    assertUnresolvedSystemProviderReconciliation(record, attemptLedger.events, systemReservations,
      ledger.records.filter(item => item.attempt_id !== record.attempt_id));
  }
  for (const record of terminalByAttempt.values()) assertTerminalSystemProviderReconciliationIntegrity(record, attemptLedger.events, systemReservations,
    ledger.records, reconciliationUsageReceipts);
  assertSystemProviderAttemptRelations(attemptLedger.events, systemReservations, receipts, [...terminalByAttempt.values()]);
  return true;
}
