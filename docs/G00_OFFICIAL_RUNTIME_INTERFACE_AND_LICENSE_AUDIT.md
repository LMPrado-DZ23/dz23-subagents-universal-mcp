# G00 — Official runtime interfaces and license audit

Status: evidence inventory, not compatibility certification
Reviewed: 2026-12-12
Scope: V3.2 §16, H02/H03/H15/H16 discovery inputs
Repository checkout: `codex/goal-v3.1-g03` at `fcbc9336db16d91ed808a02cf7c9ccce9621100b` when this audit began.

## Decision summary

- Official vendor interfaces establish that programmatic execution surfaces exist; they do not establish that DZ23 is compatible with them.
- Do not describe a provider/runtime as verified based only on its CLI being installed, an OAuth credential file existing, or a generic adapter returning output.
- Keep H02/H03 `NOT_VERIFIED` and H16 `NOT_STARTED`. This audit is discovery evidence only and does not close requirements or change the provisional 0/54 closed, 23 partial, 31 pending roll-up.
- Treat provider software license, service terms, authentication method, billing, and redistribution rights as separate questions.
- Before advertising third-party invocation of Gemini CLI with Google OAuth as supported, obtain an applicable terms/policy determination. Gemini CLI's own notice says direct access to its services through third-party tools/services (example: OpenClaw with Gemini CLI OAuth) violates applicable terms. The current DZ23 code still invokes Gemini CLI when the OAuth credential file exists; the warning is not enforced as a runtime block. This audit does not make a legal determination.
- Before offering Claude Code preinstalled or running it as part of a hosted product/service, verify the applicable Anthropic commercial terms and required end-user authentication. The official terms state these conditions explicitly.

## Evidence table

| Runtime/reference | Officially documented surface and license/terms evidence | Current DZ23 evidence | Gap and classification |
|---|---|---|---|
| Gemini CLI | Headless mode exposes structured text or JSON output. Repository identifies Apache-2.0 software license; Google service terms/privacy apply separately. Its policy notice warns against third-party access to Gemini CLI services using tools/services and gives OAuth through another agent as an example. Official config docs describe a system-settings path override, `tools.core` allowlist, MCP allowlist, and admin extension/MCP controls. | `src/cli-providers.js` detects OAuth credential-file presence, parses JSON `response`, and now passes `--approval-mode plan`. It writes per-invocation system settings with `tools.core: []`, `mcp.allowed: []`, admin extension/MCP/skills disabled, and sets `GEMINI_CLI_SYSTEM_SETTINGS_PATH` to that file. | The settings are intended to prevent inherited user/workspace tools, MCP servers, extensions and skills from being used. No live runtime probe confirms effective tool inventory or denial, and admin-setting precedence/inheritance remain unverified. OAuth credential presence does not implement the service-terms warning; the runtime still invokes CLI. H02/H03 remain `NOT_VERIFIED`, and Google OAuth mode is not approved for a support claim. |
| Qwen Code | Official architecture documents interactive/headless direct execution, ACP, a long-running HTTP/SSE daemon, and SDK clients; the repository states Apache-2.0. The current CLI help says `--safe-mode` disables customizations including MCP/extensions/hooks, and `--max-tool-calls 0` permits zero tool calls. These surfaces have different lifecycle and permission semantics. | `src/cli-providers.js` uses `-o json`, explicit `qwen-oauth`, credential-file detection and JSON/text fallback parsing; now passes `--safe-mode --max-tool-calls 0`; adapter remains `verified: false`. | The flags match locally installed Qwen Code 0.29.1 help, but no live runtime probe confirms enforcement, stdin behavior, auth, JSON schema or cancellation at that version. The adapter does not implement ACP/daemon interoperability. Keep `NOT_VERIFIED`. |
| Codex | Official app-server is a documented JSON-RPC client protocol for threads, turns, events and approvals; docs recommend the Codex SDK for automation/CI. `codex exec` is an available CLI automation surface. Codex source describes an Apache-2.0 license. | `src/cli-providers.js` defines `codex-cli` using bounded `codex exec` with read-only sandbox, ephemeral mode and output file; it detects account login through `codex login status`. A separate current reference project is `openai/codex-plugin-cc`. | The current DZ23 provider is a CLI subprocess adapter, not app-server integration. No claim of equivalent approval/event/session features is supported. Must test on a clean installation and authenticated supported account, with version/SHA, process lifecycle, result parsing, usage/budget and read-only enforcement evidence. |
| Claude Code | Official CLI supports `claude -p`, machine-readable output and auth status. Official pages reviewed describe use subject to Anthropic Consumer or Commercial Terms and product deployment conditions; binary redistribution terms were not assessed here. Preinstalling/running Claude Code in a product/service requires commercial terms and user-direct authentication under published conditions. | `src/cli-providers.js` uses `claude -p --output-format json`, disables tools, clears MCP config and checks CLI auth status; adapter accepts `claude.ai` subscription auth only. | This establishes code/config intent, not contractual compliance or runtime compatibility. Confirm DZ23's intended distribution/deployment mode and verify applicable terms before advertising or shipping this path. Run a pinned real task to test JSON/error/timeout/cancellation and account constraints. Keep `NOT_VERIFIED`. |
| GitHub Copilot CLI | Official docs provide `--available-tools` to restrict the tool set, plus `--deny-tool`; deny rules override allow rules. | DZ23 currently uses programmatic `-p` mode but supplies no tool restriction. | The docs reviewed do not establish that an empty `--available-tools` value is accepted and results in zero tools; no installed CLI or runtime probe confirms it. Do not enable this adapter for the model-only text role until a supported deny-all configuration is shown to block shell, write, MCP, plugins, skills and hooks. |
| OpenCode | Official docs define ordered permission rules for built-in and MCP tools, plus configuration for agents, plugins, MCP servers, skills and policies. | DZ23 currently passes `run --pure`; no per-invocation policy is supplied. | `--pure` alone is not evidence that tools are disabled. Configuration precedence and the policy surface must be pinned to an exact CLI version; no runtime probe establishes a deny-all profile. Keep unverified. |
| Cursor Agent CLI | Official docs describe headless `-p`, Ask/Plan modes and CLI tool use; vendor materials identify the CLI as a beta surface and describe reading, editing, deleting and shell capabilities. | DZ23 currently passes print mode without a tool, MCP or hook restriction. | Ask mode is not sufficient for a model-only role because available docs say it may still use MCP/subagents. No supported deny-all tool profile has been verified. Keep unverified. |
| `openai/codex-plugin-cc` | Public GitHub reference says it uses Codex from Claude Code for review/delegation; repository LICENSE is Apache-2.0. Its `package.json` declares `private: true`. | Prior comparison labels it architectural/functional reference only; no copied code is recorded. | Do not infer package redistribution/publishing permission from repository license alone or benchmark superiority from feature descriptions. Pin compared revisions, test tasks, environment, sample count, cost and metrics before H16. |

## Current repo comparison

The repository has a versioned `ProviderAdapter` seam in `src/provider-port.js` / `src/provider-adapter.js`, and a shared CLI subprocess implementation in `src/cli-providers.js`. The seam supports replacing provider implementations; it does not make the provider-specific command lines or semantics universal by itself.

Observed provider-specific dependencies include command discovery, auth heuristics, CLI flags, prompt stdin handling, JSON-field parsing, output-file handling and permissions inherited from user CLI configuration. Gemini and Qwen now receive provider-specific tool-denial controls; Codex uses read-only sandboxing, and Claude uses explicit tool/MCP restrictions. Copilot, OpenCode and Cursor do not yet have a reviewed no-tool policy in this adapter. Official docs expose configuration surfaces for these CLIs, but the evidence collected does not prove a deny-all state: empty Copilot toolset semantics are unverified; OpenCode needs a complete versioned policy across built-in, MCP and plugin tools; Cursor Ask mode still permits MCP/subagent behavior. Do not infer effect from flags merely being transmitted. The temporary folder is not an OS sandbox. Vendor CLI flags and JSON schemas can change. The existing `verified` flags are code constants, not independent interoperability evidence; do not present them as H02/H03 release proof. A read-only reviewer also found that the old file-level comment incorrectly generalized the Claude restriction to all providers; the comment has been corrected.

## Acceptance evidence required before compatibility claims

For each claimed host→runtime pair, preserve a clean-install record with:

1. Host and runtime names, exact versions, executable paths, OS/architecture, and source/release SHA where available.
2. Authentication method and applicable service/account terms; never save credential values.
3. A fixed task corpus and expected observable outcomes, including success, structured error, timeout, user cancellation, malformed/partial output, and permission denial.
4. Exact DZ23 commit, config, commands, exit status, redacted stdout/stderr and result digest.
5. Budget/cost boundary and proof that no unexpected API-key billing fallback occurred.
6. Independent reviewer inspection of the integrated code and raw run evidence.
7. A reproducible rerun from a clean installation; distinguish pass, fail, blocked and not run.

The minimum safe next slice is a compatibility harness and candidate matrix with no real provider calls: pin provider versions, define input/output fixtures, test parsers and process failure/cancellation behavior, and mark each integration `DETECTED_ONLY`, `CONTRACT_TESTED`, `REAL_TASK_VERIFIED`, or `BLOCKED_BY_EXTERNAL_DEPENDENCY`. Real authenticated tasks remain a separate gated slice after terms, account and spend constraints are resolved.

## Follow-up: locally installed tool-policy surfaces

The installed CLIs were queried with help/version commands only; no prompts were submitted and no provider inference was made:

- Copilot CLI `--help` exposes `--available-tools [<tools>...]`, `--deny-tool`, and an option to load extra MCP config. The optional list syntax is promising for an empty allowlist, but the effective empty-list behavior and precedence against configured servers/plugins were not tested. Parser recognition is not proof that every tool channel is disabled.
- OpenCode `1.19.6`; `opencode run --help` exposes `--pure` as “without external plugins”, while this adapter supplies no tool-denial option. `--pure` does not establish that built-in tools or MCP are disabled.
- Cursor Agent `2026.11.22-e9042b2`; `cursor-agent --help` says print mode has access to all tools, including write and shell. `--mode ask` is described as read-only, but no proof establishes that MCP, subagents, or hooks are disabled. Do not equate read-only with no-tools.

These observations strengthen the NOT_VERIFIED classification. Before this adapter is used for a model-only task, prove a no-tools profile with a harmless runtime probe that observes attempted shell, write, MCP, plugin, skill, hook and subagent calls, and verify they are rejected without contacting external tools. Keep the test separate from a paid provider generation unless an explicit per-provider cost ceiling is available.

## Sources reviewed on 2026-12-12

- Gemini CLI headless reference: <https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/headless.md>
- Gemini CLI license and service terms notice: <https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md>
- Gemini CLI system configuration and tool policy: <https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/configuration.md>
- Gemini CLI MCP server configuration: <https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md>
- Gemini CLI admin settings schema: <https://github.com/google-gemini/gemini-cli/blob/main/schemas/settings.schema.json>
- Gemini CLI repository license: <https://github.com/google-gemini/gemini-cli/blob/main/LICENSE>
- Qwen Code architecture: <https://github.com/QwenLM/qwen-code/blob/main/docs/developers/architecture.md>
- Qwen Code headless mode: <https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/headless.md>
- Qwen Code license: <https://github.com/QwenLM/qwen-code/blob/main/LICENSE>
- Codex app-server and automation guidance: <https://learn.chatgpt.com/docs/app-server>
- Codex platform documentation: <https://developers.openai.com/blog/codex-as-a-platform>
- Codex repository license: <https://github.com/openai/codex/blob/main/LICENSE>
- Claude Code CLI reference: <https://code.claude.com/docs/en/cli-reference>
- Claude Code legal/compliance terms: <https://code.claude.com/docs/en/legal-and-compliance>
- OpenAI `codex-plugin-cc` repository: <https://github.com/openai/codex-plugin-cc>
- `codex-plugin-cc` package metadata: <https://github.com/openai/codex-plugin-cc/blob/main/package.json>
- `codex-plugin-cc` license: <https://github.com/openai/codex-plugin-cc/blob/main/LICENSE>
- GitHub Copilot CLI tool allow/deny controls: <https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/allowing-tools>
- GitHub Copilot CLI reference: <https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference>
- OpenCode permissions: <https://opencode.ai/docs/permissions>
- OpenCode configuration: <https://opencode.ai/docs/config/>
- Cursor CLI overview: <https://cursor.com/blog/cli>
- Cursor CLI Ask mode announcement: <https://cursor.com/changelog/cli-jan-16-2026>

## Evidence boundary

Official documentation and locally installed CLI help (`gemini` 0.71.1; `qwen` 0.29.1; `copilot --help`; OpenCode 1.19.6; Cursor Agent 2026.11.22-e9042b2) were reviewed on the date above. Local code references were read from the current checkout. The help output confirms options exposed by those local installations, not the effective absence of tool execution during a model turn. No provider generation was invoked, no license counsel was consulted, no redistribution was performed, and no host→runtime task was executed for this audit. External product terms and live documentation can change; recheck before distribution or release.
