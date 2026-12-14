import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {startAcpProcess} from '../src/acp-process.js';

async function fixtureDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-acp-process-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

function launchOptions(cwd, code, overrides = {}) {
  return {
    command: process.execPath,
    args: ['-e', code],
    cwd,
    env: {NODE_ENV: 'test'},
    startTimeoutMs: 5000,
    closeTimeoutMs: 5000,
    ...overrides
  };
}

test('ACP stdio process completes a v1 session with stderr isolated from protocol output', async t => {
  const cwd = await fixtureDir(t);
  const code = `
    const readline = require('node:readline');
    const input = readline.createInterface({input: process.stdin});
    const send = message => process.stdout.write(JSON.stringify(message) + '\\n');
    process.stderr.write('fixture diagnostic only\\n');
    input.on('line', line => {
      const request = JSON.parse(line);
      if (request.method === 'initialize') send({jsonrpc:'2.0', id:request.id, result:{protocolVersion:1, agentCapabilities:{}}});
      else if (request.method === 'session/new') send({jsonrpc:'2.0', id:request.id, result:{sessionId:'fixture-session'}});
      else if (request.method === 'session/prompt') {
        send({jsonrpc:'2.0', method:'session/update', params:{sessionId:'fixture-session', update:{sessionUpdate:'agent_message_chunk', content:{type:'text', text:'fixture response'}}}});
        send({jsonrpc:'2.0', id:request.id, result:{stopReason:'end_turn'}});
      }
    });
  `;
  const agent = await startAcpProcess(launchOptions(cwd, code, {terminateTree: async child => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, 'close');
    return true;
  }}));
  t.after(() => agent.close().catch(() => {}));
  const updates = [];
  agent.session.on('update', update => updates.push(update));
  await agent.initialize();
  await agent.newSession({cwd});
  const result = await agent.prompt('Respond with fixture data');
  assert.equal(result.stopReason, 'end_turn');
  assert.equal(updates.length, 1);
  assert.equal(updates[0].content.text, 'fixture response');
  assert.ok(agent.stats.stdoutBytes > 0);
  assert.ok(agent.stats.stderrBytes > 0);
  assert.equal(agent.stats.stderrTruncated, false);
  const closed = await agent.close();
  assert.ok(closed.exitCode !== null || closed.signal !== null);
});

test('ACP process reports unconfirmed prompt cancellation after confirming process-tree termination', async t => {
  const cwd = await fixtureDir(t);
  const code = `
    const readline = require('node:readline');
    const input = readline.createInterface({input: process.stdin});
    const send = message => process.stdout.write(JSON.stringify(message) + '\\n');
    input.on('line', line => {
      const request = JSON.parse(line);
      if (request.method === 'initialize') send({jsonrpc:'2.0', id:request.id, result:{protocolVersion:1}});
      else if (request.method === 'session/new') send({jsonrpc:'2.0', id:request.id, result:{sessionId:'unconfirmed-session'}});
      else if (request.method === 'session/cancel') { /* intentionally no prompt response */ }
    });
  `;
  const agent = await startAcpProcess(launchOptions(cwd, code, {terminateTree: async child => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, 'close');
    return true;
  }}));
  t.after(() => agent.close().catch(() => {}));
  await agent.initialize();
  await agent.newSession({cwd});
  const prompt = agent.prompt('Wait for cancellation that never comes');
  const rejectedPrompt = assert.rejects(prompt, error => error.code === 'ABORT_ERR');
  await new Promise(resolve => setTimeout(resolve, 20));
  const closed = await agent.close();
  await rejectedPrompt;
  assert.equal(closed.sessionCancellationConfirmed, false);
  assert.equal(closed.processTreeTerminationConfirmed, true);
});

test('ACP process tree is still terminated when a session close listener throws', async t => {
  const cwd = await fixtureDir(t);
  let terminationCalls = 0;
  const code = `
    const readline = require('node:readline');
    const input = readline.createInterface({input: process.stdin});
    const send = message => process.stdout.write(JSON.stringify(message) + '\\n');
    input.on('line', line => {
      const request = JSON.parse(line);
      if (request.method === 'initialize') send({jsonrpc:'2.0', id:request.id, result:{protocolVersion:1}});
      else if (request.method === 'session/new') send({jsonrpc:'2.0', id:request.id, result:{sessionId:'listener-failure-session'}});
      else if (request.method === 'session/cancel') { /* intentionally remain active */ }
    });
  `;
  const agent = await startAcpProcess(launchOptions(cwd, code, {terminateTree: async child => {
    terminationCalls++;
    if (child.exitCode === null && child.signalCode === null) child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, 'close');
    return true;
  }}));
  t.after(() => agent.close().catch(() => {}));
  await agent.initialize();
  await agent.newSession({cwd});
  const prompt = agent.prompt('Close despite a faulty event consumer');
  const rejectedPrompt = assert.rejects(prompt, error => error.code === 'ABORT_ERR' || error.code === 'acp_process_exited');
  await new Promise(resolve => setTimeout(resolve, 20));
  agent.session.once('close', () => { throw new Error('consumer listener failed'); });
  await assert.rejects(agent.close(), error => error.code === 'acp_close_listener_error'
    && error.closeResult?.cancelConfirmed === false);
  await rejectedPrompt;
  assert.equal(terminationCalls, 1);
  assert.equal(agent.exited, true);
});

test('ACP process is terminated when stdout crosses the cumulative output limit', async t => {
  const cwd = await fixtureDir(t);
  const code = `process.stdout.write('x'.repeat(4096)); setInterval(() => {}, 1000);`;
  // This test isolates the launcher's output-limit response. Process-tree policy
  // is exercised separately through process-tree tests and the POSIX descendant case.
  const agent = await startAcpProcess(launchOptions(cwd, code, {maxStdoutBytes: 128,
    terminateTree: async child => { if (child.exitCode === null && child.signalCode === null) child.kill(); return true; }}));
  t.after(() => agent.close().catch(() => {}));
  await once(agent.session, 'close');
  assert.ok(agent.stats.stdoutBytes > 128);
  await assert.rejects(agent.close(), error => error.code === 'acp_process_output_limit');
});

test('ACP close still requests process-tree cleanup after the root process exited', async t => {
  const cwd = await fixtureDir(t);
  const calls = [];
  const agent = await startAcpProcess(launchOptions(cwd, 'process.exit(0);', {
    terminateTree: async (child, options) => { calls.push({pid: child.pid, exitCode: child.exitCode, options}); return true; }
  }));
  t.after(() => agent.close().catch(() => {}));
  await once(agent.session, 'close');
  assert.equal(agent.exited, true);
  const closed = await agent.close();
  assert.equal(closed.exitCode, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.allowExitedRoot, true);
});

test('POSIX process-group cleanup kills descendants after the root process exits', {
  skip: process.platform === 'win32' ? 'Windows requires a Job Object launcher to prove descendant cleanup after root exit' : false
}, async t => {
  const cwd = await fixtureDir(t);
  const pidFile = path.join(cwd, 'grandchild.pid');
  const code = `
    const fs = require('node:fs');
    const {spawn} = require('node:child_process');
    const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {stdio:'ignore'});
    fs.writeFileSync(${JSON.stringify(pidFile)}, String(grandchild.pid));
    process.exit(0);
  `;
  const agent = await startAcpProcess(launchOptions(cwd, code));
  let grandchildPid;
  t.after(async () => {
    if (grandchildPid) { try { process.kill(grandchildPid, 'SIGKILL'); } catch {} }
    await agent.close().catch(() => {});
  });
  await once(agent.session, 'close');
  grandchildPid = Number(await fs.readFile(pidFile, 'utf8'));
  assert.ok(Number.isSafeInteger(grandchildPid) && grandchildPid > 0);
  await agent.close();
  const deadline = Date.now() + 5000;
  let alive = true;
  while (alive && Date.now() < deadline) {
    try { process.kill(grandchildPid, 0); await new Promise(resolve => setTimeout(resolve, 25)); }
    catch (error) { if (error.code === 'ESRCH') alive = false; else throw error; }
  }
  assert.equal(alive, false, `descendant ${grandchildPid} should be gone after process-group cleanup`);
});

test('ACP process validates its command, working directory and explicit environment', async t => {
  const cwd = await fixtureDir(t);
  const valid = launchOptions(cwd, 'process.exit(0)');
  await assert.rejects(startAcpProcess({...valid, command: 'node'}), /absolute executable path/);
  await assert.rejects(startAcpProcess({...valid, args: ['bad\0arg']}), /without NUL bytes/);
  await assert.rejects(startAcpProcess({...valid, cwd: 'relative'}), /absolute path/);
  await assert.rejects(startAcpProcess({...valid, env: null}), /explicit environment object/);
  await assert.rejects(startAcpProcess({...valid, readTextFile: true}), /readTextFile/);
});

test('ACP process reports a real spawn failure', async t => {
  const cwd = await fixtureDir(t);
  await assert.rejects(startAcpProcess(launchOptions(cwd, '', {command: path.join(cwd, 'missing-executable')})),
    error => error.code === 'acp_process_spawn_failed');
});
