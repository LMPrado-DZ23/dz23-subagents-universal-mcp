import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveTagSha, verifyReleaseTagSha} from '../scripts/verify-release-tag.mjs';

const commit = 'a'.repeat(40);
const tagObject = 'b'.repeat(40);

test('release tag verifier resolves an annotated tag to its commit', () => {
  const refs = `${tagObject}\trefs/tags/v4.4.1\n${commit}\trefs/tags/v4.4.1^{}\n`;
  assert.equal(resolveTagSha(refs, 'v4.4.1'), commit);
  assert.equal(verifyReleaseTagSha('v4.4.1', commit, refs), true);
});

test('release tag verifier accepts a lightweight tag and rejects a moved tag', () => {
  const refs = `${commit}\trefs/tags/v4.4.1\n`;
  assert.equal(resolveTagSha(refs, 'v4.4.1'), commit);
  assert.throws(() => verifyReleaseTagSha('v4.4.1', tagObject, refs), /moved/);
});

test('release tag verifier rejects absent refs and non-full SHAs', () => {
  assert.equal(resolveTagSha('', 'v4.4.1'), null);
  assert.throws(() => verifyReleaseTagSha('v4.4.1', commit, ''), /not found/);
  assert.throws(() => verifyReleaseTagSha('v4.4.1', 'a'.repeat(7), ''), /full commit hash/);
});
