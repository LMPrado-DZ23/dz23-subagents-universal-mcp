import {SCHEMA_VERSIONS} from './constants.js';

export const MEMORY_STORE_API_VERSION = 1;

export const MEMORY_STORE_METHODS = Object.freeze([
  'initProject', 'getProject', 'startMission', 'getMission', 'mutateMission', 'updateMission',
  'recordAgentResult', 'appendEvent', 'checkpoint', 'recordCheckpoint', 'recordHandoff',
  'assertHeadroom', 'readJournal', 'recentEvents', 'contextBundleDetailed', 'contextBundle',
  'getDailyUsage', 'recordUsage', 'recordSystemUsage', 'usageRecords', 'getProviderStatus',
  'updateProviderStatus', 'listProjects', 'listMissions', 'checkIds'
]);

function validSchemaVersion(value) {
  if (Number.isInteger(value) && value > 0) return true;
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length > 0 && Object.values(value).every(version => Number.isInteger(version) && version > 0);
}

export function inspectMemoryStore(store) {
  const missingMethods = MEMORY_STORE_METHODS.filter(name => typeof store?.[name] !== 'function');
  const versionValid = store?.storeApiVersion === MEMORY_STORE_API_VERSION;
  const metadataValid = typeof store?.storeType === 'string' && store.storeType.length > 0 && validSchemaVersion(store?.storeSchemaVersion);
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

export function filesystemStoreSchemaVersion() {
  return Object.freeze({...SCHEMA_VERSIONS});
}
