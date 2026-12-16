#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sources = [
  {file: 'docs/specification/DZ23_PLANO_MASTER_V3.1_HARNESS_AGNOSTIC_10_DE_10.txt', sha256: '164a71476f9f1a1c89205bcdc89cf976a56698df3fa235a729acb22242905d66'},
  {file: 'docs/specification/DZ23_GOAL_MASTER_V3.1_EXECUCAO_UNIVERSAL_10_DE_10.txt', sha256: '981cdb3657f31aa5c49207084e32d1c7f322bfeaf190aeb4e055c3adb06521df'},
  {file: 'docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt', sha256: 'aa9ad159e37e7386975acdd4913264d5f21128eb8cc64d4f50162a7a67874c2f'}
];

export function verifyGoalSourceSnapshots(readFile = file => fs.readFileSync(file)) {
  const failures = [];
  for (const source of sources) {
    const bytes = readFile(path.join(root, source.file));
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== source.sha256) failures.push(`${source.file}: SHA-256 mismatch, got ${actual}`);
  }
  return {failures, sources: sources.length};
}

function main() {
  try {
    const result = verifyGoalSourceSnapshots();
    if (result.failures.length) {
      console.error(`G00_SOURCE_SNAPSHOTS=FAIL checked=${result.sources} mismatches=${result.failures.length}`);
      for (const failure of result.failures) console.error(`- ${failure}`);
      process.exitCode = 1;
      return;
    }
    console.log(`G00_SOURCE_SNAPSHOTS=PASS checked=${result.sources} mismatches=0`);
  } catch (error) {
    console.error(`G00_SOURCE_SNAPSHOTS=FAIL ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
