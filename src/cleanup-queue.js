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

export function runDockerCleanupControl(args, {env, spawnProcess, killProcessTree, allowMissing}) {
  return new Promise((resolve, reject) => {
    let child;
    let stderr = '';
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve();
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
    }, 5000);
    try {
      child = spawnProcess('docker', args, {env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true});
      child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString('utf8')).slice(-4096); });
      child.once('error', error => {
        error.cleanupFailureKind = 'docker_cleanup_spawn_failed';
        error.cleanupOperation = args[0];
        finish(error);
      });
      child.once('close', code => {
        if (code === 0 || (allowMissing && allowMissing.test(stderr))) finish();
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
