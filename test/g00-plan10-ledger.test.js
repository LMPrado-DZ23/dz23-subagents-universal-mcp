import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyPlan10Ledger} from '../scripts/verify-g00-plan10-ledger.mjs';

function fixture() {
  const criteria = Array.from({length: 18}, (_, i) => `${i + 1}. Criterion ${i + 1}.`);
  const separator = '='.repeat(30);
  const plan = Buffer.from(['10. MATRIZ DE ACEITE DO 10/10', separator, ...criteria, separator, '11. NEXT SECTION', '1. Not a criterion'].join('\n'));
  const rows = criteria.map((criterion, i) => {
    const hash = createHash('sha256').update(criterion.normalize('NFC'), 'utf8').digest('hex').toUpperCase();
    return `| PLAN10-${String(i + 1).padStart(2, '0')} | Plan §10 | ${criterion} | \`${hash}\` | G00 | NOT_MAPPED | OPEN_G00 |`;
  });
  return {plan, ledger: `| Criterion key | source | text | hash | parents | mapping | state |\n${rows.join('\n')}`};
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

test('G00 plan §10 ledger rejects duplicate numbered rows', () => {
  const {plan, ledger} = fixture();
  const rows = ledger.split('\n');
  const result = verifyPlan10Ledger(plan, `${ledger}\n${rows[1]}`, createHash('sha256').update(plan).digest('hex'));
  assert.ok(result.issues.some(issue => issue.includes('Duplicate PLAN10 ledger row 1')));
  assert.ok(result.issues.some(issue => issue.includes('Expected 18 PLAN10 ledger rows')));
});
