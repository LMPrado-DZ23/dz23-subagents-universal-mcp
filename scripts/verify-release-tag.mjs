#!/usr/bin/env node
import {execFileSync, spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export function resolveTagSha(refs, tag) {
  const tagRef = `refs/tags/${tag}`;
  let directSha;
  let peeledSha;
  for (const line of refs.split(/\r?\n/)) {
    if (!line) continue;
    const [sha, ref] = line.split(/\s+/);
    if (!/^[0-9a-f]{40}$/i.test(sha ?? '')) continue;
    if (ref === `${tagRef}^{}`) peeledSha = sha;
    else if (ref === tagRef) directSha = sha;
  }
  return peeledSha ?? directSha ?? null;
}

export function verifyReleaseTagSha(tag, expectedSha, refs) {
  if (typeof tag !== 'string' || !tag || /[\r\n\0]/.test(tag)) throw new TypeError('release tag is invalid');
  if (!/^[0-9a-f]{40}$/i.test(expectedSha ?? '')) throw new TypeError('expected release SHA must be a full commit hash');
  const actualSha = resolveTagSha(refs, tag);
  if (!actualSha) throw new Error(`release tag ${tag} was not found on origin`);
  if (actualSha.toLowerCase() !== expectedSha.toLowerCase()) {
    throw new Error(`release tag ${tag} moved: expected ${expectedSha}, found ${actualSha}`);
  }
  return true;
}

export function verifyReleaseTag({tag = process.env.RELEASE_TAG, sha = process.env.SOURCE_SHA} = {}) {
  if (typeof tag !== 'string' || !tag || /[\r\n\0]/.test(tag)) throw new TypeError('RELEASE_TAG is required and must be a single ref name');
  const validation = spawnSync('git', ['check-ref-format', `refs/tags/${tag}`], {encoding: 'utf8'});
  if (validation.error) throw validation.error;
  if (validation.status !== 0) throw new TypeError('RELEASE_TAG is not a valid Git tag name');
  const tagRef = `refs/tags/${tag}`;
  const refs = execFileSync('git', ['ls-remote', 'origin', tagRef, `${tagRef}^{}`], {encoding: 'utf8'});
  verifyReleaseTagSha(tag, sha, refs);
  console.log(`RELEASE_TAG_SHA=PASS tag=${tag} sha=${sha}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    verifyReleaseTag();
  } catch (error) {
    console.error(`RELEASE_TAG_SHA=FAIL ${error.message}`);
    process.exitCode = 1;
  }
}
