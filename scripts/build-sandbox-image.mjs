#!/usr/bin/env node
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const image = process.env.DZ23_SANDBOX_IMAGE || 'dz23/sandbox-node22:local';

export function buildSandboxImage() {
  const context = path.join(root, 'docker', 'sandbox');
  const result = spawnSync('docker', ['build', '--pull', '--file', 'Dockerfile', '--tag', image, '.'], {
    cwd: context, stdio: 'inherit', windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Docker sandbox image build failed with exit ${result.status ?? 'unknown'}`);
  console.log(`SANDBOX_IMAGE_BUILD=PASS image=${image}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    buildSandboxImage();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
