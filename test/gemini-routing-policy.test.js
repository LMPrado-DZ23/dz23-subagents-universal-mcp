import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.js';
import {providerRegistry} from '../src/providers.js';
import {eligibleTargets} from '../src/targets.js';

test('routing policy orders all three configured Gemini routes by tier or explicit rotation', () => {
  const rotation = [
    'groq:fixture-free-model',
    'gemini_vertex:fixture-vertex-model',
    'gemini:fixture-api-model',
    'gemini-cli:fixture-cli-model'
  ];
  const env = {
    DZ23_ROUTING_POLICY: 'free-first',
    DZ23_ROTATION: rotation.join(','),
    DZ23_ALLOW_PAID: 'true',
    DZ23_STATE_DIR: '/tmp/dz23-routing-policy-test',
    GROQ_API_KEY: 'fixture-groq-key',
    GEMINI_API_KEY: 'fixture-gemini-key',
    DZ23_GEMINI_VERTEX_PROJECT_ID: 'fixture-project-12345',
    DZ23_GEMINI_VERTEX_LOCATION: 'global',
    DZ23_GEMINI_VERTEX_MODEL: 'fixture-vertex-model',
    DZ23_GEMINI_MODEL: 'fixture-api-model',
    DZ23_ACCOUNT_PROVIDERS: 'gemini-cli',
    DZ23_CLI_GEMINI_PATH: '/fixture/bin/gemini'
  };
  const registry = providerRegistry(env);

  for (const policy of ['free-first', 'rotation-order']) {
    const cfg = config({...env, DZ23_ROUTING_POLICY: policy});
    assert.equal(cfg.policy, policy);

    const targets = eligibleTargets({...cfg, rotation}, registry);
    const order = targets.map(target => `${target.name}:${target.model}`);
    assert.deepEqual(order, policy === 'free-first'
      ? ['groq:fixture-free-model', ...rotation.slice(1)]
      : rotation);
    assert.deepEqual(targets.slice(-3).map(target => target.name), ['gemini_vertex', 'gemini', 'gemini-cli']);
    assert.deepEqual(targets.slice(-3).map(target => target.tier), ['mixed', 'mixed', 'mixed']);
  }
});
