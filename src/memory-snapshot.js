import {createHash} from 'node:crypto';
import {maskSecrets} from './privacy.js';
import {isPlainObject} from './schema.js';

export const MEMORY_SNAPSHOT_FORMAT = 'dz23.memory.snapshot';
export const MEMORY_SNAPSHOT_VERSION = 1;
export const MAX_MEMORY_SNAPSHOT_BYTES = 256 * 1024 * 1024;
export const MAX_MEMORY_SNAPSHOT_FILE_BYTES = MAX_MEMORY_SNAPSHOT_BYTES + Buffer.byteLength(',"sha256":"') + 64 + Buffer.byteLength('"\n');
const MAX_MEMORY_SNAPSHOT_DEPTH = 64;

function canonical(value, ancestors = new WeakSet(), depth = 0) {
  if (depth > MAX_MEMORY_SNAPSHOT_DEPTH) throw new RangeError(`Snapshot nesting exceeds ${MAX_MEMORY_SNAPSHOT_DEPTH} levels`);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value) || isPlainObject(value)) {
    if (ancestors.has(value)) throw new TypeError('Snapshot contains a circular reference');
    ancestors.add(value);
    try {
      if (Array.isArray(value)) return `[${value.map(item => canonical(item, ancestors, depth + 1)).join(',')}]`;
      const keys = Reflect.ownKeys(value);
      if (keys.some(key => typeof key !== 'string' || !Object.prototype.propertyIsEnumerable.call(value, key))) {
        throw new TypeError('Snapshot objects must contain only enumerable string keys');
      }
      return `{${keys.sort().map(key => `${JSON.stringify(key)}:${canonical(value[key], ancestors, depth + 1)}`).join(',')}}`;
    } finally {
      ancestors.delete(value);
    }
  }
  throw new TypeError('Snapshot contains a non-JSON value');
}

function hashSerialized(serialized) {
  return createHash('sha256').update(serialized, 'utf8').digest('hex');
}

function assertPortable(serialized, label) {
  if (maskSecrets(serialized) !== serialized) throw new Error(`Snapshot ${label} contains values matching secret patterns; export refused`);
}

/** Build a portable, integrity-checked envelope without exporting secret-like values. */
export function sealMemorySnapshot(payload, source) {
  if (!isPlainObject(payload) || !isPlainObject(source)) throw new TypeError('Snapshot payload and source must be objects');
  const body = {format: MEMORY_SNAPSHOT_FORMAT, version: MEMORY_SNAPSHOT_VERSION,
    created_at: new Date().toISOString(), source, payload};
  const serialized = canonical(body);
  if (Buffer.byteLength(serialized) > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('Memory snapshot exceeds the 256 MiB export limit');
  assertPortable(serialized, 'content');
  return {...body, sha256: hashSerialized(serialized)};
}

/** Validate the envelope and digest before any importer reads or writes its payload. */
export function validateMemorySnapshot(snapshot) {
  if (!isPlainObject(snapshot) || Object.keys(snapshot).some(key => !['format', 'version', 'created_at', 'source', 'payload', 'sha256'].includes(key)) ||
      snapshot.format !== MEMORY_SNAPSHOT_FORMAT || snapshot.version !== MEMORY_SNAPSHOT_VERSION ||
      !isPlainObject(snapshot.source) || !isPlainObject(snapshot.payload) || !/^[a-f0-9]{64}$/.test(snapshot.sha256 || '') ||
      !Number.isFinite(Date.parse(snapshot.created_at || ''))) throw new TypeError('Unsupported or malformed memory snapshot envelope');
  const body = {format: snapshot.format, version: snapshot.version, created_at: snapshot.created_at,
    source: snapshot.source, payload: snapshot.payload};
  const serialized = canonical(body);
  if (Buffer.byteLength(serialized) > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('Memory snapshot exceeds the 256 MiB import limit');
  if (hashSerialized(serialized) !== snapshot.sha256) throw new Error('Memory snapshot integrity check failed');
  assertPortable(serialized, 'content');
  return snapshot.payload;
}

/** Rewrite an already-validated portable snapshot while preserving its original creation time/source. */
export function rewriteMemorySnapshot(snapshot, payload) {
  validateMemorySnapshot(snapshot);
  if (!isPlainObject(payload)) throw new TypeError('Snapshot payload must be an object');
  const body = {format: snapshot.format, version: snapshot.version, created_at: snapshot.created_at,
    source: snapshot.source, payload};
  const serialized = canonical(body);
  if (Buffer.byteLength(serialized) > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('Memory snapshot exceeds the 256 MiB import limit');
  assertPortable(serialized, 'content');
  return {...body, sha256: hashSerialized(serialized)};
}
