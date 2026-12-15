#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const REQUIRED_IDS = Object.freeze([
  ...Array.from({length: 9}, (_, index) => `A${String(index + 1).padStart(2, '0')}`),
  ...Array.from({length: 18}, (_, index) => `H${String(index + 1).padStart(2, '0')}`)
]);

export const ALLOWED_STATUSES = Object.freeze([
  'FIXTURE_ONLY', 'UNSUPPORTED', 'BLOCKED_EXTERNAL', 'NOT_IMPLEMENTED', 'NOT_VERIFIED'
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function add(errors, id, field, message) {
  errors.push({id: id ?? null, field, message});
}

function validateRecord(record, evidenceRoot, errors) {
  if (!isObject(record)) {
    add(errors, null, 'record', 'must be an object');
    return;
  }

  const {id, status} = record;
  if (typeof id !== 'string' || !/^(A0[1-9]|H(0[1-9]|1[0-8]))$/.test(id)) {
    add(errors, id, 'id', 'must be one of A01-A09 or H01-H18');
    return;
  }
  if (!ALLOWED_STATUSES.includes(status)) {
    const message = status === 'VERIFIED_REAL'
      ? 'automated evidence validation cannot independently certify VERIFIED_REAL'
      : 'is not an allowed status';
    add(errors, id, 'status', message);
  }

  if (!id.startsWith('H')) return;
  for (const field of ['procedure', 'version', 'code_sha', 'environment_profile', 'expected', 'observed']) {
    if (typeof record[field] !== 'string' || record[field].trim() === '') add(errors, id, field, 'is required and must be a non-empty string');
  }
  if (typeof record.code_sha === 'string' && !/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(record.code_sha)) {
    add(errors, id, 'code_sha', 'must be a 40- or 64-character hexadecimal SHA');
  }

  const evidence = record.evidence;
  if (!isObject(evidence) || typeof evidence.path !== 'string' || evidence.path.trim() === '') {
    add(errors, id, 'evidence.path', 'is required and must point to redacted evidence');
  } else {
    if (evidence.redacted !== true) add(errors, id, 'evidence.redacted', 'must be true');
    if (!['REAL', 'FIXTURE'].includes(evidence.kind)) add(errors, id, 'evidence.kind', 'must be REAL or FIXTURE');
    const resolved = path.resolve(evidenceRoot, evidence.path);
    const relative = path.relative(evidenceRoot, resolved);
    if (relative === '' || relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) {
      add(errors, id, 'evidence.path', 'must stay inside the evidence root');
    } else {
      try {
        const realRoot = fs.realpathSync(evidenceRoot);
        const realEvidence = fs.realpathSync(resolved);
        const realRelative = path.relative(realRoot, realEvidence);
        if (realRelative === '' || realRelative.startsWith(`..${path.sep}`) || realRelative === '..' || path.isAbsolute(realRelative)) {
          add(errors, id, 'evidence.path', 'must resolve inside the evidence root (symlink escape is not allowed)');
        } else if (!fs.statSync(realEvidence).isFile()) {
          add(errors, id, 'evidence.path', 'must resolve to a regular file under the evidence root');
        }
      } catch {
        add(errors, id, 'evidence.path', 'does not exist as a file under the evidence root');
      }
    }
    if (evidence.kind === 'REAL' && status === 'FIXTURE_ONLY') {
      add(errors, id, 'evidence.kind', 'REAL evidence conflicts with FIXTURE_ONLY status');
    }
  }

  const hasExit = Number.isInteger(record.exit_code);
  const hasReason = typeof record.reason === 'string' && record.reason.trim() !== '';
  if (!hasExit && !hasReason) add(errors, id, 'exit_code/reason', 'provide an integer exit_code or a non-empty reason');
}

export function validateEvidenceDocument(document, {evidenceRoot = process.cwd()} = {}) {
  const errors = [];
  if (!isObject(document) || !Array.isArray(document.records)) {
    return {valid: false, errors: [{id: null, field: 'records', message: 'document must contain a records array'}]};
  }
  for (const key of Object.keys(document)) if (key !== 'records') add(errors, null, key, 'is not an allowed top-level property');

  const seen = new Set();
  for (const record of document.records) {
    if (isObject(record) && typeof record.id === 'string') {
      if (seen.has(record.id)) add(errors, record.id, 'id', 'duplicate record ID');
      seen.add(record.id);
    }
    validateRecord(record, path.resolve(evidenceRoot), errors);
  }
  for (const id of REQUIRED_IDS) if (!seen.has(id)) add(errors, id, 'id', 'required record is missing');
  return {valid: errors.length === 0, errors};
}

function main() {
  const input = process.argv[2];
  if (!input) {
    console.error('Usage: node scripts/verify-v32-homologation-evidence.mjs <records.json> [evidence-root]');
    process.exitCode = 2;
    return;
  }
  let document;
  try {
    document = JSON.parse(fs.readFileSync(input, 'utf8'));
  } catch (error) {
    console.error(`Invalid input JSON: ${error.message}`);
    process.exitCode = 2;
    return;
  }
  const result = validateEvidenceDocument(document, {
    evidenceRoot: path.resolve(process.argv[3] ?? path.dirname(path.resolve(input)) )
  });
  console.log(JSON.stringify(result, null, 2));
  if (!result.valid) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
