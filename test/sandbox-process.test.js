import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {runSandboxProcess} from '../src/sandbox-process.js';

const windowsAddonUnavailable = process.platform === 'win32' && !process.env.DZ23_WINDOWS_JOB_ADDON_PATH;
if (windowsAddonUnavailable && process.env.GITHUB_ACTIONS === 'true') {
  throw new Error('Windows sandbox process tests require DZ23_WINDOWS_JOB_ADDON_PATH in CI');
}
const windowsRuntimeOptions = windowsAddonUnavailable
  ? {skip: 'Windows Job Object addon is not built in this local environment'}
  : {};

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-sandbox-process-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const home = path.join(root, 'home');
  await fs.mkdir(home);
  return {root, home};
}

function commandFor(script) {
  return `node "${script}"`;
}

async function assertProcessGone(pid) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    try { process.kill(pid, 0); }
    catch (error) { if (error.code === 'ESRCH') return; throw error; }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.fail(`descendant process ${pid} remained alive after sandbox completion`);
}

test('sandbox refuses commands absent from the server allowlist before starting a process', async t => {
  const {root, home} = await fixture(t);
  await assert.rejects(runSandboxProcess({sandboxCommands: ['node safe.js']}, {
    command: 'node untrusted.js', work: root, home, timeoutMs: 1000
  }), error => error?.code === 'command_not_allowed');
});

test('POSIX sandbox cleanup waits for descendants after the command root exits', {skip: process.platform === 'win32'}, async t => {
  const {root, home} = await fixture(t);
  const pidFile = path.join(root, 'descendant.pid');
  const script = path.join(root, 'spawn-descendant.js');
  await fs.writeFile(script, [
    "const {spawn}=require('node:child_process');",
    "const fs=require('node:fs');",
    "const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});",
    `fs.writeFileSync(${JSON.stringify(pidFile)},String(child.pid));`,
    'child.unref();'
  ].join('\n'));

  const command = commandFor(script);
  const result = await runSandboxProcess({sandboxMaxOutputChars: 1024, sandboxCommands: [command]}, {
    command, work: root, home, timeoutMs: 5000
  });

  assert.equal(result.exit_code, 0);
  assert.equal(result.termination_failed, false);
  await assertProcessGone(Number(await fs.readFile(pidFile, 'utf8')));
});

test('sandbox stops a process tree when cumulative output exceeds the configured cap', windowsRuntimeOptions, async t => {
  const {root, home} = await fixture(t);
  const scriptDir = path.join(root, 'script path with spaces');
  await fs.mkdir(scriptDir);
  const script = path.join(scriptDir, 'overflow.js');
  await fs.writeFile(script, "process.stdout.write('x'.repeat(100_000)); setInterval(()=>{},1000);\n");

  const command = commandFor(script);
  const result = await runSandboxProcess({sandboxMaxOutputChars: 1024, sandboxCommands: [command]}, {
    command, work: root, home, timeoutMs: 10_000
  });

  assert.equal(result.output_limit_exceeded, true, JSON.stringify(result));
  assert.equal(result.timed_out, false);
  assert.equal(result.termination_failed, false, JSON.stringify(result));
  assert.ok(result.stdout.length <= 1024);
});
