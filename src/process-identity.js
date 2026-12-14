import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);
const identityCache = new Map();
const IDENTITY_CACHE_MS = 500;

function parseLinuxStartTicks(stat) {
  const close = stat.lastIndexOf(')');
  if (close < 0) return null;
  const fields = stat.slice(close + 1).trim().split(/\s+/);
  const ticks = fields[19]; // /proc/<pid>/stat field 22 (starttime); suffix starts at field 3.
  return /^\d+$/.test(ticks || '') ? ticks : null;
}

async function linuxProcessStartIdentity(pid) {
  try {
    const [stat, bootId] = await Promise.all([
      fs.readFile(`/proc/${pid}/stat`, 'utf8'),
      fs.readFile('/proc/sys/kernel/random/boot_id', 'utf8')
    ]);
    const ticks = parseLinuxStartTicks(stat);
    return ticks ? `linux:${bootId.trim()}:${ticks}` : null;
  } catch { return null; }
}

async function windowsProcessStartIdentity(pid) {
  const systemRoot = process.env.SystemRoot || process.env.WINDIR;
  if (!systemRoot) return null;
  const executable = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = "$ErrorActionPreference='Stop';$p=Get-Process -Id ([int]$env:DZ23_PROCESS_IDENTITY_PID) -ErrorAction Stop;[Console]::Out.Write([string]$p.StartTime.ToUniversalTime().ToFileTimeUtc())";
  try {
    const {stdout} = await execFileAsync(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
      cwd: systemRoot,
      env: {SystemRoot: systemRoot, WINDIR: systemRoot,
        PATH: `${path.join(systemRoot, 'System32')};${path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0')}`,
        PSModulePath: path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules'),
        DZ23_PROCESS_IDENTITY_PID: String(pid)},
      encoding: 'utf8', timeout: 1500, windowsHide: true, maxBuffer: 1024
    });
    const ticks = String(stdout).trim();
    return /^\d+$/.test(ticks) ? `windows:${ticks}` : null;
  } catch { return null; }
}

async function psProcessStartIdentity(pid) {
  try {
    const {stdout} = await execFileAsync('/bin/ps', ['-p', String(pid), '-o', 'lstart='], {
      encoding: 'utf8', timeout: 1000, maxBuffer: 1024, env: {...process.env, LC_ALL: 'C'}
    });
    const started = String(stdout).trim().replace(/\s+/g, ' ');
    return started ? `ps:${started}` : null;
  } catch { return null; }
}

/** Returns a host-local process birth identity, or null when the OS cannot prove it. */
export async function processStartIdentity(pid, {platform = process.platform} = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const cached = identityCache.get(`${platform}:${pid}`);
  if (cached && cached.until > Date.now()) return cached.identity;
  let identity = null;
  if (platform === 'linux') identity = await linuxProcessStartIdentity(pid);
  else if (platform === 'win32') identity = await windowsProcessStartIdentity(pid);
  else if (platform === 'darwin' || platform === 'freebsd' || platform === 'openbsd' || platform === 'netbsd') {
    identity = await psProcessStartIdentity(pid);
  }
  identityCache.set(`${platform}:${pid}`, {identity, until: Date.now() + IDENTITY_CACHE_MS});
  return identity;
}
