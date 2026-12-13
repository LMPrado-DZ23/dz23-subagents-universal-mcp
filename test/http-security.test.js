import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {request} from 'node:http';
import {ProjectMemory} from '../src/memory.js';
import {Router} from '../src/core.js';
import {createMcpHandler} from '../src/mcp.js';
import {startHttp, httpSecurityProblem} from '../src/http.js';
import {RateLimiter} from '../src/ratelimit.js';
import {loadMcpToken, loadScopedTokens, createAuthenticator, sha256Hex} from '../src/auth.js';
import {config, parseWeights} from '../src/config.js';
import {ConfigError, RateLimitError} from '../src/errors.js';
import {makeSystemProviderAttemptEvent} from '../src/system-provider-attempts.js';
import {systemProviderAttemptDigest, systemProviderReconciliationDigest} from '../src/system-provider-reconciliations.js';

const TOKEN = 'http-security-primary-token-for-tests-0000';
const READER_TOKEN = 'http-security-reader-token-for-tests-1111';

async function tempDir(t, prefix = 'dz23-httpsec-') {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fsp.rm(dir, {recursive: true, force: true}));
  return dir;
}

async function serve(t, {cfg = {}, caller} = {}) {
  const dir = await tempDir(t);
  const memory = new ProjectMemory(dir);
  const registry = {local: {name: 'local', baseURL: 'http://fixture.invalid', apiKey: 'local', keyName: 'LOCAL', credentialSource: 'none', defaultModel: 'm',
    tier: 'local', protocol: 'openai', location: 'local', capabilities: {text: true}, enabled: true, configured: true}};
  const full = {host: '127.0.0.1', port: 0, token: TOKEN, rotation: ['local:m'], allowPaid: false, policy: 'free-first', maxConcurrency: 4,
    maxWorkersPerTarget: 4, timeoutMs: 5000, maxContextChars: 20000, ...cfg,
    ...(cfg.workspaceRoots === true ? {workspaceRoots: [dir]} : {})};
  const calls = {count: 0};
  const router = new Router(full, memory, {registry, caller: async (...args) => { calls.count++; return caller ? caller(...args) : {content: 'ok'}; }});
  const server = await startHttp(full, router, memory, createMcpHandler(router, memory));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const url = `http://127.0.0.1:${server.address().port}`;
  const rpc = (body, token = TOKEN) => fetch(`${url}/mcp`, {method: 'POST', body: JSON.stringify(body),
    headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'}});
  return {url, server, calls, memory, router, dir, rpc};
}

const toolCall = (id, name, args) => ({jsonrpc: '2.0', id, method: 'tools/call', params: {name, arguments: args}});
const normalizedPath = value => {
  let input = String(value);
  if (process.platform === 'win32') input = input.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '');
  const resolved = path.resolve(input);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};
const samePath = (left, right) => normalizedPath(left) === normalizedPath(right);

test('DZ23_MCP_TOKEN_FILE: trailing whitespace trimmed, ambiguity and unreadable files refused', async t => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'token');
  fs.writeFileSync(file, `${TOKEN}\r\n\n`, {mode: 0o600});
  assert.deepEqual(loadMcpToken({DZ23_MCP_TOKEN_FILE: file}), {token: TOKEN, source: 'file:DZ23_MCP_TOKEN_FILE', warnings: []});
  assert.equal(loadMcpToken({DZ23_MCP_TOKEN: TOKEN}).source, 'env:DZ23_MCP_TOKEN');
  assert.throws(() => loadMcpToken({DZ23_MCP_TOKEN: TOKEN, DZ23_MCP_TOKEN_FILE: file}), error => error instanceof ConfigError && /Set only one/.test(error.message) && !error.message.includes(TOKEN));
  assert.throws(() => loadMcpToken({DZ23_MCP_TOKEN_FILE: path.join(dir, 'missing')}), /Cannot read DZ23_MCP_TOKEN_FILE/);
  fs.writeFileSync(path.join(dir, 'blank'), ' \n\t\n');
  assert.throws(() => loadMcpToken({DZ23_MCP_TOKEN_FILE: path.join(dir, 'blank')}), /DZ23_MCP_TOKEN_FILE is empty/);
  fs.writeFileSync(path.join(dir, 'spaced'), 'two words');
  assert.throws(() => loadMcpToken({DZ23_MCP_TOKEN_FILE: path.join(dir, 'spaced')}), /printable ASCII/);
  const cfg = config({DZ23_MCP_TOKEN_FILE: file, DZ23_STATE_DIR: dir});
  assert.equal(cfg.token, TOKEN);
  assert.equal(JSON.stringify(cfg.configIssues).includes(TOKEN), false);
  if (process.platform !== 'win32') {
    fs.chmodSync(file, 0o644);
    assert.match(loadMcpToken({DZ23_MCP_TOKEN_FILE: file}).warnings[0], /chmod 600/);
  }
});

test('scoped token files store digests and are validated strictly', async t => {
  const dir = await tempDir(t);
  const write = content => { const f = path.join(dir, `tokens-${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(content)); return f; };
  const good = write({tokens: [{id: 'reader', sha256: sha256Hex(READER_TOKEN), scopes: ['memory:read']}]});
  assert.deepEqual(loadScopedTokens({DZ23_AUTH_MODE: 'scoped', DZ23_MCP_TOKENS_FILE: good}).tokens, [{id: 'reader', sha256: sha256Hex(READER_TOKEN), scopes: ['memory:read']}]);
  const bounded = write({tokens: [{id: 'tenant', sha256: sha256Hex(READER_TOKEN), scopes: ['memory:read', 'workspace:read'], project_ids: ['tenant-a'], workspace_roots: [dir]}]});
  assert.deepEqual(loadScopedTokens({DZ23_AUTH_MODE: 'scoped', DZ23_MCP_TOKENS_FILE: bounded}).tokens[0], {
    id: 'tenant', sha256: sha256Hex(READER_TOKEN), scopes: ['memory:read', 'workspace:read'], projectIds: ['tenant-a'], workspaceRoots: [path.resolve(dir)]
  });
  const multiProjectWorkspace = write({tokens: [{id: 'shared-reader', sha256: sha256Hex('another-reader-token-123456789'), scopes: ['workspace:read'], project_ids: ['tenant-a', 'tenant-b'], workspace_roots: [dir]}]});
  assert.throws(() => loadScopedTokens({DZ23_AUTH_MODE: 'scoped', DZ23_MCP_TOKENS_FILE: multiProjectWorkspace}), /only one project when workspace or Git read scopes/);
  const multiProjectGit = write({tokens: [{id: 'shared-git', sha256: sha256Hex('another-git-token-123456789'), scopes: ['git:read'], project_ids: ['tenant-a', 'tenant-b'], workspace_roots: [dir]}]});
  assert.throws(() => loadScopedTokens({DZ23_AUTH_MODE: 'scoped', DZ23_MCP_TOKENS_FILE: multiProjectGit}), /only one project when workspace or Git read scopes/);
  const duplicateProject = write({tokens: [{id: 'one-project', sha256: sha256Hex('another-duplicate-token-123456789'), scopes: ['workspace:read'], project_ids: ['tenant-a', 'tenant-a'], workspace_roots: [dir]}]});
  assert.deepEqual(loadScopedTokens({DZ23_AUTH_MODE: 'scoped', DZ23_MCP_TOKENS_FILE: duplicateProject}).tokens[0].projectIds, ['tenant-a']);
  const multiProjectMemory = write({tokens: [{id: 'shared-memory', sha256: sha256Hex('another-memory-token-123456789'), scopes: ['memory:read'], project_ids: ['tenant-a', 'tenant-b']}]});
  assert.equal(loadScopedTokens({DZ23_AUTH_MODE: 'scoped', DZ23_MCP_TOKENS_FILE: multiProjectMemory}).tokens[0].projectIds.length, 2);
  assert.throws(() => loadScopedTokens({DZ23_AUTH_MODE: 'multi'}), /DZ23_AUTH_MODE must be one of/);
  assert.throws(() => loadScopedTokens({DZ23_AUTH_MODE: 'scoped'}), /requires DZ23_MCP_TOKENS_FILE/);
  assert.throws(() => loadScopedTokens({DZ23_AUTH_MODE: 'scoped', DZ23_MCP_TOKENS_FILE: write({tokens: [{id: 'x', sha256: READER_TOKEN, scopes: ['memory:read']}]})}), /64 lowercase hex/);
  assert.throws(() => loadScopedTokens({DZ23_AUTH_MODE: 'scoped', DZ23_MCP_TOKENS_FILE: write({tokens: [{id: 'x', sha256: sha256Hex('a'), scopes: ['root']}]})}), /subset of/);
  const dup = {id: 'x', sha256: sha256Hex('a'), scopes: ['memory:read']};
  assert.throws(() => loadScopedTokens({DZ23_AUTH_MODE: 'scoped', DZ23_MCP_TOKENS_FILE: write({tokens: [dup, {...dup, id: 'y'}]})}), /duplicates/);
  assert.match(loadScopedTokens({DZ23_MCP_TOKENS_FILE: good}).warnings[0], /ignored/);
});

test('authenticator derives identity and scopes from the token, never from project ids', () => {
  const auth = createAuthenticator({token: TOKEN, scopedTokens: [{id: 'reader', sha256: sha256Hex(READER_TOKEN), scopes: ['memory:read']}]});
  assert.equal(auth.authenticate(`Bearer ${TOKEN}`).identity, 'token:primary');
  assert.equal(auth.authenticate(`Bearer ${TOKEN}`).scopes.has('delegate:execute'), true);
  const reader = auth.authenticate(`Bearer ${READER_TOKEN}`);
  assert.deepEqual([reader.identity, [...reader.scopes]], ['token:reader', ['memory:read']]);
  assert.equal(auth.authenticate('Bearer wrong-token'), null);
  assert.equal(auth.authenticate(TOKEN), null);
  assert.equal(auth.authenticate(undefined), null);
  const open = createAuthenticator({});
  assert.deepEqual([open.required, open.authenticate(undefined, '127.0.0.1').identity], [false, 'ip:127.0.0.1']);
});

test('revoked scoped token is rejected after HTTP service restarts with rotated allowlist', async t => {
  const scopedToken = 'http-security-revocation-token-for-tests-9999';
  const {server, memory, router} = await serve(t, {cfg: {scopedTokens: [
    {id: 'revocable', sha256: sha256Hex(scopedToken), scopes: ['memory:read']}
  ]}});
  const oldUrl = `http://127.0.0.1:${server.address().port}`;
  const call = url => fetch(`${url}/mcp`, {method: 'POST', body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/list'}),
    headers: {authorization: `Bearer ${scopedToken}`, 'content-type': 'application/json'}});
  assert.equal((await call(oldUrl)).status, 200, 'configured token is accepted before revocation');

  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  const rotatedCfg = {...router.cfg, port: 0, scopedTokens: []};
  const restarted = await startHttp(rotatedCfg, router, memory, createMcpHandler(router, memory));
  t.after(() => new Promise(resolve => { restarted.closeAllConnections(); restarted.close(() => resolve()); }));
  const revoked = await call(`http://127.0.0.1:${restarted.address().port}`);
  assert.equal(revoked.status, 401, 'removed token is rejected after the new authenticator loads');
});

test('insecure HTTP binds are refused', () => {
  assert.match(httpSecurityProblem({host: '0.0.0.0'}), /requires DZ23_MCP_TOKEN/);
  assert.match(httpSecurityProblem({host: '0.0.0.0', token: 'short'}), /at least 32/);
  assert.equal(httpSecurityProblem({host: '0.0.0.0', token: TOKEN}), null);
  assert.match(httpSecurityProblem({host: '0.0.0.0', scopedTokens: [{id: 'a'}]}), /require explicit project_ids/);
  assert.equal(httpSecurityProblem({host: '0.0.0.0', scopedTokens: [{id: 'a', projectIds: ['project-a']}]}), null);
  assert.match(httpSecurityProblem({host: '0.0.0.0', scopedTokens: [{id: 'a', projectIds: ['project-a'], scopes: ['workspace:read']}]}), /require explicit workspace_roots/);
  assert.equal(httpSecurityProblem({host: '0.0.0.0', scopedTokens: [{id: 'a', projectIds: ['project-a'], scopes: ['workspace:read'], workspaceRoots: ['/work']}]}), null);
  assert.match(httpSecurityProblem({host: '0.0.0.0', scopedTokens: [{id: 'a', projectIds: ['project-a', 'project-b'], scopes: ['workspace:read'], workspaceRoots: ['/work']}]}), /Workspace\/Git-scoped tokens may authorize only one project_id per token/);
  assert.equal(httpSecurityProblem({host: '0.0.0.0', scopedTokens: [{id: 'a', projectIds: ['project-a', 'project-a'], scopes: ['workspace:read'], workspaceRoots: ['/work']}]}), null);
  assert.equal(httpSecurityProblem({host: '0.0.0.0', scopedTokens: [{id: 'a', projectIds: new Set(['project-a']), scopes: ['git:read'], workspaceRoots: ['/work']}]}), null);
  assert.match(httpSecurityProblem({host: '0.0.0.0', scopedTokens: [{id: 'a', projectIds: new Set(['project-a', 'project-b']), scopes: ['git:read'], workspaceRoots: ['/work']}]}), /Workspace\/Git-scoped tokens/);
  assert.equal(httpSecurityProblem({host: '127.0.0.1'}), null);
  assert.throws(() => parseWeights('delegate:5'), /DZ23_RATE_LIMIT_WEIGHTS/);
  assert.equal(parseWeights('moderate:9').moderate, 9);
});

test('rate limiter: identity and tool buckets refill over the window; concurrency slots release once', () => {
  let now = 0;
  const limiter = new RateLimiter({windowMs: 60_000, points: 20, toolPoints: 10, maxConcurrent: 2, now: () => now});
  limiter.consume('a', {tool: 'delegate', costClass: 'moderate'});
  limiter.consume('a', {tool: 'delegate', costClass: 'moderate'});
  assert.throws(() => limiter.consume('a', {tool: 'delegate', costClass: 'moderate'}), error => error instanceof RateLimitError && error.limit === 'tool' && error.retryAfterMs === 30_000);
  limiter.consume('a', {tool: 'consensus', costClass: 'moderate'});
  limiter.consume('a', {tool: 'swarm_run', costClass: 'moderate'});
  assert.throws(() => limiter.consume('a', {tool: 'other', costClass: 'moderate'}), error => error.limit === 'identity');
  limiter.consume('b', {tool: 'delegate', costClass: 'moderate'});
  now = 30_000;
  limiter.consume('a', {tool: 'delegate', costClass: 'moderate'});
  const first = limiter.acquire('a');
  limiter.acquire('a');
  assert.throws(() => limiter.acquire('a'), error => error.limit === 'concurrency');
  first();
  first();
  assert.equal(limiter.active.get('a'), 1);
  assert.throws(() => limiter.check('b', 100), RateLimitError);
  now = 10 * 60_000;
  const release = limiter.admitTool('c', 'delegate', 'moderate');
  assert.equal(limiter.active.get('c'), 1);
  release();
  assert.equal(limiter.active.has('c'), false);
  // A class heavier than the bucket can never be admitted; its slot is released immediately.
  assert.throws(() => limiter.admitTool('c', 'swarm_run', 'very_expensive'), error => error.retryAfterMs === 60_000);
  assert.equal(limiter.active.has('c'), false);
  const cfg = config({DZ23_RATE_LIMIT_POINTS: '20', DZ23_STATE_DIR: os.tmpdir()});
  assert.ok(cfg.configIssues.some(issue => issue.variable === 'DZ23_RATE_LIMIT_WEIGHTS' && issue.level === 'error'));
});

test('HTTP rate limit returns 429 with Retry-After before any provider call', async t => {
  const {url, calls, rpc} = await serve(t, {cfg: {rateLimit: {enabled: true, windowMs: 60_000, points: 100, toolPoints: 5, maxConcurrent: 4}}});
  const first = await rpc(toolCall(1, 'delegate', {project_id: 'p', mission_id: 'm', prompt: 'x'}));
  assert.equal(first.status, 200);
  assert.equal(calls.count, 1);
  const second = await rpc(toolCall(2, 'delegate', {project_id: 'p', mission_id: 'm', prompt: 'x'}));
  assert.equal(second.status, 429);
  assert.ok(Number(second.headers.get('retry-after')) >= 1);
  const body = await second.json();
  assert.deepEqual([body.id, body.error.code, body.error.data.limit], [2, -32001, 'tool']);
  const rest = await fetch(`${url}/api/delegate`, {method: 'POST', headers: {authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json'}, body: JSON.stringify({prompt: 'x'})});
  assert.equal(rest.status, 429);
  assert.equal(calls.count, 1, 'rejected calls must not reach the provider');
  assert.equal((await rpc(toolCall(3, 'list_models', {}))).status, 200, 'other tools keep their own budget');
});

test('scoped tokens: forbidden tools return 403 before execution; project_id grants nothing', async t => {
  const scopedTokens = [{id: 'reader', sha256: sha256Hex(READER_TOKEN), scopes: ['memory:read']}];
  const {calls, rpc, url} = await serve(t, {cfg: {scopedTokens}});
  const listed = await rpc({jsonrpc: '2.0', id: 0, method: 'tools/list'}, READER_TOKEN);
  const visibleTools = (await listed.json()).result.tools.map(tool => tool.name);
  assert.ok(visibleTools.includes('mission_status'));
  assert.ok(!visibleTools.includes('delegate'));
  const restListing = await fetch(`${url}/mcp/tools`, {headers: {authorization: `Bearer ${READER_TOKEN}`}});
  assert.ok(!(await restListing.json()).tools.some(tool => tool.name === 'delegate'));
  const status = await rpc(toolCall(1, 'mission_status', {project_id: 'p', mission_id: 'm'}), READER_TOKEN);
  assert.equal(status.status, 200);
  const denied = await rpc(toolCall(2, 'delegate', {project_id: 'p', mission_id: 'm', prompt: 'x'}), READER_TOKEN);
  assert.equal(denied.status, 403);
  const body = await denied.json();
  assert.deepEqual([body.error.code, body.error.data.required_scopes], [-32002, ['delegate:execute', 'memory:write']]);
  assert.equal((await rpc(toolCall(3, 'project_init', {project_id: 'reader'}), READER_TOKEN)).status, 403);
  assert.equal((await fetch(`${url}/metrics`, {headers: {authorization: `Bearer ${READER_TOKEN}`}})).status, 404);
  assert.equal(calls.count, 0);
  assert.equal((await rpc(toolCall(4, 'delegate', {project_id: 'p', mission_id: 'm', prompt: 'x'}))).status, 200);
  assert.equal(calls.count, 1);
  assert.equal((await rpc(toolCall(5, 'list_models', {}), 'unknown-token-value')).status, 401);
});

test('scoped delegates cannot read workspace files or send them to providers without workspace:read', async t => {
  const delegateToken = 'http-security-delegate-token-for-tests-2222';
  const scopedTokens = [{id: 'delegate', sha256: sha256Hex(delegateToken), scopes: ['delegate:execute', 'memory:write']}];
  const {calls, rpc, router, dir} = await serve(t, {cfg: {scopedTokens}});
  router.cfg.workspaceRoots = [dir];
  const workspace = path.join(dir, 'project');
  await fsp.mkdir(workspace);
  await fsp.writeFile(path.join(workspace, 'source.js'), 'synthetic private workspace text');
  const response = await rpc(toolCall(1, 'delegate', {project_id: 'p', mission_id: 'm', prompt: 'review', workspace, context: {files: ['source.js']}}), delegateToken);
  assert.equal(response.status, 403);
  assert.deepEqual((await response.json()).error.data.required_scopes, ['workspace:read']);
  assert.equal(calls.count, 0);
});

test('scoped project tokens cannot read or write another project and resource lists are filtered', async t => {
  const scopedToken = 'http-security-project-token-for-tests-3333';
  const scopedTokens = [{id: 'project-reader', sha256: sha256Hex(scopedToken), scopes: ['memory:read', 'memory:write', 'workspace:read', 'mission:control'], projectIds: ['tenant-a'], workspaceRoots: [path.join(os.tmpdir(), 'dz23-unrelated-token-root')]}];
  const {rpc, memory, router, dir} = await serve(t, {cfg: {scopedTokens, workspaceRoots: true}});
  await memory.recordCheckpoint('tenant-a', 'mission-a', {status: 'active', next_action: 'allowed'});
  await memory.recordCheckpoint('tenant-b', 'mission-b', {status: 'active', next_action: 'private'});
  const writeAllowed = await rpc(toolCall(1, 'memory_checkpoint', {project_id: 'tenant-a', mission_id: 'mission-a', status: 'active'}), scopedToken);
  assert.equal(writeAllowed.status, 200);
  const writeDenied = await rpc(toolCall(2, 'memory_checkpoint', {project_id: 'tenant-b', mission_id: 'mission-b', status: 'active'}), scopedToken);
  assert.equal(writeDenied.status, 403);
  assert.deepEqual((await writeDenied.json()).error.data.required_scopes, ['project:access']);
  const readDenied = await rpc(toolCall(3, 'mission_status', {project_id: 'tenant-b', mission_id: 'mission-b'}), scopedToken);
  assert.equal(readDenied.status, 403);
  const list = await rpc({jsonrpc: '2.0', id: 4, method: 'resources/list'}, scopedToken);
  assert.deepEqual((await list.json()).result.resources.map(resource => resource.uri), ['dz23://mission/tenant-a/mission-a']);
  const resourceDenied = await rpc({jsonrpc: '2.0', id: 5, method: 'resources/read', params: {uri: 'dz23://mission/tenant-b/mission-b'}}, scopedToken);
  assert.equal((await resourceDenied.json()).error.message, 'Resource not found');
  const missions = await rpc(toolCall(6, 'mission_list', {}), scopedToken);
  assert.deepEqual((await missions.json()).result.structuredContent.missions.map(item => item.project_id), ['tenant-a']);
  await memory.startMission('tenant-b', 'job-private');
  await memory.updateMission('tenant-b', 'job-private', {loop_state: {job_id: 'job-persisted-private', status: 'running', iteration: 1}});
  const missionReads = [];
  const getMission = memory.getMission.bind(memory);
  memory.getMission = async (...args) => { missionReads.push(args); return getMission(...args); };
  const privateJobStatus = await rpc(toolCall(7, 'mission_status_job', {
    job_id: 'job-persisted-private', project_id: 'tenant-b', mission_id: 'job-private'
  }), scopedToken);
  const privateJobBody = await privateJobStatus.json();
  assert.equal(privateJobBody.result?.isError, true, JSON.stringify(privateJobBody));
  assert.equal(privateJobBody.result?.structuredContent?.error?.code, 'job_not_found');
  assert.deepEqual(missionReads, [], 'unauthorized persisted job status is denied before storage access');
  const workspace = path.join(dir, 'workspace');
  await fsp.mkdir(workspace);
  await fsp.writeFile(path.join(workspace, 'file.txt'), 'private');
  const workspaceRead = await rpc(toolCall(8, 'workspace_read', {workspace, path: 'file.txt'}), scopedToken);
  assert.equal(workspaceRead.status, 403, await workspaceRead.clone().text());
  assert.deepEqual((await workspaceRead.json()).error.data.required_scopes, ['workspace:root']);
});

test('budget reservation inspection enforces memory:read and project_ids over HTTP', async t => {
  const token = 'http-budget-read-token-for-tests-5555';
  const scopedTokens = [{id: 'budget-reader', sha256: sha256Hex(token), scopes: ['memory:read'], projectIds: ['tenant-a']}];
  const {rpc, memory} = await serve(t, {cfg: {scopedTokens}});
  await memory.startMission('tenant-a', 'mission-a');
  await memory.reserveBudgetReservation({id: 'usage-a', usage_id: 'usage-a', day: new Date().toISOString().slice(0, 10), scope: 'mission',
    calls: 1, tokens: 10, cost: 0.1, input_tokens: 2, status: 'reserved', created_at: new Date().toISOString(),
    project_id: 'tenant-a', mission_id: 'mission-a', attempt_id: 'attempt-a', provider_call_id: 'call-a', provider: 'fixture', model: 'fixture-model'},
  {dailyCostUsd: 1, projectCostUsd: 1, missionCostUsd: 1, missionCalls: 2, missionTokens: 100});
  const allowed = await rpc(toolCall(1, 'budget_reservations_list', {project_id: 'tenant-a'}), token);
  assert.equal(allowed.status, 200, await allowed.clone().text());
  assert.equal((await allowed.json()).result.structuredContent.total, 1);
  const denied = await rpc(toolCall(2, 'budget_reservations_list', {project_id: 'tenant-b'}), token);
  assert.equal(denied.status, 403);
  assert.deepEqual((await denied.json()).error.data.required_scopes, ['project:access']);
});

test('system reservation inventory requires admin:inventory over HTTP', async t => {
  const readerToken = 'http-system-budget-reader-token-5555';
  const adminToken = 'http-system-budget-admin-token-6666';
  const scopedTokens = [
    {id: 'system-reader', sha256: sha256Hex(readerToken), scopes: ['memory:read']},
    {id: 'system-admin', sha256: sha256Hex(adminToken), scopes: ['admin:inventory']}
  ];
  const {rpc, memory} = await serve(t, {cfg: {scopedTokens}});
  await memory.reserveBudgetReservation({id: 'system-http-a', usage_id: 'system-http-a', day: new Date().toISOString().slice(0, 10), scope: 'system',
    calls: 1, tokens: 10, cost: 0.1, input_tokens: 2, status: 'submitted', created_at: new Date().toISOString(), provider: 'fixture', model: 'fixture-model'},
  {dailyCostUsd: 1, projectCostUsd: 1, missionCostUsd: 1, missionCalls: 2, missionTokens: 100});
  const listing = await rpc({jsonrpc: '2.0', id: 1, method: 'tools/list'}, readerToken);
  assert.equal((await listing.json()).result.tools.some(tool => tool.name === 'budget_system_reservations_list'), false);
  const denied = await rpc(toolCall(2, 'budget_system_reservations_list', {}), readerToken);
  assert.equal(denied.status, 403);
  assert.deepEqual((await denied.json()).error.data.required_scopes, ['admin:inventory']);
  const allowed = await rpc(toolCall(3, 'budget_system_reservations_list', {}), adminToken);
  assert.equal(allowed.status, 200, await allowed.clone().text());
  assert.equal((await allowed.json()).result.structuredContent.reservations[0].usage_id, 'system-http-a');
});

test('system reconciliation requires its dedicated authenticated HTTP scope', async t => {
  const token='http-system-reconcile-token-for-tests-7777';
  const approver='http-system-reconcile-approver-token-8888';
  const scopedTokens=[{id:'system-reconciler',sha256:sha256Hex(token),scopes:['budget:reconcile']},
    {id:'system-approver',sha256:sha256Hex(approver),scopes:['budget:reconcile','budget:reconcile:approve']},
    {id:'system-reader',sha256:sha256Hex('http-system-budget-reader-token-6666'),scopes:['memory:read']}];
  const {rpc,memory}=await serve(t,{cfg:{scopedTokens}});
  const meta={attempt_id:'http-reconcile-attempt',provider_call_id:'http-reconcile-call',reservation_id:'http-reconcile-reservation',
    provider:'fixture',model:'fixture-model',operation:'verify_model'};
  const day=new Date().toISOString().slice(0,10);
  await memory.reserveBudgetReservation({id:meta.reservation_id,usage_id:meta.reservation_id,day,scope:'system',calls:1,tokens:2,cost:0.1,
    input_tokens:1,status:'reserved',created_at:new Date().toISOString(),...meta},
  {dailyCostUsd:1,projectCostUsd:null,missionCostUsd:null,missionCalls:null,missionTokens:null},makeSystemProviderAttemptEvent(meta,'prepared'));
  await memory.updateBudgetReservation(meta.reservation_id,{day,status:'submitted',updated_at:new Date().toISOString(),system_provider_attempt_event:makeSystemProviderAttemptEvent(meta,'submitted')});
  const unknown=makeSystemProviderAttemptEvent(meta,'unknown');
  await memory.appendSystemProviderAttemptEvent(unknown);
  const args={action_id:'http-reconcile-action',attempt_id:meta.attempt_id,provider_call_id:meta.provider_call_id,reservation_id:meta.reservation_id,
    expected_event_digest:systemProviderAttemptDigest(unknown),evidence_kind:'operator_note',evidence_digest:'f'.repeat(64)};
  const denied=await rpc(toolCall(1,'budget_system_reconcile',args),'http-system-budget-reader-token-6666');
  assert.equal(denied.status,403);
  const allowed=await rpc(toolCall(2,'budget_system_reconcile',args),token);
  assert.equal(allowed.status,200,await allowed.clone().text());
  const result=(await allowed.json()).result.structuredContent;
  assert.equal(result.decision,'unresolved');
  assert.equal(result.actor,'token:system-reconciler');
  assert.equal((await memory.listBudgetReservations(null,{scope:'system'})).total,1);
  const decisionArgs={action_id:'http-terminal-decision',resolves_action_id:result.action_id,attempt_id:meta.attempt_id,
    provider_call_id:meta.provider_call_id,reservation_id:meta.reservation_id,expected_event_digest:result.expected_event_digest,
    expected_open_digest:systemProviderReconciliationDigest(result),decision:'confirmed_not_applied',evidence_kind:'operator_note',evidence_digest:'e'.repeat(64)};
  const missingApproval=await rpc(toolCall(3,'budget_system_reconcile_decide',decisionArgs),token);
  assert.equal(missingApproval.status,403);
  const approved=await rpc(toolCall(4,'budget_system_reconcile_decide',decisionArgs),approver);
  assert.equal(approved.status,200,await approved.clone().text());
  assert.equal((await approved.json()).result.structuredContent.actor,'token:system-approver');
  assert.equal((await memory.listBudgetReservations(null,{scope:'system'})).total,0);
});

test('workspace_roots scopes apply without project_ids and pin authorized symlink targets', async t => {
  const scopedToken = 'http-security-root-only-token-for-tests-4444';
  const workspaceBase = await tempDir(t, 'dz23-httpsec-roots-');
  const rootA = path.join(workspaceBase, 'root-a');
  const rootB = path.join(workspaceBase, 'root-b');
  await Promise.all([fsp.mkdir(rootA), fsp.mkdir(rootB)]);
  await Promise.all([
    fsp.writeFile(path.join(rootA, 'value.txt'), 'authorized A'),
    fsp.writeFile(path.join(rootB, 'value.txt'), 'forbidden B')
  ]);
  const scopedTokens = [{id: 'root-reader', sha256: sha256Hex(scopedToken), scopes: ['workspace:read'], workspaceRoots: [rootA]}];
  const {rpc} = await serve(t, {cfg: {scopedTokens, workspaceRoots: [rootA, rootB]}});

  const denied = await rpc(toolCall(1, 'workspace_read', {workspace: rootB, path: 'value.txt'}), scopedToken);
  assert.equal(denied.status, 403);
  assert.deepEqual((await denied.json()).error.data.required_scopes, ['workspace:root']);

  const allowed = await rpc(toolCall(2, 'workspace_read', {workspace: rootA, path: 'value.txt'}), scopedToken);
  assert.equal(allowed.status, 200);
  assert.match(JSON.stringify(await allowed.json()), /authorized A/);

  const alias = path.join(workspaceBase, 'workspace-alias');
  await fsp.symlink(rootA, alias, 'junction');
  const realpath = fsp.realpath.bind(fsp);
  let swapped = false;
  t.mock.method(fsp, 'realpath', async (...args) => {
    const resolved = await realpath(...args);
    if (!swapped && path.resolve(String(args[0])) === path.resolve(alias)) {
      swapped = true;
      await fsp.unlink(alias);
      await fsp.symlink(rootB, alias, 'junction');
    }
    return resolved;
  });
  const pinned = await rpc(toolCall(3, 'workspace_read', {workspace: alias, path: 'value.txt'}), scopedToken);
  assert.equal(pinned.status, 200, await pinned.clone().text());
  assert.match(JSON.stringify(await pinned.json()), /authorized A/);

  const secret = path.join(workspaceBase, 'outside-secret.txt');
  await fsp.writeFile(secret, 'must never be disclosed');
  const probeLink = path.join(workspaceBase, 'file-link-probe');
  let fileSymlinkSupported = true;
  try { await fsp.symlink(secret, probeLink, 'file'); await fsp.unlink(probeLink); }
  catch (error) {
    if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes(error.code)) throw error;
    fileSymlinkSupported = false;
    t.diagnostic('Windows runner does not grant file-symlink creation; file-link race subcase skipped. Junction regressions still run.');
  }
  if (fileSymlinkSupported) {
    const canonicalValueFile = await fsp.realpath(path.join(rootA, 'value.txt'));
    const originalOpen = fsp.open.bind(fsp);
    let fileSwapped = false;
    let swappedFileTarget = null;
    let observedOpenPath = null;
    t.mock.method(fsp, 'open', async (...args) => {
      if (observedOpenPath === null) observedOpenPath = String(args[0]);
      if (!fileSwapped && samePath(args[0], canonicalValueFile)) {
        fileSwapped = true;
        await fsp.unlink(path.join(rootA, 'value.txt'));
        await fsp.symlink(secret, path.join(rootA, 'value.txt'), 'file');
        swappedFileTarget = await fsp.realpath(path.join(rootA, 'value.txt'));
      }
      return originalOpen(...args);
    });
    const swappedFile = await rpc(toolCall(4, 'workspace_read', {workspace: rootA, path: 'value.txt'}), scopedToken);
    assert.equal(swappedFile.status, 200);
    const swappedBody = await swappedFile.json();
    assert.equal(swappedBody.result.isError, true,
      `${JSON.stringify(swappedBody)}; open path=${observedOpenPath}; expected=${path.join(rootA, 'value.txt')}; swapped target=${swappedFileTarget}`);
    assert.doesNotMatch(JSON.stringify(swappedBody), /must never be disclosed/);
    assert.equal(fileSwapped, true);
  }

  const outsideListing = path.join(workspaceBase, 'outside-listing');
  const listingPath = path.join(rootA, 'listing');
  await Promise.all([fsp.mkdir(outsideListing), fsp.mkdir(listingPath)]);
  const canonicalListingPath = await fsp.realpath(listingPath);
  await fsp.writeFile(path.join(outsideListing, 'private-entry-name.txt'), 'private directory data');
  const originalReaddir = fsp.readdir.bind(fsp);
  let listingSwapped = false;
  let searchSwapped = false;
  const searchPath = path.join(rootA, 'searchdir');
  const outsideSearch = path.join(workspaceBase, 'outside-search');
  await Promise.all([fsp.mkdir(searchPath), fsp.mkdir(outsideSearch)]);
  const canonicalSearchPath = await fsp.realpath(searchPath);
  await fsp.writeFile(path.join(outsideSearch, 'private-search-name.txt'), 'external unique search marker');
  t.mock.method(fsp, 'readdir', async (...args) => {
    const requested = path.resolve(String(args[0]));
    if (!listingSwapped && samePath(requested, canonicalListingPath)) {
      listingSwapped = true;
      await fsp.rmdir(listingPath);
      await fsp.symlink(outsideListing, listingPath, 'junction');
    }
    if (!searchSwapped && samePath(requested, canonicalSearchPath)) {
      searchSwapped = true;
      await fsp.rmdir(searchPath);
      await fsp.symlink(outsideSearch, searchPath, 'junction');
    }
    return originalReaddir(...args);
  });
  const listing = await rpc(toolCall(5, 'workspace_read', {workspace: rootA, path: 'listing'}), scopedToken);
  const listingBody = await listing.json();
  assert.equal(listingBody.result.isError, true);
  assert.doesNotMatch(JSON.stringify(listingBody), /private-entry-name/);
  const search = await rpc(toolCall(6, 'workspace_search', {workspace: rootA, query: 'external unique'}), scopedToken);
  const searchBody = await search.json();
  assert.equal(searchBody.result.isError, true);
  assert.doesNotMatch(JSON.stringify(searchBody), /external unique search marker|private-search-name/);
  assert.equal(listingSwapped, true);
  assert.equal(searchSwapped, true);
});

test('repeated authentication failures from one address are throttled', async t => {
  const {rpc} = await serve(t, {cfg: {rateLimit: {enabled: true, windowMs: 60_000, points: 10, toolPoints: 10, maxConcurrent: 2}}});
  assert.equal((await rpc({jsonrpc: '2.0', id: 1, method: 'ping'}, 'bad-1')).status, 401);
  assert.equal((await rpc({jsonrpc: '2.0', id: 2, method: 'ping'}, 'bad-2')).status, 401);
  const third = await rpc({jsonrpc: '2.0', id: 3, method: 'ping'}, 'bad-3');
  assert.equal(third.status, 429);
  assert.ok(third.headers.get('retry-after'));
  // Only failing attempts are throttled: a valid token from the same address is never locked out.
  assert.equal((await rpc({jsonrpc: '2.0', id: 4, method: 'ping'})).status, 200);
});

test('in-flight cap answers 503 and releases the slot afterwards', async t => {
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const {url, rpc} = await serve(t, {cfg: {http: {maxInflight: 1}}, caller: async () => { entered.resolve(); await gate.promise; return {content: 'late'}; }});
  const slow = rpc(toolCall(1, 'delegate', {project_id: 'p', mission_id: 'm', prompt: 'x'}));
  await entered.promise;
  const busy = await fetch(`${url}/healthz`, {headers: {authorization: `Bearer ${TOKEN}`}});
  assert.deepEqual([busy.status, busy.headers.get('retry-after')], [503, '1']);
  gate.resolve();
  assert.equal((await slow).status, 200);
  assert.equal((await fetch(`${url}/healthz`, {headers: {authorization: `Bearer ${TOKEN}`}})).status, 200);
});

function rawPost(url, {declaredLength, bodyPart}) {
  return new Promise((resolve, reject) => {
    const req = request(`${url}/mcp`, {method: 'POST', headers: {authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', 'content-length': declaredLength}}, res => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', error => (error.code === 'ECONNRESET' || error.code === 'EPIPE') ? undefined : reject(error));
    if (bodyPart) req.write(bodyPart); else req.flushHeaders();
  });
}

test('oversized and slow request bodies are rejected', async t => {
  const {url} = await serve(t, {cfg: {http: {maxBodyBytes: 16_384, bodyTimeoutMs: 300}}});
  assert.equal(await rawPost(url, {declaredLength: 2_000_000}), 413);
  assert.equal(await rawPost(url, {declaredLength: 100, bodyPart: '{"jsonrpc"'}), 408);
  const type = await fetch(`${url}/api/swarm`, {method: 'POST', headers: {authorization: `Bearer ${TOKEN}`, 'content-type': 'text/plain'}, body: 'goal'});
  assert.equal(type.status, 415);
});

test('graceful shutdown finishes in-flight work and refuses new requests', async t => {
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const {url, server, rpc} = await serve(t, {caller: async () => { entered.resolve(); await gate.promise; return {content: 'done'}; }});
  const inflight = rpc(toolCall(1, 'delegate', {project_id: 'p', mission_id: 'm', prompt: 'x'}));
  await entered.promise;
  const closed = server.shutdown(5000);
  const late = await fetch(`${url}/healthz`, {headers: {authorization: `Bearer ${TOKEN}`}}).then(r => r.status, () => 'refused');
  assert.ok(late === 503 || late === 'refused', `unexpected ${late}`);
  gate.resolve();
  const response = await inflight;
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result.isError, undefined);
  await closed;
  assert.equal(server.listening, false);
});
