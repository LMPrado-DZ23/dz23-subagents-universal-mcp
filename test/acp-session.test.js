import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {AcpJsonlPeer} from '../src/acp-jsonl-peer.js';
import {AcpSession} from '../src/acp-session.js';

function setup(options = {}) {
  const readable = new PassThrough();
  const writable = new PassThrough();
  const peer = new AcpJsonlPeer({readable, writable, requestTimeoutMs: 500, ...options});
  const session = new AcpSession({peer});
  const messages = [];
  let buffer = '';
  writable.setEncoding('utf8');
  writable.on('data', chunk => {
    buffer += chunk;
    while (buffer.includes('\n')) {
      const index = buffer.indexOf('\n');
      const frame = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (frame) messages.push(JSON.parse(frame));
    }
  });
  return {readable, writable, peer, session, messages};
}

function respond(readable, request, result) {
  readable.write(`${JSON.stringify({jsonrpc: '2.0', id: request.id, result})}\n`);
}

async function settleMicrotasks() { await new Promise(resolve => setImmediate(resolve)); }

test('ACP v1 session negotiates only v1 with no client filesystem or terminal capabilities', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  assert.deepEqual(s.messages[0], {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: {protocolVersion: 1, clientInfo: {name: 'DZ23 Subagents', version: '4.4.1'}, clientCapabilities: {}}
  });
  respond(s.readable, s.messages[0], {protocolVersion: 1, agentCapabilities: {loadSession: false}, authMethods: []});
  assert.deepEqual(await initialized, {protocolVersion: 1, agentCapabilities: {loadSession: false}, authMethods: [], agentInfo: null});
  assert.equal(s.session.state, 'initialized');
});

test('ACP v1 session fails closed when the agent negotiates another protocol version', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 2, agentCapabilities: {}});
  await assert.rejects(initialized, error => error.code === 'acp_protocol_mismatch');
  assert.equal(s.session.state, 'failed');
});

test('ACP session creation requires an absolute cwd and sends no MCP servers', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  await assert.rejects(s.session.newSession({cwd: 'relative'}), /absolute path/);
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  assert.equal(s.messages[1].method, 'session/new');
  assert.deepEqual(s.messages[1].params, {cwd: process.cwd(), mcpServers: []});
  respond(s.readable, s.messages[1], {sessionId: 's-1'});
  assert.equal(await created, 's-1');
  assert.equal(s.session.state, 'ready');
});

test('ACP session reports auth_required without pretending to authenticate', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1, authMethods: []});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  s.readable.write(`${JSON.stringify({jsonrpc: '2.0', id: s.messages[1].id, error: {code: -32000, message: 'Authentication required'}})}\n`);
  await assert.rejects(created, error => error.code === 'acp_auth_required');
  assert.equal(s.session.state, 'auth_required');
});

test('ACP session creation timeout remains uncertain after a late remote response', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd(), timeoutMs: 20});
  await assert.rejects(created, error => error.code === 'acp_session_uncertain');
  assert.equal(s.session.state, 'uncertain');
  s.readable.write(`${JSON.stringify({jsonrpc: '2.0', id: s.messages[1].id, result: {sessionId: 'orphaned-unknown'}})}\n`);
  await settleMicrotasks();
  assert.equal(s.session.state, 'uncertain');
  await assert.rejects(s.session.newSession({cwd: process.cwd()}), error => error.code === 'acp_session_state');
});

test('ACP session forwards updates and returns prompt stop reason', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(s.readable, s.messages[1], {sessionId: 's-2'});
  await created;
  const updates = [];
  s.session.on('update', update => updates.push(update));
  const prompt = s.session.prompt('Review this project');
  await settleMicrotasks();
  assert.deepEqual(s.messages[2].params, {sessionId: 's-2', prompt: [{type: 'text', text: 'Review this project'}]});
  s.readable.write(`${JSON.stringify({jsonrpc: '2.0', method: 'session/update', params: {sessionId: 's-2', update: {sessionUpdate: 'agent_message_chunk'}}})}\n`);
  respond(s.readable, s.messages[2], {stopReason: 'end_turn'});
  assert.deepEqual(await prompt, {stopReason: 'end_turn'});
  assert.deepEqual(updates, [{sessionUpdate: 'agent_message_chunk'}]);
  assert.equal(s.session.state, 'ready');
});

test('ACP prompt cancellation sends session/cancel and marks session uncertain', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(s.readable, s.messages[1], {sessionId: 's-3'});
  await created;
  const controller = new AbortController();
  const prompt = s.session.prompt('Stop this task', {signal: controller.signal});
  await settleMicrotasks();
  controller.abort();
  await assert.rejects(prompt, error => error.code === 'ABORT_ERR');
  await settleMicrotasks();
  assert.deepEqual(s.messages[3], {jsonrpc: '2.0', method: 'session/cancel', params: {sessionId: 's-3'}});
  assert.equal(s.session.state, 'uncertain');
});

test('ACP session close cannot be undone by a pending initialize, session creation, or prompt', async t => {
  const cases = ['initialize', 'session/new', 'session/prompt'];
  for (const operation of cases) {
    const s = setup();
    t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
    if (operation !== 'initialize') {
      const initialized = s.session.initialize();
      await settleMicrotasks();
      respond(s.readable, s.messages[0], {protocolVersion: 1});
      await initialized;
    }
    if (operation === 'session/prompt') {
      const created = s.session.newSession({cwd: process.cwd()});
      await settleMicrotasks();
      respond(s.readable, s.messages[1], {sessionId: 's-close'});
      await created;
    }
    const pending = operation === 'initialize' ? s.session.initialize()
      : operation === 'session/new' ? s.session.newSession({cwd: process.cwd()})
        : s.session.prompt('Close while pending');
    await settleMicrotasks();
    s.session.close();
    await assert.rejects(pending, error => operation === 'session/new'
      ? error.code === 'acp_session_uncertain' : error.code === 'ABORT_ERR');
    assert.equal(s.session.state, 'closed');
  }
});

test('ACP session does not retry after an ambiguous prompt error', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(s.readable, s.messages[1], {sessionId: 's-error'});
  await created;
  const prompt = s.session.prompt('May have begun');
  await settleMicrotasks();
  s.readable.write(`${JSON.stringify({jsonrpc: '2.0', id: s.messages[2].id, error: {code: -32603, message: 'Internal error'}})}\n`);
  await assert.rejects(prompt, error => error.code === 'acp_remote_error');
  assert.equal(s.session.state, 'uncertain');
  await assert.rejects(s.session.prompt('Do not duplicate'), error => error.code === 'acp_session_state');
});
