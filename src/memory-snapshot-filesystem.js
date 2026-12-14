import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {sealMemorySnapshot, validateMemorySnapshot, MAX_MEMORY_SNAPSHOT_BYTES} from './memory-snapshot.js';
import {migrateMission, migrateProject, normalizeEvent} from './memory-schema.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {validateUsageAttribution} from './usage.js';
import {isPlainObject} from './schema.js';
import {assertFilesystemBudgetLedgerConsistent, assertFilesystemSystemProviderAttemptsConsistent} from './memory-budget-reservations.js';
import {validateSystemProviderAttemptHistory} from './system-provider-attempts.js';
import {validateSystemProviderReconciliationHistory} from './system-provider-reconciliations.js';
import {validateMissionTaskRedriveState} from './mission-task-reconciliation.js';
import {readJson} from './fsutil.js';

const ID = /^[a-zA-Z0-9](?:[a-zA-Z0-9._-]{0,118}[a-zA-Z0-9_-])?$/;
const RESERVED = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i;
const validId = value => ID.test(value) && !RESERVED.test(value);

function validSnapshotPath(value) {
  if (typeof value !== 'string' || value.includes('\\') || value.startsWith('/') || value.includes('\0')) return false;
  const parts = value.split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) return false;
  if (value === 'mission-admission/policy.json') return true;
  if (parts[0] === 'projects' && parts.length >= 3 && validId(parts[1])) {
    if (parts.length === 3) return parts[2] === 'project.json';
    if (parts[2] !== 'missions' || parts.length < 5 || !validId(parts[3])) return false;
    if (parts.length === 5) return ['state.json', 'journal.jsonl', 'usage.jsonl'].includes(parts[4]) || /^state\.json\.corrupt-[A-Za-z0-9_-]{1,160}$/.test(parts[4]);
    if (parts.length === 6 && parts[4] === 'checkpoints') return /^\d{6,}\.json$/.test(parts[5]);
    return parts.length === 6 && parts[4] === 'recovery-archives' && /^[a-zA-Z0-9_-]{1,120}\.json$/.test(parts[5]);
  }
  if (parts[0] === 'usage') return (parts.length === 3 && parts[1] === 'daily' && /^\d{4}-\d{2}-\d{2}\.json$/.test(parts[2])) ||
    (value === 'usage/system-provider-attempts.json' || value === 'usage/system-provider-reconciliations.json');
  return parts.length === 2 && parts[0] === 'providers' && parts[1] === 'status.json';
}

async function collectFiles(dir, prefix = '', budget = {bytes: 0}) {
  const entries = [];
  let children;
  try { children = await fs.readdir(dir, {withFileTypes: true}); }
  catch (error) { if (error.code === 'ENOENT') return entries; throw error; }
  for (const child of children.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const filename = path.join(dir, child.name);
    const relative = prefix ? `${prefix}/${child.name}` : child.name;
    const stat = await fs.lstat(filename);
    if (stat.isSymbolicLink()) throw new Error(`Snapshot refused a symbolic link: ${relative}`);
    // SQLite state is stored by its own adapter and must never be interpreted as
    // UTF-8 filesystem-memory entries during legacy-memory detection.
    if (!prefix && ['memory.sqlite', 'memory.sqlite-wal', 'memory.sqlite-shm'].includes(child.name)) {
      if (!stat.isFile()) throw new Error(`Snapshot refused a non-regular SQLite adapter path: ${relative}`);
      continue;
    }
    if (relative === 'usage/daily/budget-reservations.json') continue;
    // Learned routing telemetry is disposable and is not part of the portable memory contract.
    if (relative === 'providers/routing-stats.json') continue;
    if (!prefix && ['audit', 'leases', 'erasures'].includes(child.name)) {
      if (!stat.isDirectory()) throw new Error(`Snapshot refused an unexpected operational path: ${relative}`);
      continue;
    }
    if (child.name === '.lock') {
      if (!stat.isDirectory() || !['providers', 'usage/transactions'].includes(prefix) && !/^projects\/[^/]+$/.test(prefix)) {
        throw new Error(`Snapshot refused an unexpected lock directory: ${relative}`);
      }
      continue;
    }
    if (stat.isDirectory()) entries.push(...await collectFiles(filename, relative, budget));
    else if (stat.isFile()) {
      budget.bytes += stat.size;
      if (budget.bytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('Filesystem snapshot exceeds the 256 MiB export limit');
      const bytes = await fs.readFile(filename);
      let content;
      try { content = new TextDecoder('utf-8', {fatal: true}).decode(bytes); }
      catch { throw new Error(`Snapshot refused non-UTF-8 data: ${relative}`); }
      entries.push({path: relative, content});
    } else throw new Error(`Snapshot refused a non-regular file: ${relative}`);
  }
  return entries;
}

/** Capture all filesystem memory while holding the same transaction/project/provider locks as writers. */
export async function exportFilesystemMemory(memory) {
  const transactionDir = path.join(memory.root, 'usage', 'transactions');
  const providerDir = memory.providersDir();
  return memory.withMissionAdmissionLock(admissionDir => memory.lockAt(transactionDir, () => memory.lockAt(providerDir, async () => {
    const projects = await memory.listProjects();
    const lockProjects = async (index) => {
      if (index < projects.length) return memory.lockAt(memory.projectDir(projects[index]), () => lockProjects(index + 1));
      const pending = await fs.readdir(transactionDir).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
      if (pending.some(name => name === 'PENDING' || /^pending-[A-Za-z0-9_-]{1,100}\.json$/.test(name))) {
        throw new Error('Snapshot refused while a usage transaction requires recovery');
      }
      const erasures = await fs.readdir(path.join(memory.root, 'erasures')).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
      if (erasures.some(name => /^pending-[A-Za-z0-9_-]{36}\.json$/.test(name))) {
        throw Object.assign(new Error('Snapshot refused while a confirmed memory erasure requires recovery'), {code: 'memory_erasure_partial'});
      }
      await assertFilesystemBudgetLedgerConsistent(memory);
      await assertFilesystemSystemProviderAttemptsConsistent(memory);
      const rootStat = await fs.lstat(memory.root).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
      if (rootStat?.isSymbolicLink() || (rootStat && !rootStat.isDirectory())) throw new Error('Snapshot root must be a regular directory');
      const entries = await collectFiles(memory.root);
      const policy = await readJson(path.join(admissionDir, 'policy.json'), null, {root: memory.root});
      if (policy) entries.push({path: 'mission-admission/policy.json', content: JSON.stringify(policy)});
      const unsupported = entries.find(entry => !validSnapshotPath(entry.path));
      if (unsupported) throw new Error(`Snapshot refused an unsupported filesystem entry: ${unsupported.path}`);
      const snapshot = sealMemorySnapshot({entries}, {adapter: 'filesystem', schema_version: memory.storeSchemaVersion});
      decodePortableFilesystemSnapshot(snapshot);
      return snapshot;
    };
    return lockProjects(0);
  })));
}

function validateEntries(payload) {
  if (!payload || Object.keys(payload).length !== 1 || !Array.isArray(payload.entries) || payload.entries.length > 100_000) {
    throw new TypeError('Filesystem snapshot payload has an unsupported shape');
  }
  const seen = new Set();
  let totalBytes = 0;
  for (const entry of payload.entries) {
    if (!entry || Object.keys(entry).length !== 2 || !validSnapshotPath(entry.path) || typeof entry.content !== 'string' || seen.has(entry.path)) {
      throw new TypeError('Filesystem snapshot contains an invalid or duplicate entry');
    }
    seen.add(entry.path);
    totalBytes += Buffer.byteLength(entry.content, 'utf8');
    if (totalBytes > MAX_MEMORY_SNAPSHOT_BYTES) throw new RangeError('Filesystem snapshot exceeds the 256 MiB import limit');
  }
  if (payload.entries.some(entry => entry.path.startsWith('projects/'))) {
    const projects = new Set(payload.entries.filter(entry => /^projects\/[^/]+\/project\.json$/.test(entry.path)).map(entry => entry.path.split('/')[1]));
    if (payload.entries.some(entry => entry.path.startsWith('projects/') && !projects.has(entry.path.split('/')[1]))) {
      throw new TypeError('Filesystem snapshot mission has no project record');
    }
  }
  return payload.entries;
}

function parseJson(text, filename) {
  try { return JSON.parse(text); }
  catch { throw new TypeError(`Filesystem snapshot contains invalid JSON: ${filename}`); }
}

function validateEntryContent(entries) {
  for (const entry of entries) {
    const parts = entry.path.split('/');
    if (/\/state\.json\.corrupt-/.test(entry.path)) continue;
    if (entry.path.endsWith('.json')) {
      const value = parseJson(entry.content, entry.path);
      if (entry.path === 'mission-admission/policy.json') {
        if (!isPlainObject(value) || Object.keys(value).length !== 3 || value.schema !== 1 ||
            !Number.isInteger(value.global_limit) || value.global_limit < 1 || value.global_limit > 16 ||
            !Number.isInteger(value.project_limit) || value.project_limit < 1 || value.project_limit > 16) {
          throw new TypeError(`Mission admission policy is invalid: ${entry.path}`);
        }
      } else if (parts.at(-1) === 'project.json') {
        const record = migrateProject(value);
        if (record.project_id !== parts[1]) throw new TypeError(`Project id does not match snapshot path: ${entry.path}`);
      } else if (parts.at(-1) === 'state.json' || parts.at(-2) === 'checkpoints') {
        const record = migrateMission(value);
        if (record.project_id !== parts[1] || record.mission_id !== parts[3]) throw new TypeError(`Mission id does not match snapshot path: ${entry.path}`);
        validateMissionTaskRedriveState(record);
        if (parts.at(-2) === 'checkpoints' && (!Number.isInteger(value.checkpoint_schema) || value.checkpoint_schema < 1 || value.checkpoint_schema > SCHEMA_VERSIONS.checkpoint || Number(parts[5].slice(0, -5)) !== value.sequence)) {
          throw new TypeError(`Checkpoint schema is unsupported: ${entry.path}`);
        }
      } else if (parts[0] === 'usage') {
        if (entry.path === 'usage/system-provider-attempts.json') {
          if (!isPlainObject(value) || Object.keys(value).length !== 2 || value.schema !== 1 || !Array.isArray(value.events)) {
            throw new TypeError(`System provider attempt ledger is invalid: ${entry.path}`);
          }
          validateSystemProviderAttemptHistory(value.events);
          const latestAt = new Map();
          for (const event of value.events) {
            const priorAt = latestAt.get(event.attempt_id);
            if (priorAt !== undefined && Date.parse(event.at) < priorAt) {
              throw new TypeError(`System provider attempt timestamps are out of order: ${entry.path}`);
            }
            latestAt.set(event.attempt_id, Date.parse(event.at));
          }
          continue;
        }
        if (entry.path === 'usage/system-provider-reconciliations.json') {
          if (!isPlainObject(value) || Object.keys(value).length !== 2 || value.schema !== 1 || !Array.isArray(value.records)) {
            throw new TypeError(`System provider reconciliation ledger is invalid: ${entry.path}`);
          }
          validateSystemProviderReconciliationHistory(value.records);
          continue;
        }
        if (!isPlainObject(value) || (value.schema !== undefined && (!Number.isInteger(value.schema) || value.schema < 1 || value.schema > SCHEMA_VERSIONS.usage)) || (value.day && `${value.day}.json` !== parts[2])) {
          throw new TypeError(`Daily usage record is invalid or from a newer schema: ${entry.path}`);
        }
        if (value._usage_receipts !== undefined && (!isPlainObject(value._usage_receipts) || Object.values(value._usage_receipts).some(hash => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)))) {
          throw new TypeError(`Daily usage receipts are invalid: ${entry.path}`);
        }
        if (value._usage_receipt_order !== undefined && (!Array.isArray(value._usage_receipt_order) || value._usage_receipt_order.some(id => typeof id !== 'string'))) {
          throw new TypeError(`Daily usage receipt order is invalid: ${entry.path}`);
        }
        try { validateUsageAttribution(value); }
        catch (error) { throw new TypeError(`Daily usage attribution is invalid: ${entry.path}`, {cause: error}); }
      } else if (parts[4] === 'recovery-archives') {
        if (!isPlainObject(value) || value.project_id !== parts[1] || value.mission_id !== parts[3] ||
            typeof value.archive_id !== 'string' || `${value.archive_id}.json` !== parts[5] ||
            typeof value.created_at !== 'string' || !Number.isFinite(Date.parse(value.created_at)) ||
            typeof value.reason !== 'string' || !Number.isInteger(value.checkpoint_sequence) || value.checkpoint_sequence < 0 ||
            typeof value.original_data !== 'string') throw new TypeError(`Recovery archive metadata is invalid: ${entry.path}`);
      } else if (parts[0] === 'providers' && (!isPlainObject(value) || !isPlainObject(value.providers))) {
        throw new TypeError(`Provider status is invalid: ${entry.path}`);
      }
    } else if (entry.path.endsWith('.jsonl')) {
      for (const [index, line] of entry.content.split('\n').entries()) {
        if (!line.trim()) continue;
        const record = parseJson(line, `${entry.path}:${index + 1}`);
        if (!isPlainObject(record) || (entry.path.endsWith('/journal.jsonl') && !normalizeEvent(record))) {
          throw new TypeError(`Snapshot log record is invalid: ${entry.path}:${index + 1}`);
        }
      }
    }
  }
}

/** Restore only into a new, absent root. Stage and inspect the full tree before atomic publication. */
export async function importFilesystemMemory(memory, snapshot) {
  const entries = decodePortableFilesystemSnapshot(snapshot);
  const destination = path.resolve(memory.root);
  const parent = path.dirname(destination);
  await fs.mkdir(parent, {recursive: true});
  return memory.lockAt(parent, async () => {
  try { await fs.lstat(destination); throw new Error('Snapshot import requires a destination that does not already exist'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const staging = path.join(parent, `.${path.basename(destination)}.import-${crypto.randomUUID()}`);
  try {
    await fs.mkdir(staging, {mode: 0o700});
    for (const entry of entries) {
      const relative = entry.path === 'mission-admission/policy.json' ? 'leases/mission-admission/policy.json' : entry.path;
      const target = path.join(staging, ...relative.split('/'));
      await fs.mkdir(path.dirname(target), {recursive: true, mode: 0o700});
      await fs.writeFile(target, entry.content, {flag: 'wx', mode: 0o600});
    }
    const verifier = new memory.constructor(staging, {durableWrites: memory.durable, maxStateBytes: memory.maxStateBytes,
      maxJournalBytes: memory.maxJournalBytes, maxCheckpoints: memory.maxCheckpoints, maxListItems: memory.maxListItems});
    const report = await verifier.inspectIntegrity();
    if (report.issues.length) throw new Error('Snapshot import failed filesystem integrity inspection');
    try { await fs.lstat(destination); throw new Error('Snapshot import destination appeared during staging'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    await fs.rename(staging, destination);
    return {imported: true, entries: entries.length, sha256: snapshot.sha256};
  } catch (error) {
    await fs.rm(staging, {recursive: true, force: true}).catch(() => {});
    throw error;
  }
  });
}

export function decodePortableFilesystemSnapshot(snapshot) {
  const payload = validateMemorySnapshot(snapshot);
  if (!['filesystem', 'sqlite-wal-prototype'].includes(snapshot.source?.adapter)) throw new TypeError('Snapshot source adapter is unsupported');
  const entries = validateEntries(payload);
  validateEntryContent(entries);
  return entries;
}
