import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import crypto from 'node:crypto';

const execFileAsync = promisify(execFile);
let cached;

function digest(value) {
  const normalized = String(value || '').trim();
  return normalized ? crypto.createHash('sha256').update(normalized).digest('hex') : null;
}

async function windowsHostIdentity() {
  const systemRoot = process.env.SystemRoot || process.env.WINDIR;
  if (!systemRoot) return null;
  const executable = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = "$ErrorActionPreference='Stop';$v=(Get-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Cryptography' -Name MachineGuid -ErrorAction Stop).MachineGuid;[Console]::Out.Write([string]$v)";
  try {
    const {stdout} = await execFileAsync(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
      cwd: systemRoot, env: {SystemRoot: systemRoot, WINDIR: systemRoot,
        PATH: `${path.join(systemRoot, 'System32')};${path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0')}`,
        PSModulePath: path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules')},
      encoding: 'utf8', timeout: 1500, windowsHide: true, maxBuffer: 1024
    });
    return digest(stdout);
  } catch { return null; }
}

async function readHostIdentity() {
  try {
    if (process.platform === 'linux') {
      for (const file of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
        try { const value = await fs.readFile(file, 'utf8'); if (value.trim()) return digest(value); } catch {}
      }
      return null;
    }
    if (process.platform === 'win32') return windowsHostIdentity();
    if (process.platform === 'darwin') {
      const {stdout} = await execFileAsync('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], {
        encoding: 'utf8', timeout: 1500, maxBuffer: 64 * 1024
      });
      return digest(stdout.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/)?.[1]);
    }
    if (process.platform === 'freebsd') {
      const {stdout} = await execFileAsync('/sbin/sysctl', ['-n', 'kern.hostuuid'], {
        encoding: 'utf8', timeout: 1500, maxBuffer: 1024
      });
      return digest(stdout);
    }
    return null;
  } catch { return null; }
}

/** Stable, hashed host identity; null means this platform could not prove one. */
export async function hostIdentity() {
  if (cached !== undefined) return cached;
  cached = await readHostIdentity();
  return cached;
}
