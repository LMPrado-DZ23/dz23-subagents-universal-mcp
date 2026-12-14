import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {acpWorkspaceRelativePath, createAcpReadOnlyFileReader} from '../src/acp-readonly-filesystem.js';
import {maskSecrets} from '../src/privacy.js';

test('secret masking redacts credentials embedded in common database and service URIs', () => {
  const source = 'postgres://alice:s3cr3t@db.internal/app redis://:cache-pass@cache.internal:6379/0 https://user:token@example.test/private';
  const masked = maskSecrets(source);
  assert.equal(masked.includes('alice'), false);
  assert.equal(masked.includes('s3cr3t'), false);
  assert.equal(masked.includes('cache-pass'), false);
  assert.equal(masked.includes('user:token'), false);
  assert.match(masked, /postgres:\/\/\[SECRET_REDACTED\]@db\.internal\/app/);
  assert.match(masked, /redis:\/\/\[SECRET_REDACTED\]@cache\.internal:6379\/0/);
});

test('ACP workspace reader requires a configured absolute root and bounded line policy', async () => {
  await assert.rejects(createAcpReadOnlyFileReader({cfg: {}, workspace: 'relative'}), /absolute workspace path/);
  await assert.rejects(createAcpReadOnlyFileReader({cfg: {}, workspace: path.parse(process.cwd()).root, maxLines: 0}), /maxLines/);
});

test('ACP workspace path validation rejects traversal, URLs, and paths outside the authorized root', () => {
  const root = path.join(path.parse(process.cwd()).root, 'authorized');
  assert.equal(acpWorkspaceRelativePath(root, path.join(root, 'src', 'main.js')), path.join('src', 'main.js'));
  assert.throws(() => acpWorkspaceRelativePath(root, `${root}${path.sep}..${path.sep}outside.txt`), error => error.code === 'workspace_denied');
  assert.throws(() => acpWorkspaceRelativePath(root, path.join(path.dirname(root), 'outside.txt')), error => error.code === 'workspace_denied');
  assert.throws(() => acpWorkspaceRelativePath(root, 'https://example.test/private'), error => error.code === 'workspace_denied');
  assert.throws(() => acpWorkspaceRelativePath(root, `${root}${path.sep}src${path.sep}..${path.sep}outside.txt`), error => error.code === 'workspace_denied');
});

test('ACP workspace reader fails closed when the native workspace backend is disabled', async () => {
  if (process.env.DZ23_WORKSPACE_BACKEND === 'native') return;
  const workspace = path.resolve(os.tmpdir());
  await assert.rejects(createAcpReadOnlyFileReader({cfg: {workspaceRoots: [workspace]}, workspace}),
    error => error.code === 'workspace_backend_unsupported');
});

test('ACP workspace reader pins the configured native root and reads only an authorized file', async t => {
  if (process.env.DZ23_WORKSPACE_BACKEND !== 'native' || !path.isAbsolute(process.env.DZ23_WORKSPACE_NATIVE_ADDON || '')) {
    t.skip('native workspace addon is not configured for this process');
    return;
  }
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-acp-reader-'));
  t.after(() => fs.rm(workspace, {recursive: true, force: true}));
  const file = path.join(workspace, 'README.md');
  await fs.writeFile(file, 'alpha\nbeta\ngamma', 'utf8');
  const reader = await createAcpReadOnlyFileReader({cfg: {workspaceRoots: [workspace], workspaceMaxFileBytes: 1024}, workspace});
  assert.equal(await reader({path: file, line: 2, limit: 1}), 'beta');
  await assert.rejects(reader({path: path.join(workspace, '.env')}), error => error.code === 'workspace_denied');
  await assert.rejects(reader({path: path.join(path.dirname(workspace), 'outside.txt')}), error => error.code === 'workspace_denied');
});
