/** Validate the versioned provider port without importing a provider implementation. */
export const PROVIDER_ADAPTER_FOR_REGISTRY = Symbol.for('dz23.provider-adapter.v1');

export function assertProviderAdapter(adapter) {
  if (!adapter || adapter.contractVersion !== 1 || !adapter.registry || typeof adapter.registry !== 'object' ||
      typeof adapter.parseTarget !== 'function' || typeof adapter.call !== 'function' ||
      typeof adapter.discoverModels !== 'function' || typeof adapter.catalogCapabilities !== 'function') {
    throw new TypeError('Provider adapter must implement contractVersion 1, registry, parseTarget, call, discoverModels, and catalogCapabilities');
  }
  return adapter;
}
