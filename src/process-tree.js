function waitForRootExit(child, timeoutMs) {
  if (child.exitCode !== null && child.exitCode !== undefined || child.signalCode !== null && child.signalCode !== undefined) {
    return Promise.resolve(child.__dz23ExitAtMs);
  }
  return new Promise(resolve => {
    let settled = false;
    const finish = value => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); };
    const timer = setTimeout(() => finish(null), timeoutMs);
    child.once('exit', () => finish(child.__dz23ExitAtMs || Date.now()));
  });
}

async function waitForProcessGroupExit(pid, timeoutMs) {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  while (true) {
    try {
      process.kill(-pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') return true;
      if (error.code !== 'EPERM') return false;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) return false;
    await new Promise(resolve => setTimeout(resolve, Math.min(20, remaining)));
  }
}

export async function killProcessTree(child, {platform = process.platform, timeoutMs = 20_000} = {}) {
  if (!child) return true;
  if (platform === 'win32' && typeof child.cancelStartupAndWait === 'function' && !child.pid) {
    try {
      const result = await child.cancelStartupAndWait(Math.max(1, timeoutMs));
      return result?.confirmed === true && result.activeProcesses === 0;
    } catch {
      return false;
    }
  }
  if (!child.pid) return false;
  const rootExited = child.exitCode !== null && child.exitCode !== undefined || child.signalCode !== null && child.signalCode !== undefined;
  if (platform !== 'win32') {
    const deadline = Date.now() + timeoutMs;
    try { process.kill(-child.pid, 'SIGKILL'); }
    catch (error) {
      if (error.code === 'ESRCH') return true;
      if (!rootExited) { try { child.kill('SIGKILL'); } catch {} }
      return false;
    }
    if (!rootExited && !await waitForRootExit(child, Math.max(0, deadline - Date.now()))) return false;
    return waitForProcessGroupExit(child.pid, Math.max(0, deadline - Date.now()));
  }
  const deadline = Date.now() + timeoutMs;
  const remainingMs = () => Math.max(0, deadline - Date.now());
  // Only a Job Object can prove that every process created by the command is gone.
  // CIM's current-process inventory can miss descendants whose intermediate parent exited.
  if (typeof child.terminateJobAndWait === 'function') {
    let timer;
    try {
      const remaining = Math.max(1, remainingMs());
      const result = await Promise.race([
        Promise.resolve().then(() => child.terminateJobAndWait(remaining)),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), remaining); })
      ]);
      return result?.confirmed === true && result.activeProcesses === 0;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
  if (!rootExited) {
    child.once('exit', () => { child.__dz23ExitAtMs ||= Date.now(); });
    try { if (!child.kill('SIGKILL')) return false; } catch { return false; }
    if (!await waitForRootExit(child, remainingMs())) return false;
  }
  // Best-effort root termination above is useful, but process enumeration cannot prove
  // descendant cleanup. Do not report success without native Job Object confirmation.
  return false;
}
