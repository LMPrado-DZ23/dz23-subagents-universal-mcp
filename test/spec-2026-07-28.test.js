import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {Router} from '../src/core.js';
import {createMcpHandler} from '../src/mcp.js';
import {createRpcProcessor} from '../src/rpc.js';

const SECRET = 'synthetic-credential-value-for-tests-only';
const TOKEN = 'cache-hint-test-token-not-a-real-secret-000';
const META = {'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': {name: 'fixture', version: '1'}, 'io.modelcontextprotocol/clientCapabilities': {}};

async function fixture(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dz23-cache-hints-'));
  t.after(() => fsp.rm(dir, {recursive: true, force: true}));
  const memory = new ProjectMemory(dir);
  const registry = {local: {name: 'local', baseURL: 'http://fixture.invalid', apiKey: SECRET, keyName: 'LOCAL_KEY',
    credentialSource: 'env:LOCAL_KEY', defaultModel: 'm', tier: 'local', protocol: 'openai', location: 'local',
    capabilities: {text: true}, enabled: true, configured: true}};
  const cfg = {host: '127.0.0.1', port: 0, token: TOKEN, rotation: [], allowPaid: false, policy: 'free-first',
    maxConcurrency: 2, maxWorkersPerTarget: 2, timeoutMs: 1000, maxContextChars: 20000};
  const router = new Router(cfg, memory, {registry, caller: async () => ({content: 'ok'})});
  const process = createRpcProcessor(createMcpHandler(router, memory));
  return {memory, process};
}

/** Initialize a session and keep the context the handler mutates. */
async function openSession(process, protocolVersion) {
  if (protocolVersion === '2026-07-28') return {modern: true};
  const ctx = {session: {}};
  await process({jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion}}, ctx);
  return ctx;
}

async function send(process, message, ctx) {
  if (!ctx?.modern) return process(message, ctx);
  const params = {...(message.params || {}), _meta: META};
  return process({...message, params}, {});
}

async function checkpoint(process, ctx) {
  const res = await send(process, {jsonrpc: '2.0', id: 9, method: 'tools/call',
    params: {name: 'memory_checkpoint', arguments: {project_id: 'cachehints', mission_id: 'probe', status: 'active'}}}, ctx);
  assert.equal(res.response.result.isError, undefined);
}

test('tools/list carries cache hints on 2026-07-28', async t => {
  const {process} = await fixture(t);
  const ctx = await openSession(process, '2026-07-28');
  const result = (await send(process, {jsonrpc: '2.0', id: 2, method: 'tools/list'}, ctx)).response.result;
  assert.equal(result.ttlMs, 30_000);
  assert.equal(result.cacheScope, 'private');
  assert.ok(Array.isArray(result.tools));
});

test('server/discover reports protocol versions, capabilities and identity without initialization', async t => {
  const {process} = await fixture(t);
  const result = (await process({jsonrpc: '2.0', id: 'discover', method: 'server/discover', params: {_meta: META}})).response.result;
  assert.deepEqual(result.supportedVersions, ['2026-07-28', '2025-11-25', '2025-06-18']);
  assert.equal(result.resultType, 'complete');
  assert.equal(result._meta['io.modelcontextprotocol/serverInfo'].name, 'dz23-subagents-universal');
  assert.ok(result.capabilities.tools);
});

test('server/discover refuses a legacy call without per-request metadata', async t => {
  const {process} = await fixture(t);
  const response = await process({jsonrpc: '2.0', id: 1, method: 'server/discover'});
  assert.equal(response.response.error.code, -32600);
});

test('modern requests are stateless and reject unsupported or incomplete per-request metadata', async t => {
  const {process} = await fixture(t);
  const good = await process({jsonrpc: '2.0', id: 1, method: 'tools/list', params: {_meta: META}});
  assert.equal(good.response.result.ttlMs, 30_000);
  const unsupported = await process({jsonrpc: '2.0', id: 2, method: 'tools/list', params: {_meta: {...META, 'io.modelcontextprotocol/protocolVersion': '2099-01-01'}}});
  assert.equal(unsupported.response.error.code, -32022);
  assert.deepEqual(unsupported.response.error.data, {supported: ['2026-07-28', '2025-11-25', '2025-06-18'], requested: '2099-01-01'});
  const incomplete = await process({jsonrpc: '2.0', id: 3, method: 'tools/list', params: {_meta: {'io.modelcontextprotocol/protocolVersion': '2026-07-28'}}});
  assert.equal(incomplete.response.error.code, -32602);
  const logLevelOnly = await process({jsonrpc: '2.0', id: 6, method: 'tools/list', params: {_meta: {'io.modelcontextprotocol/logLevel': 'info'}}});
  assert.equal(logLevelOnly.response.error.code, -32602);
  const invalidMetadata = await process({jsonrpc: '2.0', id: 5, method: 'tools/list', params: {_meta: '2026-07-28'}});
  assert.equal(invalidMetadata.response.error.code, -32602);
  const invalidCapabilities = await process({jsonrpc: '2.0', id: 7, method: 'tools/list', params: {_meta: {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {elicitation: {form: 'bad'}},
  }}});
  assert.equal(invalidCapabilities.response.error.code, -32602);
  const invalidLogLevel = await process({jsonrpc: '2.0', id: 8, method: 'tools/list', params: {_meta: {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {},
    'io.modelcontextprotocol/logLevel': 'verbose',
  }}});
  assert.equal(invalidLogLevel.response.error.code, -32602);
  const legacyInit = await process({jsonrpc: '2.0', id: 4, method: 'initialize', params: {protocolVersion: '2026-07-28'}});
  assert.equal(legacyInit.response.error.code, -32022);
});

test('legacy requests accept MCP extension metadata without modern protocol context', async t => {
  const {process} = await fixture(t);
  const ctx = await openSession(process, '2025-11-25');
  const response = await process({jsonrpc: '2.0', id: 8, method: 'tools/list', params: {_meta: {progressToken: 'codex-progress-1', traceparent: '00-0af7651916cd43dd8448eb211c80319c-00f067aa0ba902b7-01'}}}, ctx);
  assert.ok(Array.isArray(response.response.result.tools));
  assert.equal('ttlMs' in response.response.result, false);
  assert.equal('cacheScope' in response.response.result, false);
});

test('modern protocol metadata allows omitted clientInfo and recognizes logLevel', async t => {
  const {process} = await fixture(t);
  const metadata = {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {},
    'io.modelcontextprotocol/logLevel': 'info',
  };
  const response = await process({jsonrpc: '2.0', id: 10, method: 'tools/list', params: {_meta: metadata}});
  assert.equal(response.response.result.ttlMs, 30_000);
  assert.equal(response.response.result.cacheScope, 'private');
});

test('opaque request metadata preserves negotiated context for requests and notifications', async () => {
  const contexts = [];
  const process = createRpcProcessor(async (_message, ctx) => { contexts.push(ctx); return {ok: true}; });
  const ctx = {session: {protocolVersion: '2025-11-25'}};
  const request = await process({jsonrpc: '2.0', id: 11, method: 'tools/list', params: {_meta: {progressToken: 1}}}, ctx);
  assert.equal(request.response.result.ok, true);
  assert.equal(contexts[0].session, ctx.session);
  const notification = await process({jsonrpc: '2.0', method: 'notifications/cancelled', params: {_meta: {progressToken: 2}}}, ctx);
  assert.equal(notification.response, null);
  assert.equal(contexts[1].session, ctx.session);
});

test('invalid notifications carrying metadata are silently dropped without a response', async () => {
  let calls = 0;
  const process = createRpcProcessor(async () => { calls++; return {ok: true}; });
  const malformedMeta = await process({jsonrpc: '2.0', method: 'notifications/cancelled', params: {_meta: 'bad'}});
  const incompleteModernMeta = await process({jsonrpc: '2.0', method: 'notifications/cancelled', params: {_meta: {'io.modelcontextprotocol/logLevel': 'info'}}});
  const invalidParams = await process({jsonrpc: '2.0', method: 'notifications/cancelled', params: []});
  assert.equal(malformedMeta.response, null);
  assert.equal(incompleteModernMeta.response, null);
  assert.equal(invalidParams.response, null);
  assert.equal(calls, 0);
});

test('resources/list carries cache hints on 2026-07-28', async t => {
  const {process} = await fixture(t);
  const ctx = await openSession(process, '2026-07-28');
  await checkpoint(process, ctx);
  const result = (await send(process, {jsonrpc: '2.0', id: 3, method: 'resources/list'}, ctx)).response.result;
  assert.equal(result.ttlMs, 60_000);
  assert.equal(result.cacheScope, 'private');
});

test('prompts/list carries public cache hints on 2026-07-28', async t => {
  const {process} = await fixture(t);
  const ctx = await openSession(process, '2026-07-28');
  const result = (await send(process, {jsonrpc: '2.0', id: 4, method: 'prompts/list'}, ctx)).response.result;
  assert.equal(result.ttlMs, 60_000);
  assert.equal(result.cacheScope, 'public');
});

test('resources/read carries ttlMs 0 on 2026-07-28', async t => {
  const {process} = await fixture(t);
  const ctx = await openSession(process, '2026-07-28');
  await checkpoint(process, ctx);
  const result = (await send(process, {jsonrpc: '2.0', id: 5, method: 'resources/read',
    params: {uri: 'dz23://mission/cachehints/probe'}}, ctx)).response.result;
  assert.equal(result.ttlMs, 0);
  assert.equal(result.cacheScope, 'private');
  assert.ok(Array.isArray(result.contents));
});

test('older revisions keep the plain result without cache hints', async t => {
  const {process} = await fixture(t);
  const ctx = await openSession(process, '2025-11-25');
  const result = (await process({jsonrpc: '2.0', id: 6, method: 'tools/list'}, ctx)).response.result;
  assert.equal('ttlMs' in result, false);
  assert.equal('cacheScope' in result, false);
});

test('structured tools expose an object outputSchema', async t => {
  const {process} = await fixture(t);
  const ctx = await openSession(process, '2026-07-28');
  const {tools} = (await send(process, {jsonrpc: '2.0', id: 7, method: 'tools/list'}, ctx)).response.result;
  const byName = new Map(tools.map(tool => [tool.name, tool]));
  for (const name of ['list_models', 'provider_inventory', 'mission_status', 'routing_explain', 'cost_estimate', 'account_status']) {
    const tool = byName.get(name);
    assert.ok(tool, `${name} is listed`);
    assert.equal(tool.outputSchema?.type, 'object', `${name} has an object outputSchema`);
    assert.ok(tool.inputSchema, `${name} kept its inputSchema`);
    assert.ok(tool.annotations, `${name} kept its annotations`);
  }
  assert.equal(tools.filter(tool => tool.outputSchema).length >= 6, true);
});
