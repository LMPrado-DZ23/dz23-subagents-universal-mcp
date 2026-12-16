import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {verifyGoalSourceSnapshots} from '../scripts/verify-g00-source-snapshots.mjs';

test('G00 source snapshot verifier accepts the versioned normative sources', () => {
  const result = verifyGoalSourceSnapshots();
  assert.deepEqual(result.failures, []);
  assert.equal(result.sources, 3);
});

test('G00 source snapshot verifier rejects bytes that differ from the recorded source', () => {
  let changed = false;
  const result = verifyGoalSourceSnapshots(file => {
    const bytes = fs.readFileSync(file);
    if (!changed) {
      changed = true;
      bytes[0] ^= 1;
    }
    return bytes;
  });
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0], /SHA-256 mismatch/);
});
