import fs from 'node:fs/promises';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';

const [root, serializedRecord, crashPoint = 'after-journal'] = process.argv.slice(2);
if (!root || !serializedRecord || !/^(after-journal|after-write-[1-3])$/.test(crashPoint)) process.exit(72);

const originalRename = fs.rename;
let journaled = false;
let appliedWrites = 0;
fs.rename = async (source, destination, ...args) => {
  const result = await originalRename(source, destination, ...args);
  if (!journaled && /^pending-task-reconcile-[a-f0-9]{40}\.json$/.test(path.basename(destination)) && source.endsWith('.tmp')) {
    journaled = true;
    if (crashPoint === 'after-journal') process.exit(73);
  } else if (journaled && source.endsWith('.tmp') && !destination.includes(`${path.sep}transactions${path.sep}`)) {
    appliedWrites++;
    if (crashPoint === `after-write-${appliedWrites}`) process.exit(73);
  }
  return result;
};

const memory = new ProjectMemory(root);
await memory.reconcileMissionTask(JSON.parse(serializedRecord));
process.exit(74);
