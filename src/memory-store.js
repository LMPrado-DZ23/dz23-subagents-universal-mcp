import {SCHEMA_VERSIONS} from './constants.js';

export const MEMORY_STORE_API_VERSION = 2;
export const MEMORY_STORE_MAINTENANCE_API_VERSION = 2;
export const MEMORY_STORE_BUDGET_API_VERSION = 7;
export const MEMORY_STORE_BUDGET_METHODS = Object.freeze(['reserveBudgetReservation', 'updateBudgetReservation', 'listBudgetReservations',
  'appendSystemProviderAttemptEvent', 'listSystemProviderAttemptEvents', 'appendSystemProviderReconciliation', 'appendSystemProviderTerminalReconciliation',
  'listSystemProviderReconciliations', 'reconcileMissionTask']);

export const MEMORY_STORE_MAINTENANCE_METHODS = Object.freeze(['inspectIntegrity', 'repairIntegrity', 'exportSnapshot', 'importSnapshot', 'eraseMission', 'eraseProject']);

export const MEMORY_STORE_METHODS = Object.freeze([
  'withMissionAdmissionLock',
  'initProject', 'getProject', 'startMission', 'getMission', 'mutateMission', 'updateMission',
  'recordAgentResult', 'appendEvent', 'checkpoint', 'recordCheckpoint', 'recordHandoff',
  'assertHeadroom', 'readJournal', 'recentEvents', 'contextBundleDetailed', 'contextBundle',
  'getDailyUsage', 'recordUsage', 'recordSystemUsage', 'usageRecords', 'getProviderStatus',
  'updateProviderStatus', 'listProjects', 'listMissions', 'checkIds'
]);

export function assertMissionMutationResult(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.then === 'function') {
    throw new TypeError('Mission mutator must return a synchronous object');
  }
  return value;
}

function supportedSchemaVersion(store) {
  if (store?.storeType === 'sqlite-wal-prototype') return store.storeSchemaVersion === 8;
  if (store?.storeType !== 'filesystem') return false;
  const expected = SCHEMA_VERSIONS;
  const actual = store.storeSchemaVersion;
  return actual && typeof actual === 'object' && !Array.isArray(actual) &&
    Object.keys(actual).length === Object.keys(expected).length &&
    Object.entries(expected).every(([name, version]) => actual[name] === version);
}

export function inspectMemoryStore(store) {
  const missingMethods = MEMORY_STORE_METHODS.filter(name => typeof store?.[name] !== 'function');
  const versionValid = store?.storeApiVersion === MEMORY_STORE_API_VERSION;
  const metadataValid = supportedSchemaVersion(store);
  return {
    ok: versionValid && metadataValid && missingMethods.length === 0,
    api_version: store?.storeApiVersion ?? null,
    store_type: typeof store?.storeType === 'string' ? store.storeType : null,
    missing_methods: missingMethods,
    metadata_valid: metadataValid,
    supported_api_version: MEMORY_STORE_API_VERSION
  };
}

export function assertMemoryStore(store) {
  const report = inspectMemoryStore(store);
  if (!report.ok) {
    const details = [
      report.api_version !== MEMORY_STORE_API_VERSION ? 'API version ' + report.api_version + ' is unsupported' : null,
      !report.metadata_valid ? 'store metadata is missing or invalid' : null,
      report.missing_methods.length ? 'missing methods: ' + report.missing_methods.join(', ') : null
    ].filter(Boolean).join('; ');
    throw new TypeError('MemoryStore contract v' + MEMORY_STORE_API_VERSION + ' rejected adapter: ' + details);
  }
  return report;
}

export function inspectMemoryStoreMaintenance(store) {
  const missingMethods = MEMORY_STORE_MAINTENANCE_METHODS.filter(name => typeof store?.[name] !== 'function');
  const versionValid = store?.maintenanceApiVersion === MEMORY_STORE_MAINTENANCE_API_VERSION;
  return {
    ok: versionValid && missingMethods.length === 0,
    api_version: store?.maintenanceApiVersion ?? null,
    missing_methods: missingMethods,
    supported_api_version: MEMORY_STORE_MAINTENANCE_API_VERSION
  };
}

export function assertMemoryStoreMaintenance(store) {
  const report = inspectMemoryStoreMaintenance(store);
  if (!report.ok) throw new TypeError(`MemoryStore maintenance contract v${MEMORY_STORE_MAINTENANCE_API_VERSION} rejected adapter: ${!report.api_version ? 'API version is missing' : ''}${report.missing_methods.length ? `; missing methods: ${report.missing_methods.join(', ')}` : ''}`);
  return report;
}

export function inspectMemoryStoreBudget(store) {
  const missingMethods = MEMORY_STORE_BUDGET_METHODS.filter(name => typeof store?.[name] !== 'function');
  const versionValid = store?.budgetApiVersion === MEMORY_STORE_BUDGET_API_VERSION;
  return {ok: versionValid && missingMethods.length === 0, api_version: store?.budgetApiVersion ?? null, missing_methods: missingMethods,
    supported_api_version: MEMORY_STORE_BUDGET_API_VERSION};
}

export function filesystemStoreSchemaVersion() {
  return Object.freeze({...SCHEMA_VERSIONS});
}
