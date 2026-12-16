import test from 'node:test';
import assert from 'node:assert/strict';
import {checkRemainingCandidateCrosswalk, checkRemainingCandidateSourceFields} from '../scripts/verify-g00-atomization-parity.mjs';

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

const fidelityHeader = ['Candidate ID', 'Linha no inventário de átomos', 'Origem/candidato', 'Cláusula-fonte conferida', 'Citação composta original do JSON', 'Excerto da obrigação candidata', 'Natureza analítica provisória', 'Relação temática V3.2', 'Link do pai declarado (só rastreabilidade)', 'Recomendação-fonte', 'Justificativa original do JSON', 'Justificativa-fonte e leitura do crosswalk', 'Links de duplicate brutos', 'Grupos de overlap citados', 'Fraqueza do aceite', 'Ambiguidade registrada', 'Decisão atual', 'Próxima checagem necessária'];

function fidelityFixture(overrides = {}) {
  const record = {id: 'V31:P:U09:01', source_clause: 'Plan U09', recommended_disposition: 'DISTINCT_REQUIREMENT', reason: 'Keep separate', duplicate_links: ['U09:02'], potential_overlap_with_requirement_groups: ['G08'], ...overrides};
  const cells = [record.id, '186', 'candidate', record.source_clause, record.source_clause, 'excerpt', 'OUTCOME_CANDIDATE', 'related', 'G08', record.recommended_disposition,
    JSON.stringify(record.reason), 'analysis', JSON.stringify(record.duplicate_links), JSON.stringify(record.potential_overlap_with_requirement_groups), 'weakness', 'ambiguity', 'NOT_VERIFIED', 'next check'];
  return {record, markdown: [`| ${fidelityHeader.join(' | ')} |`, `| ${cells.join(' | ')} |`].join('\n')};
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

test('G00 source-fidelity check accepts exact raw JSON fields', () => {
  const {record, markdown} = fidelityFixture();
  const result = checkRemainingCandidateSourceFields([record], markdown);
  assert.deepEqual(result.issues, []);
  assert.equal(result.sourceRows, 1);
  assert.equal(result.crosswalkRows, 1);
});

test('G00 source-fidelity check detects altered source reason, recommendation and duplicate links', () => {
  const {record, markdown} = fidelityFixture();
  const altered = markdown.replace('"Keep separate"', '"weakened reason"').replace('DISTINCT_REQUIREMENT', 'SUBCHECK').replace('["U09:02"]', '["invented link"]');
  const result = checkRemainingCandidateSourceFields([record], altered);
  assert.ok(result.issues.some(issue => issue.includes('raw reason differs')));
  assert.ok(result.issues.some(issue => issue.includes('recommendation differs')));
  assert.ok(result.issues.some(issue => issue.includes('duplicate_links differs')));
});
