import {createRequire} from 'node:module';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ToolError} from './errors.js';

const require = createRequire(import.meta.url);
const roots = new Map();

export function resolveNativeWorkspaceAddonPath() {
  const configured = process.env.DZ23_WORKSPACE_NATIVE_ADDON;
  if (configured !== undefined) return path.isAbsolute(configured) ? configured : null;
  const target = `${process.platform}-${process.arch}`;
  if (target !== 'win32-x64' && target !== 'linux-x64') return null;
  const bundled = new URL(`../native/prebuilds/${target}/dz23_workspace_napi.node`, import.meta.url);
  return fsSync.existsSync(bundled) ? fileURLToPath(bundled) : null;
}

export function nativeWorkspaceEnabled() {
  const backend = process.env.DZ23_WORKSPACE_BACKEND;
  if (backend === undefined || backend === 'js') return false;
  if (backend === 'native') return true;
  throw new ToolError('workspace_backend_unavailable', 'DZ23_WORKSPACE_BACKEND must be js or native');
}

export function openNativeWorkspace(root, identity) {
  const cacheKey = `${root}\0${identity.device}:${identity.inode}`;
  let handle = roots.get(cacheKey);
  if (!handle) {
    const addonPath = resolveNativeWorkspaceAddonPath();
    if (!addonPath || !path.isAbsolute(addonPath)) {
      throw new ToolError('workspace_backend_unavailable', 'native workspace backend is not installed or configured');
    }
    let WorkspaceRoot;
    let workspaceAbiVersion;
    try {
      ({WorkspaceRoot, workspaceAbiVersion} = require(addonPath));
    } catch {
      throw new ToolError('workspace_backend_unavailable', 'native workspace backend could not be loaded');
    }
    let compatible = false;
    try {
      compatible = typeof WorkspaceRoot === 'function' && typeof workspaceAbiVersion === 'function' && workspaceAbiVersion() === 2;
    } catch {}
    if (!compatible) {
      throw new ToolError('workspace_backend_unavailable', 'native workspace backend has an incompatible interface');
    }
    try {
      handle = new WorkspaceRoot(root, identity.device, identity.inode);
    } catch {
      throw new ToolError('workspace_denied', 'workspace root could not be securely opened');
    }
    roots.set(cacheKey, handle);
  }
  return handle;
}

export async function resolveNativeWorkspace(cfg, workspace, relative = '.') {
  const invalid = value => typeof value !== 'string' || !value || value.includes('\0') || value.split(/[\\/]/).includes('..');
  if (invalid(workspace) || /^(?:\\\\|\/\/)/.test(workspace)) {
    throw new ToolError('workspace_denied', 'workspace path is not allowed');
  }
  if (invalid(relative) || /^(?:\\\\|\/\/)/.test(relative) || path.isAbsolute(relative) || relative.includes(':')) {
    throw new ToolError('workspace_denied', 'relative workspace path required');
  }
  if (!cfg.workspaceRoots?.length) throw new ToolError('workspace_denied', 'DZ23_WORKSPACE_ROOTS is not configured');
  const requested = path.resolve(workspace);
  const fold = value => process.platform === 'win32' ? value.toLowerCase() : value;
  const candidates = await Promise.all(cfg.workspaceRoots.map(async configured => {
    const lexicalRoot = path.resolve(configured);
    const before = await fs.stat(lexicalRoot, {bigint: true}).catch(() => null);
    const root = await fs.realpath(lexicalRoot).catch(() => null);
    if (!root || !before) return null;
    const after = await fs.stat(root, {bigint: true}).catch(() => null);
    if (!after || before.dev !== after.dev || before.ino !== after.ino) return null;
    const requestedReal = await fs.realpath(requested).catch(() => null);
    if (!requestedReal) return null;
    const prefix = fold(root).replace(/[\\/]+$/, '') + path.sep;
    const inside = fold(requestedReal) === fold(root) || fold(requestedReal).startsWith(prefix);
    if (!inside) return null;
    const rootPath = path.relative(root, requestedReal);
    return {root, rootIdentity: {device: String(before.dev), inode: String(before.ino)}, workspacePath: rootPath, lexicalLength: root.length};
  }));
  const selected = candidates.filter(Boolean).sort((a, b) => b.lexicalLength - a.lexicalLength)[0];
  if (!selected) throw new ToolError('workspace_denied', 'path is outside configured workspace roots');
  const nativePath = selected.workspacePath ? path.join(selected.workspacePath, relative) : relative;
  return {root: selected.root, rootIdentity: selected.rootIdentity, workspacePath: selected.workspacePath, nativePath, shown: nativePath || '.'};
}

export function nativeEntries(handle, relative, maxEntries, protectedName) {
  return handle.list(relative || '.', maxEntries)
    .filter(entry => !protectedName(entry.name))
    .map(entry => ({name: entry.name, type: entry.kind === 'directory' ? 'directory' : 'file', nativeKind: entry.kind}));
}
