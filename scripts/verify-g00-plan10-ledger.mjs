#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const PLAN_SOURCE_SHA256 = '164a71476f9f1a1c89205bcdc89cf976a56698df3fa235a729acb22242905d66';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

export function verifyPlan10Ledger(planBytes, ledgerText, expectedSourceSha = PLAN_SOURCE_SHA256) {
  const bytes = Buffer.isBuffer(planBytes) ? planBytes : Buffer.from(planBytes);
  const sourceSha = createHash('sha256').update(bytes).digest('hex');
  const lines = bytes.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  const start = lines.findIndex(line => /^10\. MATRIZ DE ACEITE DO 10\/10\s*$/.test(line));
  const firstDivider = lines.findIndex((line, index) => index > start && /^={20,}$/.test(line));
  const end = firstDivider < 0 ? -1 : lines.findIndex((line, index) => index > firstDivider && /^={20,}$/.test(line));
  const criterionLines = start < 0 || firstDivider < 0 || end < 0 ? [] : lines.slice(firstDivider + 1, end)
    .map(line => line.match(/^(\d{1,2})\. .+$/)).filter(Boolean)
    .map(match => ({number: Number(match[1]), text: match[0]}));
  const ledgerRows = [...ledgerText.matchAll(/^\| PLAN10-(\d{2}) \|[^|]*\|[^|]*\| `([A-F0-9]{64})` \|/gm)]
    .map(match => ({number: Number(match[1]), hash: match[2].toLowerCase()}));
  const issues = [];
  if (sourceSha !== expectedSourceSha.toLowerCase()) issues.push(`Plan source SHA-256 mismatch: ${sourceSha}`);
  if (start < 0 || firstDivider < 0 || end < 0) issues.push('Plan §10 acceptance matrix section boundaries were not found');
  if (criterionLines.length !== 18 || criterionLines.some((item, index) => item.number !== index + 1)) {
    issues.push(`Expected numbered source criteria 1–18; found ${criterionLines.map(item => item.number).join(',')}`);
  }
  if (ledgerRows.length !== 18) issues.push(`Expected 18 PLAN10 ledger rows; found ${ledgerRows.length}`);
  const ledger = new Map();
  for (const row of ledgerRows) {
    if (ledger.has(row.number)) issues.push(`Duplicate PLAN10 ledger row ${row.number}`);
    ledger.set(row.number, row.hash);
  }
  const mismatches = [];
  for (const criterion of criterionLines) {
    const actual = createHash('sha256').update(criterion.text.normalize('NFC'), 'utf8').digest('hex');
    if (ledger.get(criterion.number) !== actual) mismatches.push({number: criterion.number, expected: ledger.get(criterion.number) || null, actual});
  }
  if (mismatches.length) issues.push(`Criterion text hashes differ for PLAN10 items: ${mismatches.map(item => item.number).join(', ')}`);
  return {issues, sourceSha, sourceItems: criterionLines.length, ledgerItems: ledgerRows.length, mismatches};
}

if (isMain) {
  const sourcePath = process.argv[2];
  if (!sourcePath) {
    console.error('Usage: node scripts/verify-g00-plan10-ledger.mjs <plan-master-file> [ledger-file]');
    process.exitCode = 2;
  } else {
    const ledgerPath = process.argv[3] || path.join(root, 'docs/G00_PLAN_SECTION10_CANONICAL_BACKLINK_LEDGER_DRAFT.md');
    const result = verifyPlan10Ledger(fs.readFileSync(sourcePath), fs.readFileSync(ledgerPath, 'utf8'));
    if (result.issues.length) {
      console.error(`G00_PLAN10_LEDGER=FAIL source_items=${result.sourceItems} ledger_items=${result.ledgerItems} issues=${result.issues.length}`);
      for (const issue of result.issues) console.error(`- ${issue}`);
      process.exitCode = 1;
    } else {
      console.log(`G00_PLAN10_LEDGER=PASS source_items=18 ledger_items=18 source_sha256=${result.sourceSha} line_hash_mismatches=0`);
    }
  }
}
