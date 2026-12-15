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

test('ACP read-only file capability is advertised only when a reader is configured', async t => {
  const calls = [];
  const peerStreams = new PassThrough();
  const writable = new PassThrough();
  const peer = new AcpJsonlPeer({readable: peerStreams, writable, requestTimeoutMs: 500});
  const session = new AcpSession({peer, readTextFile: async request => {
    calls.push(request);
    const start = Math.max(request.line ?? 1, 1) - 1;
    return ['line one', 'line two'].slice(start, start + (request.limit ?? 10)).join('\n');
  }});
  const messages = [];
  let buffer = '';
  writable.setEncoding('utf8');
  writable.on('data', chunk => {
    buffer += chunk;
    while (buffer.includes('\n')) {
      const at = buffer.indexOf('\n');
      const frame = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      if (frame) messages.push(JSON.parse(frame));
    }
  });
  t.after(() => { session.close(); peer.close(); peerStreams.destroy(); writable.destroy(); });

  const initialized = session.initialize();
  await settleMicrotasks();
  assert.deepEqual(messages[0].params.clientCapabilities, {fs: {readTextFile: true}});
  respond(peerStreams, messages[0], {protocolVersion: 1});
  await initialized;
  const created = session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(peerStreams, messages[1], {sessionId: 'read-only-session'});
  await created;

  peerStreams.write(`${JSON.stringify({jsonrpc: '2.0', id: 90, method: 'fs/read_text_file', params: {
    sessionId: 'read-only-session', path: process.cwd() + '/README.md', line: 2, limit: 1
  }})}\n`);
  peerStreams.write(`${JSON.stringify({jsonrpc: '2.0', id: 91, method: 'fs/write_text_file', params: {
    sessionId: 'read-only-session', path: process.cwd() + '/README.md', content: 'blocked'
  }})}\n`);
  peerStreams.write(`${JSON.stringify({jsonrpc: '2.0', id: 94, method: 'fs/read_text_file', params: {
    sessionId: 'read-only-session', path: process.cwd() + '/README.md', line: 0, limit: 0
  }})}\n`);
  peerStreams.write(`${JSON.stringify({jsonrpc: '2.0', id: 95, method: 'fs/read_text_file', params: {
    sessionId: 'read-only-session', path: process.cwd() + '/README.md', line: null, limit: null
  }})}\n`);
  await settleMicrotasks();
  assert.deepEqual(messages.slice(2).sort((a, b) => a.id - b.id), [
    {jsonrpc: '2.0', id: 90, result: {content: 'line two'}},
    {jsonrpc: '2.0', id: 91, error: {code: -32601, message: 'Client capability is unavailable'}},
    {jsonrpc: '2.0', id: 94, result: {content: ''}},
    {jsonrpc: '2.0', id: 95, result: {content: 'line one\nline two'}}
  ]);
  assert.deepEqual(calls, [
    {sessionId: 'read-only-session', path: process.cwd() + '/README.md', line: 2, limit: 1},
    {sessionId: 'read-only-session', path: process.cwd() + '/README.md', line: 0, limit: 0},
    {sessionId: 'read-only-session', path: process.cwd() + '/README.md'}
  ]);
});

test('ACP read-only file request rejects a foreign session and sanitizes reader errors', async t => {
  const readable = new PassThrough();
  const writable = new PassThrough();
  const peer = new AcpJsonlPeer({readable, writable});
  let calls = 0;
  const session = new AcpSession({peer, readTextFile: async () => { calls++; throw new Error('secret path leaked'); }});
  const messages = [];
  let buffer = '';
  writable.setEncoding('utf8');
  writable.on('data', chunk => {
    buffer += chunk;
    while (buffer.includes('\n')) {
      const at = buffer.indexOf('\n');
      const frame = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      if (frame) messages.push(JSON.parse(frame));
    }
  });
  t.after(() => { session.close(); peer.close(); readable.destroy(); writable.destroy(); });
  const initialized = session.initialize();
  await settleMicrotasks();
  respond(readable, messages[0], {protocolVersion: 1});
  await initialized;
  const created = session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(readable, messages[1], {sessionId: 'owned-session'});
  await created;

  readable.write(`${JSON.stringify({jsonrpc: '2.0', id: 92, method: 'fs/read_text_file', params: {
    sessionId: 'other-session', path: process.cwd() + '/README.md'
  }})}\n`);
  readable.write(`${JSON.stringify({jsonrpc: '2.0', id: 93, method: 'fs/read_text_file', params: {
    sessionId: 'owned-session', path: process.cwd() + '/README.md'
  }})}\n`);
  await settleMicrotasks();
  assert.deepEqual(messages.slice(2).sort((a, b) => a.id - b.id), [
    {jsonrpc: '2.0', id: 92, error: {code: -32602, message: 'Invalid client capability request'}},
    {jsonrpc: '2.0', id: 93, error: {code: -32001, message: 'Client capability request denied'}}
  ]);
  assert.equal(calls, 1);
  assert.equal(JSON.stringify(messages).includes('secret path leaked'), false);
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

test('ACP session forwards updates and preserves known or future prompt stop reasons', async t => {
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
  respond(s.readable, s.messages[2], {stopReason: 'future_vendor_reason'});
  assert.deepEqual(await prompt, {stopReason: 'future_vendor_reason'});
  assert.deepEqual(updates, [{sessionUpdate: 'agent_message_chunk'}]);
  assert.equal(s.session.state, 'ready');
});

test('ACP prompt cancellation awaits confirmation and leaves the session reusable', async t => {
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
  await settleMicrotasks();
  assert.deepEqual(s.messages[3], {jsonrpc: '2.0', method: 'session/cancel', params: {sessionId: 's-3'}});
  respond(s.readable, s.messages[2], {stopReason: 'cancelled'});
  await assert.rejects(prompt, error => error.code === 'ABORT_ERR' && error.cancellationConfirmed === true);
  assert.equal(s.session.state, 'ready');
  const nextPrompt = s.session.prompt('Continue after confirmed cancellation');
  await settleMicrotasks();
  respond(s.readable, s.messages[4], {stopReason: 'end_turn'});
  assert.deepEqual(await nextPrompt, {stopReason: 'end_turn'});
});

test('ACP permission request cancels the active turn before returning the v1 cancelled outcome', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(s.readable, s.messages[1], {sessionId: 's-permission'});
  await created;

  const prompt = s.session.prompt('Run a tool that requires permission');
  await settleMicrotasks();
  s.readable.write(`${JSON.stringify({jsonrpc: '2.0', id: 91, method: 'session/request_permission', params: {
    sessionId: 's-permission', toolCall: {toolCallId: 'call-1', kind: 'execute'},
    options: [{optionId: 'reject-once', name: 'Reject once', kind: 'reject_once'}]
  }})}\n`);
  await settleMicrotasks();
  assert.deepEqual(s.messages[3], {jsonrpc: '2.0', method: 'session/cancel', params: {sessionId: 's-permission'}});
  assert.deepEqual(s.messages[4], {jsonrpc: '2.0', id: 91, result: {outcome: {outcome: 'cancelled'}}});

  respond(s.readable, s.messages[2], {stopReason: 'cancelled'});
  await assert.rejects(prompt, error => error.code === 'acp_permission_cancelled' && error.cancellationConfirmed === true);
  assert.equal(s.session.state, 'ready');
});

test('ACP permission request fails closed and marks the session uncertain when cancel delivery fails', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(s.readable, s.messages[1], {sessionId: 's-permission-failure'});
  await created;

  const prompt = s.session.prompt('Run a tool whose permission cannot be resolved');
  await settleMicrotasks();
  s.peer.notify = async method => {
    if (method === 'session/cancel') throw new Error('simulated cancel delivery failure');
    throw new Error('unexpected notification');
  };
  s.readable.write(`${JSON.stringify({jsonrpc: '2.0', id: 93, method: 'session/request_permission', params: {
    sessionId: 's-permission-failure', toolCall: {toolCallId: 'call-3'}, options: []
  }})}\n`);
  await settleMicrotasks();
  assert.equal(s.session.state, 'uncertain');
  assert.deepEqual(s.messages[3], {jsonrpc: '2.0', id: 93, error: {code: -32001, message: 'Client capability request denied'}});
  assert.equal(Object.hasOwn(s.messages[3], 'result'), false, 'a permission outcome is never sent when turn cancellation is unconfirmed');

  respond(s.readable, s.messages[2], {stopReason: 'cancelled'});
  await assert.rejects(prompt, error => error.code === 'acp_permission_cancelled' && error.cancellationConfirmed === true);
  assert.equal(s.session.state, 'ready');
});

test('ACP permission request outside an active prompt is rejected without a false cancellation', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(s.readable, s.messages[1], {sessionId: 's-no-prompt'});
  await created;

  s.readable.write(`${JSON.stringify({jsonrpc: '2.0', id: 92, method: 'session/request_permission', params: {
    sessionId: 's-no-prompt', toolCall: {toolCallId: 'call-2'}, options: []
  }})}\n`);
  await settleMicrotasks();
  assert.deepEqual(s.messages[2], {jsonrpc: '2.0', id: 92, error: {code: -32602, message: 'Invalid client capability request'}});
  assert.equal(s.messages.some(message => message.method === 'session/cancel'), false);
  assert.equal(s.session.state, 'ready');
});

test('ACP prompt remains uncertain when cancellation receives no prompt response before timeout', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(s.readable, s.messages[1], {sessionId: 's-timeout-cancel'});
  await created;

  const controller = new AbortController();
  const prompt = s.session.prompt('Cancel without agent confirmation', {signal: controller.signal, timeoutMs: 30});
  await settleMicrotasks();
  controller.abort();
  await assert.rejects(prompt, error => error.code === 'ETIMEDOUT');
  assert.ok(s.messages.some(message => message.method === 'session/cancel'));
  assert.equal(s.session.state, 'uncertain');
  await assert.rejects(s.session.prompt('Do not duplicate'), error => error.code === 'acp_session_state');
});

test('ACP prompt timeout does not hang when cancellation notification is backpressured', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(s.readable, s.messages[1], {sessionId: 's-backpressure'});
  await created;

  s.peer.notify = () => new Promise(() => {});
  const started = Date.now();
  const prompt = s.session.prompt('Timeout while the writer is blocked', {timeoutMs: 30});
  await assert.rejects(prompt, error => error.code === 'ETIMEDOUT');
  assert.ok(Date.now() - started < 500, 'prompt should not wait for a blocked cancellation write');
  assert.equal(s.session.state, 'uncertain');
});

test('closing an active ACP prompt sends cancellation before the caller closes the peer', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(s.readable, s.messages[1], {sessionId: 's-close-cancel'});
  await created;

  const prompt = s.session.prompt('Close the active session');
  await settleMicrotasks();
  const closing = s.session.close({cancelTimeoutMs: 100});
  await settleMicrotasks();
  assert.ok(s.messages.some(message => message.method === 'session/cancel'
    && message.params.sessionId === 's-close-cancel'));
  respond(s.readable, s.messages.find(message => message.method === 'session/prompt'), {stopReason: 'cancelled'});
  await closing;
  await assert.rejects(prompt, error => error.code === 'acp_session_closed');
  assert.equal(s.session.state, 'closed');
});

test('closing an active prompt reports when ACP cancellation was not confirmed', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  const initialized = s.session.initialize();
  await settleMicrotasks();
  respond(s.readable, s.messages[0], {protocolVersion: 1});
  await initialized;
  const created = s.session.newSession({cwd: process.cwd()});
  await settleMicrotasks();
  respond(s.readable, s.messages[1], {sessionId: 's-unconfirmed-close'});
  await created;

  const prompt = s.session.prompt('Agent never confirms cancellation');
  await settleMicrotasks();
  const closed = await s.session.close({cancelTimeoutMs: 20});
  assert.equal(closed.cancelConfirmed, false);
  assert.ok(s.messages.some(message => message.method === 'session/cancel'));
  await assert.rejects(prompt, error => error.code === 'ABORT_ERR');
});

test('ACP session close is idempotent when called reentrantly from its close event', async t => {
  const s = setup();
  t.after(() => { s.session.close(); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  let reentered;
  s.session.once('close', () => { reentered = s.session.close(); });
  const first = s.session.close();
  assert.equal(reentered, first);
  assert.deepEqual(await first, {cancelConfirmed: null});
});

test('ACP session close still starts cleanup when a close listener throws', async t => {
  const s = setup();
  t.after(() => { s.session.close().catch(() => {}); s.peer.close(); s.readable.destroy(); s.writable.destroy(); });
  s.session.once('close', () => { throw new Error('listener failure'); });
  await assert.rejects(s.session.close(), error => error.code === 'acp_close_listener_error'
    && error.cause?.message === 'listener failure'
    && error.closeResult?.cancelConfirmed === null);
  assert.equal(s.session.state, 'closed');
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
    await s.session.close({cancelTimeoutMs: 20});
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
