import fs from 'node:fs/promises';
import path from 'node:path';
import {ProjectMemory} from './memory.js';
import {ConfigError} from './errors.js';

/** Create the explicitly selected local store; filesystem remains the compatibility default. */
export async function createMemoryStore(cfg, {logger} = {}) {
  const type = cfg.memoryStore || 'filesystem';
  if (type === 'filesystem') {
    try {
      const stat = await fs.lstat(path.join(cfg.stateDir, 'memory.sqlite'));
      if (stat.isFile() && !stat.isSymbolicLink()) {
        throw new ConfigError('SQLite database exists in DZ23_STATE_DIR; keep DZ23_MEMORY_STORE=sqlite-wal or choose a different state directory. No data was changed.');
      }
    } catch (error) { if (error instanceof ConfigError || error.code !== 'ENOENT') throw error; }
    return new ProjectMemory(cfg.stateDir, {...cfg, logger});
  }
  if (type !== 'sqlite-wal') throw new ConfigError('DZ23_MEMORY_STORE must be filesystem or sqlite-wal');

  await fs.mkdir(cfg.stateDir, {recursive: true, mode: 0o700});
  const legacy = new ProjectMemory(cfg.stateDir, {...cfg, logger});
  const snapshot = await legacy.exportSnapshot();
  const legacyMemoryEntries = snapshot.payload.entries.some(entry => entry.path.startsWith('projects/') || entry.path.startsWith('usage/daily/'));
  if (legacyMemoryEntries) {
    throw new ConfigError('SQLite store selection found existing filesystem memory in DZ23_STATE_DIR; keep DZ23_MEMORY_STORE=filesystem or choose a new state directory. No data was migrated or changed.');
  }
  const databaseFile = path.join(cfg.stateDir, 'memory.sqlite');
  try {
    const stat = await fs.lstat(databaseFile);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new ConfigError('SQLite memory path must be a regular file, not a directory or symbolic link.');
  } catch (error) { if (error instanceof ConfigError || error.code !== 'ENOENT') throw error; }
  // Load node:sqlite only when selected so filesystem users on earlier Node 22 minors keep working.
  const {SQLiteMemory} = await import('./sqlite-memory.js');
  const memory = new SQLiteMemory(databaseFile, cfg);
  memory.root = cfg.stateDir;
  return memory;
}
