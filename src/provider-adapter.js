import {callProvider, catalogCapabilities, discoverModels, parseTarget, providerRegistry} from './providers.js';

/** Production composition for the built-in provider implementation. */
export function createDefaultProviderAdapter(env = process.env) {
  const registry = providerRegistry(env);
  return Object.freeze({
    contractVersion: 1,
    registry,
    parseTarget: target => parseTarget(target, registry),
    call: callProvider,
    discoverModels,
    catalogCapabilities
  });
}

/** Fail early when an injected adapter cannot satisfy the Router's provider port. */
export function assertProviderAdapter(adapter) {
  if (!adapter || adapter.contractVersion !== 1 || !adapter.registry || typeof adapter.registry !== 'object' ||
      typeof adapter.parseTarget !== 'function' || typeof adapter.call !== 'function' ||
      typeof adapter.discoverModels !== 'function' || typeof adapter.catalogCapabilities !== 'function') {
    throw new TypeError('Provider adapter must implement contractVersion 1, registry, parseTarget, call, discoverModels, and catalogCapabilities');
  }
  return adapter;
}
