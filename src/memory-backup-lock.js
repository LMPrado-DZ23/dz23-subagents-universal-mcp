import path from 'node:path';
import {withDirLock} from './locks.js';

/** Shared cross-process lock for scheduled backup creation and targeted backup rewrites. */
export function withMemoryBackupLock(directory, fn) {
  if (typeof directory !== 'string' || !directory.trim()) throw new TypeError('A configured backup directory is required');
  // Allow startup/scheduled recovery to pass the 30 s dead-owner threshold and the 60 s
  // ownerless-lock threshold without weakening lock reclamation rules.
  return withDirLock(path.resolve(directory), fn, {timeoutMs: 65_000});
}
