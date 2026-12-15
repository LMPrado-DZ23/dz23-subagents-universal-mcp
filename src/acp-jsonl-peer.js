import {EventEmitter} from 'node:events';

const DEFAULT_MAX_MESSAGE_BYTES = 1024 * 1024;
const DEFAULT_MAX_PENDING = 32;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

function protocolError(message) {
  const error = new Error(message);
  error.code = 'acp_protocol_error';
  return error;
}

function validId(value) { return value === null || typeof value === 'string' || Number.isSafeInteger(value); }

/**
 * ACP v1 JSON-RPC peer over newline-delimited UTF-8 stdio.
 * It deliberately exposes no filesystem, terminal, permission, or provider capability.
 */
export class AcpJsonlPeer extends EventEmitter {
  #readable;
  #writable;
  #maxMessageBytes;
  #maxPending;
  #requestTimeoutMs;
  #requestHandler;
  #frameChunks = [];
  #frameBytes = 0;
  #nextId = 1;
  #pending = new Map();
  #incomingPending = 0;
  #outboundBlocked = false;
  #closed = false;

  constructor({readable, writable, maxMessageBytes = DEFAULT_MAX_MESSAGE_BYTES, maxPending = DEFAULT_MAX_PENDING,
    requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS} = {}) {
    super();
    if (!readable?.on || typeof writable?.write !== 'function') throw new TypeError('readable and writable streams are required');
    if (!Number.isSafeInteger(maxMessageBytes) || maxMessageBytes < 128 || maxMessageBytes > 16 * 1024 * 1024) throw new RangeError('maxMessageBytes must be from 128 through 16777216');
    if (!Number.isSafeInteger(maxPending) || maxPending < 1 || maxPending > 1024) throw new RangeError('maxPending must be from 1 through 1024');
    if (!Number.isSafeInteger(requestTimeoutMs) || requestTimeoutMs < 1 || requestTimeoutMs > 30 * 60_000) throw new RangeError('requestTimeoutMs is outside its allowed range');
    this.#readable = readable;
    this.#writable = writable;
    this.#maxMessageBytes = maxMessageBytes;
    this.#maxPending = maxPending;
    this.#requestTimeoutMs = requestTimeoutMs;
    readable.on('data', chunk => this.#onData(chunk));
    readable.on('end', () => this.close(new Error('ACP agent closed stdout')));
    readable.on('error', error => this.close(error));
    readable.on('close', () => this.close(new Error('ACP agent stdout closed')));
    writable.on?.('error', error => this.close(error));
    writable.on?.('close', () => this.close(new Error('ACP agent stdin closed')));
  }

  get closed() { return this.#closed; }
  get pendingCount() { return this.#pending.size; }

  setRequestHandler(handler) {
    if (handler !== null && typeof handler !== 'function') throw new TypeError('request handler must be a function or null');
    this.#requestHandler = handler;
  }

  notify(method, params = {}) {
    if (typeof method !== 'string' || !method) throw new TypeError('method must be a non-empty string');
    return this.#send({jsonrpc: '2.0', method, params});
  }

  request(method, params = {}, {signal, timeoutMs = this.#requestTimeoutMs} = {}) {
    if (typeof method !== 'string' || !method) return Promise.reject(new TypeError('method must be a non-empty string'));
    if (signal?.aborted) return Promise.reject(Object.assign(new Error('ACP request cancelled'), {code: 'ABORT_ERR'}));
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30 * 60_000) return Promise.reject(new RangeError('timeoutMs is outside its allowed range'));
    if (this.#closed) return Promise.reject(protocolError('ACP peer is closed'));
    if (this.#pending.size >= this.#maxPending) return Promise.reject(Object.assign(new Error('too many pending ACP requests'), {code: 'acp_backpressure'}));

    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        signal?.removeEventListener('abort', onAbort);
        reject(Object.assign(new Error('ACP request timed out'), {code: 'ETIMEDOUT'}));
      }, timeoutMs);
      const onAbort = () => {
        clearTimeout(timer);
        this.#pending.delete(id);
        signal?.removeEventListener('abort', onAbort);
        reject(Object.assign(new Error('ACP request cancelled'), {code: 'ABORT_ERR'}));
      };
      signal?.addEventListener('abort', onAbort, {once: true});
      this.#pending.set(id, {resolve, reject, timer, signal, onAbort});
      this.#send({jsonrpc: '2.0', id, method, params}).catch(error => this.#settle(id, error));
    });
  }

  close(reason = new Error('ACP peer closed')) {
    if (this.#closed) return;
    this.#closed = true;
    for (const [id] of this.#pending) this.#settle(id, reason);
    this.emit('close', reason);
  }

  async #send(message) {
    if (this.#closed) throw protocolError('ACP peer is closed');
    if (this.#outboundBlocked) throw protocolError('ACP output is backpressured');
    const frame = Buffer.from(`${JSON.stringify(message)}\n`, 'utf8');
    if (frame.length - 1 > this.#maxMessageBytes) throw protocolError('outgoing ACP message exceeds size limit');
    if (!this.#writable.write(frame)) {
      this.#outboundBlocked = true;
      await new Promise((resolve, reject) => {
        const cleanup = () => {
          this.#writable.removeListener('drain', onDrain);
          this.#writable.removeListener('error', onError);
          this.#writable.removeListener('close', onClose);
        };
        const onDrain = () => { cleanup(); this.#outboundBlocked = false; resolve(); };
        const onError = error => { cleanup(); reject(error); };
        const onClose = () => { cleanup(); reject(protocolError('ACP agent stdin closed')); };
        this.#writable.once('drain', onDrain);
        this.#writable.once('error', onError);
        this.#writable.once('close', onClose);
      });
    }
  }

  #onData(chunk) {
    if (this.#closed) return;
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    let start = 0;
    while (true) {
      const end = bytes.indexOf(0x0a, start);
      if (end < 0) {
        if (!this.#appendFrameChunk(bytes.subarray(start))) return;
        return;
      }
      if (!this.#appendFrameChunk(bytes.subarray(start, end))) return;
      const line = this.#frameChunks.length === 1
        ? this.#frameChunks[0]
        : Buffer.concat(this.#frameChunks, this.#frameBytes);
      this.#frameChunks = [];
      this.#frameBytes = 0;
      start = end + 1;
      if (!line.length) continue;
      let message;
      let decoded;
      try { decoded = new TextDecoder('utf-8', {fatal: true}).decode(line); message = JSON.parse(decoded); }
      catch { return this.close(protocolError('incoming ACP message is not valid UTF-8 JSON')); }
      try { this.#dispatch(message); } catch (error) { return this.close(error); }
      if (this.#closed) return;
    }
  }

  #appendFrameChunk(chunk) {
    if (!chunk.length) return true;
    this.#frameBytes += chunk.length;
    if (this.#frameBytes > this.#maxMessageBytes) {
      this.close(protocolError('incoming ACP message exceeds size limit'));
      return false;
    }
    this.#frameChunks.push(chunk);
    return true;
  }

  #dispatch(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0') throw protocolError('invalid JSON-RPC envelope');
    if (Object.hasOwn(message, 'method')) {
      if (typeof message.method !== 'string' || !message.method) throw protocolError('invalid JSON-RPC method');
      if (Object.hasOwn(message, 'id')) {
        if (!validId(message.id)) throw protocolError('invalid JSON-RPC request id');
        if (this.#outboundBlocked) throw protocolError('agent sent requests while ACP output was backpressured');
        if (message.method === 'session/request_permission' && !this.#requestHandler) {
          const sessionId = message.params?.sessionId;
          if (typeof sessionId !== 'string' || !sessionId.trim()) {
            this.#send({jsonrpc: '2.0', id: message.id, error: {code: -32602, message: 'Invalid permission request'}})
              .catch(error => this.close(error));
            return;
          }
          this.notify('session/cancel', {sessionId})
            .then(() => this.#send({jsonrpc: '2.0', id: message.id, result: {outcome: {outcome: 'cancelled'}}}))
            .catch(error => this.close(error));
          return;
        }
        if (this.#incomingPending >= this.#maxPending) {
          // ACP has no dedicated overload code; use its generic server-error
          // slot instead of -32002, which specifically means resource not found.
          this.#send({jsonrpc: '2.0', id: message.id, error: {code: -32001, message: 'Too many pending client capability requests'}})
            .catch(error => this.close(error));
          return;
        }
        this.#incomingPending++;
        const handler = this.#requestHandler;
        Promise.resolve().then(() => handler?.(message.method, message.params ?? {})).then(response => {
          if (this.#closed) return;
          if (!response || response.handled !== true) {
            return this.#send({jsonrpc: '2.0', id: message.id, error: {code: -32601, message: 'Client capability is unavailable'}});
          }
          return this.#send({jsonrpc: '2.0', id: message.id, result: response.result ?? {}});
        }, error => {
          if (this.#closed) return;
          const invalidParams = error?.code === 'acp_invalid_params';
          return this.#send({jsonrpc: '2.0', id: message.id, error: {
            code: invalidParams ? -32602 : -32001,
            message: invalidParams ? 'Invalid client capability request' : 'Client capability request denied'
          }});
        }).catch(error => this.close(error)).finally(() => { this.#incomingPending--; });
      } else {
        this.emit('notification', {method: message.method, params: message.params ?? {}});
      }
      return;
    }
    if (!Object.hasOwn(message, 'id') || !validId(message.id) || (Object.hasOwn(message, 'result') === Object.hasOwn(message, 'error'))) throw protocolError('invalid JSON-RPC response');
    const pending = this.#pending.get(message.id);
    if (!pending) {
      // Outgoing IDs are positive, monotonically increasing integers. Ignore late or
      // duplicate replies for issued IDs without retaining a tombstone per request.
      if (Number.isSafeInteger(message.id) && message.id > 0 && message.id < this.#nextId) return;
      throw protocolError('response id has no pending request');
    }
    if (Object.hasOwn(message, 'error') && (!message.error || typeof message.error !== 'object' || !Number.isInteger(message.error.code) || typeof message.error.message !== 'string')) throw protocolError('invalid JSON-RPC error response');
    this.#settle(message.id, null, message);
  }

  #settle(id, error, response) {
    const pending = this.#pending.get(id);
    if (!pending) return;
    this.#pending.delete(id);
    clearTimeout(pending.timer);
    pending.signal?.removeEventListener('abort', pending.onAbort);
    if (error) pending.reject(error);
    else if (Object.hasOwn(response, 'error')) pending.reject(Object.assign(new Error('ACP agent returned an error'), {code: 'acp_remote_error', rpcCode: response.error.code}));
    else pending.resolve(response.result);
  }
}
