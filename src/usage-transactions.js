import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {atomicJson, atomicWrite, readTextFile} from './fsutil.js';
import {ToolError} from './errors.js';

const PENDING = /^pending-([a-zA-Z0-9_-]{1,100})\.json$/;
const PENDING_MARKER = 'PENDING';

const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

function transactionError(kind) {
  return new ToolError('memory_integrity', 'Usage transaction requires reconciliation', {kind});
}

async function resolveTarget(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) {
    throw transactionError('usage_transaction_invalid_path');
  }
  const rootReal = await fs.realpath(root);
  const target = path.resolve(rootReal, relative);
  const rel = path.relative(rootReal, target);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw transactionError('usage_transaction_invalid_path');
  let current = rootReal;
  for (const segment of rel.split(path.sep)) {
    current = path.join(current, segment);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) throw transactionError('usage_transaction_symlink');
    } catch (error) {
      if (error instanceof ToolError) throw error;
      if (error.code === 'ENOENT') break;
      throw error;
    }
  }
  return target;
}

async function applyManifest(memory, file, manifest) {
  if (!manifest || manifest.schema !== 1 || !Array.isArray(manifest.writes) || !manifest.writes.length) {
    throw transactionError('usage_transaction_corrupt');
  }
  for (const write of manifest.writes) {
    if (typeof write.contents !== 'string' || typeof write.before_hash !== 'string') throw transactionError('usage_transaction_corrupt');
    const target = await resolveTarget(memory.root, write.path);
    const current = await readTextFile(target);
    const currentHash = hash(current);
    if (currentHash === hash(write.contents)) continue;
    if (currentHash !== write.before_hash) throw transactionError('usage_transaction_conflict');
    await atomicWrite(target, write.contents, {durable: memory.durable});
    await memory._testHooks?.afterUsageProjectionPublished?.(write.path);
  }
  await fs.rm(file, {force: true});
}

async function recover(memory, dir) {
  let files;
  try { files = (await fs.readdir(dir)).filter(name => PENDING.test(name)).sort(); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const name of files) {
    const file = path.join(dir, name);
    let manifest;
    try { manifest = JSON.parse(await readTextFile(file)); }
    catch { throw transactionError('usage_transaction_corrupt'); }
    await applyManifest(memory, file, manifest);
  }
  await fs.rm(path.join(dir, PENDING_MARKER), {force: true});
}

export async function withUsageTransactions(memory, fn) {
  const dir = path.join(memory.root, 'usage', 'transactions');
  return memory.lockAt(dir, async () => {
    await recover(memory, dir);
    return fn({
      async commit(id, entries) {
        if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || !Array.isArray(entries) || entries.length === 0) throw new TypeError('Invalid usage transaction');
        const writes = [];
        for (const entry of entries) {
          const target = await resolveTarget(memory.root, entry.path);
          const before = await readTextFile(target);
          const contents = typeof entry.contents === 'string' ? entry.contents : JSON.stringify(entry.contents, null, 2);
          writes.push({path: entry.path.split(path.sep).join('/'), before_hash: hash(before), contents});
        }
        const file = path.join(dir, `pending-${id}.json`);
        const manifest = {schema: 1, id, created_at: new Date().toISOString(), writes};
        await atomicWrite(path.join(dir, PENDING_MARKER), 'pending\n', {durable: memory.durable});
        await atomicJson(file, manifest, {durable: memory.durable});
        await memory._testHooks?.afterUsageManifestPublished?.(id);
        await applyManifest(memory, file, manifest);
        const remaining = (await fs.readdir(dir)).some(name => PENDING.test(name));
        if (!remaining) await fs.rm(path.join(dir, PENDING_MARKER), {force: true});
      }
    });
  });
}

export async function recoverUsageTransactionsIfNeeded(memory) {
  const dir = path.join(memory.root, 'usage', 'transactions');
  try { await fs.access(path.join(dir, PENDING_MARKER)); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  await withUsageTransactions(memory, async () => {});
}
