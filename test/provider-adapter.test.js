import test from 'node:test';
import assert from 'node:assert/strict';
import fs, {readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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

test('Router core has no static dependency on provider composition or provider implementation', async () => {
  const source = await readFile(new URL('../src/core.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"].*\/(?:providers|provider-adapter)\.js['"]/);
});

test('Router rejects a separately supplied registry with an adapter to prevent parser/registry drift', async () => {
  const base = createDefaultProviderAdapter({});
  assert.throws(() => new Router({}, {}, {providerAdapter: base, registry: {other: target}}), /Pass provider operations through providerAdapter/);
});

test('Router uses an injected provider adapter for parsing, routing, invocation and catalog defaults', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-provider-port-'));
  t.after(() => fs.rm(root, {recursive: true, force: true, maxRetries: 10}));
  const memory = new ProjectMemory(root);
  const calls = [];
  const base = createDefaultProviderAdapter({});
  const adapter = {
    ...base,
    registry: {fake: target},
    parseTarget(value) {
      assert.equal(value, 'fake:model-v1');
      assert.equal(this.registry.fake, target);
      return this.registry.fake;
    },
    async call(received) { calls.push(received.name); return {content: 'adapter response'}; },
    catalogCapabilities: () => ({text: true, coding: true, reasoning: false, vision: false, tools: false, embeddings: false, streaming: false})
  };
  const router = new Router({rotation: ['fake:model-v1'], policy: 'free-first', maxConcurrency: 1, maxWorkersPerTarget: 1,
    timeoutMs: 1000, maxContextChars: 20000, maxRetries: 0, budget: {prices: {'fake:*': {input_per_million_usd: 0, output_per_million_usd: 0}}}}, memory,
  {providerAdapter: adapter});

  assert.deepEqual(router.targets().map(item => item.name), ['fake']);
  const result = await router.delegate({project_id: 'port-test', mission_id: 'm1', goal: 'test adapter substitution', prompt: 'hello'});
  assert.equal(result.content, 'adapter response');
  assert.deepEqual(calls, ['fake']);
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
