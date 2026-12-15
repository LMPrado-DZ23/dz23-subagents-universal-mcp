import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyPlan10Ledger} from '../scripts/verify-g00-plan10-ledger.mjs';

function fixture({bom = false, crlf = false, decomposed = false} = {}) {
  const criteria = Array.from({length: 18}, (_, i) => `${i + 1}. Criterion ${i + 1}.`);
  if (decomposed) criteria[0] = '1. Cafe\u0301 criterion.';
  const separator = '='.repeat(30);
  const planText = ['10. MATRIZ DE ACEITE DO 10/10', separator, ...criteria, separator, '11. NEXT SECTION', '1. Not a criterion'].join(crlf ? '\r\n' : '\n');
  const plan = Buffer.from(`${bom ? '\uFEFF' : ''}${planText}`);
  const rows = criteria.map((criterion, i) => {
    const hash = createHash('sha256').update(criterion.normalize('NFC'), 'utf8').digest('hex').toUpperCase();
    const text = criterion.replace(/^\d+\. /, '').normalize('NFC');
    return `| PLAN10-${String(i + 1).padStart(2, '0')} | Plan V3.1 §10 item ${i + 1} (line ${i + 3}) | ${text} | \`${hash}\` | G00 | NOT_MAPPED | OPEN_G00 |`;
  });
  return {plan, ledger: `| Criterion key | Normative source | Criterion text | Source line SHA-256 | Candidate G/U parents (analytical) | Canonical atom backlink | Mapping state |\n| --- | --- | --- | --- | --- | --- | --- |\n${rows.join('\n')}`};
}

test('G00 plan §10 ledger validates all 18 source lines and hashes', () => {
  const {plan, ledger} = fixture();
  const expectedSha = createHash('sha256').update(plan).digest('hex');
  const result = verifyPlan10Ledger(plan, ledger, expectedSha);
  assert.deepEqual(result.issues, []);
  assert.equal(result.sourceItems, 18);
  assert.equal(result.ledgerItems, 18);
});

test('G00 plan §10 ledger rejects a different source file hash', () => {
  const {plan, ledger} = fixture();
  const result = verifyPlan10Ledger(plan, ledger, '0'.repeat(64));
  assert.ok(result.issues.some(issue => issue.includes('source SHA-256 mismatch')));
});

test('G00 plan §10 ledger rejects source text changes and missing ledger rows', () => {
  const {plan, ledger} = fixture();
  const changedPlan = Buffer.from(plan.toString('utf8').replace('Criterion 1.', 'Altered criterion.'));
  const expectedSha = createHash('sha256').update(changedPlan).digest('hex');
  const result = verifyPlan10Ledger(changedPlan, ledger.split('\n').slice(0, -1).join('\n'), expectedSha);
  assert.ok(result.issues.some(issue => issue.includes('Criterion text hashes differ')));
  assert.ok(result.issues.some(issue => issue.includes('Expected 18 PLAN10 ledger rows')));
});

test('G00 plan §10 ledger rejects malformed source lines even with a recomputed expected SHA', () => {
  const {plan, ledger} = fixture();
  const alteredPlan = Buffer.from(plan.toString('utf8').replace('1. Criterion 1.\n', '1. Criterion 1.\nmalformed source row\n'));
  const result = verifyPlan10Ledger(alteredPlan, ledger, createHash('sha256').update(alteredPlan).digest('hex'));
  assert.ok(result.issues.some(issue => issue.includes('Malformed lines in Plan §10 acceptance matrix')));
  assert.ok(result.issues.some(issue => issue.includes('Malformed lines in Plan §10 acceptance matrix: 4')));
});

test('G00 plan §10 ledger rejects ledger text drift even when its source hash still matches', () => {
  const {plan, ledger} = fixture();
  const altered = ledger.replace('Criterion 1.', 'WRONG LEDGER TEXT.');
  const result = verifyPlan10Ledger(plan, altered, createHash('sha256').update(plan).digest('hex'));
  assert.ok(result.issues.some(issue => issue.includes('Criterion ledger text differs')));
  assert.deepEqual(result.mismatches, []);
});

test('G00 plan §10 ledger rejects an incorrect source line backlink', () => {
  const {plan, ledger} = fixture();
  const altered = ledger.replace('item 1 (line 3)', 'item 1 (line 99)');
  const result = verifyPlan10Ledger(plan, altered, createHash('sha256').update(plan).digest('hex'));
  assert.ok(result.issues.some(issue => issue.includes('source line references differ for PLAN10 items: 1')));
});

test('G00 plan §10 ledger handles BOM, CRLF and canonically equivalent NFC text', () => {
  const {plan, ledger} = fixture({bom: true, crlf: true, decomposed: true});
  const result = verifyPlan10Ledger(plan, ledger, createHash('sha256').update(plan).digest('hex'));
  assert.deepEqual(result.issues, []);
  assert.equal(result.sourceItems, 18);
});

test('G00 plan §10 ledger rejects duplicate numbered rows', () => {
  const {plan, ledger} = fixture();
  const rows = ledger.split('\n');
  const result = verifyPlan10Ledger(plan, `${ledger}\n${rows[2]}`, createHash('sha256').update(plan).digest('hex'));
  assert.ok(result.issues.some(issue => issue.includes('Duplicate PLAN10 ledger row 1')));
  assert.ok(result.issues.some(issue => issue.includes('Expected 18 PLAN10 ledger rows')));
});

test('G00 plan §10 ledger ignores analytical mentions outside the canonical table', () => {
  const {plan, ledger} = fixture();
  const withNotes = `${ledger}\n\n## Analysis notes\n| PLAN10-01 | candidate note | not a canonical row | |`;
  const result = verifyPlan10Ledger(plan, withNotes, createHash('sha256').update(plan).digest('hex'));
  assert.deepEqual(result.issues, []);
  assert.equal(result.ledgerItems, 18);
});

test('G00 plan §10 ledger rejects malformed canonical rows and separators', () => {
  const {plan, ledger} = fixture();
  const rows = ledger.split('\n');
  const malformedRow = [...rows, '| broken row |'].join('\n');
  const malformedDivider = rows.map(line => line.startsWith('| ---') ? '| --- |' : line).join('\n');
  const sourceSha = createHash('sha256').update(plan).digest('hex');
  assert.ok(verifyPlan10Ledger(plan, malformedRow, sourceSha).issues.some(issue => issue.includes('Malformed PLAN10 ledger table rows')));
  assert.ok(verifyPlan10Ledger(plan, malformedDivider, sourceSha).issues.some(issue => issue.includes('table separator is malformed')));
});

test('G00 plan §10 ledger rejects altered header columns and malformed trailing table content', () => {
  const {plan, ledger} = fixture();
  const sourceSha = createHash('sha256').update(plan).digest('hex');
  const malformedHeader = ledger.replace('Normative source', 'Wrong source');
  const malformedTrailingText = `${ledger}\nmalformed row before next section\n\n## Next section`;
  assert.ok(verifyPlan10Ledger(plan, malformedHeader, sourceSha).issues.some(issue => issue.includes('table header is malformed')));
  assert.ok(verifyPlan10Ledger(plan, malformedTrailingText, sourceSha).issues.some(issue => issue.includes('Unexpected content after PLAN10 ledger table')));
});
