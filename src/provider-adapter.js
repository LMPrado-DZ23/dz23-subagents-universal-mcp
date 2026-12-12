import {providerRegistry} from './providers.js';
import {PROVIDER_ADAPTER_FOR_REGISTRY} from './provider-port.js';
export {assertProviderAdapter} from './provider-port.js';

/** Production composition for the built-in provider implementation. */
export function createDefaultProviderAdapter(env = process.env) {
  const registry = providerRegistry(env);
  return registry[PROVIDER_ADAPTER_FOR_REGISTRY];
}
