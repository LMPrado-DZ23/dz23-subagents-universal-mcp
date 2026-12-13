import test from 'node:test';
import assert from 'node:assert/strict';
import fs, {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import readline from 'node:readline';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ProjectMemory} from '../src/memory.js';
import {Router} from '../src/core.js';
import {createDefaultProviderAdapter, assertProviderAdapter} from '../src/provider-adapter.js';
import {providerRegistry} from '../src/providers.js';

const target = {name: 'fake', model: 'model-v1', defaultModel: 'model-v1', baseURL: 'https://fake.example/v1',
  apiKey: '', tier: 'free-tier', protocol: 'openai', location: 'cloud', enabled: true, configured: true,
  capabilities: {text: true}};

test('provider adapter contract rejects incomplete implementations', () => {
  assert.throws(() => assertProviderAdapter({contractVersion: 1, registry: {}}), /Provider adapter must implement contractVersion 1/);
});

test('Router core import graph excludes provider composition and implementation modules', async () => {
  const entry = fileURLToPath(new URL('../src/core.js', import.meta.url));
  const pending = [entry];
  const visited = new Set();
  const specifierPatterns = [
    /\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"](?=\s*(?:,|\)))/g
  ];
  const dynamicImport = /\bimport\s*\(/g;
  const literalDynamicImport = /\bimport\s*\(\s*(['"])[^'"]+\1(?=\s*(?:,|\)))/g;
  const external = [];
  const computed = [];
  while (pending.length) {
    const current = pending.pop();
    if (visited.has(current)) continue;
    visited.add(current);
    const source = await readFile(current, 'utf8');
    const specifiers = new Set(specifierPatterns.flatMap(pattern => [...source.matchAll(pattern)].map(match => match[1])));
    const literalImportOffsets = new Set([...source.matchAll(literalDynamicImport)].map(match => match.index));
    for (const match of source.matchAll(dynamicImport)) {
      if (!literalImportOffsets.has(match.index)) computed.push(`${current}: import() is not a literal specifier`);
    }
    for (const specifier of specifiers) {
      if (specifier.startsWith('node:')) continue;
      if (!specifier.startsWith('.')) { external.push(`${current}: ${specifier}`); continue; }
      const dependency = path.resolve(path.dirname(current), specifier);
      if (!visited.has(dependency)) pending.push(dependency);
    }
  }
  const forbidden = [...visited].filter(file => /[\\/](?:providers|provider-adapter)\.js$/i.test(file));
  assert.deepEqual(forbidden, [], `Router dependency graph reached provider composition modules: ${forbidden.join(', ')}`);
  assert.deepEqual(external, [], `Router dependency graph reached external packages: ${external.join(', ')}`);
  assert.deepEqual(computed, [], `Router dependency graph contains computed dynamic imports: ${computed.join(', ')}`);
  assert.ok(visited.size > 1, 'the assertion must inspect transitive local modules');
});

test('Router runs with an injected adapter when built-in provider modules are absent', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-adapter-removed-'));
  t.after(() => fs.rm(root, {recursive: true, force: true, maxRetries: 20, retryDelay: 100}));
  const source = fileURLToPath(new URL('../src', import.meta.url));
  const destination = path.join(root, 'src');
  await fs.cp(source, destination, {recursive: true, filter: entry => !['providers.js', 'provider-adapter.js'].includes(path.basename(entry))});
  await fs.copyFile(fileURLToPath(new URL('../package.json', import.meta.url)), path.join(root, 'package.json'));

  const standaloneTarget = JSON.stringify(target);
  const script = `
    import assert from 'node:assert/strict';
    import path from 'node:path';
    import {Router} from './src/core.js';
    import {ProjectMemory} from './src/memory.js';
    const target = ${standaloneTarget};
    const adapter = {
      contractVersion: 1,
      registry: {fake: target},
      parseTarget: () => ({...target, model: 'model-v1'}),
      async call(received, messages) {
        assert.equal(received.name, 'fake');
        assert.ok(messages.some(message => message.role === 'user' && message.content.includes('without built-ins')));
        return {content: 'injected adapter works'};
      },
      async discoverModels() { return {ok: true, models: [{id: 'model-v1'}]}; },
      catalogCapabilities: () => ({text: true})
    };
    const cfg = {rotation: ['fake:model-v1'], policy: 'free-first', maxConcurrency: 1, maxWorkersPerTarget: 1,
      timeoutMs: 1000, maxContextChars: 20000, maxRetries: 0,
      budget: {prices: {'fake:*': {input_per_million_usd: 0, output_per_million_usd: 0}}}};
    const router = new Router(cfg, new ProjectMemory(path.join(process.cwd(), 'state')), {providerAdapter: adapter});
    assert.deepEqual(router.targets().map(item => item.name), ['fake']);
    assert.equal((await router.discover({provider: 'fake', refresh: true}))[0].models[0].id, 'model-v1');
    const result = await router.delegate({project_id: 'adapter-removed', mission_id: 'm1', goal: 'test adapter removal', prompt: 'without built-ins'});
    assert.equal(result.content, 'injected adapter works');
    console.log('INJECTED_ADAPTER_WITHOUT_BUILTINS=PASS');
  `;
  const env = {
    PATH: '',
    ...(process.env.SystemRoot ? {SystemRoot: process.env.SystemRoot} : {}),
    ...(process.env.WINDIR ? {WINDIR: process.env.WINDIR} : {}),
    TEMP: root,
    TMP: root,
    HOME: root,
    USERPROFILE: root,
    DZ23_STATE_DIR: path.join(root, 'state'),
    DZ23_LOG_LEVEL: 'error'
  };
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {cwd: root, env, windowsHide: true});
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const result = await new Promise((resolve, reject) => {
    let timedOut = false;
    let processError;
    let killTimer;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
      killTimer = setTimeout(() => child.kill('SIGKILL'), 1000);
    }, 15_000);
    child.once('error', error => {
      processError ??= error;
      if (!child.pid) clearTimeout(timer);
    });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      if (processError) reject(processError);
      else resolve({code, signal, timedOut});
    });
  });
  assert.equal(result.timedOut, false, `isolated adapter process timed out; stderr=${stderr.slice(-1000)}`);
  assert.equal(result.code, 0, `isolated adapter process failed (${result.signal}); stderr=${stderr}; stdout=${stdout}`);
  assert.match(stdout, /INJECTED_ADAPTER_WITHOUT_BUILTINS=PASS/);
});

test('standalone stdio MCP starts and serves without provider credentials or CLI executables', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-standalone-mcp-'));
  const pkg = path.join(root, 'package');
  await fs.cp(fileURLToPath(new URL('../src', import.meta.url)), path.join(pkg, 'src'), {recursive: true});
  await fs.copyFile(fileURLToPath(new URL('../package.json', import.meta.url)), path.join(pkg, 'package.json'));
  const env = {
    PATH: '',
    ...(process.env.SystemRoot ? {SystemRoot: process.env.SystemRoot} : {}),
    ...(process.env.WINDIR ? {WINDIR: process.env.WINDIR} : {}),
    TEMP: root,
    TMP: root,
    HOME: root,
    USERPROFILE: root,
    DZ23_STATE_DIR: path.join(root, 'state'),
    DZ23_LOG_LEVEL: 'error',
    DZ23_SHUTDOWN_GRACE_MS: '0'
  };
  const child = spawn(process.execPath, [path.join(pkg, 'src', 'index.js'), '--stdio'], {cwd: root, env});
  const closed = new Promise(resolve => child.once('close', (code, signal) => resolve({code, signal})));
  const lines = readline.createInterface({input: child.stdout});
  const pending = new Map();
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  lines.on('line', line => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message.id !== undefined) pending.get(message.id)?.(message);
  });
  const request = (id, method, params = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP ${method} timed out; stderr=${stderr.slice(-500)}`)); }, 10_000);
    pending.set(id, message => { clearTimeout(timer); pending.delete(id); resolve(message); });
    child.stdin.write(`${JSON.stringify({jsonrpc: '2.0', id, method, params})}\n`);
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      const stopped = await Promise.race([closed.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 5000))]);
      if (!stopped) { child.kill('SIGKILL'); await closed; }
    }
    lines.close();
    await fs.rm(root, {recursive: true, force: true, maxRetries: 20, retryDelay: 100});
  });
  child.once('error', error => { for (const resolve of pending.values()) resolve({error: {message: error.message}}); });

  const initialized = await request(1, 'initialize', {protocolVersion: '2025-11-25', capabilities: {}, clientInfo: {name: 'isolated-test', version: '1'}});
  assert.ok(initialized.result?.serverInfo, `standalone server returned ${JSON.stringify(initialized)}; stderr=${stderr.slice(-1000)}; stdout=${stdout.slice(-1000)}`);
  child.stdin.write(`${JSON.stringify({jsonrpc: '2.0', method: 'notifications/initialized'})}\n`);
  const listed = await request(2, 'tools/list');
  assert.ok(listed.result?.tools.some(tool => tool.name === 'provider_inventory'));
  assert.ok(listed.result?.tools.some(tool => tool.name === 'list_models'));
  assert.equal(child.exitCode, null, 'stdio server remains available after handshake and tools/list');
});

test('Router rejects a separately supplied registry with an adapter to prevent parser/registry drift', async () => {
  const base = createDefaultProviderAdapter({});
  assert.throws(() => new Router({}, {}, {providerAdapter: base, registry: {other: target}}), /Pass provider operations through providerAdapter/);
});

test('Router accepts independently implemented provider ports without the built-in provider adapter', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-provider-port-'));
  t.after(() => fs.rm(root, {recursive: true, force: true, maxRetries: 10}));
  const memory = new ProjectMemory(root);
  const calls = [];
  const capabilities = {text: true, coding: true, reasoning: false, vision: false, tools: false, embeddings: false, streaming: false};
  const cfg = () => ({rotation: ['fake:model-v1'], policy: 'free-first', maxConcurrency: 1, maxWorkersPerTarget: 1,
    timeoutMs: 1000, maxContextChars: 20000, maxRetries: 0,
    budget: {prices: {'fake:*': {input_per_million_usd: 0, output_per_million_usd: 0}}}});

  const firstAdapter = {
    contractVersion: 1,
    registry: {fake: {...target}},
    parseTarget(value) {
      assert.equal(value, 'fake:model-v1');
      return {...this.registry.fake, model: 'model-v1'};
    },
    async call(received, messages) {
      assert.equal(received.name, 'fake');
      assert.equal(received.model, 'model-v1');
      assert.ok(messages.some(message => message.role === 'user' && message.content.includes('hello')));
      calls.push('first');
      return {content: 'first adapter response'};
    },
    async discoverModels(received) {
      assert.equal(received.name, 'fake');
      return {ok: true, models: [{id: 'model-v1'}]};
    },
    catalogCapabilities: () => capabilities
  };
  const firstRouter = new Router(cfg(), memory, {providerAdapter: firstAdapter});
  assert.deepEqual(firstRouter.targets().map(item => item.name), ['fake']);
  assert.equal((await firstRouter.discover({provider: 'fake', refresh: true}))[0].models[0].id, 'model-v1');
  assert.equal(firstRouter.listModels()[0].model_capabilities.text, true);
  const first = await firstRouter.delegate({project_id: 'port-test', mission_id: 'm1', goal: 'test independent adapter', prompt: 'hello'});
  assert.equal(first.content, 'first adapter response');

  const secondAdapter = {
    contractVersion: 1,
    registry: {fake: {...target}},
    parseTarget(value) {
      assert.equal(value, 'fake:model-v1');
      return {...this.registry.fake, model: 'model-v1'};
    },
    async call(received, messages) {
      assert.equal(received.name, 'fake');
      assert.equal(received.model, 'model-v1');
      assert.ok(messages.some(message => message.role === 'user' && message.content.includes('hello')));
      calls.push('second');
      return {content: 'second adapter response'};
    },
    async discoverModels(received) {
      assert.equal(received.name, 'fake');
      return {ok: true, models: [{id: 'model-v1'}]};
    },
    catalogCapabilities: () => capabilities
  };
  // A fresh composition with only the second implementation must handle the same request and target.
  const secondMemory = new ProjectMemory(path.join(root, 'second-store'));
  const secondRouter = new Router(cfg(), secondMemory, {providerAdapter: secondAdapter});
  assert.deepEqual(secondRouter.targets().map(item => item.name), ['fake']);
  assert.equal((await secondRouter.discover({provider: 'fake', refresh: true}))[0].models[0].id, 'model-v1');
  assert.equal(secondRouter.listModels()[0].model_capabilities.text, true);
  const second = await secondRouter.delegate({project_id: 'port-test', mission_id: 'm1', goal: 'test independent adapter', prompt: 'hello'});
  assert.equal(second.content, 'second adapter response');
  assert.deepEqual(calls, ['first', 'second']);
});

test('legacy registry/caller injection still routes and keeps paid-target policy', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-provider-legacy-'));
  t.after(() => fs.rm(root, {recursive: true, force: true, maxRetries: 10}));
  const memory = new ProjectMemory(root);
  const paid = {...target, name: 'paid', tier: 'paid'};
  const registry = {paid};
  const router = new Router({rotation: ['paid:model-v1'], policy: 'free-first', allowPaid: false, maxConcurrency: 1,
    maxWorkersPerTarget: 1, timeoutMs: 1000, maxContextChars: 20000, maxRetries: 0,
    budget: {prices: {'paid:*': {input_per_million_usd: 0, output_per_million_usd: 0}}}}, memory,
  {registry, caller: async () => ({content: 'legacy response'})});
  assert.deepEqual(router.targets(), []);
  router.cfg.allowPaid = true;
  assert.deepEqual(router.targets().map(item => item.name), ['paid']);
  assert.equal(router.providerAdapter.registry, registry);
  assert.equal((await router.delegate({project_id: 'legacy-port', mission_id: 'm1', goal: 'compatibility', prompt: 'hello'})).content, 'legacy response');
});

test('legacy caller and discoverer override operations carried by providerRegistry', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-provider-legacy-ops-'));
  t.after(() => fs.rm(root, {recursive: true, force: true, maxRetries: 10}));
  const memory = new ProjectMemory(root);
  const registry = providerRegistry({});
  registry.fake = target;
  const router = new Router({rotation: ['fake:model-v1'], policy: 'free-first', allowPaid: false, maxConcurrency: 1,
    maxWorkersPerTarget: 1, timeoutMs: 1000, healthTimeoutMs: 1000, maxContextChars: 20000, maxRetries: 0,
    budget: {prices: {'fake:*': {input_per_million_usd: 0, output_per_million_usd: 0}}}}, memory,
  {registry, caller: async () => ({content: 'legacy override'}), discoverer: async () => ({ok: true, models: [{id: 'model-v1'}]})});
  assert.equal((await router.delegate({project_id: 'legacy-override', mission_id: 'm1', goal: 'compatibility', prompt: 'hello'})).content, 'legacy override');
  const discovered = await router.discover({provider: 'fake'});
  assert.equal(discovered.find(item => item.provider === 'fake').ok, true);
});
