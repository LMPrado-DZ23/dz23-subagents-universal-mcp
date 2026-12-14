import {EventEmitter} from 'node:events';
import path from 'node:path';

function stateError(state, operation) {
  return Object.assign(new Error(`ACP session cannot ${operation} while ${state}`), {code: 'acp_session_state'});
}

function sessionError(code, message) { return Object.assign(new Error(message), {code}); }

/** ACP v1 lifecycle for a peer supplied by the caller. It grants no client tools. */
export class AcpSession extends EventEmitter {
  #peer;
  #state = 'new';
  #sessionId;
  #agentCapabilities;
  #notificationHandler;
  #operations = new Set();

  constructor({peer} = {}) {
    super();
    if (!peer || typeof peer.request !== 'function' || typeof peer.notify !== 'function' || typeof peer.on !== 'function') {
      throw new TypeError('an ACP JSON-RPC peer is required');
    }
    this.#peer = peer;
    this.#notificationHandler = notification => {
      if (notification.method !== 'session/update') {
        this.emit('notification', notification);
        return;
      }
      const params = notification.params;
      if (!params || typeof params !== 'object' || Array.isArray(params) || typeof params.sessionId !== 'string'
          || !params.update || typeof params.update !== 'object' || Array.isArray(params.update)) {
        this.emit('protocolError', sessionError('acp_protocol_error', 'invalid ACP session/update notification'));
        return;
      }
      if (this.#sessionId && params.sessionId === this.#sessionId) this.emit('update', params.update);
    };
    peer.on('notification', this.#notificationHandler);
    peer.on('close', this.#onPeerClose);
  }

  get state() { return this.#state; }
  get sessionId() { return this.#sessionId; }
  get agentCapabilities() { return this.#agentCapabilities ? structuredClone(this.#agentCapabilities) : null; }

  #beginOperation(externalSignal) {
    if (this.#state === 'closed') throw stateError(this.#state, 'start an operation');
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener('abort', abort, {once: true});
    const operation = {controller, dispose: () => externalSignal?.removeEventListener('abort', abort)};
    this.#operations.add(operation);
    return operation;
  }

  #finishOperation(operation) {
    operation.dispose();
    this.#operations.delete(operation);
  }

  async initialize({clientInfo = {name: 'DZ23 Subagents', version: '4.4.1'}, timeoutMs} = {}) {
    if (this.#state !== 'new') throw stateError(this.#state, 'initialize');
    if (!clientInfo || typeof clientInfo.name !== 'string' || !clientInfo.name.trim()
        || typeof clientInfo.version !== 'string' || !clientInfo.version.trim()) {
      throw new TypeError('clientInfo requires a non-empty name and version');
    }
    this.#state = 'initializing';
    const operation = this.#beginOperation();
    try {
      const result = await this.#peer.request('initialize', {
        protocolVersion: 1,
        clientInfo: {name: clientInfo.name, version: clientInfo.version},
        clientCapabilities: {}
      }, {signal: operation.controller.signal, ...(timeoutMs === undefined ? {} : {timeoutMs})});
      if (this.#state === 'closed') throw sessionError('acp_session_closed', 'ACP session was closed during initialize');
      if (!result || typeof result !== 'object' || result.protocolVersion !== 1
          || (result.authMethods !== undefined && !Array.isArray(result.authMethods))) {
        throw sessionError('acp_protocol_mismatch', 'ACP agent did not negotiate protocol version 1');
      }
      this.#agentCapabilities = result.agentCapabilities && typeof result.agentCapabilities === 'object'
        && !Array.isArray(result.agentCapabilities) ? result.agentCapabilities : {};
      this.#state = 'initialized';
      return {protocolVersion: 1, agentCapabilities: this.agentCapabilities,
        authMethods: result.authMethods ?? [], agentInfo: result.agentInfo ?? null};
    } catch (error) {
      if (this.#state !== 'closed') this.#state = 'failed';
      throw error;
    } finally {
      this.#finishOperation(operation);
    }
  }

  async newSession({cwd, timeoutMs} = {}) {
    if (this.#state !== 'initialized') throw stateError(this.#state, 'create a session');
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new TypeError('cwd must be an absolute path');
    this.#state = 'creating_session';
    const operation = this.#beginOperation();
    try {
      const result = await this.#peer.request('session/new', {cwd, mcpServers: []},
        {signal: operation.controller.signal, ...(timeoutMs === undefined ? {} : {timeoutMs})});
      if (this.#state === 'closed') throw sessionError('acp_session_closed', 'ACP session was closed during session/new');
      if (!result || typeof result.sessionId !== 'string' || !result.sessionId.trim()) {
        throw sessionError('acp_protocol_error', 'ACP session/new returned no valid sessionId');
      }
      this.#sessionId = result.sessionId;
      this.#state = 'ready';
      return this.#sessionId;
    } catch (error) {
      if (this.#state === 'closed') {
        if (error.code === 'ABORT_ERR' || error.code === 'ETIMEDOUT') {
          throw sessionError('acp_session_uncertain', 'ACP session/new may have succeeded remotely before close; do not retry without reconciliation');
        }
        throw error;
      }
      if (error.code === 'acp_remote_error' && error.rpcCode === -32000) {
        this.#state = 'auth_required';
        throw sessionError('acp_auth_required', 'ACP agent requires authentication; this session client has no authentication flow');
      }
      if (error.code === 'ETIMEDOUT' || error.code === 'ABORT_ERR' || this.#peer.closed === true) {
        this.#state = 'uncertain';
        throw sessionError('acp_session_uncertain', 'ACP session/new may have succeeded remotely; do not retry without reconciliation');
      }
      this.#state = 'failed';
      throw error;
    } finally {
      this.#finishOperation(operation);
    }
  }

  async prompt(text, {signal, timeoutMs} = {}) {
    if (this.#state !== 'ready') throw stateError(this.#state, 'send a prompt');
    if (typeof text !== 'string' || !text.trim()) throw new TypeError('prompt text must be non-empty');
    if (signal?.aborted) throw Object.assign(new Error('ACP prompt cancelled'), {code: 'ABORT_ERR'});
    this.#state = 'prompting';
    const operation = this.#beginOperation(signal);
    try {
      const result = await this.#peer.request('session/prompt', {
        sessionId: this.#sessionId,
        prompt: [{type: 'text', text}]
      }, {signal: operation.controller.signal, ...(timeoutMs === undefined ? {} : {timeoutMs})});
      if (this.#state === 'closed') throw sessionError('acp_session_closed', 'ACP session was closed during prompt');
      if (!result || typeof result.stopReason !== 'string' || !result.stopReason) {
        this.#state = 'uncertain';
        throw sessionError('acp_protocol_error', 'ACP session/prompt returned no valid stopReason');
      }
      this.#state = 'ready';
      return result;
    } catch (error) {
      if (error.code === 'ABORT_ERR' || error.code === 'ETIMEDOUT') {
        if (this.#state !== 'closed') this.#state = 'uncertain';
        try { await this.#peer.notify('session/cancel', {sessionId: this.#sessionId}); } catch {}
      } else if (this.#state === 'closed') {
        throw error;
      } else if (error.code === 'acp_remote_error' && error.rpcCode === -32000) {
        this.#state = 'auth_required';
        throw sessionError('acp_auth_required', 'ACP agent requires authentication; this session client has no authentication flow');
      } else if (error.code === 'acp_remote_error' && this.#peer.closed !== true) {
        this.#state = 'uncertain';
      } else {
        this.#state = 'failed';
      }
      throw error;
    } finally {
      this.#finishOperation(operation);
    }
  }

  close() {
    if (this.#state === 'closed') return;
    this.#state = 'closed';
    for (const operation of this.#operations) operation.controller.abort();
    this.#peer.removeListener('notification', this.#notificationHandler);
    this.#peer.removeListener('close', this.#onPeerClose);
    this.emit('close');
  }

  #onPeerClose = () => {
    if (this.#state !== 'closed') this.#state = 'failed';
  };
}
