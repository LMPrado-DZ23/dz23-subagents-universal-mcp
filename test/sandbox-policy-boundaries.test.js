import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {dockerProducerArgs, dockerSandboxArgs} from '../src/sandbox.js';

test('Docker sandbox and Git producer never request privileged mode or mount the host Docker socket', () => {
  const commonDir = path.resolve('fixture', '.git-common');
  const gitDir = path.join(commonDir, 'worktrees', 'task');
  const invocations = [
    dockerSandboxArgs({name: 'dz23-sandbox-policy-test', patchFile: 'C:/tmp/change.diff', image: 'node:test', command: 'npm test',
      objectFormat: 'sha1', head: 'a'.repeat(40), stagingLimitBytes: 64 * 1024 * 1024, setupMarker: 'setup:', readyMarker: 'ready:'}),
    dockerProducerArgs({name: 'dz23-producer-policy-test', image: 'node:test', commonDir, gitDir, head: 'a'.repeat(40)}),
  ];

  for (const args of invocations) {
    assert.equal(args.includes('--privileged'), false, 'must not request Docker privileged mode');
    assert.equal(args.some(arg => /^--privileged=/i.test(arg)), false, 'must not enable privileged mode via assignment');
    assert.doesNotMatch(args.join('\n'), /(?:\/var\/run\/docker\.sock|docker_engine|dockerDesktopLinuxEngine)/i,
      'must not expose the host Docker socket or engine pipe to the container');
  }
});
