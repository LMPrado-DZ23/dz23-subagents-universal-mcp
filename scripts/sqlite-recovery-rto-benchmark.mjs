#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {SCHEMA_VERSIONS} from '../src/constants.js';
import {SQLiteMemory} from '../src/sqlite-memory.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const packageVersion = require('../package.json').version;
const MIB = 1024 * 1024;
const TARGET_BYTES = 256 * MIB;
const DEFAULTS = Object.freeze({eventCount: 4050, payloadBytes: 65_000});

function parseArgs(args) {
  const options = {...DEFAULTS};
  if (args.some(value => value === '--help' || value === '-h')) {
    process.stdout.write('Usage: npm run benchmark:recovery-rto [-- --event-count=1..5000 --payload-bytes=1..65000]\n');
    process.exit(0);
  }
  for (const arg of args) {
    const match = /^(--event-count|--payload-bytes)=(\d+)$/.exec(arg);
    if (!match) throw new TypeError(`Unsupported argument: ${arg}`);
    const value = Number(match[2]);
    if (match[1] === '--event-count') options.eventCount = value;
    else options.payloadBytes = value;
  }
  if (!Number.isInteger(options.eventCount) || options.eventCount < 1 || options.eventCount > 5000) throw new TypeError('--event-count must be from 1 to 5000');
  if (!Number.isInteger(options.payloadBytes) || options.payloadBytes < 1 || options.payloadBytes > 65_000) throw new TypeError('--payload-bytes must be from 1 to 65000');
  return options;
}

function elapsed(started) { return Number((performance.now() - started).toFixed(3)); }

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const version = process.versions.node.split('.').map(Number);
  if (!(version[0] > 23 || (version[0] === 23 && version[1] >= 4) || (version[0] === 22 && version[1] >= 13))) {
    throw new Error('Recovery benchmark requires built-in node:sqlite (Node 22.13+, 23.4+, or 24+)');
  }

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-recovery-rto-'));
  const sourceFile = path.join(tempRoot, 'source.sqlite');
  const backupFile = path.join(tempRoot, 'verified-backup.sqlite');
  const restoredFile = path.join(tempRoot, 'restored.sqlite');
  let source;
  let restored;
  try {
    source = new SQLiteMemory(sourceFile);
    const projectId = 'recovery-benchmark';
    const missionId = 'synthetic-256mib';
    await source.initProject(projectId, {summary: 'synthetic event-heavy recovery benchmark'});
    await source.startMission(projectId, missionId, {goal: 'measure verified SQLite restore to store-ready'});

    const payload = 'x'.repeat(options.payloadBytes);
    const insertEvent = source.db.prepare('INSERT INTO events(project_id, mission_id, sequence, data) VALUES (?, ?, ?, ?)');
    const seedStarted = performance.now();
    source.transaction(() => {
      for (let index = 1; index <= options.eventCount; index++) {
        const event = {schema: SCHEMA_VERSIONS.event, seq: index, id: `recovery-benchmark-${index}`, ts: '2026-12-10T12:00:00.000Z',
          type: 'synthetic_payload', payload: {data: payload}};
        insertEvent.run(projectId, missionId, index, JSON.stringify(event));
      }
    });
    const seedMs = elapsed(seedStarted);
    await source.appendEvent(projectId, missionId, 'recovery_point_anchor', {marker: 'committed before backup'});
    const checkpoint = source.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    if (checkpoint.busy) throw new Error('Could not checkpoint the synthetic source before measurement');
    const sourceBytes = (await fs.stat(sourceFile)).size;
    if (options.eventCount === DEFAULTS.eventCount && options.payloadBytes === DEFAULTS.payloadBytes &&
        (sourceBytes < 250 * MIB || sourceBytes > TARGET_BYTES)) {
      throw new Error(`Default fixture database is outside the target 250-256 MiB range: ${sourceBytes} bytes`);
    }

    const backupStarted = performance.now();
    const backup = await source.backupTo(backupFile);
    const backupMs = elapsed(backupStarted);
    if (!backup.verified || backup.bytes !== (await fs.stat(backupFile)).size) throw new Error('SQLite backup was not verified or its byte count changed');
    await source.appendEvent(projectId, missionId, 'after_backup_marker', {marker: 'must not appear in restored copy'});

    const restoreStarted = performance.now();
    const restore = await SQLiteMemory.restoreBackupTo(backupFile, restoredFile);
    const restoreAndIntegrityMs = elapsed(restoreStarted);
    const readyStarted = performance.now();
    restored = new SQLiteMemory(restoredFile);
    const project = await restored.getProject(projectId);
    const mission = await restored.getMission(projectId, missionId);
    const markers = (await restored.readJournal(projectId, missionId, 10)).events.map(event => event.type);
    const readyProbeMs = elapsed(readyStarted);
    if (!project || mission?.goal !== 'measure verified SQLite restore to store-ready' ||
        !markers.includes('recovery_point_anchor') || markers.includes('after_backup_marker')) {
      throw new Error('Restored database did not pass the store-ready or recovery-point probe');
    }
    const rtoMs = Number((restoreAndIntegrityMs + readyProbeMs).toFixed(3));
    const report = {
      schema: 1,
      recorded_at: new Date().toISOString(),
      source_sha: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(),
      harness_sha256: createHash('sha256').update(await fs.readFile(fileURLToPath(import.meta.url))).digest('hex'),
      command: options.eventCount === DEFAULTS.eventCount && options.payloadBytes === DEFAULTS.payloadBytes
        ? 'npm run benchmark:recovery-rto'
        : `npm run benchmark:recovery-rto -- --event-count=${options.eventCount} --payload-bytes=${options.payloadBytes}`,
      package_version: packageVersion,
      environment: {node: process.version, platform: process.platform, arch: process.arch, os_release: os.release(), cpu_count: os.cpus().length},
      methodology: {
        adapter: 'sqlite-wal-prototype',
        synthetic_profile: 'one valid project and mission with schema-valid large event records inserted in one committed transaction',
        events: options.eventCount,
        payload_bytes_per_event: options.payloadBytes,
        source_size_bytes: sourceBytes,
        target_size_bytes: TARGET_BYTES,
        backup_restore_paths: 'SQLite VACUUM INTO backupTo; restoreBackupTo into a distinct file; integrity, foreign-key, and semantic inspection; reopen SQLiteMemory and read project, mission and recovery-point journal markers',
        rto_definition: 'restoreBackupTo duration including integrity validation, plus reopening SQLiteMemory and a bounded project/mission/journal read probe; excludes MCP server/process startup and HTTP readiness',
        limitations: 'one local Windows x64 host run on Node 26.13.1; synthetic event-heavy profile; no power-loss or device-loss simulation; no MCP server or HTTP health-check startup; backup cadence and RPO window are not measured; observed duration is not a service guarantee'
      },
      result: {
        fixture_build_ms: seedMs,
        source_database_bytes: sourceBytes,
        backup_ms: backupMs,
        backup_bytes: backup.bytes,
        backup_verified: backup.verified,
        backup_sha256: backup.sha256,
        restore_and_integrity_ms: restoreAndIntegrityMs,
        semantic_inspection_issues: restore.validation?.inspection_issues ?? null,
        store_ready_probe_ms: readyProbeMs,
        observed_rto_ms: rtoMs,
        target_rto_ms: 3_600_000,
        target_met_in_this_run: rtoMs <= 3_600_000,
        recovery_point_anchor_restored: true,
        post_backup_marker_excluded: true,
        proposed_rpo_seconds: 86_400,
        rpo_status: 'NOT_MEASURED: no scheduled verified-backup cadence or fault-injection workload'
      }
    };
    const reportPath = path.join(root, 'docs', 'MEMORY_STORE_RECOVERY_RTO.json');
    await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    process.stdout.write(`Recovery RTO report saved: ${path.relative(root, reportPath)}\n`);
    process.stdout.write(`${JSON.stringify(report.result)}\n`);
  } finally {
    restored?.close();
    source?.close();
    await fs.rm(tempRoot, {recursive: true, force: true});
  }
}

main().catch(error => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
