import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {startAcpProcess} from '../src/acp-process.js';

const cwd = process.cwd();
const agentPath = path.join(cwd, 'test-fixtures', 'acp-sandbox-agent.mjs');
assert.equal(cwd, '/work/repo');
assert.equal(fs.existsSync('/source'), false, 'original workspace/source mounts must not be visible');
assert.ok(fs.existsSync(path.join(cwd, '.git', 'objects')));
assert.deepEqual(Object.keys(process.env).filter(name => /(?:API_KEY|TOKEN|SECRET|PASSWORD)/i.test(name)), [],
  'the container and ACP process must not receive credentials');
assert.throws(() => fs.writeFileSync('/etc/dz23-acp-fixture-probe', 'x'), {code: 'EROFS'},
  'container root filesystem must be read-only');
await assert.rejects(fetch('https://example.com', {signal: AbortSignal.timeout(2000)}),
  'fixture container must not have network access');

const updates = [];
const agent = await startAcpProcess({
  command: process.execPath,
  args: [agentPath],
  cwd,
  env: {HOME: '/tmp/dz23-acp-home', TMPDIR: '/tmp', PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', NODE_ENV: 'test'},
  startTimeoutMs: 10_000,
  closeTimeoutMs: 5_000,
  maxStdoutBytes: 64 * 1024,
  maxStderrBytes: 16 * 1024
});
let closed = false;
try {
  agent.session.on('update', update => updates.push(update));
  const initialized = await agent.initialize();
  assert.equal(initialized.protocolVersion, 1);
  const descendantStarted = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { agent.session.removeListener('update', onUpdate); reject(new Error('fixture descendant did not start')); }, 5000);
    const onUpdate = update => {
      const match = /^fixture descendant started: (\d+)$/.exec(update.content?.text || '');
      if (!match) return;
      clearTimeout(timer);
      agent.session.removeListener('update', onUpdate);
      resolve(Number(match[1]));
    };
    agent.session.on('update', onUpdate);
  });
  const sessionId = await agent.newSession({cwd});
  assert.equal(sessionId, 'dz23-sandbox-fixture-session');
  const descendantPid = await descendantStarted;
  assert.ok(Number.isSafeInteger(descendantPid) && descendantPid > 0);
  process.kill(descendantPid, 0);
  const descendantStat = fs.readFileSync(`/proc/${descendantPid}/stat`, 'utf8');
  const descendantStatClose = descendantStat.lastIndexOf(')');
  assert.notEqual(descendantStat.slice(descendantStatClose + 2, descendantStatClose + 3), 'Z', 'descendant must be running before close');
  const result = await agent.prompt('write fixture output', {timeoutMs: 10_000});
  assert.equal(result.stopReason, 'end_turn');
  assert.equal(fs.readFileSync(path.join(cwd, 'agent-output.txt'), 'utf8'), 'container-agent-change\n');
  const diff = execFileSync('git', ['diff', '--', 'agent-output.txt'], {cwd, encoding: 'utf8'});
  assert.match(diff, /container-agent-change/);

  const waitingUpdate = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { agent.session.removeListener('update', onUpdate); reject(new Error('fixture cancellation prompt did not start')); }, 5000);
    const onUpdate = update => {
      if (update.content?.text !== 'waiting for close cancellation') return;
      clearTimeout(timer);
      agent.session.removeListener('update', onUpdate);
      resolve();
    };
    agent.session.on('update', onUpdate);
  });
  // Attach a rejection handler immediately; close() intentionally settles an active prompt as closed.
  const pendingPrompt = agent.prompt('wait for close cancellation', {timeoutMs: 10_000})
    .then(value => ({value}), error => ({error}));
  await waitingUpdate;
  const close = await agent.close();
  closed = true;
  const promptOutcome = await pendingPrompt;
  assert.equal(promptOutcome.error?.code, 'acp_session_closed');
  assert.equal(close.sessionCancellationConfirmed, true);
  assert.equal(close.processTreeTerminationConfirmed, true);
  assert.ok(close.exitCode !== null || close.signal !== null);
  assert.equal(agent.state, 'closed');
  assert.equal(Number(fs.readFileSync('/tmp/acp-fixture-descendant.pid', 'utf8')), descendantPid);
  const descendantDeadline = Date.now() + 5000;
  let descendantAlive = true;
  while (descendantAlive && Date.now() < descendantDeadline) {
    try {
      process.kill(descendantPid, 0);
      // A terminated orphan can remain briefly as a zombie until the container init reaps it.
      try {
        const stat = fs.readFileSync(`/proc/${descendantPid}/stat`, 'utf8');
        const closeParen = stat.lastIndexOf(')');
        if (stat.slice(closeParen + 2, closeParen + 3) === 'Z') descendantAlive = false;
      } catch (error) { if (error.code === 'ENOENT') descendantAlive = false; else throw error; }
    } catch (error) {
      if (error.code === 'ESRCH') descendantAlive = false;
      else throw error;
    }
    if (descendantAlive) await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal(descendantAlive, false, `ACP descendant ${descendantPid} must stop after close`);

  console.log(`ACP_SANDBOX_FIXTURE=PASS ${JSON.stringify({
    protocolVersion: initialized.protocolVersion,
    isolatedWorkspace: cwd,
    mcpServers: 0,
    network: 'none',
    credentialsPassed: false,
    diffSha256: createHash('sha256').update(diff).digest('hex'),
    updateCount: updates.length,
    sessionCancellationConfirmed: close.sessionCancellationConfirmed,
    processTreeTerminationConfirmed: close.processTreeTerminationConfirmed,
    descendantTerminationConfirmed: !descendantAlive,
    exitCode: close.exitCode,
    signal: close.signal
  })}`);
} finally {
  if (!closed) await agent.close().catch(() => {});
}
