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
  assert.throws(() => workspace.read('jump/public.txt', 4096), 'directory symlink or junction is not followed for ordinary names');
  assert.throws(() => workspace.list('jump', 32), 'directory symlink or junction cannot be listed');
  assert.throws(() => workspace.read('plain.txt', 1), 'read byte limit is enforced');
  assert.throws(() => workspace.read('linked.txt', 4096), 'file with an outside hardlink is rejected');
  assert.throws(() => new WorkspaceRoot(path.join(path.dirname(third), 'root-alias')), 'symlinked workspace root is rejected');
  process.env.DZ23_WORKSPACE_BACKEND = 'native';
  process.env.DZ23_WORKSPACE_NATIVE_ADDON = path.resolve(second);
  const {readWorkspace, searchWorkspace, gitReadonly} = await import('../../src/workspace.js');
  const cfg = {workspaceRoots: [third], workspaceMaxEntries: 32, workspaceMaxFileBytes: 4096,
    workspaceMaxFiles: 100, workspaceMaxLineChars: 200, workspaceMaxOutputChars: 4096,
    workspaceCommandTimeoutMs: 1000};
  delete process.env.DZ23_WORKSPACE_NATIVE_ADDON;
  await assert.rejects(() => readWorkspace(cfg, {workspace: third, path: 'plain.txt'}), error => error.code === 'workspace_backend_unavailable');
  process.env.DZ23_WORKSPACE_BACKEND = 'native-typo';
  await assert.rejects(() => readWorkspace(cfg, {workspace: third, path: 'plain.txt'}), error => error.code === 'workspace_backend_unavailable');
  process.env.DZ23_WORKSPACE_BACKEND = 'native';
  process.env.DZ23_WORKSPACE_NATIVE_ADDON = path.resolve(second);
  assert.equal((await readWorkspace(cfg, {workspace: third, path: 'plain.txt'})).content, 'inside-marker');
  assert.ok((await readWorkspace(cfg, {workspace: third})).entries.some(entry => entry.name === 'inside'));
  await assert.rejects(() => searchWorkspace(cfg, {workspace: third, query: 'nested-inside-marker'}), error => error.code === 'workspace_denied');
  await assert.rejects(() => readWorkspace(cfg, {workspace: third, path: 'jump/public.txt'}));
  await assert.rejects(() => readWorkspace(cfg, {workspace: third, path: 'jump'}));
  await assert.rejects(() => readWorkspace(cfg, {workspace: third, path: 'linked.txt'}));
  fs.unlinkSync(path.join(third, 'linked.txt'));
  assert.ok((await searchWorkspace(cfg, {workspace: third, query: 'nested-inside-marker'})).results.some(hit => hit.path === path.join('inside', 'inside-marker.txt')));
  assert.equal((await searchWorkspace(cfg, {workspace: third, query: 'outside-marker'})).results.length, 0);
  assert.equal((await searchWorkspace(cfg, {workspace: third, query: 'outside-public-marker'})).results.length, 0);
  await assert.rejects(() => gitReadonly(cfg, {workspace: third}), error => error.code === 'workspace_backend_unsupported');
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
  fs.writeFileSync(path.join(outsideDir, 'public.txt'), 'outside-public-marker');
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
