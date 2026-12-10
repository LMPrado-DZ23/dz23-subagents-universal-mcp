import path from 'node:path';
import {withDirLock} from './locks.js';

/** Shared cross-process lock for scheduled backup creation and targeted backup rewrites. */
export function withMemoryBackupLock(directory, fn) {
  if (typeof directory !== 'string' || !directory.trim()) throw new TypeError('A configured backup directory is required');
  return withDirLock(path.resolve(directory), fn);
}
