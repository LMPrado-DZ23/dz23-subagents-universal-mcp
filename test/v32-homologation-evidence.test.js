import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ALLOWED_STATUSES, REQUIRED_IDS, validateEvidenceDocument} from '../scripts/verify-v32-homologation-evidence.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-v32-evidence-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  await fs.writeFile(path.join(root, 'redacted-fixture.log'), 'fixture-only test evidence\n');
  const records = REQUIRED_IDS.map(id => id.startsWith('A')
    ? {id, status: 'NOT_VERIFIED'}
    : {
      id, status: 'FIXTURE_ONLY', procedure: 'fixture procedure', version: 'fixture-1', code_sha: 'a'.repeat(40),
      environment_profile: 'isolated test fixture', expected: 'fixture result expected', observed: 'fixture result observed',
      evidence: {path: 'redacted-fixture.log', redacted: true, kind: 'FIXTURE'}, exit_code: 0
    });
  return {root, records, document: {records}};
}

test('accepts complete A/H inventory with fixture-only H evidence without promoting status', async t => {
  const {root, document} = await fixture(t);
  const result = validateEvidenceDocument(document, {evidenceRoot: root});
  assert.deepEqual(result, {valid: true, errors: []});
  assert.equal(document.records.find(record => record.id === 'H01').status, 'FIXTURE_ONLY');
  assert.equal(ALLOWED_STATUSES.includes('VERIFIED_REAL'), false);
});

test('rejects missing and duplicate IDs', async t => {
  const {root, records} = await fixture(t);
  const changed = records.filter(record => record.id !== 'A01');
  changed.push({...records.find(record => record.id === 'A02')});
  const result = validateEvidenceDocument({records: changed}, {evidenceRoot: root});
  assert.ok(result.errors.some(error => error.id === 'A01' && error.message === 'required record is missing'));
  assert.ok(result.errors.some(error => error.id === 'A02' && error.message === 'duplicate record ID'));
});

test('rejects incomplete H fields, malformed SHA, missing evidence, and absent result/reason', async t => {
  const {root, records} = await fixture(t);
  const broken = records.map(record => record.id === 'H01' ? {
    ...record, procedure: undefined, code_sha: 'not-a-sha', evidence: {...record.evidence, path: 'missing.log'}, exit_code: undefined
  } : record);
  const result = validateEvidenceDocument({records: broken}, {evidenceRoot: root});
  assert.ok(result.errors.some(error => error.id === 'H01' && error.field === 'procedure'));
  assert.ok(result.errors.some(error => error.id === 'H01' && error.field === 'code_sha'));
  assert.ok(result.errors.some(error => error.id === 'H01' && error.field === 'evidence.path'));
  assert.ok(result.errors.some(error => error.id === 'H01' && error.field === 'exit_code/reason'));
});

test('rejects unverified real-status claims and unknown statuses', async t => {
  const {root, records} = await fixture(t);
  const changed = records.map(record => record.id === 'H01' ? {...record, status: 'VERIFIED_REAL'}
    : record.id === 'H02' ? {...record, status: 'PASS'} : record);
  const result = validateEvidenceDocument({records: changed}, {evidenceRoot: root});
  assert.ok(result.errors.some(error => error.id === 'H01' && error.message.includes('cannot independently certify VERIFIED_REAL')));
  assert.ok(result.errors.some(error => error.id === 'H02' && error.field === 'status'));
});

test('rejects evidence paths escaping the evidence root', async t => {
  const {root, records} = await fixture(t);
  const changed = records.map(record => record.id === 'H01'
    ? {...record, evidence: {...record.evidence, path: '../outside.log'}} : record);
  const result = validateEvidenceDocument({records: changed}, {evidenceRoot: root});
  assert.ok(result.errors.some(error => error.id === 'H01' && error.field === 'evidence.path' && error.message.includes('inside')));
});

test('rejects symlinks that resolve outside the evidence root', async t => {
  const {root, records} = await fixture(t);
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-v32-outside-'));
  t.after(() => fs.rm(outside, {recursive: true, force: true}));
  await fs.writeFile(path.join(outside, 'proof.log'), 'untrusted external evidence\n');
  await fs.symlink(outside, path.join(root, 'external-link'), process.platform === 'win32' ? 'junction' : 'dir');
  const changed = records.map(record => record.id === 'H01'
    ? {...record, evidence: {...record.evidence, path: 'external-link/proof.log'}} : record);
  const result = validateEvidenceDocument({records: changed}, {evidenceRoot: root});
  assert.ok(result.errors.some(error => error.id === 'H01' && error.field === 'evidence.path' && error.message.includes('symlink escape')));
});
