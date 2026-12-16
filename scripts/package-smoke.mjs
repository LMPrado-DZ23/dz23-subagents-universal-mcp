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

export async function packageSmoke() {
  const npmCli = process.env.npm_execpath;
  assert.ok(npmCli && path.isAbsolute(npmCli), 'run this check through npm so npm_execpath is available');
  const configuredCache = spawnSync(process.execPath, [npmCli, 'config', 'get', 'cache'], {cwd: root, encoding: 'utf8'});
  assert.equal(configuredCache.status, 0, 'npm reports its configured package cache');
  const cacheDir = configuredCache.stdout.trim();
  assert.ok(path.isAbsolute(cacheDir), 'npm reports an absolute package cache path');
  const tempRoot = await fs.promises.realpath(os.tmpdir());
  const scratch = fs.mkdtempSync(path.join(tempRoot, 'dz23-package-smoke-'));
  const packageDir = path.join(scratch, 'package');
  const installDir = path.join(scratch, 'install');
  fs.mkdirSync(packageDir);
  fs.mkdirSync(installDir);
  let report;
  try {
    const providedTarball = process.env.DZ23_PACKAGE_TARBALL;
    const packArgs = providedTarball
      ? ['pack', '--json', '--dry-run', '--ignore-scripts']
      : ['pack', '--json', '--ignore-scripts', '--pack-destination', packageDir];
    report = JSON.parse(runNpm(npmCli, packArgs, root, cacheDir))[0];
    assert.ok(report?.filename, 'npm pack returns a tarball filename');
    const tarball = providedTarball ? path.resolve(providedTarball) : path.join(packageDir, report.filename);
    assert.ok(fs.statSync(tarball).isFile(), 'the npm tarball selected for verification exists');
    const archiveListing = spawnSync('tar', ['-tzf', tarball], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      timeout: 30_000,
      windowsHide: true,
    });
    if (archiveListing.error) throw archiveListing.error;
    assert.equal(archiveListing.status, 0, `the selected npm tarball can be listed${archiveListing.stderr ? `: ${archiveListing.stderr.trim()}` : ''}`);
    const archivePaths = new Set(archiveListing.stdout.split(/\r?\n/).filter(Boolean)
      .map(file => file.replace(/^package\//, '')));
    const files = providedTarball
      ? new Set([...archivePaths].filter(file => !file.endsWith('/')))
      : new Set(report.files.map(file => file.path));
    if (providedTarball) {
      const expectedFiles = new Set(report.files.map(file => file.path));
      const missingFromTarball = [...expectedFiles].filter(file => !files.has(file));
      const unexpectedInTarball = [...files].filter(file => !expectedFiles.has(file));
      assert.deepEqual(missingFromTarball, [], 'provided tarball contains every file from the current npm pack manifest');
      assert.deepEqual(unexpectedInTarball, [], 'provided tarball contains no files outside the current npm pack manifest');
    }
    for (const required of ['package.json', 'README.md', 'src/index.js', 'scripts/build-sandbox-image.mjs', 'docker/sandbox/Dockerfile']) {
      assert.ok(files.has(required), `package tarball contains ${required}`);
      assert.ok(archivePaths.has(required), `actual npm tarball contains ${required}`);
    }
    const nativeTarget = `${process.platform}-${process.arch}`;
    const nativePath = `native/prebuilds/${nativeTarget}/dz23_workspace_napi.node`;
    const packagedNativePayloads = [...archivePaths].filter(file => file.startsWith('native/prebuilds/') && file.endsWith('/dz23_workspace_napi.node'));
    const reportedNativePayloads = [...files].filter(file => file.startsWith('native/prebuilds/') && file.endsWith('.node'));
    const allNativeFiles = [...files].filter(file => file.endsWith('.node'));
    for (const file of allNativeFiles) {
      assert.match(file, /^native\/prebuilds\/[^/]+\/dz23_workspace_napi\.node$/, `native addon uses a configured prebuild path: ${file}`);
    }
    for (const file of reportedNativePayloads) assert.ok(archivePaths.has(file), `actual npm tarball contains ${file}`);
    const requireNative = process.env.DZ23_PACKAGE_REQUIRE_NATIVE === 'true';
    const requireAllNative = process.env.DZ23_PACKAGE_REQUIRE_ALL_NATIVE === 'true';
    const targets = JSON.parse(fs.readFileSync(path.join(root, 'native/workspace-napi/package-targets.json'), 'utf8')).artifacts;
    const targetPayloads = new Set(packagedNativePayloads.map(file => file.match(/^native\/prebuilds\/([^/]+)\/dz23_workspace_napi\.node$/)?.[1]).filter(Boolean));
    if (requireNative) assert.ok(files.has(nativePath), `package tarball contains native addon for ${nativeTarget}`);
    if (requireAllNative) {
      for (const target of Object.keys(targets)) {
        assert.ok(targetPayloads.has(target), `package tarball contains configured native addon for ${target}`);
      }
      assert.equal(targetPayloads.size, Object.keys(targets).length, 'package tarball contains exactly the configured native target set');
    }
    if (files.has(nativePath)) assert.ok(packagedNativePayloads.includes(nativePath), 'native payload is in the target-specific prebuild location');
    assert.equal(packagedNativePayloads.length, targetPayloads.size, 'all packaged native payloads use target-specific paths');

    runNpm(npmCli, [
      'install', '--prefix', installDir, tarball, '--ignore-scripts', '--no-audit', '--no-fund',
      '--cache', cacheDir,
    ], root, cacheDir);
    const installedPackage = path.join(installDir, 'node_modules', '@dz23', 'subagents-universal-mcp');
    const installedManifest = JSON.parse(fs.readFileSync(path.join(installedPackage, 'package.json'), 'utf8'));
    assert.equal(installedManifest.bin?.['dz23-subagents'], './src/index.js', 'installed package maps its CLI bin to the entrypoint');
    const bin = path.join(installDir, 'node_modules', '.bin', process.platform === 'win32' ? 'dz23-subagents.cmd' : 'dz23-subagents');
    assert.ok(fs.statSync(bin).isFile(), 'npm created the installed CLI shim');
    const cli = process.platform === 'win32'
      ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'call', bin, 'help'], {encoding: 'utf8', timeout: 30_000, windowsHide: true})
      : spawnSync(bin, ['help'], {encoding: 'utf8', timeout: 30_000});
    if (cli.error) throw cli.error;
    assert.equal(cli.status, 0, `installed CLI shim exits successfully${cli.stderr ? `: ${cli.stderr.trim()}` : ''}`);
    assert.match(cli.stdout, /Usage:\s+dz23-subagents/);
    if (files.has(nativePath)) {
      const modulePath = path.join(installedPackage, 'src', 'native-workspace.js');
      const acpModulePath = path.join(installedPackage, 'src', 'acp-process.js');
      const expectedAddonPath = path.join(installedPackage, ...nativePath.split('/'));
      const acpFixtureSource = [
        "const readline = require('node:readline');",
        'const rl = readline.createInterface({input: process.stdin});',
        'rl.on(\'line\', line => {',
        '  const request = JSON.parse(line);',
        "  const result = request.method === 'initialize' ? {protocolVersion: 1, agentCapabilities: {}} : request.method === 'session/new' ? {sessionId: 'package-smoke-session'} : undefined;",
        "  if (result !== undefined) process.stdout.write(JSON.stringify({jsonrpc: '2.0', id: request.id, result}) + '\\n');",
        '});',
      ].join('\n');
      const nativeVerifier = `
        import assert from 'node:assert/strict';
        import {createRequire} from 'node:module';
        import path from 'node:path';
        import {pathToFileURL} from 'node:url';
        const moduleUrl = pathToFileURL(${JSON.stringify(modulePath)});
        const expectedPath = ${JSON.stringify(expectedAddonPath)};
        const {resolveNativeWorkspaceAddonPath} = await import(moduleUrl.href);
        const resolvedPath = resolveNativeWorkspaceAddonPath();
        assert.equal(resolvedPath, expectedPath);
        const addon = createRequire(moduleUrl)(resolvedPath);
        assert.equal(addon.workspaceAbiVersion?.(), 2, 'installed native addon exposes the supported workspace ABI');
        if (process.platform === 'win32') {
          assert.equal(addon.agentProcessAbiVersion?.(), 2, 'installed Windows addon exposes the supported Job Object ABI');
          assert.equal(typeof addon.WindowsJobProcess?.start, 'function', 'installed Windows addon exposes the Job Object launcher');
          delete process.env.DZ23_WINDOWS_JOB_ADDON_PATH;
          const {startAcpProcess} = await import(pathToFileURL(${JSON.stringify(acpModulePath)}).href);
          const agent = await startAcpProcess({
            command: process.execPath,
            args: ['-e', ${JSON.stringify(acpFixtureSource)}],
            cwd: process.cwd(),
            env: {SystemRoot: process.env.SystemRoot ?? '', PATH: [path.dirname(process.execPath), path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')].join(path.delimiter)},
            startTimeoutMs: 10_000,
            closeTimeoutMs: 10_000,
          });
          await agent.initialize();
          assert.equal(agent.state, 'initialized', 'installed ACP launcher completes protocol initialization');
          const sessionId = await agent.newSession({cwd: process.cwd()});
          assert.equal(sessionId, 'package-smoke-session', 'installed ACP launcher creates a protocol session');
          const closed = await agent.close();
          assert.equal(closed.processTreeTerminationConfirmed, true, 'installed ACP launcher terminates through the auto-discovered Job Object addon');
        }
      `;
      const systemRoot = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows';
      const childEnv = {PATH: [path.dirname(process.execPath), path.join(systemRoot, 'System32')].join(path.delimiter)};
      if (process.platform === 'win32') {
        childEnv.SystemRoot = systemRoot;
        childEnv.WINDIR = process.env.WINDIR ?? systemRoot;
      }
      const nativeLoad = spawnSync(process.execPath, ['--input-type=module', '-e', nativeVerifier], {
        cwd: installDir,
        encoding: 'utf8',
        timeout: 30_000,
        windowsHide: true,
        env: childEnv,
      });
      if (nativeLoad.error) throw nativeLoad.error;
      assert.equal(nativeLoad.status, 0, `installed native addon loads in a clean Node process${nativeLoad.stderr ? `: ${nativeLoad.stderr.trim()}` : ''}`);
      console.log(`PACKAGE_NATIVE_SMOKE=PASS target=${nativeTarget} abi=2 cleanInstall=true`);
    } else if (requireNative) {
      assert.fail(`native addon payload for ${nativeTarget} is missing from installed package`);
    }
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
    console.log(`PACKAGE_SMOKE=PASS version=${version} files=${report.files.length} nativePrebuilds=${packagedNativePayloads.length} cleanInstall=true cliShim=help`);
  } finally {
    fs.rmSync(scratch, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    await packageSmoke();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
