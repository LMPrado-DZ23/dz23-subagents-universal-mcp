import {ProjectMemory} from '../src/memory.js';
import {SQLiteMemory} from '../src/sqlite-memory.js';
import {missionStart} from '../src/mission-manager.js';

const [stateDir, missionId, storeType = 'filesystem', globalLimit = '1', projectLimit = '1'] = process.argv.slice(2);
const memory = storeType === 'sqlite-wal'
  ? new SQLiteMemory(`${stateDir}/memory.sqlite`)
  : new ProjectMemory(stateDir, {durableWrites: false});
const keepAlive = setInterval(() => {}, 1000);
try {
  const job = await missionStart({memory, router: {
    cfg: {maxMissionJobs: Number(globalLimit), maxMissionJobsPerProject: Number(projectLimit), missionDeadlineMs: 30_000, missionParallelNodes: 1},
    swarmRun: async () => new Promise(() => {})
  }}, {project_id: 'p', mission_id: missionId, goal: 'g', roles: ['qa'], max_iterations: 1});
  process.stdout.write(`${JSON.stringify({status: 'accepted', job_id: job.job_id})}\n`);
} catch (error) {
  process.stdout.write(`${JSON.stringify({status: 'busy', code: error?.code || 'unknown'})}\n`);
  clearInterval(keepAlive);
  memory.close?.();
}
