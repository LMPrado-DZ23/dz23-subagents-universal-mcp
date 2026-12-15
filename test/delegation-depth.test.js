import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {Router} from '../src/core.js';
import {currentDelegationDepth, withDelegationChild, withDelegationRoot} from '../src/delegation-depth.js';

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-depth-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  let calls = 0;
  const router = new Router({rotation: ['p:model'], policy: 'rotation-order', maxConcurrency: 2,
    budget: {prices: {'p:*': {input_per_million_usd: 0, output_per_million_usd: 0}}}}, new ProjectMemory(root), {
    registry: {p: {name: 'p', baseURL: 'http://127.0.0.1', apiKey: 'x', keyName: 'X', defaultModel: 'model', tier: 'free-tier', enabled: true}},
    caller: async () => { calls++; return {content: 'ok'}; }
  });
  return {router, calls: () => calls};
}

test('trusted internal ancestry allows depth three and rejects depth four before provider dispatch', async t => {
  const {router, calls} = await setup(t);
  await withDelegationRoot(() => withDelegationChild(() => withDelegationChild(() => router.delegate({prompt: 'allowed'}))));
  assert.equal(calls(), 1);
  await assert.rejects(() => withDelegationRoot(() => withDelegationChild(() => withDelegationChild(() => withDelegationChild(() => router.delegate({prompt: 'blocked'}))))),
    error => error.code === 'delegation_depth_exceeded' && error.details.max_depth === 3 && error.details.attempted_depth === 4);
  assert.equal(calls(), 1);
});

test('depth rejection restores parent context and concurrent chains keep independent depth', async () => {
  await withDelegationRoot(async () => {
    await withDelegationChild(async () => {
      assert.equal(currentDelegationDepth(), 1);
      assert.throws(() => withDelegationChild(() => withDelegationChild(() => withDelegationChild(() => {}))),
        error => error.code === 'delegation_depth_exceeded' && error.details.attempted_depth === 4);
      assert.equal(currentDelegationDepth(), 1);
    });
    assert.equal(currentDelegationDepth(), 0);
  });

  const depths = await Promise.all([
    withDelegationRoot(async () => withDelegationChild(async () => {
      await new Promise(resolve => setImmediate(resolve));
      return currentDelegationDepth();
    })),
    withDelegationRoot(async () => withDelegationChild(() => withDelegationChild(async () => {
      await new Promise(resolve => setImmediate(resolve));
      return currentDelegationDepth();
    })))
  ]);
  assert.deepEqual(depths, [1, 2]);
  assert.equal(currentDelegationDepth(), 0);
});

test('client or model metadata cannot set or reset trusted delegation depth', async t => {
  const {router, calls} = await setup(t);
  const result = await router.delegate({prompt: 'root call', metadata: {depth: 99, ancestry: ['forged']}});
  assert.equal(result.content, 'ok');
  assert.equal(calls(), 1);
  assert.equal(currentDelegationDepth(), 0);
});

test('MCP root context preserves existing internal ancestry instead of resetting it', async () => {
  await withDelegationRoot(() => withDelegationChild(() => withDelegationRoot(() => {
    assert.equal(currentDelegationDepth(), 1);
  })));
});
