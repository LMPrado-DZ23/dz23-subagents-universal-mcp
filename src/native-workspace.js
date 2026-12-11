import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import {ToolError} from './errors.js';

const require = createRequire(import.meta.url);
const roots = new Map();

export function nativeWorkspaceEnabled() {
  const backend = process.env.DZ23_WORKSPACE_BACKEND;
  if (backend === undefined || backend === 'js') return false;
  if (backend === 'native') return true;
  throw new ToolError('workspace_backend_unavailable', 'DZ23_WORKSPACE_BACKEND must be js or native');
}

export function openNativeWorkspace(root) {
  let handle = roots.get(root);
  if (!handle) {
    const addonPath = process.env.DZ23_WORKSPACE_NATIVE_ADDON;
    if (!addonPath || !path.isAbsolute(addonPath)) {
      throw new ToolError('workspace_backend_unavailable', 'native workspace backend is not installed or configured');
    }
    let WorkspaceRoot;
    try {
      ({WorkspaceRoot} = require(addonPath));
    } catch {
      throw new ToolError('workspace_backend_unavailable', 'native workspace backend could not be loaded');
    }
    if (typeof WorkspaceRoot !== 'function') {
      throw new ToolError('workspace_backend_unavailable', 'native workspace backend has an incompatible interface');
    }
    try {
      handle = new WorkspaceRoot(root);
    } catch {
      throw new ToolError('workspace_denied', 'workspace root could not be securely opened');
    }
    roots.set(root, handle);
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
    const root = await fs.realpath(lexicalRoot).catch(() => null);
    if (!root) return null;
    const prefix = fold(lexicalRoot).replace(/[\\/]+$/, '') + path.sep;
    const inside = fold(requested) === fold(lexicalRoot) || fold(requested).startsWith(prefix);
    if (!inside) return null;
    const workspacePath = path.relative(lexicalRoot, requested);
    return {root, workspacePath, lexicalLength: lexicalRoot.length};
  }));
  const selected = candidates.filter(Boolean).sort((a, b) => b.lexicalLength - a.lexicalLength)[0];
  if (!selected) throw new ToolError('workspace_denied', 'path is outside configured workspace roots');
  const nativePath = selected.workspacePath ? path.join(selected.workspacePath, relative) : relative;
  return {root: selected.root, workspacePath: selected.workspacePath, nativePath, shown: nativePath || '.'};
}

export function nativeEntries(handle, relative, maxEntries, protectedName) {
  return handle.list(relative || '.', maxEntries)
    .filter(entry => !protectedName(entry.name))
    .map(entry => ({name: entry.name, type: entry.kind === 'directory' ? 'directory' : 'file', nativeKind: entry.kind}));
}
