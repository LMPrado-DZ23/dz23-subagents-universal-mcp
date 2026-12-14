import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {ProjectMemory} from './memory.js';
import {decodePortableFilesystemSnapshot} from './memory-snapshot-filesystem.js';
import {validateMemorySnapshot, MAX_MEMORY_SNAPSHOT_FILE_BYTES} from './memory-snapshot.js';
import {eraseFromPortableMemorySnapshot} from './memory-erasure-snapshot.js';
import {withMemoryBackupLock} from './memory-backup-lock.js';
import {atomicJson} from './fsutil.js';

const INTENT_RE = /^\.dz23-erasure-pending-([a-f0-9-]{36})\.json$/;
const AUTOMATIC_BACKUP_PARTIAL_RE = /^\.memory-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.partial$/;

async function recoveredHash(filename) {
  try {
    const value = JSON.parse(await fs.readFile(filename, 'utf8'));
    validateMemorySnapshot(value);
    decodePortableFilesystemSnapshot(value);
    return value.sha256;
  } catch { return null; }
}

/** Complete an interrupted multi-file rewrite before any backup is read or a new snapshot is made. */
export async function recoverAutomaticMemoryBackupErasuresUnlocked(directory) {
  if (!directory) return {recovered: 0};
  const destination = path.resolve(directory);
  await fs.mkdir(destination, {recursive: true, mode: 0o700});
  const names = (await fs.readdir(destination)).filter(name => INTENT_RE.test(name)).sort();
  let recovered = 0;
  for (const name of names) {
    const manifest = JSON.parse(await fs.readFile(path.join(destination, name), 'utf8'));
    if (manifest.schema !== 1 || !Array.isArray(manifest.files) || !manifest.files.length) throw new Error('Automatic backup erasure recovery intent is corrupt');
    for (const item of manifest.files) {
      if (!item || !/^memory-.*\.json$/.test(item.original) || /[\\/]/.test(item.original) || path.basename(item.original) !== item.original ||
          !/^\.erasure-[a-f0-9-]{36}\.partial$/.test(item.temporary) || !/^[a-f0-9]{64}$/.test(item.sha256)) {
        throw new Error('Automatic backup erasure recovery intent contains an invalid path');
      }
      const temporary = path.join(destination, item.temporary);
      const original = path.join(destination, item.original);
      const tempHash = await recoveredHash(temporary);
      if (tempHash === item.sha256) await fs.rename(temporary, original);
      else if (await recoveredHash(original) === item.sha256) await fs.rm(temporary, {force: true});
      else throw new Error('Automatic backup erasure recovery cannot verify a staged or committed snapshot');
    }
    await fs.rm(path.join(destination, name), {force: true});
    recovered++;
  }
  // The shared backup lock is held by production callers. A process can die after
  // writing sensitive snapshot bytes but before linking the verified .json file;
  // those unpublished automatic snapshots are not part of the erasure manifest.
  const partials = (await fs.readdir(destination)).filter(name => AUTOMATIC_BACKUP_PARTIAL_RE.test(name));
  for (const name of partials) {
    const partial = path.join(destination, name);
    const stat = await fs.lstat(partial);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Automatic backup directory contains a non-regular partial snapshot');
    await fs.rm(partial);
  }
  return {recovered, partials_removed: partials.length};
}

export async function recoverAutomaticMemoryBackupErasures(directory) {
  if (!directory) return {recovered: 0};
  return withMemoryBackupLock(path.resolve(directory), () => recoverAutomaticMemoryBackupErasuresUnlocked(directory));
}

async function verifySnapshot(snapshot, {projectId, missionId}, parent) {
  decodePortableFilesystemSnapshot(snapshot);
  const root = path.join(parent, `verify-${crypto.randomUUID()}`);
  const restored = new ProjectMemory(root, {durableWrites: true});
  try {
    await restored.importSnapshot(snapshot);
    const integrity = await restored.inspectIntegrity();
    if (integrity.issues.length) throw new Error('Rewritten backup failed memory integrity inspection');
    if (missionId === undefined ? await restored.getProject(projectId) : await restored.getMission(projectId, missionId)) {
      throw new Error('Rewritten backup still contains the selected target');
    }
  } finally {
    await fs.rm(root, {recursive: true, force: true}).catch(() => {});
  }
}

/** Rewrites only configured automatic snapshot files; manual backups elsewhere remain undiscovered. */
export async function scrubAutomaticMemoryBackupsUnlocked(directory, target, {rename = fs.rename} = {}) {
  if (!directory) return {status: 'not_configured', files_seen: 0, files_rewritten: 0};
  const destination = path.resolve(directory);
  await fs.mkdir(destination, {recursive: true, mode: 0o700});
  await recoverAutomaticMemoryBackupErasuresUnlocked(destination);
  return (async () => {
    const names = (await fs.readdir(destination)).filter(name => /^memory-.*\.json$/.test(name)).sort();
    const staged = [];
    const verifyParent = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-erasure-verify-'));
    let intentFile = null;
    let preserveStaged = false;
    try {
      let stagingBytes = 0;
      for (const name of names) {
        const original = path.join(destination, name);
        const stat = await fs.lstat(original);
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Configured backup directory contains a non-regular snapshot entry');
        const input = await fs.readFile(original, 'utf8');
        const parsed = JSON.parse(input);
        const rewrite = eraseFromPortableMemorySnapshot(parsed, target);
        if (!rewrite.changed) continue;
        const bytes = Buffer.from(JSON.stringify(rewrite.snapshot));
        if (bytes.length > MAX_MEMORY_SNAPSHOT_FILE_BYTES) throw new RangeError('Rewritten backup exceeds the portable snapshot size limit');
        stagingBytes += bytes.length;
        staged.push({original, name, bytes, sha256: rewrite.snapshot.sha256});
      }
      if (staged.length) {
        const space = await fs.statfs(destination);
        if (space.bavail * space.bsize < stagingBytes + 10 * 1024 * 1024) {
          throw Object.assign(new Error('Insufficient free space to stage verified backup rewrites'), {code: 'ENOSPC'});
        }
      }
      for (const item of staged) {
        item.temporary = path.join(destination, `.erasure-${crypto.randomUUID()}.partial`);
        const handle = await fs.open(item.temporary, 'wx', 0o600);
        try { await handle.writeFile(item.bytes); await handle.sync(); }
        finally { await handle.close(); }
        const rewritten = JSON.parse(await fs.readFile(item.temporary, 'utf8'));
        validateMemorySnapshot(rewritten);
        await verifySnapshot(rewritten, target, verifyParent);
      }
      const intentId = crypto.randomUUID();
      intentFile = path.join(destination, `.dz23-erasure-pending-${intentId}.json`);
      preserveStaged = true;
      await atomicJson(intentFile, {schema: 1, files: staged.map(item => ({original: item.name,
        temporary: path.basename(item.temporary), sha256: item.sha256}))}, {durable: true});
      let committed = 0;
      try {
        for (const item of staged) {
          await rename(item.temporary, item.original);
          if (await recoveredHash(item.original) !== item.sha256) {
            throw new Error('Published automatic backup does not match its verified erasure snapshot');
          }
          item.temporary = null;
          committed++;
        }
        await fs.rm(intentFile, {force: true});
        preserveStaged = false;
      } catch (error) {
        throw Object.assign(new Error('Backup erasure was partially committed; retry with a fresh preview'), {
          code: 'memory_erasure_partial', details: {files_rewritten: committed, files_remaining: staged.length - committed, cause_code: error?.code}
        });
      } finally {
        if (!preserveStaged) await fs.rm(intentFile, {force: true}).catch(() => {});
      }
      return {status: 'complete', files_seen: names.length, files_rewritten: committed,
        rewritten_hashes: staged.map(item => item.sha256)};
    } finally {
      if (!preserveStaged) for (const item of staged) if (item.temporary) await fs.rm(item.temporary, {force: true}).catch(() => {});
      await fs.rm(verifyParent, {recursive: true, force: true}).catch(() => {});
    }
  })();
}

export async function scrubAutomaticMemoryBackups(directory, target) {
  if (!directory) return {status: 'not_configured', files_seen: 0, files_rewritten: 0};
  return withMemoryBackupLock(path.resolve(directory), () => scrubAutomaticMemoryBackupsUnlocked(directory, target));
}
