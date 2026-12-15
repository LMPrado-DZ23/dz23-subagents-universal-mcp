import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough, Writable} from 'node:stream';
import {AcpJsonlPeer} from '../src/acp-jsonl-peer.js';

function streams(options) {
  const readable = new PassThrough();
  const writable = new PassThrough();
  const peer = new AcpJsonlPeer({readable, writable, ...options});
  const lines = [];
  let buffer = '';
  writable.setEncoding('utf8');
  writable.on('data', chunk => {
    buffer += chunk;
    while (buffer.includes('\n')) {
      const at = buffer.indexOf('\n');
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      if (line) lines.push(JSON.parse(line));
    }
  });
  return {peer, readable, writable, lines};
}

function send(readable, message, ending = '\n') { readable.write(`${JSON.stringify(message)}${ending}`); }

test('ACP JSONL peer correlates concurrent requests when responses arrive out of order', async t => {
  const s = streams();
  t.after(() => s.peer.close());
  const first = s.peer.request('initialize', {protocolVersion: 1});
  const second = s.peer.request('session/new', {cwd: 'C:\\sandbox'});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.lines.map(message => message.method), ['initialize', 'session/new']);
  send(s.readable, {jsonrpc: '2.0', id: s.lines[1].id, result: {sessionId: 'session-1'}});
  send(s.readable, {jsonrpc: '2.0', id: s.lines[0].id, result: {protocolVersion: 1}}, '\r\n');
  assert.deepEqual(await Promise.all([first, second]), [{protocolVersion: 1}, {sessionId: 'session-1'}]);
});

test('ACP JSONL peer rejects unavailable client capabilities, cancels permission requests, and surfaces notifications', async t => {
  const s = streams();
  t.after(() => s.peer.close());
  const notifications = [];
  s.peer.on('notification', event => notifications.push(event));
  send(s.readable, {jsonrpc: '2.0', id: 77, method: 'fs/read_text_file', params: {path: 'C:\\secret.txt'}});
  send(s.readable, {jsonrpc: '2.0', id: 78, method: 'session/request_permission', params: {
    sessionId: 's1', toolCall: {toolCallId: 't1'}, options: [{optionId: 'reject-once', name: 'Reject once', kind: 'reject_once'}]
  }});
  send(s.readable, {jsonrpc: '2.0', method: 'session/update', params: {sessionId: 's1', update: {sessionUpdate: 'agent_message_chunk'}}});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.lines.filter(message => Object.hasOwn(message, 'id')).sort((a, b) => a.id - b.id), [
    {jsonrpc: '2.0', id: 77, error: {code: -32601, message: 'Client capability is unavailable'}},
    {jsonrpc: '2.0', id: 78, result: {outcome: {outcome: 'cancelled'}}}
  ]);
  assert.deepEqual(s.lines.filter(message => !Object.hasOwn(message, 'id')), [
    {jsonrpc: '2.0', method: 'session/cancel', params: {sessionId: 's1'}}
  ]);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].method, 'session/update');
  assert.equal(JSON.stringify(s.lines).includes('secret.txt'), false);
});

test('ACP JSONL peer preserves the ACP JSON-RPC null request id when denying a capability', async t => {
  const s = streams();
  t.after(() => s.peer.close());
  send(s.readable, {jsonrpc: '2.0', id: null, method: 'fs/read_text_file', params: {path: '/private/file'}});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.lines, [{jsonrpc: '2.0', id: null, error: {code: -32601, message: 'Client capability is unavailable'}}]);
});

test('ACP JSONL peer bounds concurrent incoming capability requests', async t => {
  const s = streams({maxPending: 1});
  t.after(() => s.peer.close());
  const release = [];
  s.peer.setRequestHandler(async () => {
    await new Promise(resolve => release.push(resolve));
    return {handled: true, result: {content: 'bounded'}};
  });
  send(s.readable, {jsonrpc: '2.0', id: 1, method: 'fs/read_text_file', params: {}});
  send(s.readable, {jsonrpc: '2.0', id: 2, method: 'fs/read_text_file', params: {}});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.lines, [{jsonrpc: '2.0', id: 2,
    error: {code: -32001, message: 'Too many pending client capability requests'}}]);
  release[0]();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...s.lines].sort((a, b) => a.id - b.id), [
    {jsonrpc: '2.0', id: 1, result: {content: 'bounded'}},
    {jsonrpc: '2.0', id: 2, error: {code: -32001, message: 'Too many pending client capability requests'}}
  ]);
});

test('ACP JSONL peer bounds messages, pending calls, and request deadlines', async t => {
  const s = streams({maxMessageBytes: 128, maxPending: 1, requestTimeoutMs: 20});
  t.after(() => s.peer.close());
  const pending = s.peer.request('initialize', {});
  await assert.rejects(s.peer.request('session/new', {}), error => error.code === 'acp_backpressure');
  await assert.rejects(pending, error => error.code === 'ETIMEDOUT');
  assert.equal(s.peer.pendingCount, 0);
  s.readable.write(`${'x'.repeat(129)}\n`);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.peer.closed, true);
  await assert.rejects(s.peer.request('session/new', {}), /ACP peer is closed/);
});

test('ACP JSONL peer fails closed on malformed JSON-RPC instead of accepting batches', async t => {
  const s = streams();
  t.after(() => s.peer.close());
  const pending = s.peer.request('initialize', {});
  s.readable.write('[{"jsonrpc":"2.0","id":1,"result":{}}]\n');
  await assert.rejects(pending, error => error.code === 'acp_protocol_error');
  assert.equal(s.peer.closed, true);
});

test('ACP JSONL peer rejects invalid UTF-8 without echoing the bad frame', async t => {
  const s = streams();
  t.after(() => s.peer.close());
  const pending = s.peer.request('initialize', {});
  s.readable.write(Buffer.from([0xff, 0xfe, 0x0a]));
  await assert.rejects(pending, error => error.code === 'acp_protocol_error' && !error.message.includes('�'));
  assert.equal(s.peer.closed, true);
});

test('ACP JSONL peer abort is local and a late response cannot complete another request', async t => {
  const s = streams();
  t.after(() => s.peer.close());
  const controller = new AbortController();
  const aborted = s.peer.request('session/prompt', {sessionId: 's1'}, {signal: controller.signal});
  await new Promise(resolve => setImmediate(resolve));
  const expiredId = s.lines[0].id;
  controller.abort();
  await assert.rejects(aborted, error => error.code === 'ABORT_ERR');
  const next = s.peer.request('session/new', {});
  await new Promise(resolve => setImmediate(resolve));
  send(s.readable, {jsonrpc: '2.0', id: expiredId, result: {}});
  send(s.readable, {jsonrpc: '2.0', id: s.lines[1].id, result: {sessionId: 's2'}});
  assert.deepEqual(await next, {sessionId: 's2'});
});

test('ACP JSONL peer ignores late replies after arbitrarily many aborts without tombstone storage', async t => {
  const s = streams();
  t.after(() => s.peer.close());
  const issuedIds = [];
  for (let i = 0; i < 140; i++) {
    const controller = new AbortController();
    const pending = s.peer.request('session/prompt', {}, {signal: controller.signal});
    issuedIds.push(s.lines.at(-1).id);
    controller.abort();
    await assert.rejects(pending, error => error.code === 'ABORT_ERR');
  }
  assert.equal(s.peer.pendingCount, 0);
  send(s.readable, {jsonrpc: '2.0', id: issuedIds[0], result: {}});
  send(s.readable, {jsonrpc: '2.0', id: issuedIds.at(-1), result: {}});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.peer.closed, false);
});

test('ACP JSONL peer handles a burst of agent requests in one data chunk without false backpressure', async t => {
  const s = streams({maxPending: 2});
  t.after(() => s.peer.close());
  s.readable.write([
    {jsonrpc: '2.0', id: 1, method: 'fs/read_text_file'},
    {jsonrpc: '2.0', id: 2, method: 'terminal/create'},
    {jsonrpc: '2.0', id: 3, method: 'fs/read_text_file'}
  ].map(message => JSON.stringify(message)).join('\n') + '\n');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.peer.closed, false);
  assert.equal(s.lines.length, 3);
});

test('ACP JSONL peer accumulates highly fragmented frames without changing the decoded response', async t => {
  const s = streams({maxMessageBytes: 32 * 1024});
  t.after(() => s.peer.close());
  const pending = s.peer.request('session/new', {});
  await new Promise(resolve => setImmediate(resolve));
  const frame = Buffer.from(JSON.stringify({jsonrpc: '2.0', id: s.lines[0].id, result: {text: 'x'.repeat(12 * 1024)}}) + '\n');
  for (let offset = 0; offset < frame.length; offset += 7) s.readable.write(frame.subarray(offset, offset + 7));
  const result = await pending;
  assert.equal(result.text.length, 12 * 1024);
});

test('ACP JSONL peer closes rather than queueing requests while output is backpressured', async t => {
  const readable = new PassThrough();
  const writable = new Writable({highWaterMark: 1, write() {}});
  const peer = new AcpJsonlPeer({readable, writable, maxPending: 2});
  try {
    readable.write([
      {jsonrpc: '2.0', id: 1, method: 'fs/read_text_file'},
      {jsonrpc: '2.0', id: 2, method: 'terminal/create'}
    ].map(message => JSON.stringify(message)).join('\n') + '\n');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(peer.closed, true);
  } finally {
    peer.close();
    readable.destroy();
    writable.destroy();
  }
});

test('ACP JSONL peer rejects a blocked write when the output closes before drain', async t => {
  const readable = new PassThrough();
  const writable = new EventEmitter();
  writable.write = () => false;
  const peer = new AcpJsonlPeer({readable, writable});
  t.after(() => { peer.close(); readable.destroy(); });
  const pending = peer.notify('session/cancel', {sessionId: 's1'});
  writable.emit('close');
  await assert.rejects(pending, error => error.code === 'acp_protocol_error');
  assert.equal(peer.closed, true);
});
