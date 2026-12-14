import {spawn} from 'node:child_process';

export function killProcessTree(child, {platform = process.platform, spawnProcess = spawn, timeoutMs = 5000, allowExitedRoot = false} = {}) {
  if (!child?.pid) return Promise.resolve(true);
  const rootExited = child.exitCode !== null && child.exitCode !== undefined || child.signalCode !== null && child.signalCode !== undefined;
  if (rootExited && !allowExitedRoot) return Promise.resolve(true);
  if (platform !== 'win32') {
    try { process.kill(-child.pid, 'SIGKILL'); return Promise.resolve(true); }
    catch (error) {
      if (error.code === 'ESRCH') return Promise.resolve(true);
      if (rootExited) return Promise.resolve(false);
      try { child.kill('SIGKILL'); } catch {}
      return Promise.resolve(false);
    }
  }
  // Windows taskkill cannot prove it has found descendants once the root has
  // exited. Fail closed rather than report successful cleanup for an unknown tree.
  if (rootExited) return Promise.resolve(false);
  return new Promise(resolve => {
    let settled = false;
    const finish = success => { if (settled) return; settled = true; clearTimeout(timer); resolve(success); };
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} finish(false); }, timeoutMs);
    try {
      const taskkill = spawnProcess('taskkill', ['/pid', String(child.pid), '/T', '/F'], {windowsHide: true, stdio: 'ignore'});
      taskkill.once('error', () => { try { child.kill('SIGKILL'); } catch {} finish(false); });
      taskkill.once('close', code => {
        if (code === 0) finish(true);
        else { try { child.kill('SIGKILL'); } catch {} finish(false); }
      });
    } catch { try { child.kill('SIGKILL'); } catch {} finish(false); }
  });
}
