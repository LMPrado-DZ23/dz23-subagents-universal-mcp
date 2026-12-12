import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {ProjectMemory} from '../src/memory.js';
import {SQLiteMemory} from '../src/sqlite-memory.js';
import {makeSystemProviderAttemptEvent} from '../src/system-provider-attempts.js';
import {makeTerminalSystemProviderReconciliation, makeUnresolvedSystemProviderReconciliation, systemProviderAttemptDigest,
  systemProviderReconciliationDigest, systemProviderReconciliationUsageId, validateSystemProviderReconciliationHistory} from '../src/system-provider-reconciliations.js';
import {listSystemBudgetReservations} from '../src/budget-operations.js';

const metadata = Object.freeze({attempt_id: 'attempt-system-1', provider_call_id: 'call-system-1', reservation_id: 'reservation-system-1',
  provider: 'fixture', model: 'fixture-model', operation: 'verify_model'});

test('terminal reconciliation model binds a distinct reviewer, opening digest and reported usage', () => {
  const opening = makeUnresolvedSystemProviderReconciliation({action_id: 'operator.opening', ...metadata,
    expected_event_digest: 'a'.repeat(64), evidence_kind: 'provider_console', evidence_digest: 'b'.repeat(64)}, 'token:executor');
  const terminalInput = {action_id: 'operator.decision', resolves_action_id: opening.action_id,
    expected_open_digest: systemProviderReconciliationDigest(opening), ...metadata, expected_event_digest: opening.expected_event_digest,
    decision: 'confirmed_applied', evidence_kind: 'provider_invoice', evidence_digest: 'c'.repeat(64),
    usage: {input_tokens: 12, output_tokens: 4, total_tokens: 16, reported_cost_usd: 0.001, cost_source: 'provider_usage'}};
  const terminal = makeTerminalSystemProviderReconciliation(terminalInput, 'token:auditor', opening);
  assert.equal(terminal.usage_digest.length, 64);
  assert.equal(validateSystemProviderReconciliationHistory([opening, terminal]).size, 2);
  const reorderedOpening = Object.fromEntries(Object.entries(opening).reverse());
  assert.equal(validateSystemProviderReconciliationHistory([reorderedOpening, terminal]).size, 2,
    'canonical opening digest is independent of JSON property insertion order');
  assert.throws(() => makeTerminalSystemProviderReconciliation(terminalInput, opening.actor, opening),
    {code: 'invalid_system_provider_reconciliation'});
  assert.throws(() => validateSystemProviderReconciliationHistory([opening, terminal, {...terminal, action_id: 'operator.decision2'}]),
    {code: 'memory_integrity'});

  const notApplied = makeTerminalSystemProviderReconciliation({...terminalInput, action_id: 'operator.no-effect',
    decision: 'confirmed_not_applied', usage: undefined}, 'token:auditor', opening);
  assert.equal(notApplied.usage, null);
  assert.equal(notApplied.usage_digest, null);
});

test('system reservation listing exposes the matching latest event digest in both adapters', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-attempt-digest-'));
  const stores = [new ProjectMemory(path.join(dir, 'fs')), new SQLiteMemory(path.join(dir, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(dir, {recursive: true, force: true}); });
  for (const store of stores) {
    const day = new Date().toISOString().slice(0, 10);
    const reservation = {id: metadata.reservation_id, usage_id: metadata.reservation_id, day, scope: 'system', calls: 1, tokens: 2, cost: 0.1,
      input_tokens: 1, status: 'reserved', created_at: new Date().toISOString(), attempt_id: metadata.attempt_id,
      provider_call_id: metadata.provider_call_id, provider: metadata.provider, model: metadata.model};
    const limits = {dailyCostUsd: 1, projectCostUsd: null, missionCostUsd: null, missionCalls: null, missionTokens: null};
    const prepared = makeSystemProviderAttemptEvent(metadata, 'prepared');
    await store.reserveBudgetReservation(reservation, limits, prepared);
    const submitted = makeSystemProviderAttemptEvent(metadata, 'submitted');
    await store.updateBudgetReservation(metadata.reservation_id, {day, status: 'submitted', updated_at: new Date().toISOString(), system_provider_attempt_event: submitted});
    const unknown = makeSystemProviderAttemptEvent(metadata, 'unknown');
    await store.appendSystemProviderAttemptEvent(unknown);
    const result = await listSystemBudgetReservations(store, {});
    assert.equal(result.reservations[0].provider_attempt_state, 'unknown');
    assert.equal(result.reservations[0].provider_attempt_correlation, 'matched');
    assert.equal(result.reservations[0].provider_attempt_digest.length, 64);
    assert.equal((await store.listBudgetReservations(null, {scope: 'system'})).total, 1, 'inspection retains the reservation');
  }
});

test('unresolved system reconciliation is authenticated metadata, CAS guarded, idempotent and snapshot portable', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-reconcile-'));
  const stores = [new ProjectMemory(path.join(dir, 'fs')), new SQLiteMemory(path.join(dir, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(dir, {recursive: true, force: true}); });
  for (const [index, store] of stores.entries()) {
    await createUnknownSystemAttempt(store);
    const originalEvents = (await store.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).events;
    const unknown = originalEvents.at(-1);
    const record = makeUnresolvedSystemProviderReconciliation({action_id: `operator.action.${'x'.repeat(100)}.${index}`,
      attempt_id: metadata.attempt_id, provider_call_id: metadata.provider_call_id, reservation_id: metadata.reservation_id,
      expected_event_digest: systemProviderAttemptDigest(unknown), evidence_kind: 'provider_console', evidence_digest: 'a'.repeat(64)}, 'token:operator');
    if (index === 0) {
      const child = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', 'test-fixtures', 'system-reconciliation-crash.mjs'),
        path.join(dir, 'fs'), JSON.stringify(record)], {encoding: 'utf8', timeout: 10_000});
      assert.equal(child.status, 73, `child must exit at the injected crash point: ${child.stderr}`);
      const restarted = new ProjectMemory(path.join(dir, 'fs'), {lockTimeoutMs: 5_000, lockStaleMs: 1});
      assert.deepEqual((await restarted.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).records, [record],
        'restart recovers the transaction left by process death after journaling');
    }
    assert.deepEqual(await store.appendSystemProviderReconciliation(record), record);
    assert.deepEqual(await store.appendSystemProviderReconciliation({...record, at: new Date(Date.now() + 1000).toISOString()}), record,
      'replay of the same action and payload returns its original record');
    await assert.rejects(store.appendSystemProviderReconciliation({...record, action_id: `stale-${index}`, expected_event_digest: 'c'.repeat(64)}),
      {code: 'invalid_system_provider_reconciliation'});
    await assert.rejects(store.appendSystemProviderReconciliation({...record, evidence_digest: 'd'.repeat(64)}),
      {code: 'invalid_system_provider_reconciliation'});
    assert.equal((await store.listBudgetReservations(null, {scope: 'system'})).total, 1, 'unresolved keeps reservation active');
    assert.equal((await store.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).records[0].decision, 'unresolved');
    const inventory=await listSystemBudgetReservations(store,{});
    assert.equal(inventory.reservations[0].reconciliation_state,'unresolved');
    assert.equal(inventory.reservations[0].reconciliation_actor,'token:operator');
    assert.deepEqual((await store.inspectIntegrity()).issues, []);
    if (index === 0) {
      const snapshot = await store.exportSnapshot();
      const imported = new ProjectMemory(path.join(dir, 'fs-import'));
      await imported.importSnapshot(snapshot);
      assert.equal((await imported.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).total, 1);
      assert.deepEqual((await imported.inspectIntegrity()).issues, []);
    } else {
      const snapshot = await store.exportSnapshot();
      const imported = new SQLiteMemory(path.join(dir, 'sqlite-import.sqlite'));
      await imported.importSnapshot(snapshot);
      assert.equal((await imported.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).total, 1);
      assert.deepEqual((await imported.inspectIntegrity()).issues, []);
      imported.close();
      const backupFile=path.join(dir,'sqlite-reconcile-backup.sqlite');
      const backup=await store.backupTo(backupFile);
      assert.equal(backup.schema_version,8);
      const restoredFile=path.join(dir,'sqlite-reconcile-restored.sqlite');
      await SQLiteMemory.restoreBackupTo(backupFile,restoredFile);
      const restored=new SQLiteMemory(restoredFile);
      assert.equal((await restored.listSystemProviderReconciliations({attempt_id:metadata.attempt_id})).total,1);
      assert.deepEqual((await restored.inspectIntegrity()).issues,[]);
      restored.close();
    }
  }
});

test('confirmed-not-applied reconciliation atomically releases the reservation without usage or provider retry', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-reconcile-terminal-'));
  const stores = [new ProjectMemory(path.join(dir, 'fs')), new SQLiteMemory(path.join(dir, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(dir, {recursive: true, force: true}); });
  for (const [index, store] of stores.entries()) {
    await createUnknownSystemAttempt(store);
    const originalEvents = (await store.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).events;
    const unknown = originalEvents.at(-1);
    const opening = makeUnresolvedSystemProviderReconciliation({action_id: `opening-${index}`, ...metadata,
      expected_event_digest: systemProviderAttemptDigest(unknown), evidence_kind: 'provider_console', evidence_digest: 'a'.repeat(64)}, 'token:executor');
    await store.appendSystemProviderReconciliation(opening);
    const terminalInput = {action_id: `decision-${index}`, resolves_action_id: opening.action_id,
      expected_open_digest: systemProviderReconciliationDigest(opening), ...metadata,
      expected_event_digest: opening.expected_event_digest, decision: 'confirmed_not_applied',
      evidence_kind: 'provider_console', evidence_digest: 'b'.repeat(64)};
    const terminal = makeTerminalSystemProviderReconciliation(terminalInput, 'token:auditor', opening);
    if (index === 0) {
      const child = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', 'test-fixtures', 'system-reconciliation-crash.mjs'),
        path.join(dir, 'fs'), JSON.stringify(terminal), 'terminal'], {encoding: 'utf8', timeout: 10_000});
      assert.equal(child.status, 73, `filesystem terminal mutation must stop after journaling: ${child.stderr}`);
      const recovered = new ProjectMemory(path.join(dir, 'fs'), {lockTimeoutMs: 5_000, lockStaleMs: 1});
      assert.deepEqual((await recovered.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).records, [opening, terminal]);
      assert.equal((await recovered.listBudgetReservations(null, {scope: 'system'})).total, 0);
      assert.deepEqual((await recovered.inspectIntegrity()).issues, []);
      store.lockTimeoutMs = 5_000;
      store.lockStaleMs = 1;
    } else {
      const child = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', 'test-fixtures', 'system-reconciliation-sqlite-crash.mjs'),
        path.join(dir, 'memory.sqlite'), JSON.stringify(terminal)], {encoding: 'utf8', timeout: 10_000});
      assert.equal(child.status, 73, `SQLite terminal mutation must stop inside its transaction: ${child.stderr}`);
      assert.deepEqual((await store.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).records, [opening]);
      assert.equal((await store.listBudgetReservations(null, {scope: 'system'})).total, 1, 'SQLite crash rolls back reservation release and decision together');
      assert.deepEqual((await store.inspectIntegrity()).issues, []);
    }
    assert.deepEqual(await store.appendSystemProviderTerminalReconciliation(terminal), terminal);
    assert.deepEqual(await store.appendSystemProviderTerminalReconciliation({...terminal, at: new Date(Date.now() + 1000).toISOString()}), terminal,
      'same action and payload replay returns the stored resolution');
    assert.deepEqual((await store.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).events, originalEvents,
      'the provider attempt history remains immutable and no retry event is appended');
    assert.equal((await store.listBudgetReservations(null, {scope: 'system'})).total, 0);
    assert.equal((await store.getDailyUsage(unknown.at.slice(0, 10)))?.calls || 0, 0, 'no provider usage is invented for a confirmed no-effect call');
    assert.deepEqual((await store.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).records, [opening, terminal]);
    assert.deepEqual((await store.inspectIntegrity()).issues, []);
    const snapshot = await store.exportSnapshot();
    const imported = index === 0 ? new ProjectMemory(path.join(dir, 'fs-terminal-import')) : new SQLiteMemory(path.join(dir, 'sqlite-terminal-import.sqlite'));
    await imported.importSnapshot(snapshot);
    assert.deepEqual((await imported.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).records, [opening, terminal]);
    assert.deepEqual((await imported.inspectIntegrity()).issues, []);
    if (index === 1) imported.close();
  }
});

test('confirmed-applied reconciliation settles observed usage atomically with its receipt and reservation release', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-reconcile-applied-'));
  const stores = [new ProjectMemory(path.join(dir, 'fs')), new SQLiteMemory(path.join(dir, 'memory.sqlite'))];
  t.after(async () => { stores[1].close(); await fs.rm(dir, {recursive: true, force: true}); });
  for (const [index, store] of stores.entries()) {
    await createUnknownSystemAttempt(store);
    const originalEvents = (await store.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).events;
    const unknown = originalEvents.at(-1);
    const opening = makeUnresolvedSystemProviderReconciliation({action_id: `applied-opening-${index}`, ...metadata,
      expected_event_digest: systemProviderAttemptDigest(unknown), evidence_kind: 'provider_console', evidence_digest: 'a'.repeat(64)}, 'token:executor');
    await store.appendSystemProviderReconciliation(opening);
    const reportedCost = index === 0 ? 0.0042 : null;
    const terminal = makeTerminalSystemProviderReconciliation({action_id: `applied-decision-${index}`, resolves_action_id: opening.action_id,
      expected_open_digest: systemProviderReconciliationDigest(opening), ...metadata, expected_event_digest: opening.expected_event_digest,
      decision: 'confirmed_applied', evidence_kind: 'provider_invoice', evidence_digest: 'c'.repeat(64),
      usage: {input_tokens: 12, output_tokens: 4, total_tokens: 16, reported_cost_usd: reportedCost,
        cost_source: reportedCost === null ? 'unknown' : 'provider_usage'}}, 'token:auditor', opening);
    if (index === 0) {
      const child = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', 'test-fixtures', 'system-reconciliation-crash.mjs'),
        path.join(dir, 'fs'), JSON.stringify(terminal), 'terminal'], {encoding: 'utf8', timeout: 10_000});
      assert.equal(child.status, 73, `filesystem applied settlement must stop after journaling: ${child.stderr}`);
      const recovered = new ProjectMemory(path.join(dir, 'fs'), {lockTimeoutMs: 5_000, lockStaleMs: 1});
      assert.deepEqual((await recovered.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).records, [opening, terminal]);
      assert.equal((await recovered.getDailyUsage(terminal.at.slice(0, 10))).calls, 1);
      assert.deepEqual((await recovered.inspectIntegrity()).issues, []);
      store.lockTimeoutMs = 5_000;
      store.lockStaleMs = 1;
    } else {
      const child = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', 'test-fixtures', 'system-reconciliation-sqlite-crash.mjs'),
        path.join(dir, 'memory.sqlite'), JSON.stringify(terminal)], {encoding: 'utf8', timeout: 10_000});
      assert.equal(child.status, 73, `SQLite applied settlement must stop before transaction commit: ${child.stderr}`);
      assert.deepEqual((await store.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).records, [opening]);
      assert.equal((await store.listBudgetReservations(null, {scope: 'system'})).total, 1);
      assert.equal((await store.getDailyUsage(terminal.at.slice(0, 10)))?.calls || 0, 0);
      assert.deepEqual((await store.inspectIntegrity()).issues, []);
    }
    await store.appendSystemProviderTerminalReconciliation(terminal);
    await store.appendSystemProviderTerminalReconciliation(terminal);
    const daily = await store.getDailyUsage(terminal.at.slice(0, 10));
    assert.equal(daily.calls, 1);
    assert.equal(daily.total_tokens, 16);
    assert.equal(daily.cost_usd, reportedCost ?? 0);
    assert.equal(daily.unknown_cost_calls, reportedCost === null ? 1 : 0);
    assert.equal((await store.listBudgetReservations(null, {scope: 'system'})).total, 0);
    assert.deepEqual((await store.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).events, originalEvents);
    assert.deepEqual((await store.listSystemProviderReconciliations({attempt_id: metadata.attempt_id})).records, [opening, terminal]);
    assert.deepEqual((await store.inspectIntegrity()).issues, []);
    const snapshot = await store.exportSnapshot();
    const imported = index === 0 ? new ProjectMemory(path.join(dir, 'fs-applied-import')) : new SQLiteMemory(path.join(dir, 'sqlite-applied-import.sqlite'));
    await imported.importSnapshot(snapshot);
    assert.deepEqual((await imported.inspectIntegrity()).issues, []);
    if (index === 1) imported.close();
    const usageId = systemProviderReconciliationUsageId(terminal);
    if (index === 0) {
      const dailyFile = path.join(store.usageDir(), `${terminal.at.slice(0, 10)}.json`);
      const dailyRaw = JSON.parse(await fs.readFile(dailyFile, 'utf8'));
      dailyRaw._usage_receipts[usageId] = 'f'.repeat(64);
      await fs.writeFile(dailyFile, JSON.stringify(dailyRaw));
    } else {
      const daily = store.dailyUsageStored(terminal.at.slice(0, 10));
      daily._usage_receipts[usageId] = 'f'.repeat(64);
      store.db.prepare('UPDATE usage_daily SET data = ? WHERE day = ?').run(JSON.stringify(daily), terminal.at.slice(0, 10));
    }
    const integrity = await store.inspectIntegrity();
    assert.ok(integrity.issues.length > 0, `integrity flags a corrupted usage receipt: ${JSON.stringify(integrity.issues)}`);
  }
});

async function verifyStore(t, createStore) {
  const store = await createStore(t);
  const day = new Date().toISOString().slice(0, 10);
  const prepared = makeSystemProviderAttemptEvent(metadata, 'prepared');
  const submitted = makeSystemProviderAttemptEvent(metadata, 'submitted');
  const succeeded = makeSystemProviderAttemptEvent(metadata, 'succeeded');
  const reservation = {id: metadata.reservation_id, usage_id: metadata.reservation_id, day, scope: 'system', calls: 1, tokens: 2, cost: 0.1,
    input_tokens: 1, status: 'reserved', created_at: new Date().toISOString(), attempt_id: metadata.attempt_id,
    provider_call_id: metadata.provider_call_id, provider: metadata.provider, model: metadata.model};
  const limits = {dailyCostUsd: 1, projectCostUsd: null, missionCostUsd: null, missionCalls: null, missionTokens: null};
  assert.deepEqual(await store.reserveBudgetReservation(reservation, limits, prepared), {ok: true});
  assert.deepEqual(await store.reserveBudgetReservation(reservation, limits, prepared), {ok: true, idempotent: true}, 'identical reservation admission is idempotent');
  await store.updateBudgetReservation(metadata.reservation_id, {day, status: 'submitted', updated_at: new Date().toISOString(), system_provider_attempt_event: submitted});
  await store.recordSystemUsage({schema: 1, usage_id: metadata.reservation_id, at: new Date().toISOString(), provider: metadata.provider,
    model: metadata.model, role: 'verify_model', status: 'success', input_tokens: 1, output_tokens: 1, total_tokens: 2,
    token_source: 'provider', estimated_cost_usd: 0.1, cost_source: 'configured_price'},
  {budget_reservation_id: metadata.reservation_id, system_provider_attempt_event: succeeded});
  await store.startMission('receipt-projection', 'mission', {goal: 'preserve system receipt'});
  await store.recordUsage('receipt-projection', 'mission', {schema: 1, usage_id: 'mission-after-system-settlement', at: new Date().toISOString(),
    provider: 'fixture', model: 'fixture-model', role: 'worker', status: 'success', input_tokens: 1, output_tokens: 1, total_tokens: 2, estimated_cost_usd: 0.01});
  assert.deepEqual((await store.inspectIntegrity()).issues, [], 'mission usage projection preserves settled system attempt integrity');
  await assert.rejects(store.appendSystemProviderAttemptEvent(makeSystemProviderAttemptEvent(metadata, 'succeeded')),
    {code: 'invalid_system_provider_attempt_transition'});
  assert.deepEqual(await store.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id}),
    {total: 3, events: [prepared, submitted, succeeded]});
}

test('filesystem system provider attempt history validates transitions and survives reopen', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-attempt-fs-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  await verifyStore(t, async () => new ProjectMemory(dir));
  const reopened = new ProjectMemory(dir);
  assert.equal((await reopened.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).total, 3);
  const snapshot = await reopened.exportSnapshot();
  const imported = new ProjectMemory(path.join(dir, 'imported-fs'));
  await imported.importSnapshot(snapshot);
  assert.equal((await new ProjectMemory(path.join(dir, 'imported-fs')).listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).total, 3);
});

test('SQLite system provider attempt history validates transitions and survives reopen', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-attempt-sqlite-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'memory.sqlite');
  const store = new SQLiteMemory(file);
  await verifyStore(t, async () => store);
  store.close();
  const reopened = new SQLiteMemory(file);
  assert.equal((await reopened.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).total, 3);
  const snapshot = await reopened.exportSnapshot();
  const imported = new SQLiteMemory(path.join(dir, 'imported.sqlite'));
  await imported.importSnapshot(snapshot);
  assert.equal((await imported.listSystemProviderAttemptEvents({attempt_id: metadata.attempt_id})).total, 3);
  imported.close();
  reopened.close();
});

test('system provider attempt event rejects missing fields and untrusted payload additions', () => {
  assert.throws(() => makeSystemProviderAttemptEvent({...metadata, prompt: 'secret'}, 'prepared'), {code: 'invalid_system_provider_attempt'});
  assert.throws(() => makeSystemProviderAttemptEvent(metadata, 'done'), {code: 'invalid_system_provider_attempt'});
});

async function createUnknownSystemAttempt(store) {
  const day = new Date().toISOString().slice(0, 10);
  const reservation = {id: metadata.reservation_id, usage_id: metadata.reservation_id, day, scope: 'system', calls: 1, tokens: 2, cost: 0.1,
    input_tokens: 1, status: 'reserved', created_at: new Date().toISOString(), attempt_id: metadata.attempt_id,
    provider_call_id: metadata.provider_call_id, provider: metadata.provider, model: metadata.model};
  const limits = {dailyCostUsd: 1, projectCostUsd: null, missionCostUsd: null, missionCalls: null, missionTokens: null};
  await store.reserveBudgetReservation(reservation, limits, makeSystemProviderAttemptEvent(metadata, 'prepared'));
  await store.updateBudgetReservation(metadata.reservation_id, {day, status: 'submitted', updated_at: new Date().toISOString(),
    system_provider_attempt_event: makeSystemProviderAttemptEvent(metadata, 'submitted')});
  await store.appendSystemProviderAttemptEvent(makeSystemProviderAttemptEvent(metadata, 'unknown'));
  assert.deepEqual((await store.inspectIntegrity()).issues, []);
}

test('filesystem integrity flags system attempt history that no longer matches its active reservation', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-attempt-integrity-fs-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const store = new ProjectMemory(dir);
  await createUnknownSystemAttempt(store);
  const file = path.join(dir, 'usage', 'system-provider-attempts.json');
  const ledger = JSON.parse(await fs.readFile(file, 'utf8'));
  for (const event of ledger.events) event.reservation_id = 'reservation-reassigned';
  await fs.writeFile(file, JSON.stringify(ledger));
  const report = await store.inspectIntegrity();
  assert.ok(report.issues.some(issue => issue.type === 'corrupt_system_provider_attempt_ledger'));
});

test('SQLite integrity flags system attempt history that no longer matches its active reservation', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-attempt-integrity-sqlite-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const store = new SQLiteMemory(path.join(dir, 'memory.sqlite'));
  await createUnknownSystemAttempt(store);
  for (const row of store.db.prepare('SELECT state, data FROM system_provider_attempt_events WHERE attempt_id = ?').all(metadata.attempt_id)) {
    const event = JSON.parse(row.data);
    event.reservation_id = 'reservation-reassigned';
    store.db.prepare('UPDATE system_provider_attempt_events SET data = ? WHERE attempt_id = ? AND state = ?')
      .run(JSON.stringify(event), metadata.attempt_id, row.state);
  }
  const report = await store.inspectIntegrity();
  assert.ok(report.issues.some(issue => issue.type === 'corrupt_system_provider_attempt_relations'));
  store.close();
});

async function addOrphanSystemReceipt(store, day) {
  const daily = {schema: 3, day, ...{calls: 0, failed_calls: 0, input_tokens: 0, output_tokens: 0, total_tokens: 0, cost_usd: 0, unknown_cost_calls: 0},
    _usage_receipts: {'orphan-reservation': 'a'.repeat(64)},
    _system_provider_attempt_receipts: {'orphan-reservation': {schema: 1, attempt_id: 'orphan-attempt', provider_call_id: 'orphan-call', state: 'succeeded'}}};
  if (store instanceof SQLiteMemory) {
    store.db.prepare('INSERT INTO usage_daily(day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data').run(day, JSON.stringify(daily));
  } else {
    await fs.mkdir(store.usageDir(), {recursive: true});
    await fs.writeFile(path.join(store.usageDir(), `${day}.json`), JSON.stringify(daily));
  }
}

test('filesystem integrity flags both system reservations without events and system receipts without terminal events', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-attempt-orphans-fs-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const store = new ProjectMemory(dir);
  const day = new Date().toISOString().slice(0, 10);
  await store.reserveBudgetReservation({id: 'orphan-reservation', usage_id: 'orphan-reservation', day, scope: 'system', calls: 1, tokens: 2,
    cost: 0, input_tokens: 1, status: 'reserved', created_at: new Date().toISOString(), provider: 'fixture', model: 'fixture-model'},
  {dailyCostUsd: 1, projectCostUsd: null, missionCostUsd: null, missionCalls: null, missionTokens: null});
  assert.ok((await store.inspectIntegrity()).issues.some(issue => issue.type === 'corrupt_system_provider_attempt_ledger'));
  const receiptStore = new ProjectMemory(path.join(dir, 'receipt-only'));
  await addOrphanSystemReceipt(receiptStore, day);
  assert.ok((await receiptStore.inspectIntegrity()).issues.some(issue => issue.type === 'corrupt_system_provider_attempt_ledger'));
});

test('SQLite integrity flags both system reservations without events and system receipts without terminal events', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-system-attempt-orphans-sqlite-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const store = new SQLiteMemory(path.join(dir, 'memory.sqlite'));
  const day = new Date().toISOString().slice(0, 10);
  await store.reserveBudgetReservation({id: 'orphan-reservation', usage_id: 'orphan-reservation', day, scope: 'system', calls: 1, tokens: 2,
    cost: 0, input_tokens: 1, status: 'reserved', created_at: new Date().toISOString(), provider: 'fixture', model: 'fixture-model'},
  {dailyCostUsd: 1, projectCostUsd: null, missionCostUsd: null, missionCalls: null, missionTokens: null});
  assert.ok((await store.inspectIntegrity()).issues.some(issue => issue.type === 'corrupt_system_provider_attempt_relations'));
  const receiptStore = new SQLiteMemory(path.join(dir, 'receipt-only.sqlite'));
  await addOrphanSystemReceipt(receiptStore, day);
  assert.ok((await receiptStore.inspectIntegrity()).issues.some(issue => issue.type === 'corrupt_system_provider_attempt_relations'));
  receiptStore.close();
  store.close();
});
