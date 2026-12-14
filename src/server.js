import {config} from './config.js';
import {createMemoryStore} from './memory-store-factory.js';
import {Router} from './core.js';
import {createMcpHandler} from './mcp.js';
import {createRpcProcessor} from './rpc.js';
import {startHttp, httpSecurityProblem, unauthenticatedHttpProblem} from './http.js';
import {parseTarget} from './providers.js';
import {createDefaultProviderAdapter} from './provider-adapter.js';
import {startStdio} from './stdio.js';
import {ConfigError} from './errors.js';
import {createLogger} from './logger.js';
import {Metrics} from './metrics.js';
import {SERVER_VERSION, SUPPORTED_PROTOCOL_VERSIONS} from './constants.js';
import {assertMemoryStore, assertMemoryStoreMaintenance} from './memory-store.js';
import {startMemoryBackupScheduler} from './memory-backup-scheduler.js';
import {recoverAutomaticMemoryBackupErasures} from './memory-erasure-backups.js';
import {clearRecoveredMemoryErasureGuards} from './memory-erasure-guard.js';
import {recoverConfirmedMemoryErasures} from './memory-erasure-recovery.js';
import {startMissionQueueWorker} from './mission-manager.js';

const EX_CONFIG = 78;

/** Start the MCP server on stdio (default) or HTTP (--http). */
export async function serve(argv = []) {
  let cfg;
  try {
    cfg = config();
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    process.stderr.write(`${JSON.stringify({ts: new Date().toISOString(), level: 'error', event: 'config_invalid', message: error.message})}\n`);
    process.exit(EX_CONFIG);
  }

  const logger = createLogger({level: cfg.logLevel});
  logger.addSecrets([cfg.token]);
  for (const issue of cfg.configIssues) logger[issue.level === 'error' ? 'error' : 'warn']('config_issue', issue);
  if (cfg.configIssues.some(issue => issue.level === 'error')) {
    logger.error('config_invalid', {message: 'fix the configuration errors above before starting; run: dz23-subagents config validate'});
    process.exit(EX_CONFIG);
  }
  const metrics = new Metrics();
  const memory = await createMemoryStore(cfg, {logger});
  assertMemoryStore(memory);
  assertMemoryStoreMaintenance(memory);
  const backupErasures = await recoverAutomaticMemoryBackupErasures(cfg.memoryBackupDir);
  if (backupErasures.recovered) logger.warn('memory_backup_erasure_recovered', {count: backupErasures.recovered});
  const recoveredErasures = await memory.recoverErasures();
  if (recoveredErasures.length) logger.warn('memory_erasure_recovered', {count: recoveredErasures.length});
  const confirmedErasures = await recoverConfirmedMemoryErasures(memory, cfg.memoryBackupDir);
  if (confirmedErasures.recovered) logger.warn('memory_confirmed_erasure_recovered', {count: confirmedErasures.recovered});
  const recoveredGuards = await clearRecoveredMemoryErasureGuards(memory);
  if (recoveredGuards) logger.warn('memory_erasure_guards_recovered', {count: recoveredGuards});
  let router;
  try {
    // Provider registry problems (bad base URL, unreadable secret file, unknown rotation provider) are configuration errors.
    const providerAdapter = createDefaultProviderAdapter();
    router = new Router(cfg, memory, {providerAdapter, logger, metrics});
    for (const entry of cfg.rotation) parseTarget(entry, providerAdapter.registry);
  } catch (error) {
    logger.error('config_invalid', {message: `invalid provider configuration: ${String(error?.message).slice(0, 200)}; run: dz23-subagents config validate`});
    process.exit(EX_CONFIG);
  }
  const handler = createMcpHandler(router, memory, {logger, metrics});
  let server = null;
  let stdio = null;

  if (argv.includes('--http')) {
    if (!cfg.allowHttp) {
      logger.error('http_disabled', {message: 'set DZ23_ALLOW_HTTP=true only after configuring authentication'});
      process.exit(EX_CONFIG);
    }
    const problem = httpSecurityProblem(cfg) || unauthenticatedHttpProblem(cfg) || (cfg.token && cfg.token.length < 32 ? 'HTTP bearer tokens must have at least 32 characters' : null);
    if (problem) {
      logger.error('config_invalid', {message: problem});
      process.exit(EX_CONFIG);
    }
    try {
      server = await startHttp(cfg, router, memory, handler, {logger, metrics});
    } catch (error) {
      logger.error('http_start_failed', {error_name: error?.name, code: error?.code});
      process.exit(1);
    }
    metrics.gauge('http_inflight', () => server.inflight());
    logger.info('server_started', {transport: 'http', host: cfg.host, port: server.address().port, version: SERVER_VERSION, protocol_versions: SUPPORTED_PROTOCOL_VERSIONS, auth_mode: cfg.authMode});
  } else {
    stdio = startStdio({processMessage: createRpcProcessor(handler, {logger}), maxFrameBytes: cfg.maxStdioFrameBytes, maxInflight: cfg.stdioMaxInflight, logger});
    logger.info('server_started', {transport: 'stdio', version: SERVER_VERSION, protocol_versions: SUPPORTED_PROTOCOL_VERSIONS});
  }
  const missionQueueWorker = startMissionQueueWorker({router, memory}, {logger});
  const backupScheduler = startMemoryBackupScheduler({memory, directory: cfg.memoryBackupDir,
    intervalMs: cfg.memoryBackupIntervalMs, logger, metrics});

  let stopping = false;
  const shutdown = async signal => {
    if (stopping) return;
    stopping = true;
    logger.info('shutdown_started', {signal, grace_ms: cfg.shutdownGraceMs});
    // Allow the five-second bounded backup shutdown to finish after transport drain.
    const hardStop = setTimeout(() => process.exit(1), cfg.shutdownGraceMs + 7000);
    hardStop.unref();
    try {
      await missionQueueWorker.stop();
      if (server) await server.shutdown(cfg.shutdownGraceMs);
      else if (stdio) {
        // Stop paid work first; cancelled calls settle their usage records while idle() waits within the grace period.
        stdio.abortAll();
        await Promise.race([stdio.idle(), new Promise(resolve => setTimeout(resolve, cfg.shutdownGraceMs).unref())]);
      }
      await backupScheduler.stop();
    } finally {
      memory.close?.();
      logger.info('shutdown_completed', {signal});
      process.exit(0);
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { shutdown(signal); });
}
