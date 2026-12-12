import fs from 'node:fs/promises';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';

const [root, serializedRecord] = process.argv.slice(2);
if (!root || !serializedRecord) process.exit(72);

const originalRename = fs.rename;
let crashed = false;
fs.rename = async (source, destination, ...args) => {
  if (!crashed && /^pending-system-reconcile-[a-f0-9]{64}\.json$/.test(path.basename(destination)) && source.endsWith('.tmp')) {
    crashed = true;
    await originalRename(source, destination, ...args);
    process.exit(73);
  }
  return originalRename(source, destination, ...args);
};

const memory = new ProjectMemory(root);
await memory.appendSystemProviderReconciliation(JSON.parse(serializedRecord));
process.exit(74);
