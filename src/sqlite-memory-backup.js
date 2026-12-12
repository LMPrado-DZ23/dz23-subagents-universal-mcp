import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {processAlive, withDirLock} from './locks.js';

const CURRENT_SCHEMA = 8;
const COPY_STAGING_PREFIX = '.dz23-sqlite-copy-';
const COPY_STAGING_MARKER = 'dz23-owner.json';
const COPY_LOCKS_DIRECTORY = '.dz23-sqlite-copy-locks';
const PROCESS_STARTED_AT = new Date(Date.now() - Math.round(process.uptime() * 1000)).toISOString();
const COPY_LOCK_STALE_MS = 1000;
const REQUIRED_TABLES = {
  1: ['projects', 'missions', 'events'],
  2: ['projects', 'missions', 'events', 'usage_daily', 'usage_records'],
  3: ['projects', 'missions', 'events', 'usage_daily', 'usage_records', 'checkpoints', 'provider_status'],
  4: ['projects', 'missions', 'events', 'usage_daily', 'usage_records', 'checkpoints', 'provider_status', 'recovery_archive'],
  5: ['projects', 'missions', 'events', 'usage_daily', 'usage_records', 'checkpoints', 'provider_status', 'recovery_archive', 'budget_reservations'],
  6: ['projects', 'missions', 'events', 'usage_daily', 'usage_records', 'checkpoints', 'provider_status', 'recovery_archive', 'budget_reservations', 'system_provider_attempt_events'],
  7: ['projects', 'missions', 'events', 'usage_daily', 'usage_records', 'checkpoints', 'provider_status', 'recovery_archive', 'budget_reservations', 'system_provider_attempt_events', 'system_provider_reconciliations'],
  8: ['projects', 'missions', 'events', 'usage_daily', 'usage_records', 'checkpoints', 'provider_status', 'recovery_archive', 'budget_reservations', 'system_provider_attempt_events', 'system_provider_reconciliations']
};

async function hashFile(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function prepareDestination(destination, sourceFile) {
  if (typeof destination !== 'string' || !destination.trim()) throw new TypeError('destination must be a non-empty file path');
  const requested = path.resolve(destination);
  const parent = await fs.realpath(path.dirname(requested));
  const target = path.join(parent, path.basename(requested));
  if (sourceFile && path.resolve(sourceFile) === target) throw new Error('SQLite backup destination must differ from the source database');
  return {parent, target};
}

async function assertDestinationAbsent(target) {
  try {
    await fs.lstat(target);
    throw Object.assign(new Error('SQLite backup destination already exists'), {code: 'EEXIST'});
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function writeStagingOwner(stagingDir) {
  const owner = {schema: 1, pid: process.pid, hostname: os.hostname(), process_started_at: PROCESS_STARTED_AT,
    created_at: new Date().toISOString()};
  await fs.writeFile(path.join(stagingDir, COPY_STAGING_MARKER), JSON.stringify(owner), {flag: 'wx', mode: 0o600});
}

async function cleanupOrphanStaging(parent) {
  for (const name of await fs.readdir(parent)) {
    if (!name.startsWith(COPY_STAGING_PREFIX)) continue;
    const directory = path.join(parent, name);
    const stat = await fs.lstat(directory);
    if (stat.isSymbolicLink() || !stat.isDirectory()) continue;
    const contents = await fs.readdir(directory);
    if (!contents.length) continue;
    let owner;
    try { owner = JSON.parse(await fs.readFile(path.join(directory, COPY_STAGING_MARKER), 'utf8')); }
    catch { continue; }
    if (owner?.schema !== 1 || !Number.isInteger(owner.pid) || owner.pid <= 0 || typeof owner.hostname !== 'string' ||
        typeof owner.process_started_at !== 'string' || !Number.isFinite(Date.parse(owner.created_at)) || owner.hostname !== os.hostname()) continue;
    const pidReused = owner.pid === process.pid && owner.process_started_at !== PROCESS_STARTED_AT;
    if (processAlive(owner.pid) === false || pidReused) await fs.rm(directory, {recursive: true, force: true});
  }
}

function inspectDatabase(db) {
  const schemaVersion = db.prepare('PRAGMA user_version').get().user_version;
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1 || schemaVersion > CURRENT_SCHEMA) {
    throw new Error(`Unsupported SQLite memory schema version: ${schemaVersion}`);
  }
  const present = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name));
  const missing = REQUIRED_TABLES[schemaVersion].filter(name => !present.has(name));
  if (missing.length) throw new Error(`SQLite memory copy is missing required tables: ${missing.join(', ')}`);
  const integrity = db.prepare('PRAGMA integrity_check').all().map(row => row.integrity_check);
  const foreignKeys = db.prepare('PRAGMA foreign_key_check').all().length;
  return {schema_version: schemaVersion, integrity_check: integrity, foreign_key_violations: foreignKeys};
}

async function publishCopy(stagingFile, target) {
  const stat = await fs.stat(stagingFile);
  const sha256 = await hashFile(stagingFile);
  await fs.link(stagingFile, target);
  return {path: target, bytes: stat.size, sha256};
}

async function createCopy(sourceDb, sourceFile, destination, validate) {
  const {parent, target} = await prepareDestination(destination, sourceFile);
  const lockDirectory = path.join(parent, COPY_LOCKS_DIRECTORY, createHash('sha256').update(target).digest('hex'));
  return withDirLock(lockDirectory, async () => {
    await cleanupOrphanStaging(parent);
    await assertDestinationAbsent(target);
    const stagingDir = await fs.mkdtemp(path.join(parent, COPY_STAGING_PREFIX));
    const stagingFile = path.join(stagingDir, `copy-${randomUUID()}.sqlite`);
    try {
      await writeStagingOwner(stagingDir);
      const sourceSchema = inspectDatabase(sourceDb);
      sourceDb.prepare('VACUUM INTO ?').run(stagingFile);
      const check = new DatabaseSync(stagingFile, {readOnly: true});
      let copiedSchema;
      try { copiedSchema = inspectDatabase(check); }
      finally { check.close(); }
      if (copiedSchema.schema_version !== sourceSchema.schema_version) throw new Error('SQLite copy schema version differs from its source');
      const validation = validate ? await validate(stagingFile) : {};
      const finalCheck = new DatabaseSync(stagingFile, {readOnly: true});
      let finalSchema;
      try { finalSchema = inspectDatabase(finalCheck); }
      finally { finalCheck.close(); }
      const verified = finalSchema.integrity_check.length === 1 && finalSchema.integrity_check[0] === 'ok' && finalSchema.foreign_key_violations === 0;
      if (!verified) throw new Error('SQLite copy failed integrity or foreign-key verification');
      const published = await publishCopy(stagingFile, target);
      return { ...published, source_schema_version: sourceSchema.schema_version, schema_version: finalSchema.schema_version,
        backup_method: 'VACUUM INTO', verified, integrity_check: finalSchema.integrity_check,
        foreign_key_violations: finalSchema.foreign_key_violations, validation };
    } finally {
      await fs.rm(stagingDir, {recursive: true, force: true});
    }
  }, {staleMs: COPY_LOCK_STALE_MS});
}

/** Create an atomic, no-overwrite SQLite snapshot through VACUUM INTO (WAL-aware). */
export async function backupSQLiteDatabase(memory, destination) {
  if (memory.db.isTransaction) throw new Error('SQLite backup cannot run inside an open transaction');
  return createCopy(memory.db, memory.file, destination);
}

/** Restore a SQLite database into a new file. The source and any active store are never replaced. */
export async function restoreSQLiteDatabase(source, destination, validate) {
  if (typeof source !== 'string' || !source.trim()) throw new TypeError('source must be a non-empty file path');
  const sourceFile = await fs.realpath(path.resolve(source));
  const sourceStat = await fs.stat(sourceFile);
  if (!sourceStat.isFile()) throw new TypeError('SQLite restore source must be a regular file');
  const db = new DatabaseSync(sourceFile, {readOnly: true});
  try { return await createCopy(db, sourceFile, destination, validate); }
  finally { db.close(); }
}
