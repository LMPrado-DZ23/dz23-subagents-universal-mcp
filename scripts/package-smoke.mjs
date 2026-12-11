#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

function runNpm(npmCli, args, cwd, cacheDir) {
  const result = spawnSync(process.execPath, [npmCli, ...args], {
    cwd,
    encoding: 'utf8',
    env: {...process.env, npm_config_cache: cacheDir},
    maxBuffer: 4 * 1024 * 1024,
    timeout: 120_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = result.stderr.trim().slice(-2000);
    throw new Error(`npm ${args[0]} failed with exit ${result.status}${detail ? `: ${detail}` : ''}`);
  }
  return result.stdout;
}

export function packageSmoke() {
  const npmCli = process.env.npm_execpath;
  assert.ok(npmCli && path.isAbsolute(npmCli), 'run this check through npm so npm_execpath is available');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dz23-package-smoke-'));
  const packageDir = path.join(scratch, 'package');
  const installDir = path.join(scratch, 'install');
  const cacheDir = path.join(scratch, 'cache');
  fs.mkdirSync(packageDir);
  fs.mkdirSync(installDir);
  let report;
  try {
    report = JSON.parse(runNpm(npmCli, ['pack', '--json', '--ignore-scripts', '--pack-destination', packageDir], root, cacheDir))[0];
    assert.ok(report?.filename, 'npm pack returns a tarball filename');
    const files = new Set(report.files.map(file => file.path));
    for (const required of ['package.json', 'README.md', 'src/index.js']) {
      assert.ok(files.has(required), `package tarball contains ${required}`);
    }
    const nativeIncluded = [...files].some(file => file.startsWith('native/') || file.endsWith('.node'));
    assert.equal(nativeIncluded, false, 'experimental native workspace backend is not a published npm feature');

    const tarball = path.join(packageDir, report.filename);
    runNpm(npmCli, [
      'install', '--prefix', installDir, tarball, '--ignore-scripts', '--no-audit', '--no-fund', '--offline',
      '--cache', cacheDir,
    ], root, cacheDir);
    const entrypoint = path.join(installDir, 'node_modules', '@dz23', 'subagents-universal-mcp', 'src', 'index.js');
    assert.ok(fs.statSync(entrypoint).isFile(), 'installed package contains its CLI entrypoint');
    const cli = spawnSync(process.execPath, [entrypoint, 'help'], {encoding: 'utf8', timeout: 30_000});
    if (cli.error) throw cli.error;
    assert.equal(cli.status, 0, 'installed CLI help exits successfully');
    assert.match(cli.stdout, /Usage:\s+dz23-subagents/);
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
    console.log(`PACKAGE_SMOKE=PASS version=${version} files=${report.files.length} nativeIncluded=false cleanInstall=offline cli=help`);
  } finally {
    fs.rmSync(scratch, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    packageSmoke();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
