import path from 'node:path';
import {ToolError} from './errors.js';
import {nativeWorkspaceEnabled, openNativeWorkspace, resolveNativeWorkspace} from './native-workspace.js';
import {isProtectedName} from './workspace.js';
import {maskSecrets} from './privacy.js';

const UNC = /^(?:\\\\|\/\/)/;
const MAX_LINES = 10_000;

function denied() {
  return new ToolError('workspace_denied', 'ACP file is outside the authorized read-only workspace');
}

export function acpWorkspaceRelativePath(workspaceRoot, requested) {
  if (typeof workspaceRoot !== 'string' || !path.isAbsolute(workspaceRoot)
      || typeof requested !== 'string' || !path.isAbsolute(requested) || requested.includes('\0')
      || UNC.test(requested) || /^[a-z][a-z0-9+.-]*:\/\//i.test(requested)
      || requested.split(/[\\/]/).includes('..')) throw denied();
  const relative = path.relative(path.resolve(workspaceRoot), path.resolve(requested));
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw denied();
  return relative;
}

/**
 * Build an ACP v1 fs/read_text_file broker for one pinned authorized workspace.
 * Creation fails unless the native handle-relative backend is configured and can
 * open the selected root. The JavaScript path backend has weaker rename/junction
 * race guarantees and is not allowed to advertise this capability.
 */
export async function createAcpReadOnlyFileReader({cfg, workspace, maxLines = MAX_LINES} = {}) {
  if (!cfg || typeof workspace !== 'string' || !path.isAbsolute(workspace)) {
    throw new TypeError('cfg and an absolute workspace path are required');
  }
  if (!Number.isSafeInteger(maxLines) || maxLines < 1 || maxLines > MAX_LINES) {
    throw new RangeError(`maxLines must be from 1 through ${MAX_LINES}`);
  }
  if (!nativeWorkspaceEnabled()) {
    throw new ToolError('workspace_backend_unsupported', 'ACP file access requires the native workspace backend');
  }

  const target = await resolveNativeWorkspace(cfg, workspace, '.');
  const handle = openNativeWorkspace(target.root, target.rootIdentity);
  const workspaceRoot = path.resolve(target.root, target.workspacePath);
  const maxBytes = Number.isSafeInteger(cfg.workspaceMaxFileBytes) && cfg.workspaceMaxFileBytes > 0
    ? cfg.workspaceMaxFileBytes : 256 * 1024;

  return async ({path: requested, line = 1, limit} = {}) => {
    if (!Number.isSafeInteger(line) || line < 0
        || (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0 || limit > maxLines))) throw denied();
    const relative = acpWorkspaceRelativePath(workspaceRoot, requested);
    const nativePath = path.join(target.workspacePath, relative);
    if (nativePath.split(/[\\/]/).some(isProtectedName)) throw denied();

    let content;
    try {
      content = maskSecrets(handle.read(nativePath, maxBytes).toString('utf8'));
    } catch (error) {
      if (/size limit/i.test(error.message)) throw new ToolError('workspace_limit', 'file size limit exceeded', {max_bytes: maxBytes});
      throw denied();
    }
    const lines = content.split(/\r?\n/);
    const startLine = Math.max(line, 1) - 1;
    return lines.slice(startLine, startLine + (limit ?? maxLines)).join('\n');
  };
}
