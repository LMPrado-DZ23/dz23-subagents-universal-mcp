/** Parse the provider:model target syntax against a supplied registry. */
export function parseProviderTarget(target, registry) {
  const idx = target.indexOf(':');
  const provider = idx < 0 ? target : target.slice(0, idx);
  const model = idx < 0 ? registry[provider]?.defaultModel : target.slice(idx + 1);
  if (!registry[provider]) throw new Error(`Unknown provider: ${provider}`);
  return {...registry[provider], model: model || registry[provider].defaultModel};
}
