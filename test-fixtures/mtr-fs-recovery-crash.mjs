import fs from 'node:fs/promises';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';

const [root, crashPoint = 'after-write-1'] = process.argv.slice(2);
if (!root || !/^after-write-[1-2]$/.test(crashPoint)) process.exit(72);

const originalRename = fs.rename;
let appliedWrites = 0;
fs.rename = async (source, destination, ...args) => {
  const result = await originalRename(source, destination, ...args);
  if (source.endsWith('.tmp') && !destination.includes(`${path.sep}transactions${path.sep}`)) {
    appliedWrites++;
    if (crashPoint === `after-write-${appliedWrites}`) process.exit(73);
  }
  return result;
};

const memory = new ProjectMemory(root, {lockTimeoutMs: 5_000, lockStaleMs: 1});
await memory.listBudgetReservations('p');
process.exit(74);
