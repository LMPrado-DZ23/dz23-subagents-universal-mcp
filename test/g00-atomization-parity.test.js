import test from 'node:test';
import assert from 'node:assert/strict';
import {checkRemainingCandidateCrosswalk} from '../scripts/verify-g00-atomization-parity.mjs';

function sourceIds() {
  return [
    ...Array.from({length: 32}, (_, i) => `V31:P:U09:${String(i + 1).padStart(2, '0')}`),
    ...Array.from({length: 29}, (_, i) => `V31:P:U10:${String(i + 1).padStart(2, '0')}`),
    ...Array.from({length: 25}, (_, i) => `V31:P:U12:${String(i + 1).padStart(2, '0')}`),
  ];
}

function crosswalk(ids) {
  return ids.map(id => `| ${id} | candidate |`).join('\n');
}

test('G00 remaining-candidates crosswalk accepts each source ID exactly once', () => {
  const result = checkRemainingCandidateCrosswalk(sourceIds(), crosswalk(sourceIds()));
  assert.deepEqual(result.issues, []);
  assert.equal(result.rows, 86);
  assert.equal(result.uniqueIds, 86);
});

test('G00 remaining-candidates crosswalk reports missing source IDs', () => {
  const ids = sourceIds();
  const result = checkRemainingCandidateCrosswalk(ids, crosswalk(ids.slice(1)));
  assert.equal(result.missing[0], ids[0]);
  assert.ok(result.issues.some(issue => issue.includes('missing source IDs')));
});

test('G00 remaining-candidates crosswalk rejects unexpected IDs', () => {
  const ids = sourceIds();
  ids[0] = 'V31:P:U09:99';
  const result = checkRemainingCandidateCrosswalk(sourceIds(), crosswalk(ids));
  assert.deepEqual(result.unexpected, ['V31:P:U09:99']);
  assert.ok(result.issues.some(issue => issue.includes('unexpected IDs')));
});

test('G00 remaining-candidates crosswalk rejects duplicate rows', () => {
  const ids = sourceIds();
  const result = checkRemainingCandidateCrosswalk(sourceIds(), crosswalk([...ids, ids[0]]));
  assert.deepEqual(result.duplicates, [ids[0]]);
  assert.ok(result.issues.some(issue => issue.includes('duplicate IDs')));
});
