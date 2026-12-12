import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {ProjectMemory} from '../src/memory.js';
import {assertMemoryStore, inspectMemoryStore, MEMORY_STORE_API_VERSION, MEMORY_STORE_METHODS, inspectMemoryStoreMaintenance, assertMemoryStoreMaintenance,
  inspectMemoryStoreBudget, MEMORY_STORE_BUDGET_API_VERSION, MEMORY_STORE_BUDGET_METHODS} from '../src/memory-store.js';

test('filesystem ProjectMemory satisfies the versioned store contract', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-memory-port-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const store = new ProjectMemory(root);
  const report = assertMemoryStore(store);
  assert.deepEqual([report.ok, report.api_version, report.store_type], [true, MEMORY_STORE_API_VERSION, 'filesystem']);
  assert.ok(MEMORY_STORE_METHODS.includes('recordUsage'));
  assert.equal(assertMemoryStoreMaintenance(store).ok, true);
  assert.equal(inspectMemoryStoreBudget(store).ok, true);
});

test('durable budget capability is versioned separately and requires every method', () => {
  const complete = Object.fromEntries(MEMORY_STORE_BUDGET_METHODS.map(name => [name, () => {}]));
  assert.equal(inspectMemoryStoreBudget({...complete, budgetApiVersion: MEMORY_STORE_BUDGET_API_VERSION}).ok, true);
  assert.deepEqual(inspectMemoryStoreBudget({budgetApiVersion: MEMORY_STORE_BUDGET_API_VERSION}).missing_methods, [...MEMORY_STORE_BUDGET_METHODS]);
});

test('MemoryStore maintenance API is reported and validated independently of the domain contract', () => {
  const incomplete = inspectMemoryStoreMaintenance({maintenanceApiVersion: 2});
  assert.equal(incomplete.ok, false);
  assert.deepEqual(incomplete.missing_methods, ['inspectIntegrity', 'repairIntegrity', 'exportSnapshot', 'importSnapshot', 'eraseMission', 'eraseProject']);
  assert.throws(() => assertMemoryStoreMaintenance({maintenanceApiVersion: 2}), /maintenance contract/);
});

test('incomplete or incompatible adapters fail closed with explicit details', () => {
  const adapter = {storeApiVersion: MEMORY_STORE_API_VERSION - 1, storeType: 'sqlite-prototype', storeSchemaVersion: 1, getMission() {}};
  const report = inspectMemoryStore(adapter);
  assert.equal(report.ok, false);
  assert.ok(report.missing_methods.includes('recordUsage'));
  assert.throws(() => assertMemoryStore(adapter), new RegExp(`API version ${MEMORY_STORE_API_VERSION - 1} is unsupported`));
});

test('store metadata rejects unregistered adapters and unsupported schema versions', () => {
  const methods = Object.fromEntries(MEMORY_STORE_METHODS.map(name => [name, () => {}]));
  const unknownAdapter = inspectMemoryStore({...methods, storeApiVersion: MEMORY_STORE_API_VERSION, storeType: 'unregistered', storeSchemaVersion: 999});
  const futureSqlite = inspectMemoryStore({...methods, storeApiVersion: MEMORY_STORE_API_VERSION, storeType: 'sqlite-wal-prototype', storeSchemaVersion: 9});
  const supportedSqlite = inspectMemoryStore({...methods, storeApiVersion: MEMORY_STORE_API_VERSION, storeType: 'sqlite-wal-prototype', storeSchemaVersion: 8});
  const futureFilesystem = inspectMemoryStore({...methods, storeApiVersion: MEMORY_STORE_API_VERSION, storeType: 'filesystem', storeSchemaVersion: {...new ProjectMemory('').storeSchemaVersion, project: 999}});
  assert.deepEqual([unknownAdapter.metadata_valid, futureSqlite.metadata_valid, futureFilesystem.metadata_valid], [false, false, false]);
  assert.equal(supportedSqlite.metadata_valid, true);

  const report = inspectMemoryStore({storeApiVersion: MEMORY_STORE_API_VERSION, storeType: '', storeSchemaVersion: 0});
  assert.deepEqual([report.ok, report.metadata_valid], [false, false]);
});
