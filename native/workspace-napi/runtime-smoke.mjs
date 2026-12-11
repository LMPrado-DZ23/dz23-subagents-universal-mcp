import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(import.meta.url);
const [first, second, third] = process.argv.slice(2);

if (first === '--worker') {
  const require = createRequire(import.meta.url);
  const {WorkspaceRoot} = require(path.resolve(second));
  assert.equal(typeof WorkspaceRoot, 'function', 'N-API exports WorkspaceRoot');
  const workspace = new WorkspaceRoot(third);
  assert.equal(workspace.read('plain.txt', 64).toString(), 'inside-marker');
  assert.ok(workspace.list('', 32).some(entry => entry.name === 'plain.txt'));
  assert.ok(workspace.list('inside', 32).some(entry => entry.name === 'inside-marker.txt'));
  assert.throws(() => workspace.read('../outside/outside-secret.txt', 4096), 'parent traversal is rejected');
  assert.throws(() => workspace.read('jump/outside-secret.txt', 4096), 'directory symlink or junction is not followed');
  assert.throws(() => workspace.list('jump', 32), 'directory symlink or junction cannot be listed');
  assert.throws(() => workspace.read('plain.txt', 1), 'read byte limit is enforced');
  assert.throws(() => workspace.read('linked.txt', 4096), 'file with an outside hardlink is rejected');
  assert.throws(() => new WorkspaceRoot(path.join(path.dirname(third), 'root-alias')), 'symlinked workspace root is rejected');
  console.log('NAPI_WORKSPACE_SMOKE=PASS read=list traversal=deny symlink=deny hardlink=deny size_limit=deny root_symlink=deny');
} else {
  const addonPath = first;
  assert.ok(addonPath, 'usage: node runtime-smoke.mjs <loadable-addon.node>');
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'dz23-napi-runtime-'));
  const rootDir = path.join(fixture, 'root');
  const outsideDir = path.join(fixture, 'outside');
  fs.mkdirSync(rootDir);
  fs.mkdirSync(path.join(rootDir, 'inside'));
  fs.mkdirSync(outsideDir);
  fs.writeFileSync(path.join(rootDir, 'plain.txt'), 'inside-marker');
  fs.writeFileSync(path.join(rootDir, 'inside', 'inside-marker.txt'), 'nested-inside-marker');
  fs.writeFileSync(path.join(rootDir, 'linked.txt'), 'linked-marker');
  fs.writeFileSync(path.join(outsideDir, 'outside-secret.txt'), 'outside-marker');
  fs.linkSync(path.join(rootDir, 'linked.txt'), path.join(outsideDir, 'linked-alias.txt'));
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(outsideDir, path.join(rootDir, 'jump'), linkType);
  fs.symlinkSync(outsideDir, path.join(fixture, 'root-alias'), linkType);
  try {
    execFileSync(process.execPath, [script, '--worker', path.resolve(addonPath), rootDir], {stdio: 'inherit'});
  } finally {
    // Run cleanup only after the worker exits and its pinned root handles are closed.
    fs.rmSync(fixture, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  }
}
