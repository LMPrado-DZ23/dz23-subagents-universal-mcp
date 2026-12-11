import {readWorkspace} from '../../src/workspace.js';

const [addon, root] = process.argv.slice(2);
if (!addon || !root) throw new Error('usage: hardlink-race-reader.mjs <addon.node> <workspace-root>');
process.env.DZ23_WORKSPACE_BACKEND = 'native';
process.env.DZ23_WORKSPACE_NATIVE_ADDON = addon;

const cfg = {
  workspaceRoots: [root],
  workspaceMaxEntries: 32,
  workspaceMaxFileBytes: 1024,
  workspaceMaxFiles: 32,
  workspaceMaxLineChars: 200,
  workspaceMaxOutputChars: 1024,
  workspaceCommandTimeoutMs: 1000
};
const result = await readWorkspace(cfg, {workspace: root, path: 'linked.txt'});
process.stdout.write(JSON.stringify({content: result.content}));
