#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = process.argv[2];
const columns = ['ID', 'origin', 'profile', 'priority', 'dependencies', 'owner', 'estimate', 'risk', 'acceptance_criterion', 'test', 'evidence', 'rollback', 'assessment_status', 'implementation_state', 'evidence_status', 'record_class', 'independent_audit_recommendation'];

if (!sourceDir) {
  console.error('Usage: node scripts/verify-g00-atomization-parity.mjs <source-json-directory>');
  process.exitCode = 2;
} else {
  const lots = [
    {file: 'DZ23_AUDITORIA_ATOMIZACAO_G00_G02_U01_U06.json', sha256: 'e1c4dad556a8abcf94caa295f78f09b240a3acf3c7149d8ddce837c53d23d5ad', list: 'decisions', disposition: 'recommended_classification', count: 124, extraIds: Array.from({length: 6}, (_, i) => `V31:P:G00:${String(i + 22).padStart(2, '0')}`), draft: 'docs/G00_ATOMS_G00_G02_U01_U06_DRAFT.md'},
    {file: 'DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12.json', sha256: 'dabd8d6df02ad27b00bcec4acdfe1b3e8fe95334fd6ecac59539bca93268662a', list: 'candidates', disposition: 'recommended_disposition', count: 271, draft: 'docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md'},
    {file: 'DZ23_AUDITORIA_ATOMIZACAO_G06_G08_U13_U18.json', sha256: '356f82159aca989c92d188875c98d92b9e237ab3a1c83fb58406f195bd77d8c7', list: 'decisions', disposition: 'decision', count: 249, draft: 'docs/G00_ATOMS_G06_G08_U13_U18_DRAFT.md'},
    {file: 'DZ23_AUDITORIA_ATOMIZACAO_G09_G11_U19_U24.json', sha256: '6464bbcc63609cf179925cbabac923b1b3835de0ef21916b7fa08e46b2b13dd1', list: 'decisions', disposition: 'decision', count: 179, draft: 'docs/G00_ATOMS_G09_G11_U19_U24_DRAFT.md'},
  ];
  const failures = [];
  let totalSourceIds = 0;
  for (const lot of lots) {
    const sourcePath = path.resolve(sourceDir, lot.file);
    const sourceBytes = fs.readFileSync(sourcePath);
    const actualHash = createHash('sha256').update(sourceBytes).digest('hex');
    if (actualHash !== lot.sha256) failures.push(`${lot.file}: SHA-256 mismatch (${actualHash})`);
    const records = JSON.parse(sourceBytes.toString('utf8'))[lot.list];
    if (!Array.isArray(records)) {
      failures.push(`${lot.file}: expected array property ${lot.list}`);
      continue;
    }
    const source = new Map();
    for (const record of records) {
      if (typeof record.id !== 'string' || source.has(record.id)) {
        failures.push(`${lot.file}: missing or duplicate record ID ${String(record.id)}`);
        continue;
      }
      let disposition = record[lot.disposition];
      if (typeof disposition !== 'string' || !disposition) {
        failures.push(`${lot.file}: missing disposition for ${record.id}`);
        continue;
      }
      if (disposition === 'retain_distinct') disposition = 'DISTINCT_REQUIREMENT';
      else if (disposition === 'aggregate') disposition = 'AGGREGATE_GATE';
      else disposition = disposition.toUpperCase();
      source.set(record.id, disposition);
    }
    if (source.size !== lot.count) failures.push(`${lot.file}: expected ${lot.count} records; found ${source.size}`);

    const lines = fs.readFileSync(path.resolve(root, lot.draft), 'utf8').split(/\r?\n/);
    const rows = new Map();
    const draftIds = new Set();
    let inTable = false;
    for (const line of lines) {
      if (/^\|\s*ID\s*\|/.test(line)) {
        const header = line.trim().split('|').slice(1, -1).map(cell => cell.trim());
        if (JSON.stringify(header) !== JSON.stringify(columns)) failures.push(`${lot.draft}: primary table columns differ from the expected 17-column schema`);
        inTable = true;
        continue;
      }
      if (!inTable) continue;
      if (!line.trim().startsWith('|')) {
        inTable = false;
        continue;
      }
      const cells = line.trim().split('|').slice(1, -1).map(cell => cell.trim());
      if (cells.every(cell => /^:?-{2,}:?$/.test(cell))) continue;
      if (cells.length !== columns.length) {
        failures.push(`${lot.draft}: primary table row has ${cells.length} cells; expected 17`);
        continue;
      }
      const id = cells[0];
      if (!/^V31:P:[A-Z0-9]+:\d{2}$/.test(id)) {
        failures.push(`${lot.draft}: malformed primary candidate ID ${id}`);
        continue;
      }
      if (draftIds.has(id)) failures.push(`${lot.draft}: duplicate primary row ${id}`);
      draftIds.add(id);
      if (source.has(id)) rows.set(id, cells[16]);
    }
    const allowedIds = new Set([...source.keys(), ...(lot.extraIds || [])]);
    for (const id of draftIds) if (!allowedIds.has(id)) failures.push(`${lot.draft}: unexpected draft-only primary ID ${id}`);
    for (const id of lot.extraIds || []) if (!draftIds.has(id)) failures.push(`${lot.draft}: approved local addition is missing ${id}`);
    for (const [id, disposition] of source) {
      totalSourceIds++;
      if (!rows.has(id)) failures.push(`${lot.draft}: source ID missing ${id}`);
      else if (rows.get(id) !== disposition) failures.push(`${lot.draft}: ${id} source=${disposition} draft=${rows.get(id)}`);
    }
  }
  if (totalSourceIds !== 823) failures.push(`Expected 823 source IDs; found ${totalSourceIds}`);
  if (failures.length) {
    console.error(`G00_ATOMIZATION_PARITY=FAIL source_ids=${totalSourceIds} failures=${failures.length}`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
  } else {
    console.log(`G00_ATOMIZATION_PARITY=PASS source_ids=${totalSourceIds} missing=0 unexpected=0 recommendation_mismatches=0 schemas=4`);
  }
}
