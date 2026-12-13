import {spawn} from 'node:child_process';

export function killProcessTree(child, {platform = process.platform, spawnProcess = spawn, timeoutMs = 5000} = {}) {
  if (!child?.pid || child.exitCode !== null && child.exitCode !== undefined || child.signalCode) return Promise.resolve(true);
  if (platform !== 'win32') {
    try { process.kill(-child.pid, 'SIGKILL'); return Promise.resolve(true); }
    catch { try { child.kill('SIGKILL'); } catch {} return Promise.resolve(false); }
  }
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
