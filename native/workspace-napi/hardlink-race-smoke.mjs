import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';

const [addonArg, gateArg] = process.argv.slice(2);
assert.ok(addonArg && gateArg, 'usage: hardlink-race-smoke.mjs <addon.node> <gate.so>');
const addon = path.resolve(addonArg);
const gate = path.resolve(gateArg);
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'dz23-hardlink-gate-'));
const root = path.join(fixture, 'workspace');
const outside = path.join(fixture, 'outside');
fs.mkdirSync(root);
fs.mkdirSync(outside);
const outsideFile = path.join(outside, 'source.txt');
const workspaceFile = path.join(root, 'linked.txt');
const socketPath = path.join(fixture, 'gate.sock');
const marker = 'OUTSIDE_ONLY_SYNTHETIC_MARKER';
fs.writeFileSync(outsideFile, marker);
fs.linkSync(outsideFile, workspaceFile);

const server = net.createServer();
let socketReady;
const ready = new Promise((resolve, reject) => { socketReady = {resolve, reject}; });
server.on('connection', socket => {
  let released = false;
  socket.on('data', bytes => {
    if (released || bytes[0] !== 0x52) return;
    released = true;
    try {
      fs.unlinkSync(outsideFile);
      socket.write('G');
      socketReady.resolve();
    } catch (error) {
      socketReady.reject(error);
      socket.destroy(error);
    }
  });
});
server.on('error', error => socketReady.reject(error));

let child;
try {
  await new Promise((resolve, reject) => server.listen(socketPath, error => error ? reject(error) : resolve()));
  child = spawn(process.execPath, [fileURLToPath(new URL('./hardlink-race-reader.mjs', import.meta.url)), addon, root], {
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      TMPDIR: os.tmpdir(),
      LD_PRELOAD: gate,
      DZ23_HARDLINK_GATE_TARGET: workspaceFile,
      DZ23_HARDLINK_GATE_SOCKET: socketPath
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const exitPromise = once(child, 'exit');
  let timeoutId;
  const timeout = new Promise((resolve, reject) => {
    timeoutId = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('N-API hardlink race probe timed out'));
    }, 15_000);
  });
  const [exit] = await Promise.race([Promise.all([exitPromise, ready]), timeout]);
  clearTimeout(timeoutId);
  assert.equal(exit[0], 0, `N-API reader failed (${exit[1]}): ${stderr}`);
  assert.deepEqual(JSON.parse(stdout), {content: marker}, 'open handle read the synthetic file after its external alias was removed');
  assert.equal(fs.existsSync(outsideFile), false, 'external source name was removed while the N-API file handle was open');
  console.log('NAPI_LINUX_HARDLINK_PROVENANCE=REPRODUCED external_alias_removed_after_open path_authorization_allowed_current_root_entry=1');
} finally {
  if (child && child.exitCode === null) child.kill('SIGKILL');
  await new Promise(resolve => server.close(() => resolve()));
  fs.rmSync(fixture, {recursive: true, force: true});
}
