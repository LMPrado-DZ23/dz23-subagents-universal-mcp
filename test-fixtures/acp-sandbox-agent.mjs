import fs from 'node:fs';
import readline from 'node:readline';
import {spawn} from 'node:child_process';

const sessionId = 'dz23-sandbox-fixture-session';
const input = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
const descendant = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {stdio: 'ignore'});
const descendantStarted = new Promise((resolve, reject) => {
  descendant.once('spawn', resolve);
  descendant.once('error', reject);
});
let sessionRequested = false;
let activePrompt = null;
const send = message => process.stdout.write(`${JSON.stringify(message)}\n`);

input.on('line', line => {
  let request;
  try { request = JSON.parse(line); } catch { process.exitCode = 2; input.close(); return; }
  if (request.method === 'initialize') {
    send({jsonrpc: '2.0', id: request.id, result: {protocolVersion: 1, agentCapabilities: {}}});
    return;
  }
  if (request.method === 'session/new') {
    if (request.params?.cwd !== '/work/repo' || !Array.isArray(request.params?.mcpServers) || request.params.mcpServers.length !== 0) {
      send({jsonrpc: '2.0', id: request.id, error: {code: -32602, message: 'unexpected fixture session policy'}});
      return;
    }
    if (sessionRequested) {
      send({jsonrpc: '2.0', id: request.id, error: {code: -32600, message: 'fixture supports one session per process'}});
      return;
    }
    sessionRequested = true;
    descendantStarted.then(() => {
      fs.writeFileSync('/tmp/acp-fixture-descendant.pid', String(descendant.pid));
      send({jsonrpc: '2.0', id: request.id, result: {sessionId}});
      send({jsonrpc: '2.0', method: 'session/update', params: {sessionId,
        update: {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: `fixture descendant started: ${descendant.pid}`}}}});
    }, () => send({jsonrpc: '2.0', id: request.id, error: {code: -32603, message: 'fixture descendant failed to start'}}));
    return;
  }
  if (request.method === 'session/prompt') {
    const text = request.params?.prompt?.find(item => item.type === 'text')?.text;
    activePrompt = {id: request.id};
    if (text === 'write fixture output') {
      fs.writeFileSync('agent-output.txt', 'container-agent-change\n', {flag: 'w'});
      send({jsonrpc: '2.0', method: 'session/update', params: {sessionId,
        update: {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: 'fixture change written'}}}});
      send({jsonrpc: '2.0', id: request.id, result: {stopReason: 'end_turn'}});
      activePrompt = null;
      return;
    }
    if (text === 'wait for close cancellation') {
      send({jsonrpc: '2.0', method: 'session/update', params: {sessionId,
        update: {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: 'waiting for close cancellation'}}}});
      return;
    }
    send({jsonrpc: '2.0', id: request.id, error: {code: -32602, message: 'unknown fixture prompt'}});
    activePrompt = null;
    return;
  }
  if (request.method === 'session/cancel' && !Object.hasOwn(request, 'id')) {
    if (activePrompt) {
      send({jsonrpc: '2.0', id: activePrompt.id, result: {stopReason: 'cancelled'}});
      activePrompt = null;
    }
  }
});
