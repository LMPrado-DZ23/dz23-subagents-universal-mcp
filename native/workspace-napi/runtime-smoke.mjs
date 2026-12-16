import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {isMainThread, parentPort, workerData, Worker} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(import.meta.url);
const [first, second, third] = process.argv.slice(2);
const rootIdentity = root => {
  const info = fs.statSync(root, {bigint: true});
  return {device: String(info.dev), inode: String(info.ino)};
};

if (!isMainThread && workerData?.mode === 'race-reader') {
  const require = createRequire(import.meta.url);
  const {WorkspaceRoot} = require(path.resolve(workerData.addonPath));
  const workspace = new WorkspaceRoot(workerData.rootDir, workerData.rootIdentity.device, workerData.rootIdentity.inode);
  process.env.DZ23_WORKSPACE_BACKEND = 'native';
  process.env.DZ23_WORKSPACE_NATIVE_ADDON = path.resolve(workerData.addonPath);
  const {readWorkspace, searchWorkspace} = await import('../../src/workspace.js');
  const cfg = {workspaceRoots: [workerData.rootDir], workspaceMaxEntries: 64, workspaceMaxFileBytes: 4096,
    workspaceMaxFiles: 100, workspaceMaxLineChars: 200};
  assert.equal((await readWorkspace(cfg, {workspace: workerData.rootDir, path: 'plain.txt'})).content, 'inside-marker',
    'product workspace API reads an authorized file before race testing');
  assert.ok((await readWorkspace(cfg, {workspace: workerData.rootDir, path: 'race'})).entries.some(entry => entry.name === 'inside.txt'),
    'product workspace API lists an authorized directory before race testing');
  assert.deepEqual((await searchWorkspace(cfg, {workspace: workerData.rootDir, query: 'outside-marker'})).results, [],
    'product workspace search has no outside hit before race testing');
  parentPort.postMessage({state: 'ready'});
  await new Promise(resolve => parentPort.once('message', resolve));
  const activity = new Int32Array(workerData.activityBuffer);
  let reads = 0;
  let listings = 0;
  let leakedRead = false;
  let leakedListing = false;
  let activeReads = 0;
  let activeListings = 0;
  let apiReads = 0;
  let apiListings = 0;
  let apiSearches = 0;
  let activeApiReads = 0;
  let activeApiListings = 0;
  let activeApiSearches = 0;
  try {
    if (workspace.read('race/outside-secret.txt', 4096).toString() === 'outside-marker') leakedRead = true;
  } catch {}
  reads++;
  try {
    if (workspace.list('race', 64).some(entry => entry.name === 'outside-secret.txt')) leakedListing = true;
  } catch {}
  listings++;
  try {
    if ((await readWorkspace(cfg, {workspace: workerData.rootDir, path: 'race/outside-secret.txt'})).content === 'outside-marker') leakedRead = true;
  } catch {}
  apiReads++;
  try {
    if ((await readWorkspace(cfg, {workspace: workerData.rootDir, path: 'race'})).entries.some(entry => entry.name === 'outside-secret.txt')) leakedListing = true;
  } catch {}
  apiListings++;
  try {
    if ((await searchWorkspace(cfg, {workspace: workerData.rootDir, query: 'outside-marker'})).results.length > 0) leakedRead = true;
  } catch {}
  apiSearches++;
  parentPort.postMessage({state: 'fixed-link-checked', reads, listings, apiReads, apiListings, apiSearches, leakedRead, leakedListing});
  await new Promise(resolve => parentPort.once('message', resolve));
  for (let i = 0; i < workerData.maxIterations && Atomics.load(activity, 0) === 1; i++) {
    const readDuringRace = Atomics.load(activity, 1) === 1;
    try {
      if (workspace.read('race/outside-secret.txt', 4096).toString() === 'outside-marker') {
        leakedRead = true;
        Atomics.store(activity, 4, 1);
      }
    } catch {}
    reads++;
    try {
      if ((await readWorkspace(cfg, {workspace: workerData.rootDir, path: 'race/outside-secret.txt'})).content === 'outside-marker') {
        leakedRead = true;
        Atomics.store(activity, 4, 1);
      }
    } catch {}
    apiReads++;
    if (readDuringRace && Atomics.load(activity, 1) === 1) {
      activeReads++;
      Atomics.add(activity, 2, 1);
      Atomics.notify(activity, 2);
    }
    if (readDuringRace && Atomics.load(activity, 1) === 1) {
      activeApiReads++;
      Atomics.add(activity, 5, 1);
      Atomics.notify(activity, 5);
    }
    const listDuringRace = Atomics.load(activity, 1) === 1;
    try {
      if (workspace.list('race', 64).some(entry => entry.name === 'outside-secret.txt')) {
        leakedListing = true;
        Atomics.store(activity, 4, 1);
      }
    } catch {}
    listings++;
    try {
      if ((await readWorkspace(cfg, {workspace: workerData.rootDir, path: 'race'})).entries.some(entry => entry.name === 'outside-secret.txt')) {
        leakedListing = true;
        Atomics.store(activity, 4, 1);
      }
    } catch {}
    apiListings++;
    try {
      if ((await searchWorkspace(cfg, {workspace: workerData.rootDir, query: 'outside-marker'})).results.length > 0) {
        leakedRead = true;
        Atomics.store(activity, 4, 1);
      }
    } catch {}
    apiSearches++;
    if (listDuringRace && Atomics.load(activity, 1) === 1) {
      activeListings++;
      Atomics.add(activity, 3, 1);
      Atomics.notify(activity, 3);
    }
    if (listDuringRace && Atomics.load(activity, 1) === 1) {
      activeApiListings++;
      Atomics.add(activity, 6, 1);
      Atomics.notify(activity, 6);
    }
    if (listDuringRace && Atomics.load(activity, 1) === 1) {
      activeApiSearches++;
      Atomics.add(activity, 7, 1);
      Atomics.notify(activity, 7);
    }
    if (leakedRead || leakedListing) break;
    // Pause only after each API call has returned and released its handles.
    // The parent swaps the directory for a junction, then releases one full
    // read/list/search round while that junction is installed.
    Atomics.store(activity, 8, 1);
    Atomics.notify(activity, 8);
    while (Atomics.load(activity, 8) === 1) Atomics.wait(activity, 8, 1);
  }
  parentPort.postMessage({state: 'done', reads, listings, activeReads, activeListings, apiReads, apiListings, apiSearches,
    activeApiReads, activeApiListings, activeApiSearches, leakedRead, leakedListing});
  parentPort.close();
}

else if (first === '--fifo-probe') {
  assert.equal(process.platform, 'linux');
  const require = createRequire(import.meta.url);
  const {WorkspaceRoot} = require(path.resolve(second));
  const identity = rootIdentity(third);
  const workspace = new WorkspaceRoot(third, identity.device, identity.inode);
  assert.throws(() => workspace.read('fifo-dir/fifo-probe', 64), /only regular files may be read/);
  process.env.DZ23_WORKSPACE_BACKEND = 'native';
  process.env.DZ23_WORKSPACE_NATIVE_ADDON = path.resolve(second);
  const {readWorkspace, searchWorkspace} = await import('../../src/workspace.js');
  const cfg = {workspaceRoots: [third], workspaceMaxEntries: 32, workspaceMaxFileBytes: 4096,
    workspaceMaxFiles: 100, workspaceMaxLineChars: 200, workspaceMaxOutputChars: 4096,
    workspaceCommandTimeoutMs: 1000};
  await assert.rejects(() => readWorkspace(cfg, {workspace: third, path: 'fifo-dir/fifo-probe'}),
    error => error.code === 'workspace_denied');
  const found = await searchWorkspace(cfg, {workspace: path.join(third, 'fifo-dir'), query: 'fifo-content'});
  assert.deepEqual(found.results, [], 'workspace search skips non-regular entries');
  console.log('NAPI_WORKSPACE_FIFO=PASS direct_read=denied workspace_read=denied workspace_search=skipped');
}

else if (first === '--worker') {
  const require = createRequire(import.meta.url);
  const {WorkspaceRoot, workspaceAbiVersion} = require(path.resolve(second));
  const outsideDir = path.join(path.dirname(third), 'outside');
  assert.equal(typeof WorkspaceRoot, 'function', 'N-API exports WorkspaceRoot');
  assert.equal(workspaceAbiVersion(), 2, 'N-API addon advertises the expected identity-checking interface');
  const identity = rootIdentity(third);
  const workspace = new WorkspaceRoot(third, identity.device, identity.inode);
  assert.equal(workspace.read('plain.txt', 64).toString(), 'inside-marker');
  assert.ok(workspace.list('', 32).some(entry => entry.name === 'plain.txt'));
  assert.ok(workspace.list('inside', 32).some(entry => entry.name === 'inside-marker.txt'));
  assert.throws(() => workspace.read('../outside/outside-secret.txt', 4096), 'parent traversal is rejected');
  assert.throws(() => workspace.read('jump/outside-secret.txt', 4096), 'directory symlink or junction is not followed');
  assert.throws(() => workspace.read('jump/public.txt', 4096), 'directory symlink or junction is not followed for ordinary names');
  assert.throws(() => workspace.list('jump', 32), 'directory symlink or junction cannot be listed');
  assert.throws(() => workspace.read('plain.txt', 1), 'read byte limit is enforced');
  assert.throws(() => workspace.read('linked.txt', 4096), 'file with an outside hardlink is rejected');
  const aliasPath = path.join(path.dirname(third), 'root-alias');
  const aliasIdentity = rootIdentity(aliasPath);
  assert.throws(() => new WorkspaceRoot(aliasPath, aliasIdentity.device, aliasIdentity.inode), 'symlinked workspace root is rejected');
  const swappedRoot = path.join(path.dirname(third), 'root-identity-race');
  const heldRoot = `${swappedRoot}-held`;
  fs.mkdirSync(swappedRoot);
  const staleIdentity = rootIdentity(swappedRoot);
  fs.renameSync(swappedRoot, heldRoot);
  try {
    fs.mkdirSync(swappedRoot);
    assert.throws(() => new WorkspaceRoot(swappedRoot, staleIdentity.device, staleIdentity.inode), /changed during authorization/,
      'root replacement between identity capture and handle open is rejected');
  } finally {
    fs.rmSync(swappedRoot, {recursive: true, force: true});
    fs.renameSync(heldRoot, swappedRoot);
    fs.rmSync(swappedRoot, {recursive: true, force: true});
  }
  process.env.DZ23_WORKSPACE_BACKEND = 'native';
  process.env.DZ23_WORKSPACE_NATIVE_ADDON = path.resolve(second);
  const {readWorkspace, searchWorkspace, gitReadonly} = await import('../../src/workspace.js');
  const cfg = {workspaceRoots: [third], workspaceMaxEntries: 32, workspaceMaxFileBytes: 4096,
    workspaceMaxFiles: 100, workspaceMaxLineChars: 200, workspaceMaxOutputChars: 4096,
    workspaceCommandTimeoutMs: 1000};
  process.env.DZ23_WORKSPACE_NATIVE_ADDON = path.join(path.dirname(second), 'dz23-missing-workspace-addon.node');
  await assert.rejects(() => readWorkspace(cfg, {workspace: third, path: 'plain.txt'}), error => error.code === 'workspace_backend_unavailable');
  process.env.DZ23_WORKSPACE_BACKEND = 'native-typo';
  await assert.rejects(() => readWorkspace(cfg, {workspace: third, path: 'plain.txt'}), error => error.code === 'workspace_backend_unavailable');
  process.env.DZ23_WORKSPACE_BACKEND = 'native';
  process.env.DZ23_WORKSPACE_NATIVE_ADDON = path.resolve(second);
  const authorizedAlias = path.join(path.dirname(third), 'authorized-root-alias');
  fs.symlinkSync(third, authorizedAlias, process.platform === 'win32' ? 'junction' : 'dir');
  const aliasCfg = {...cfg, workspaceRoots: [authorizedAlias]};
  assert.equal((await readWorkspace(aliasCfg, {workspace: third, path: 'plain.txt'})).content, 'inside-marker',
    'a configured root alias resolves to the authorized canonical root');
  fs.unlinkSync(authorizedAlias);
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
  const racePath = path.join(third, 'race');
  fs.mkdirSync(racePath);
  fs.writeFileSync(path.join(racePath, 'inside.txt'), 'inside-race-marker');
  const activityBuffer = new SharedArrayBuffer(40);
  const activity = new Int32Array(activityBuffer);
  const reader = new Worker(script, {workerData: {mode: 'race-reader', addonPath: path.resolve(second), rootDir: third,
    rootIdentity: identity, activityBuffer, maxIterations: 1_000_000}});
  const message = expectedState => new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      reader.off('message', onMessage);
      reader.off('error', onError);
      reader.off('exit', onExit);
    };
    const onMessage = value => { cleanup(); resolve(value); };
    const onError = error => { cleanup(); reject(error); };
    const onExit = code => { cleanup(); reject(new Error(`race reader exited before ${expectedState} (${code})`)); };
    const timer = setTimeout(() => { cleanup(); reject(new Error(`race reader timed out waiting for ${expectedState}`)); }, 120_000);
    reader.once('message', onMessage);
    reader.once('error', onError);
    reader.once('exit', onExit);
  });
  let swaps = 0;
  let raceResult;
  const transientFailures = new Map();
  const waitForCounter = (index, target) => {
    const deadline = Date.now() + 5000;
    while (true) {
      const observed = Atomics.load(activity, index);
      if (observed > target) return;
      if (Atomics.load(activity, 4) !== 0) throw new Error('outside workspace content observed during concurrent N-API access');
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(`N-API operation ${index} did not run during a directory swap`);
      if (Atomics.wait(activity, index, observed, remaining) === 'timed-out'
        && Atomics.load(activity, index) <= target) {
        throw new Error(`N-API operation ${index} did not run during a directory swap`);
      }
    }
  };
  const waitForWorkerPause = () => {
    const deadline = Date.now() + 5000;
    while (Atomics.load(activity, 8) !== 1) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('N-API reader did not reach its handle-free synchronization point');
      Atomics.wait(activity, 8, 0, remaining);
    }
  };
  try {
    assert.deepEqual(await message('ready'), {state: 'ready'});
    fs.renameSync(racePath, `${racePath}-held`);
    try {
      fs.symlinkSync(outsideDir, racePath, process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      fs.renameSync(`${racePath}-held`, racePath);
      throw error;
    }
    reader.postMessage('start');
    const fixedLinkResult = await message('fixed-link-checked');
    assert.equal(fixedLinkResult.state, 'fixed-link-checked');
    assert.equal(fixedLinkResult.reads, 1);
    assert.equal(fixedLinkResult.listings, 1);
    assert.equal(fixedLinkResult.apiReads, 1);
    assert.equal(fixedLinkResult.apiListings, 1);
    assert.equal(fixedLinkResult.apiSearches, 1);
    assert.equal(fixedLinkResult.leakedRead, false, 'N-API read denied an external junction/symlink in a deterministic phase');
    assert.equal(fixedLinkResult.leakedListing, false, 'N-API list denied an external junction/symlink in a deterministic phase');
    fs.unlinkSync(racePath);
    fs.renameSync(`${racePath}-held`, racePath);
    Atomics.store(activity, 0, 1);
    reader.postMessage('continue');
    waitForWorkerPause();
    let attempts = 0;
    while (swaps < 20 && attempts < 20_000) {
      attempts++;
      let moved = false;
      let linked = false;
      try {
        const readsBefore = Atomics.load(activity, 2);
        const listingsBefore = Atomics.load(activity, 3);
        const apiReadsBefore = Atomics.load(activity, 5);
        const apiListingsBefore = Atomics.load(activity, 6);
        const apiSearchesBefore = Atomics.load(activity, 7);
        fs.renameSync(racePath, `${racePath}-held`);
        moved = true;
        try {
          fs.symlinkSync(outsideDir, racePath, process.platform === 'win32' ? 'junction' : 'dir');
          linked = true;
          Atomics.store(activity, 1, 1);
          Atomics.store(activity, 8, 0);
          Atomics.notify(activity, 8);
          waitForCounter(2, readsBefore);
          waitForCounter(3, listingsBefore);
          waitForCounter(5, apiReadsBefore);
          waitForCounter(6, apiListingsBefore);
          waitForCounter(7, apiSearchesBefore);
          waitForWorkerPause();
          fs.unlinkSync(racePath);
          linked = false;
        } finally {
          if (linked && fs.existsSync(racePath)) fs.unlinkSync(racePath);
          if (moved && fs.existsSync(`${racePath}-held`) && !fs.existsSync(racePath)) fs.renameSync(`${racePath}-held`, racePath);
          moved = false;
        }
        swaps++;
      } catch (error) {
        if (linked && fs.existsSync(racePath)) fs.unlinkSync(racePath);
        if (moved && fs.existsSync(`${racePath}-held`) && !fs.existsSync(racePath)) fs.renameSync(`${racePath}-held`, racePath);
        if (!['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
        transientFailures.set(error.code, (transientFailures.get(error.code) || 0) + 1);
        // Windows can briefly retain a directory handle after the N-API operation returns.
        // Yield between retries so the worker can close it; do not lower the 20-swap requirement.
        await new Promise(resolve => setTimeout(resolve, 1));
      } finally {
        Atomics.store(activity, 1, 0);
      }
    }
    Atomics.store(activity, 0, 0);
    Atomics.store(activity, 8, 0);
    Atomics.notify(activity, 8);
    raceResult = await message('done');
  } finally {
    await reader.terminate();
  }
  assert.ok(swaps >= 20, `race fixture completed only ${swaps} directory swaps; transient filesystem errors=${JSON.stringify(Object.fromEntries(transientFailures))}`);
  assert.equal(raceResult.state, 'done');
  assert.ok(raceResult.reads > 0 && raceResult.listings > 0, 'Node worker exercised both N-API operations concurrently');
  assert.ok(raceResult.activeReads > 0 && raceResult.activeListings > 0, 'both N-API operations ran during the directory swap window');
  assert.ok(raceResult.apiReads > 0 && raceResult.apiListings > 0 && raceResult.apiSearches > 0, 'product workspace APIs exercised all reader operations during the test');
  assert.ok(raceResult.activeApiReads > 0 && raceResult.activeApiListings > 0 && raceResult.activeApiSearches > 0,
    'product read, list and search APIs ran during the directory swap window');
  assert.equal(raceResult.leakedRead, false, 'N-API read never returned outside workspace contents');
  assert.equal(raceResult.leakedListing, false, 'N-API list never returned outside workspace entries');
  console.log(`NAPI_WORKSPACE_RACE=PASS swaps=${swaps} napi_reads=${raceResult.reads} napi_lists=${raceResult.listings} api_reads=${raceResult.apiReads} api_lists=${raceResult.apiListings} api_searches=${raceResult.apiSearches} outside_leaks=0`);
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
    if (process.platform === 'linux') {
      const fifoDir = path.join(rootDir, 'fifo-dir');
      fs.mkdirSync(fifoDir);
      const fifoPath = path.join(fifoDir, 'fifo-probe');
      execFileSync('mkfifo', [fifoPath]);
      const fifo = spawnSync(process.execPath, [script, '--fifo-probe', path.resolve(addonPath), rootDir],
        {encoding: 'utf8', timeout: 5000});
      assert.equal(fifo.error, undefined, `FIFO read probe exceeded its deadline: ${fifo.error?.message || ''}`);
      assert.equal(fifo.status, 0, fifo.stderr || fifo.stdout);
      assert.match(fifo.stdout, /NAPI_WORKSPACE_FIFO=PASS/);
    }
    execFileSync(process.execPath, [script, '--worker', path.resolve(addonPath), rootDir], {stdio: 'inherit'});
  } finally {
    // Run cleanup only after the worker exits and its pinned root handles are closed.
    fs.rmSync(fixture, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  }
}
