import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {CLI_DISCOVERY_CATALOG, cliDiscoverySummary, discoverCliExecutables} from '../src/cli-providers.js';

test('CLI discovery catalog includes the requested names and keeps discovery distinct from task support', () => {
  const aliases = new Set(CLI_DISCOVERY_CATALOG.flatMap(entry => entry.aliases));
  for (const name of ['claude', 'codex', 'agy', 'gemini', 'copilot', 'gh', 'kiro', 'kiro-cli', 'vibe', 'qwen', 'kimi', 'grok',
    'opencode', 'aider', 'goose', 'cline', 'kilo', 'cn', 'crush', 'pi', 'openhands', 'hermes', 'amp', 'deepseek', 'ollama',
    'llama-cli', 'llama-server', 'lms', 'llm', 'sgpt', 'fabric', 'mods', 'amux', 'cursor', 'cursor-agent', 'roo', 'roo-code',
    'openbot', 'quest', 'qoder', 'windsurf', 'auggie', 'droid', 'plandex', 'cody', 'qodo']) assert.ok(aliases.has(name), `${name} should be discoverable`);
  const entries = discoverCliExecutables({PATH: ''});
  assert.ok(entries.every(entry => !entry.installed));
  assert.equal(entries.find(entry => entry.id === 'claude-code').text_response_adapter, true);
  assert.equal(entries.find(entry => entry.id === 'claude-code').agent_task_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'antigravity').text_response_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'github-cli').text_response_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'cursor-agent').text_response_adapter, true);
  assert.equal(entries.find(entry => entry.id === 'cursor-agent').agent_task_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'cursor-editor').text_response_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'roo-code').text_response_adapter, false);
});

test('CLI discovery finds PATH executables without running them', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-cli-discovery-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const executable = process.platform === 'win32' ? 'goose.cmd' : 'goose';
  const marker = path.join(dir, 'was-executed');
  await fs.writeFile(path.join(dir, executable), process.platform === 'win32'
    ? `@echo off\necho executed>${marker}\n`
    : `#!/bin/sh\ntouch '${marker}'\n`);
  if (process.platform !== 'win32') await fs.chmod(path.join(dir, executable), 0o755);
  await fs.writeFile(path.join(dir, process.platform === 'win32' ? 'qodo.cmd' : 'qodo'), 'not an executable CLI');
  await fs.writeFile(path.join(dir, process.platform === 'win32' ? 'cursor.cmd' : 'cursor'), 'editor launcher fixture');
  if (process.platform !== 'win32') await fs.chmod(path.join(dir, 'cursor'), 0o755);
  if (process.platform !== 'win32') await fs.chmod(path.join(dir, 'qodo'), 0o644);
  const entries = discoverCliExecutables({PATH: dir, PATHEXT: '.EXE;.CMD;.BAT'});
  const goose = entries.find(entry => entry.id === 'goose');
  assert.equal(goose.installed, true);
  assert.equal(goose.matches[0].alias, 'goose');
  assert.equal(goose.agent_task_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'qodo').installed, process.platform === 'win32');
  assert.equal(entries.find(entry => entry.id === 'cursor-editor').installed, true);
  assert.equal(entries.find(entry => entry.id === 'cursor-agent').installed, false);
  const summary = cliDiscoverySummary({PATH: dir, PATHEXT: '.EXE;.CMD;.BAT'});
  const safeStatus = summary.find(entry => entry.id === 'goose');
  assert.equal(safeStatus.capability, 'discovery_only');
  assert.equal(safeStatus.status, 'agent_execution_unsupported_until_adapter_and_policy_verified');
  const claudeStatus = summary.find(entry => entry.id === 'claude-code');
  assert.equal(claudeStatus.text_response_adapter, true);
  assert.equal(claudeStatus.agent_task_adapter, false);
  assert.equal(claudeStatus.capability, 'text_response_only');
  assert.equal(safeStatus.matches[0].executable, executable);
  assert.equal(JSON.stringify(summary).includes(dir), false);
  if (process.platform === 'win32') {
    await fs.writeFile(path.join(dir, 'gemini.ps1'), `Set-Content '${marker}' executed\n`);
    const powershellScript = discoverCliExecutables({PATH: dir, PATHEXT: '.EXE;.CMD;.BAT'}).find(entry => entry.id === 'gemini-cli');
    assert.equal(powershellScript.installed, true);
    assert.equal(powershellScript.matches[0].path.toLowerCase().endsWith('.ps1'), true);
  }
  await assert.rejects(fs.access(marker));
});
