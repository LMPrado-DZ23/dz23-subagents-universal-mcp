#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {ProjectMemory} from '../src/memory.js';
import {SQLiteMemory} from '../src/sqlite-memory.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const packageVersion = require('../package.json').version;
const defaultIterations = 100;
const restoreRuns = 20;

function parseIterations(args) {
  const option = args.find(value => value.startsWith('--iterations='));
  if (args.some(value => value === '--help' || value === '-h')) {
    process.stdout.write('Usage: npm run benchmark:memory-store [-- --iterations=1..200]\n');
    process.exit(0);
  }
  if (args.some(value => value !== option)) throw new TypeError('Only --iterations=N is supported');
  const iterations = option ? Number(option.slice('--iterations='.length)) : defaultIterations;
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 200) throw new TypeError('--iterations must be an integer from 1 to 200');
  return iterations;
}

function percentile(samples, fraction) {
  const sorted = [...samples].sort((a, b) => a - b);
  return Number(sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)].toFixed(3));
}

function summarize(samples) {
  return {
    samples: samples.length,
    p50_ms: percentile(samples, 0.50),
    p95_ms: percentile(samples, 0.95),
    p99_ms: percentile(samples, 0.99),
    mean_ms: Number((samples.reduce((sum, value) => sum + value, 0) / samples.length).toFixed(3))
  };
}

async function measure(samples, operation) {
  const started = performance.now();
  await operation();
  samples.push(performance.now() - started);
}

function usageRecord(index, prefix = 'benchmark') {
  return {
    usage_id: `${prefix}-usage-${index}`,
    at: new Date(Date.UTC(2026, 11, 10, 12, 0, index % 60)).toISOString(),
    status: 'success', provider: 'benchmark', model: 'synthetic', role: 'worker',
    input_tokens: 100 + index, output_tokens: 50, total_tokens: 150 + index,
    estimated_cost_usd: 0, cost_source: 'benchmark_fixture'
  };
}

async function benchmarkAdapter({name, createStore, tempRoot, iterations}) {
  const store = createStore(path.join(tempRoot, `${name}.store`));
  const projectId = 'benchmark-project';
  const missionId = 'benchmark-mission';
  try {
    await store.initProject(projectId, {summary: 'synthetic MemoryStore benchmark'});
    await store.startMission(projectId, missionId, {goal: 'compare storage adapters with identical local operations'});
    const samples = {append_event: [], recent_events: [], record_usage: [], checkpoint: [], context_bundle: []};
    for (let i = 0; i < 5; i++) {
      await store.appendEvent(projectId, missionId, 'benchmark_warmup', {index: i});
      await store.recentEvents(projectId, missionId, 50);
      await store.recordUsage(projectId, missionId, usageRecord(i, 'warmup'));
      await store.recordCheckpoint(projectId, missionId, {summary: `warmup checkpoint ${i}`});
      await store.contextBundleDetailed(projectId, missionId, 20_000);
    }
    const started = performance.now();
    for (let i = 0; i < iterations; i++) {
      await measure(samples.append_event, () => store.appendEvent(projectId, missionId, 'benchmark_event', {index: i, payload: 'x'.repeat(128)}));
      await measure(samples.recent_events, () => store.recentEvents(projectId, missionId, 50));
      await measure(samples.record_usage, () => store.recordUsage(projectId, missionId, usageRecord(i)));
      await measure(samples.checkpoint, () => store.recordCheckpoint(projectId, missionId, {summary: `checkpoint ${i}`}));
      await measure(samples.context_bundle, () => store.contextBundleDetailed(projectId, missionId, 20_000));
    }
    const workloadMs = performance.now() - started;
    await store.appendEvent(projectId, missionId, 'benchmark_snapshot_anchor', {boundary: 'committed before snapshot'});
    const snapshotStarted = performance.now();
    const snapshot = await store.exportSnapshot();
    const exportMs = performance.now() - snapshotStarted;
    await store.appendEvent(projectId, missionId, 'benchmark_after_snapshot', {boundary: 'committed after snapshot'});
    const snapshotBytes = Buffer.byteLength(JSON.stringify(snapshot));
    const entryCount = snapshot.payload?.entries?.length ?? null;
    const restoreMs = [];
    for (let i = 0; i < restoreRuns; i++) {
      const destination = createStore(path.join(tempRoot, `${name}-restore-${i}.store`));
      try {
        const restoreStarted = performance.now();
        await destination.importSnapshot(snapshot);
        const integrity = await destination.inspectIntegrity();
        restoreMs.push(performance.now() - restoreStarted);
        if (integrity.issues.length) throw new Error(`${name} restored snapshot failed integrity inspection`);
        const restoredTypes = (await destination.readJournal(projectId, missionId)).events.map(event => event.type);
        if (!restoredTypes.includes('benchmark_snapshot_anchor') || restoredTypes.includes('benchmark_after_snapshot')) {
          throw new Error(`${name} restored snapshot did not preserve the tested recovery-point boundary`);
        }
      } finally { destination.close?.(); }
    }
    const integrityStarted = performance.now();
    const integrity = await store.inspectIntegrity();
    const integrityMs = performance.now() - integrityStarted;
    if (integrity.issues.length) throw new Error(`${name} source failed integrity inspection`);
    return {
      workload: {
        iterations,
        warmup_operations: 25,
        measured_operations: iterations * Object.keys(samples).length,
        total_workload_ms: Number(workloadMs.toFixed(3)),
        operations_per_second: Number((iterations * Object.keys(samples).length * 1000 / workloadMs).toFixed(2)),
        latency: Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, summarize(values)]))
      },
      snapshot: {export_ms: Number(exportMs.toFixed(3)), bytes: snapshotBytes, entries: entryCount},
      restore: {runs: restoreRuns, import_and_integrity_ms: summarize(restoreMs)},
      recovery_point: {
        anchor_committed_before_snapshot_and_restored: true,
        later_committed_marker_excluded_from_snapshot: true,
        post_snapshot_committed_events_excluded: 1,
        recommended_backup_interval_seconds: 43_200,
        recommended_rpo_target_seconds: 86_400,
        recommended_rto_target_seconds: 3_600,
        objectives_status: `targets selected by Codex under the owner's explicit delegation; proposed for logical corruption/application migration only and not verified: no scheduled backup job, no representative 256 MiB run, and import latency excludes service return-to-ready`
      },
      integrity_inspection_ms: Number(integrityMs.toFixed(3))
    };
  } finally { store.close?.(); }
}

async function main() {
  const iterations = parseIterations(process.argv.slice(2));
  const major = Number(process.versions.node.split('.')[0]);
  const minor = Number(process.versions.node.split('.')[1]);
  if (!(major > 23 || (major === 23 && minor >= 4) || (major === 22 && minor >= 13))) {
    throw new Error('SQLite benchmark requires built-in node:sqlite (Node 22.13+, 23.4+, or 24+)');
  }
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-memory-benchmark-'));
  try {
    const report = {
      schema: 1,
      recorded_at: new Date().toISOString(),
      source_sha: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(),
      harness_sha256: createHash('sha256').update(await fs.readFile(fileURLToPath(import.meta.url))).digest('hex'),
      command: `npm run benchmark:memory-store -- --iterations=${iterations}`,
      package_version: packageVersion,
      environment: {node: process.version, platform: process.platform, arch: process.arch, os_release: os.release(), cpu_count: os.cpus().length},
      methodology: {
        adapters: ['filesystem', 'sqlite-wal-prototype'],
        workload: 'sequential append_event, recent_events, record_usage, checkpoint, and context_bundle operations; same synthetic inputs and iteration count per adapter',
        warmup_operations: 25,
        iterations,
        restore_runs: restoreRuns,
        durability: 'adapter defaults; filesystem durableWrites default and SQLite WAL synchronous=FULL',
        caveat: `single run, filesystem then SQLite, on one host; order can confound host load and cache effects; operation latency has ${iterations} samples per operation and restore latency ${restoreRuns} samples; synthetic snapshot-boundary check does not measure or validate the proposed RPO target or backup cadence; observations are exploratory, environment-specific, not cross-platform claims or release thresholds`
      },
      adapters: {}
    };
    report.adapters.filesystem = await benchmarkAdapter({
      name: 'filesystem', tempRoot, iterations,
      createStore: storeRoot => new ProjectMemory(storeRoot)
    });
    report.adapters.sqlite = await benchmarkAdapter({
      name: 'sqlite', tempRoot, iterations,
      createStore: storeRoot => new SQLiteMemory(storeRoot.endsWith('.store') ? `${storeRoot}.db` : storeRoot)
    });
    const output = `${JSON.stringify(report, null, 2)}\n`;
    const target = path.join(root, 'docs', 'MEMORY_STORE_BENCHMARK_BASELINE.json');
    await fs.writeFile(target, output, {encoding: 'utf8', flag: 'w'});
    process.stdout.write(`Benchmark result saved: ${path.relative(root, target)}\n`);
  } finally {
    await fs.rm(tempRoot, {recursive: true, force: true});
  }
}

main().catch(error => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
