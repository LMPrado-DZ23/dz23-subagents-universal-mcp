import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {SQLiteMemory} from '../src/sqlite-memory.js';
import {claimMissionFence} from '../src/mission-fencing.js';

const [stateDir, store, projectId, missionId, token] = process.argv.slice(2);
const memory = store === 'sqlite-wal' ? new SQLiteMemory(path.join(stateDir, 'memory.sqlite')) :
  new ProjectMemory(stateDir, {durableWrites: false});
if (store === 'sqlite-wal') memory.root = stateDir;
try {
  const result = await claimMissionFence(memory, projectId, missionId, token, new Date(Date.now() + 60_000).toISOString());
  process.stdout.write(`CLAIMED ${result.epoch}\n`);
} catch (error) {
  process.stdout.write(`REFUSED ${error?.code || 'error'}\n`);
  process.exitCode = error?.code === 'mission_busy' ? 3 : 1;
} finally { memory.close?.(); }
