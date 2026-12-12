import path from 'node:path';

/** Run a callback under the store-scoped interprocess admission lock. */
export async function withMemoryMissionAdmissionLock(memory, callback) {
  const directory = path.join(memory.root, 'leases', 'mission-admission');
  return memory.lockAt(directory, () => callback(directory));
}
