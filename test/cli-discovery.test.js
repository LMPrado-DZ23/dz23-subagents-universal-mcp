import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {CLI_DISCOVERY_CATALOG, discoverCliExecutables} from '../src/cli-providers.js';

test('CLI discovery catalog includes the requested names and keeps discovery distinct from task support', () => {
  const aliases = new Set(CLI_DISCOVERY_CATALOG.flatMap(entry => entry.aliases));
  for (const name of ['claude', 'codex', 'agy', 'gemini', 'copilot', 'gh', 'kiro', 'kiro-cli', 'vibe', 'qwen', 'kimi', 'grok',
    'opencode', 'aider', 'goose', 'cline', 'kilo', 'cn', 'crush', 'pi', 'openhands', 'hermes', 'amp', 'deepseek', 'ollama',
    'llama-cli', 'llama-server', 'lms', 'llm', 'sgpt', 'fabric', 'mods', 'amux']) assert.ok(aliases.has(name), `${name} should be discoverable`);
  const entries = discoverCliExecutables({PATH: ''});
  assert.ok(entries.every(entry => !entry.installed));
  assert.equal(entries.find(entry => entry.id === 'claude-code').task_adapter, true);
  assert.equal(entries.find(entry => entry.id === 'antigravity').task_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'github-cli').task_adapter, false);
});

test('CLI discovery finds PATH executables without running them', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-cli-discovery-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const executable = process.platform === 'win32' ? 'goose.cmd' : 'goose';
  const marker = path.join(dir, 'was-executed');
  await fs.writeFile(path.join(dir, executable), process.platform === 'win32'
    ? `@echo off\necho executed>${marker}\n`
    : `#!/bin/sh\ntouch '${marker}'\n`);
  const entries = discoverCliExecutables({PATH: dir, PATHEXT: '.EXE;.CMD;.BAT'});
  const goose = entries.find(entry => entry.id === 'goose');
  assert.equal(goose.installed, true);
  assert.equal(goose.matches[0].alias, 'goose');
  assert.equal(goose.task_adapter, false);
  await assert.rejects(fs.access(marker));
});
