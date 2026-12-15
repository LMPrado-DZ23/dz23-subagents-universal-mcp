#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const PLAN_SOURCE_SHA256 = '164a71476f9f1a1c89205bcdc89cf976a56698df3fa235a729acb22242905d66';
const LEDGER_HEADER = ['Criterion key', 'Normative source', 'Criterion text', 'Source line SHA-256', 'Candidate G/U parents (analytical)', 'Canonical atom backlink', 'Mapping state'];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

export function verifyPlan10Ledger(planBytes, ledgerText, expectedSourceSha = PLAN_SOURCE_SHA256) {
  const bytes = Buffer.isBuffer(planBytes) ? planBytes : Buffer.from(planBytes);
  const sourceSha = createHash('sha256').update(bytes).digest('hex');
  const lines = bytes.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  const start = lines.findIndex(line => /^10\. MATRIZ DE ACEITE DO 10\/10\s*$/.test(line));
  const firstDivider = lines.findIndex((line, index) => index > start && /^={20,}$/.test(line));
  const end = firstDivider < 0 ? -1 : lines.findIndex((line, index) => index > firstDivider && /^={20,}$/.test(line));
  const sourceBlock = start < 0 || firstDivider < 0 || end < 0 ? [] : lines.slice(firstDivider + 1, end);
  const malformedSourceLines = sourceBlock.map((line, index) => ({line: firstDivider + index + 2, text: line}))
    .filter(item => item.text.trim() && !/^(\d{1,2})\. .+$/.test(item.text));
  const criterionLines = sourceBlock
    .map((line, index) => ({lineNumber: firstDivider + index + 2, match: line.match(/^(\d{1,2})\. .+$/)}))
    .filter(item => item.match)
    .map(item => ({number: Number(item.match[1]), text: item.match[0], lineNumber: item.lineNumber}));
  const ledgerLines = ledgerText.split(/\r?\n/);
  const ledgerHeader = ledgerLines.findIndex(line => /^\|\s*Criterion key\s*\|/.test(line));
  const splitCells = line => line.trim().split('|').slice(1, -1).map(cell => cell.trim());
  const headerCells = ledgerHeader < 0 ? [] : splitCells(ledgerLines[ledgerHeader]);
  const dividerCells = ledgerHeader < 0 ? [] : splitCells(ledgerLines[ledgerHeader + 1] || '');
  const firstTableRow = ledgerHeader < 0 ? -1 : ledgerHeader + 2;
  const candidateTableLines = firstTableRow < 0 ? [] : ledgerLines.slice(firstTableRow);
  const tableEnd = candidateTableLines.findIndex(line => !/^\s*\|/.test(line));
  const ledgerTable = tableEnd < 0 ? candidateTableLines : candidateTableLines.slice(0, tableEnd);
  const afterTable = tableEnd < 0 ? [] : candidateTableLines.slice(tableEnd);
  const nextSection = afterTable.findIndex(line => /^\s*#{1,6}\s/.test(line));
  const trailingTableText = (nextSection < 0 ? afterTable : afterTable.slice(0, nextSection)).filter(line => line.trim());
  const malformedRows = [];
  const ledgerRows = ledgerTable.map((line, index) => {
    const cells = splitCells(line);
    const key = cells[0]?.match(/^PLAN10-(\d{2})$/);
    if (cells.length !== 7 || !key) {
      malformedRows.push(index + 1);
      return null;
    }
    const hash = cells[3]?.match(/^`([A-F0-9]{64})`$/);
    return {number: Number(key[1]), sourceRef: cells[1] || '', criterionText: cells[2] || '', hash: hash?.[1].toLowerCase() || null};
  }).filter(Boolean);
  const issues = [];
  if (malformedSourceLines.length) issues.push(`Malformed lines in Plan §10 acceptance matrix: ${malformedSourceLines.map(item => item.line).join(', ')}`);
  if (headerCells.length !== LEDGER_HEADER.length || headerCells.some((cell, index) => cell !== LEDGER_HEADER[index])) issues.push('PLAN10 ledger table header is malformed');
  if (dividerCells.length !== 7 || dividerCells.some(cell => !/^:?-{3,}:?$/.test(cell))) issues.push('PLAN10 ledger table separator is malformed');
  if (malformedRows.length) issues.push(`Malformed PLAN10 ledger table rows: ${malformedRows.join(', ')}`);
  if (trailingTableText.length) issues.push('Unexpected content after PLAN10 ledger table before the next section');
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
  const textMismatches = [];
  const locationMismatches = [];
  for (const criterion of criterionLines) {
    const actual = createHash('sha256').update(criterion.text.normalize('NFC'), 'utf8').digest('hex');
    const row = ledgerRows.find(item => item.number === criterion.number);
    const expectedSourceRef = `Plan V3.1 §10 item ${criterion.number} (line ${criterion.lineNumber})`;
    if (row?.sourceRef !== expectedSourceRef) locationMismatches.push({number: criterion.number, expected: expectedSourceRef, actual: row?.sourceRef || null});
    if (row?.hash !== actual) mismatches.push({number: criterion.number, expected: row?.hash || null, actual});
    const sourceText = criterion.text.slice(String(criterion.number).length + 2);
    if (row?.criterionText.normalize('NFC') !== sourceText.normalize('NFC')) {
      textMismatches.push({number: criterion.number, expected: sourceText, actual: row?.criterionText || null});
    }
  }
  if (mismatches.length) issues.push(`Criterion text hashes differ for PLAN10 items: ${mismatches.map(item => item.number).join(', ')}`);
  if (textMismatches.length) issues.push(`Criterion ledger text differs from source for PLAN10 items: ${textMismatches.map(item => item.number).join(', ')}`);
  if (locationMismatches.length) issues.push(`Criterion source line references differ for PLAN10 items: ${locationMismatches.map(item => item.number).join(', ')}`);
  return {issues, sourceSha, sourceItems: criterionLines.length, ledgerItems: ledgerRows.length, mismatches, textMismatches, locationMismatches};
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
