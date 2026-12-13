export function createCleanupQueue(clean, onComplete) {
  const requested = new Set();
  let active = null;
  return names => {
    names.forEach(name => requested.add(name));
    if (active) return active;
    const completed = new Set();
    active = (async () => {
      let failure = null;
      try {
        while (true) {
          const pending = [...requested].filter(name => !completed.has(name));
          if (!pending.length) break;
          try { await clean(pending); } catch (error) { failure ||= error; }
          pending.forEach(name => completed.add(name));
        }
      } finally {
        try { onComplete(failure); } catch (error) { failure ||= error; }
        active = null;
      }
      return failure;
    })();
    return active;
  };
}

export function runDockerCleanupControl(args, {env, spawnProcess, killProcessTree, allowMissing, timeoutMs = 5000}) {
  return new Promise((resolve, reject) => {
    let child;
    let stderr = '';
    let stdout = '';
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve(result);
    };
    const timer = setTimeout(() => {
      Promise.resolve(child ? killProcessTree(child) : true).then(() => {
        const error = new Error('Docker cleanup command timed out');
        error.cleanupFailureKind = 'docker_cleanup_timeout';
        error.cleanupOperation = args[0];
        finish(error);
      }, () => {
        const error = new Error('Docker cleanup command timed out');
        error.cleanupFailureKind = 'docker_cleanup_timeout';
        error.cleanupOperation = args[0];
        finish(error);
      });
    }, timeoutMs);
    try {
      child = spawnProcess('docker', args, {env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
      child.stdout?.on('data', chunk => { stdout = (stdout + chunk.toString('utf8')).slice(-4096); });
      child.stderr?.on('data', chunk => { stderr = (stderr + chunk.toString('utf8')).slice(-4096); });
      child.once('error', error => {
        error.cleanupFailureKind = 'docker_cleanup_spawn_failed';
        error.cleanupOperation = args[0];
        finish(error);
      });
      child.once('close', code => {
        if (code === 0) finish(null, {exitCode: 0, missing: false, stdout, stderr});
        else if (allowMissing && allowMissing.test(stderr)) finish(null, {exitCode: code, missing: true, stdout, stderr});
        else {
          const kind = /already (?:being )?removed|removal .* in progress/i.test(stderr)
            ? 'docker_container_removal_in_progress'
            : `docker_cleanup_${args[0]}_exit_nonzero`;
          const error = new Error(`Docker cleanup ${args[0]} exited with code ${code}`);
          error.cleanupFailureKind = kind;
          error.cleanupOperation = args[0];
          finish(error);
        }
      });
    } catch (error) {
      error.cleanupFailureKind = 'docker_cleanup_spawn_failed';
      error.cleanupOperation = args[0];
      finish(error);
    }
  });
}

export async function removeDockerContainer(containerName, {env, spawnProcess, killProcessTree, timeoutMs = 5000, pollMs = 50} = {}) {
  const options = {env, spawnProcess, killProcessTree, allowMissing: /no such container/i};
  try {
    await runDockerCleanupControl(['rm', '-f', containerName], options);
    return;
  } catch (error) {
    if (error.cleanupFailureKind !== 'docker_container_removal_in_progress') throw error;
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const remainingMs = Math.max(1, deadline - Date.now());
    const inspected = await runDockerCleanupControl(['inspect', containerName], {
      env, spawnProcess, killProcessTree, timeoutMs: Math.min(5000, remainingMs), allowMissing: /no such (?:object|container)/i
    });
    if (inspected.missing) return;
    await new Promise(resolve => setTimeout(resolve, Math.min(pollMs, Math.max(1, deadline - Date.now()))));
  }
  const error = new Error('Docker container removal did not complete before the cleanup deadline');
  error.cleanupFailureKind = 'docker_container_removal_wait_timeout';
  error.cleanupOperation = 'inspect';
  throw error;
}
