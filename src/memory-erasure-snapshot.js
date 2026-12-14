import {decodePortableFilesystemSnapshot} from './memory-snapshot-filesystem.js';
import {rewriteMemorySnapshot} from './memory-snapshot.js';
import {emptyUsage, eraseUsageAttribution, missionUsageForErasure, subtractUsageTotals} from './usage.js';
import {ID_PATTERN} from './constants.js';

const addTotals = (target, value) => {
  for (const key of Object.keys(target)) target[key] += value[key] || 0;
};
const validId = value => new RegExp(ID_PATTERN).test(value) && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i.test(value);

/** Scrub one project or mission from a portable snapshot, preserving all unrelated records. */
export function eraseFromPortableMemorySnapshot(snapshot, {projectId, missionId} = {}) {
  if (!validId(projectId) || missionId !== undefined && !validId(missionId)) {
    throw new TypeError('Valid project and optional mission identifiers are required');
  }
  const decoded = decodePortableFilesystemSnapshot(snapshot);
  const entries = decoded.map(entry => ({...entry}));
  const usageRemoved = emptyUsage();
  const usageUnattributed = emptyUsage();
  let receiptsRemoved = 0;
  let removedEntries = 0;
  const removedMissions = new Set();
  let usageChanged = false;
  const missionUsage = emptyUsage();
  let missionStateFound = false;
  let missionUsageComplete = false;
  const projectPrefix = `projects/${projectId}/`;
  const missionPrefix = missionId === undefined ? null : `${projectPrefix}missions/${missionId}/`;

  const kept = [];
  for (const entry of entries) {
    if (entry.path.startsWith(projectPrefix) && (missionId === undefined || entry.path.startsWith(missionPrefix))) {
      const relativeProjectPath = entry.path.slice(projectPrefix.length);
      const projectParts = relativeProjectPath.split('/');
      if (projectParts.length === 3 && projectParts[0] === 'missions' && projectParts[2] === 'state.json') {
        removedMissions.add(projectParts[1]);
      }
      if (missionId !== undefined && entry.path === `${missionPrefix}state.json`) {
        const state = JSON.parse(entry.content);
        missionStateFound = true;
        const projectEntry = entries.find(item => item.path === `${projectPrefix}project.json`);
        const project = projectEntry && JSON.parse(projectEntry.content);
        try {
          const usage = missionUsageForErasure(state, project);
          missionUsageComplete = Boolean(state.usage);
          addTotals(missionUsage, usage);
        } catch (error) { throw error; }
      }
      removedEntries++;
      continue;
    }
    if (entry.path.startsWith('usage/daily/') && entry.path.endsWith('.json')) {
      const result = eraseUsageAttribution(JSON.parse(entry.content), {projectId, missionId});
      addTotals(usageUnattributed, result.unattributed);
      if (Object.values(result.removed).some(value => value > 0) || result.receipts_removed > 0) {
        addTotals(usageRemoved, result.removed);
        receiptsRemoved += result.receipts_removed;
        usageChanged = true;
        entry.content = JSON.stringify(result.daily);
      }
    }
    kept.push(entry);
  }
  if (missionId !== undefined && Object.values(missionUsage).some(value => value > 0)) {
    const projectEntry = kept.find(entry => entry.path === `${projectPrefix}project.json`);
    if (projectEntry) {
      const project = JSON.parse(projectEntry.content);
      if (project.usage_totals) project.usage_totals = subtractUsageTotals(project.usage_totals, missionUsage);
      projectEntry.content = JSON.stringify(project);
    }
  }
  if (missionId !== undefined) {
    const projectEntry = kept.find(entry => entry.path === `${projectPrefix}project.json`);
    const project = projectEntry && JSON.parse(projectEntry.content);
    const hasProjectUsage = project?.usage_totals && Object.values(project.usage_totals).some(value => typeof value === 'number' && value > 0);
    const attributedUsageFound = Object.values(usageRemoved).some(value => value > 0);
    const dailyExceedsMission = Object.keys(usageRemoved).some(field => usageRemoved[field] > missionUsage[field]);
    if (dailyExceedsMission || (!missionStateFound || !missionUsageComplete) && (hasProjectUsage || attributedUsageFound)) {
      throw Object.assign(new Error('Mission usage cannot be reconciled with the project aggregate; snapshot rewrite refused'), {
        code: 'memory_integrity', details: {kind: 'usage_erasure_project_aggregate_ambiguous'}
      });
    }
  }
  const rewritten = rewriteMemorySnapshot(snapshot, {...snapshot.payload, entries: kept});
  return {snapshot: rewritten, changed: removedEntries > 0 || usageChanged, removed_entries: removedEntries,
    removed_missions: removedMissions.size, receipts_removed: receiptsRemoved, usage_removed: usageRemoved, project_usage_removed: missionUsage,
    usage_unattributed: usageUnattributed};
}
