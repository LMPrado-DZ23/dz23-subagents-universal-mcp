import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {resolveCliLaunch} from '../src/cli-providers.js';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-cli-shim-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  return root;
}

test('Windows npm JavaScript shims resolve to Node with argv preserved and no shell', async t => {
  const root = await fixture(t);
  const packageBin = path.join(root, 'node_modules', '@vendor', 'agent', 'bin');
  await fs.mkdir(packageBin, {recursive: true});
  const entry = path.join(packageBin, 'agent.js');
  await fs.writeFile(entry, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));');
  const shim = path.join(root, 'agent.cmd');
  await fs.writeFile(shim, [
    '@ECHO off',
    'GOTO start',
    ':start',
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@vendor\\agent\\bin\\agent.js" %*',
    ''
  ].join('\r\n'));

  const args = ['space value', 'semi;colon', '$(not-a-shell)'];
  const launch = resolveCliLaunch(shim, args, {platform: 'win32', nodeExecutable: process.execPath});
  assert.equal(await fs.realpath(launch.args[0]), await fs.realpath(entry));
  assert.deepEqual(launch, {command: process.execPath, args: [launch.args[0], ...args]});
  const result = spawnSync(launch.command, launch.args, {encoding: 'utf8', timeout: 30_000, shell: false});
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), args);
});

test('Windows npm native executable shims resolve directly and unsafe batch shims fail closed', async t => {
  const root = await fixture(t);
  const packageBin = path.join(root, 'node_modules', 'vendor', 'agent', 'bin');
  await fs.mkdir(packageBin, {recursive: true});
  const target = path.join(packageBin, 'agent.exe');
  await fs.writeFile(target, 'fixture');
  const shim = path.join(root, 'agent.cmd');
  await fs.writeFile(shim, '"%dp0%\\node_modules\\vendor\\agent\\bin\\agent.exe"   %*\r\n');
  const launch = resolveCliLaunch(shim, ['--version'], {platform: 'win32'});
  assert.equal(await fs.realpath(launch.command), await fs.realpath(target));
  assert.deepEqual(launch.args, ['--version']);

  await fs.writeFile(shim, '@echo off\r\nstart https://example.invalid\r\n');
  assert.deepEqual(resolveCliLaunch(shim, [], {platform: 'win32'}), {error: 'unsupported_cli_shim'});
});

test('Windows npm shim targets cannot escape the npm node_modules directory', async t => {
  const root = await fixture(t);
  const shim = path.join(root, 'agent.cmd');
  await fs.writeFile(shim, '"%dp0%\\node_modules\\..\\outside.exe" %*\r\n');
  assert.deepEqual(resolveCliLaunch(shim, [], {platform: 'win32'}), {error: 'unsupported_cli_shim'});
});

test('Windows npm shim targets cannot escape node_modules through a symlink or junction', async t => {
  const root = await fixture(t);
  const outside = path.join(root, 'outside');
  const linkedPackage = path.join(root, 'node_modules', 'vendor');
  await fs.mkdir(outside, {recursive: true});
  await fs.mkdir(path.dirname(linkedPackage), {recursive: true});
  await fs.writeFile(path.join(outside, 'agent.js'), '');
  try { await fs.symlink(outside, linkedPackage, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (process.platform === 'win32' && ['EPERM', 'EACCES', 'UNKNOWN'].includes(error.code)) {
      t.skip(`junction creation is unavailable: ${error.code}`);
      return;
    }
    throw error;
  }
  const shim = path.join(root, 'agent.cmd');
  await fs.writeFile(shim, '"%dp0%\\node_modules\\vendor\\agent.js" %*\r\n');
  assert.deepEqual(resolveCliLaunch(shim, [], {platform: 'win32'}), {error: 'unsupported_cli_shim'});
});
