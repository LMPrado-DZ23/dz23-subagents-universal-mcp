# CLI subagents: traceability and current evidence

Date: 2026-12-14
Owner addendum: `STATE/DZ23_ADENDO_CLI_REAL_DELEGATION.txt`
Source SHA-256: `988F5CEF100E1BE5F871C2821D27729D04F023AFAB58333F5FF16DE3D31BAF9D`
Read-only implementation audit base: `7510f63b83261df592f289a30ec95122c1052f71`

## Scope and reporting rule

The addendum details existing gates U02, U06, U09, U11, U21 and U24. It does not add a new parent requirement ID. G00 has not frozen the atomized denominator, so the official project percentage remains `NOT_VERIFIED`; this addendum may require new subchecks in the candidate matrix, which must be reconciled during G00 rather than silently counted or excluded.

Report each CLI separately by exact version and operation. A CLI advertised as an account text provider is not thereby a workspace agent, an MCP client, or a resumable cross-harness session. Use the Plan's states (`VERIFIED_NATIVE`, `VERIFIED_MCP`, `VERIFIED_ADAPTER`, `UNSUPPORTED`, `NOT_VERIFIED`) only for the operation and client/version proved by evidence. Fixture-only coverage does not establish a real runtime capability.

## Capability inventory from the current code

| Operation | Current observation | State |
|---|---|---|
| Host connects to DZ23 over MCP | Existing evidence covers MCP Inspector and a read-only Codex app-server tool call in the existing matrix. It does not establish every CLI as an MCP host or prove agent-task execution. | `VERIFIED_MCP` for the cited client/operation only; full matrix `NOT_VERIFIED` |
| DZ23 invokes an account CLI for a text response | `src/cli-providers.js:257-289` routes a prompt through `callCli`, creates a fresh temporary directory, parses text, and returns it. Account status and policy are checked first. Runtime calls with authenticated CLIs were not exercised in this audit. | Implemented adapter; runtime `NOT_VERIFIED` |
| Child CLI reads an authorized project checkout as an agent | The current `callCli` sets `cwd` to the newly created temporary directory (`src/cli-providers.js:272-276`). The Codex adapter is read-only but targets that temporary directory; Claude disables tools and uses an empty MCP configuration. Existing context attachment is data in a prompt, not child-process workspace access. | `NOT_VERIFIED` |
| Child CLI writes a scoped isolated worktree | The text provider path has no per-task worktree or file-scope enforcement. G08-gated write scenarios are not implemented or exercised by this audit. | `NOT_VERIFIED`; execute only after G08 policy authorizes the slice |
| Another harness resumes the same DZ23 mission after restart | Durable DZ23 jobs, leases, and checkpoints exist, but these do not prove that a native child CLI session can be transferred or resumed by another client. | `NOT_VERIFIED` |

The temporary directory in `callCli` is not an OS sandbox. Environment filtering, timeouts, process-tree cancellation, and output caps do not prove filesystem, network, credential, or tool isolation. Gemini is policy-blocked for third-party OAuth; several other CLI adapters are disabled pending tool-isolation policy. A capability must fail closed if the actual environment cannot enforce its required boundary.

## Addendum scenarios mapped to existing gates

| Scenario | Existing gate mapping | Acceptance evidence required | Current state |
|---|---|---|---|
| CLI-01 Claude Code → DZ23 MCP → Codex CLI, read-only review | U02, U06, U09, U11, U21 | Exact client/CLI versions, approved checkout SHA, effective read-only policy, child result linked to mission/task/job, unchanged worktree, sanitized output. | `NOT_VERIFIED`; no runtime call performed |
| CLI-02 Codex → DZ23 MCP → Claude Code, timeout/cancel/restart | U02, U06, U11, U21, U24 | Reverse flow; client-visible timeout/cancellation, child process tree terminated, durable terminal state and evidence after DZ23 restart. | `NOT_VERIFIED`; no runtime call performed |
| CLI-03 missing CLI, invalid login/quota, invalid output, write attempt, out-of-root access | U06, U09, U11, U21 | Per-failure reason and state; fail closed; record an authorized fallback and its actual capability without treating text fallback as workspace execution. | `NOT_VERIFIED`; fixtures are not runtime proof |
| CLI-04 controlled code change in isolated worktree | G08, U09, U11, U21 | Only after G08 authorizes writes: task-scoped worktree and permissions, allowlisted test, diff/evidence, untouched main worktree until explicit integration, reconciliation before retry after uncertain effects. | `NOT_VERIFIED`; G08 gate not accepted |
| CLI-05 direct vs DZ23 vs PAL Clink comparison | U14, U24 | Same task/SHA/CLI/model/policy where feasible; checkout of test; comparable permissions; measured success, intervention, duration and recovery. Report observed tools separately when equivalent setup is impossible. | `NOT_VERIFIED`; PAL availability and runs not checked |

Gemini CLI, Qwen Code, and the third real client are classified only by capabilities demonstrated for their exact version and operation. Login, license, quota, policy, or environment failures remain attached to the relevant matrix row; they do not become support claims.

## Next authorized read-only implementation slice

### ACP transport slice A — local prototype status (2026-12-14)

`src/acp-jsonl-peer.js` now provides an in-memory, stream-based ACP JSONL transport primitive. Its eleven focused tests cover concurrent response correlation, notifications, deny-by-default client capability requests, message/pending/deadline bounds, malformed JSON-RPC/batches, invalid UTF-8, repeated abort and late responses, normal request bursts, fragmented frames, real writable backpressure, and closure before `drain`. Independent read-only review found six P2 issues across four passes; fixes and regression tests address them, and the final review found no additional P1/P2 in scope. This test-only transport does not launch a CLI, conduct a real ACP handshake, implement `session/cancel`, expose stderr, broker workspace files or terminals, enforce an OS sandbox, or prove crash recovery. No catalog entry has `agent_task_adapter: true`; all remain non-executors. Exact-SHA CI run `49337018470` for `ad8a07e27a3ac630f0d001f03c4e7906d4e871fc` passed 19/19 jobs; the local full suite was interrupted after load-sensitive timeouts, so its state remains `FAIL/INCOMPLETE` despite green CI.

### ACP session and child-process prototype — local-only status (2026-12-14)

`src/acp-session.js` implements ACP v1 initialize, session creation (`cwd` absolute, `mcpServers: []`), text prompt, `session/update` forwarding, cooperative `session/cancel`, and explicit auth-required handling. `src/acp-process.js` now launches a caller-selected absolute command with argument-vector execution (`shell: false`), an explicit environment, separate stdin/stdout/stderr, cumulative output limits and bounded process-tree termination. Controlled local Node fixtures completed a real child-process handshake/session/prompt, exercised stderr isolation and output-limit termination, and checked spawn failure. After independent review found that a root-process exit could bypass descendant cleanup, `close()` now requests tree termination even after root exit; POSIX uses the detached process group. Windows descendant cleanup after root exit remains unverified because no Job Object launcher is implemented, and an unconfirmed tree kill fails closed. The combined focused suite passes 26 tests with one Windows-only POSIX-group test skipped. This is a transport/process fixture only: no provider CLI, workspace access, authentication or OS sandbox was verified; every catalog `agent_task_adapter` remains false. Follow-up review and exact-SHA CI are pending.

The owner supplied a catalog of officially branded CLIs, open-source agents, local runtimes, and utilities. `src/cli-providers.js` now has an automatic executable discovery catalog; `accountStatus` reports installed aliases and whether a text-response adapter exists. Detection searches `PATH` only, checks executable permission on Unix, and does not execute unknown binaries or inspect credentials. It also includes additional U02/V3.2 harnesses (Cursor, Roo Code, OpenBot, Quest and others). The current catalog has 43 entries and a fresh discovery in this environment found 16:

`claude`, `codex`, `gemini`, `copilot`, `gh`, `vibe`, `qwen`, `kimi`, `grok`, `opencode`, `aider`, `cline`, `cursor`, `cursor-agent`, `qoder`, `ollama`.

`cursor` here is the editor launcher only; it is reported as `cursor-editor` with agent capability unverified. The Cursor Agent adapter is associated only with the distinct `cursor-agent` executable. Discovery of one name does not imply the other exists or is supported.

The discovery result now reports `text_response_adapter` separately from `agent_task_adapter`. Every catalog entry currently has `agent_task_adapter: false`; existing CLI provider adapters generate text responses and do not run agent tasks against the user's project checkout. The MCP summary marks agent execution unsupported until a task adapter and its runtime policy are both verified. The `account_status` output schema now declares the discovered catalog and its fields; account-level adapter evidence is named `verified_text_response_adapter`.

For seven CLIs, `--version` was explicitly run; those commands establish installation/version only, not login, policy, or task capability:

| Command | Observed version | Capability in DZ23 |
|---|---|---|
| `codex` | 0.172.0 | Existing text adapter; workspace agent NOT_VERIFIED |
| `claude` | 2.1.346 | Existing text adapter; workspace agent NOT_VERIFIED |
| `gemini` | 0.71.1 | Existing adapter remains policy-blocked |
| `qwen` | 0.29.1 | Existing text adapter; workspace agent NOT_VERIFIED |
| `aider` | 0.86.2 | Discovered only; no task adapter |
| `cline` | 3.0.76 | Discovered only; no task adapter |
| `opencode` | 1.19.6 | Existing adapter remains policy-blocked |

Detected but not version-checked by the direct PowerShell inventory: `copilot`, `gh`, `vibe`, `kimi`, `grok`, `ollama`, `cursor`, `qoder`. For the remaining catalog aliases, installation was not detected on this host at this check. Account authentication states were not queried by the PATH discovery. `gh` is identified as GitHub CLI and is not represented as Copilot agent capability. `llama-server` is a local inference server command; discovery does not establish it as an autonomous CLI agent. The `copilot` executable is discovered, but its current provider adapter is policy-blocked pending tool isolation evidence.

### Windows npm shim launch correction — 2026-12-14

The existing text-provider launcher passed a discovered `.cmd` path directly to Node `spawn()` with shell disabled. A direct Node smoke using the installed `gemini.cmd --version` reproduced `EINVAL`, so npm-installed commands were discoverable but not reliably launchable on Windows. `resolveCliLaunch()` now accepts only the known npm-generated shim forms, resolves the referenced `.js` or `.exe` under the canonical `node_modules` root, rejects junction/symlink escapes and unknown batch scripts, and invokes the target with a separate argv and no shell. It does not promote any CLI to workspace-agent capability.

Local launcher smoke: `claude.cmd --version` -> `2.1.347`; `codex.cmd --version` -> `0.172.0`; `qwen.cmd --version` -> `0.29.1`; `opencode.cmd --version` -> `1.19.6`. The equivalent resolved `gemini.cmd` direct Node smoke exceeded its 15-second command timeout; the PowerShell `gemini --version` invocation succeeded at `0.71.1`. No prompt or inference request was sent. All `agent_task_adapter` values remain `false`; workspace-agent execution and sandbox policy remain `NOT_VERIFIED`.

Tests: `node --test test/cli-windows-launch.test.js test/cli-discovery.test.js test/account-providers-430.test.js` -> 18/18 PASS; canonical link-escape case included. Independent read-only review confirmed the original junction finding closed and found no additional concrete issue. Full local `npm test` -> 716 PASS, 4 FAIL, 2 SKIP / 722 total, exit 1. All four failures passed individually; three existing mission/Git deadline cases timed out only under the full run, and the new local subprocess fixture initially exceeded its 5-second timeout, then passed with a 30-second test-only process timeout. Exact-SHA CI run `49401885981` for the normalized-path follow-up passed 19/19; full local `npm test` has not been rerun after the fixture-timeout adjustment.

Exact-SHA CI history: run `49397925379` for `499ec45311a9aa295351b2d80a01d1fc3addda56` failed 6 macOS jobs because `/var/...` canonicalized to `/private/var/...`; follow-up run `49400098246` for `8dbaa4f5fc20792fdb3fd3ff38e281ab47f6318c` passed 16/19 but failed three Windows jobs because `realpathSync` returned an 8.3 `RUNNER~1` username while promise `realpath` returned the long path. The test now compares both paths through the same `fs.realpath()` call. Final exact-SHA CI run `49401885981` for `2f7cd4727afbc9c3d6e790d371f581f2687f75c2` completed SUCCESS, 19/19 jobs, including Windows/macOS/Linux test matrices, coverage, MCP contracts/Inspector, native workspace proof, release and public-file audits. This verifies the shim launch/test change on the configured CI matrix; it does not enable task execution for any discovered CLI.

The local AI Bridge was independently inspected through its read-only management API: health returned `ok=true`, version `1.0.0`, platform `win32`, `execution_enabled=false`; agent inventory returned 30 records, 17 discovered, 12 not found, one `wrapper_rejected`, and `executable=0`. This proves an inventory capability only; it cannot execute subagents in this session. A read-only `--help` capability scan reported these installed CLI profiles and flag strings (flags are observations from help matching, not verified security policy):

| CLI/version from Bridge | Observed noninteractive/task flags | Dangerous/auto-approve flag surfaced | Runtime state |
|---|---|---|---|
| Codex `0.172.0` | `exec`, `review`, `--sandbox`, `--model`, `--cd` | `--dangerously-bypass-approvals-and-sandbox` | Bridge execution disabled |
| Claude Code `2.1.346` | `-p`, `--print`, `--output-format`, `--allowedTools`, `--add-dir` | `--dangerously-skip-permissions`, `--allow-dangerously-skip-permissions` | Bridge execution disabled |
| Gemini CLI `0.71.1` (local `--version`; Bridge help profile returned no parsed version) | Help scan completed; no safe task flags retained in its parsed `flags` map | `--yolo` | DZ23 adapter policy-blocked |
| Qwen Code `0.29.1` | `-p`, `--prompt`, `--model`, `--output-format` | `--yolo` | Bridge execution disabled |
| GitHub Copilot CLI `1.0.121` | `-p`, `--prompt`, `--model`, `--output-format` | `--yolo` | Bridge execution disabled |
| OpenCode `1.19.6` | `opencode run`, `--model` | none reported | DZ23 adapter policy-blocked |
| Aider `0.86.2` (local `--version`; Bridge help profile had no parsed version) | `--message`, `--model`, `--yes`, `--yes-always` | none reported | Bridge execution disabled |
| Mistral Vibe `3.1.5` | `--prompt`, `-p` | `--yolo` | Bridge execution disabled |
| Kimi CLI `2.8.1` | `-p`, `--prompt`, `--model`, `--output-format` | `--yolo` | Bridge execution disabled |
| Grok CLI `1.0.104` | No flags recognized by this help scan | none reported | Bridge execution disabled |

## ACP v1 read-only workspace capability prototype (2026-12-14)

The local ACP session can optionally advertise only `fs.readTextFile`; it requires a configured reader and a peer request handler. The workspace reader is constructed only with the native handle-relative backend and pins an authorized root before returning. It checks absolute path containment, denies traversal/UNC/URLs/protected names, applies the existing secret masker, and bounds file bytes and returned lines. The JSONL peer caps concurrent incoming capability calls at 32. Write, terminal, and permission requests remain unavailable/cancelled by default. Session cancellation now preserves the outstanding prompt request until ACP returns the cancellation stop reason; confirmed cancellation returns the session to ready, while timeout leaves it uncertain.

Exact focused evidence in the worktree: `rtk node --test --test-concurrency=1 test/acp-jsonl-peer.test.js test/acp-session.test.js test/acp-process.test.js test/acp-readonly-filesystem.test.js` -> 41 PASS / 0 FAIL / 2 SKIP. The skips are POSIX descendant-cleanup on Windows and native-reader integration without an addon configured in this process. Follow-up audit defects were addressed: DSN/URI userinfo masking, explicit unconfirmed-cancellation reporting, reentrant close idempotency, listener-error cleanup, and ACP overload error-code semantics. Independent follow-up review, release/public gates, and CI remain pending. No provider CLI was launched, no ACP CLI distribution authenticated, and no OS sandbox or runtime was connected. All catalog entries remain `agent_task_adapter: false`; G08 and CLI-01..05 remain `NOT_VERIFIED`.

No help flag alone establishes an enforced sandbox. In particular, never pass dangerous bypass/YOLO flags. Official CLI documentation distinguishes these controls: [Codex security](https://developers.openai.com/codex/security), [Claude Code sandboxing](https://code.claude.com/docs/en/sandboxing), [Gemini CLI sandboxing](https://google-gemini.github.io/gemini-cli/docs/get-started/configuration.html#sandboxing), and [Qwen Code sandboxing](https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/sandbox.md). Gemini sandbox is disabled by default; Qwen's current sandbox documentation notes the CLI/auth/session remain on host and broad reads may remain, so a “sandbox” label must be checked against the exact profile and platform. No version's runtime security has been validated through the DZ23 adapter here.

1. Extend the catalog when new CLIs are appropriate; discovery remains separate from execution support. The catalog now includes the named U02/V3.2 targets beyond the original owner list.
2. Specify a versioned task-adapter contract separate from text completion, including read/write scope, effect class, workspace identity, timeout, cancellation, network policy, output limits, and result linkage to `mission_id`, `task_id`, and `job_id`.
3. Verify whether each host CLI can actually enforce the requested policy on this OS. A prompt-level role or a temporary directory is not enforcement. If a required policy cannot be enforced, mark that operation `UNSUPPORTED` for the profile and do not launch it.
4. Implement one read-only end-to-end slice only after the contract, policy boundary, and exact authorized client are verified. Keep CLI-04 conditional on G08. Do not change unrelated gate denominators or claim native-session portability.

## Evidence and limitations

Read-only audit inspected `src/cli-providers.js`, `src/providers.js`, account-provider tests, job/resume tools and the current requirements matrix. No actual CLI subprocess, login status command, prompt, provider, or PAL Clink run was executed as part of that audit. Exact current CLI versions and authentication states are therefore `NOT_VERIFIED` here. Historical MCP client evidence remains scoped to the versions and SHA recorded in `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md` and `docs/GOAL_PROGRESS_STATUS.md`.

## Real Gemini CLI ACP handshake probe (2026-12-15)

### Gemini authentication routes are separate

The provider catalog exposes three explicit Gemini routes with distinct credential contracts: `gemini_vertex` uses Google Cloud ADC/OAuth for Vertex AI; `gemini` uses a Gemini Developer API key; and `gemini-cli` invokes the installed Gemini CLI using explicit Developer API key authentication in an isolated temporary profile. They are selectable separately and fallback must not silently switch authentication, endpoint, or billing mode. The third-party Gemini CLI personal Google-account OAuth/subscription route remains policy-blocked; it must not be represented as interchangeable with Vertex ADC or a Developer API key. A host application's OAuth connector is a separate integration: an error that says “provider has no OAuth connector” does not establish a defect in these DZ23 routes, and a green host OAuth status does not prove the DZ23 provider bridge can exchange or forward that token. The host app needs its own connector mapping and token contract to make that option work.

The installed official Gemini CLI package (`0.71.1`) was mounted read-only into the existing `dz23/sandbox-node22:local` image and started with `--acp` inside Docker Desktop's Linux engine. The container had `--network none`, a read-only root, dropped capabilities, `no-new-privileges`, a bounded `/tmp` tmpfs, and empty temporary HOME/XDG/Gemini settings. No workspace, user auth directory, real key, or provider network was available to the container.

Observed protocol evidence:

- `initialize` negotiated ACP v1 and returned Gemini CLI `0.71.1` metadata plus advertised auth method identifiers. Advertising an auth method does not verify that credential flow or upstream policy.
- Without a key, `session/new` returned the CLI's explicit authentication-required error.
- With a fabricated non-secret `GEMINI_API_KEY` and network still disabled, `session/new` succeeded and emitted model/session metadata. No `session/prompt` was sent; no inference, provider connection, or charge occurred. This verifies only local startup and ACP initialization/session creation for this exact package version.
- Docker task-sandbox integration test `node --test --test-name-pattern="patch_validate stages the streamed Git pack" test/dashboard-sandbox-420.test.js` passed 1/1 (48.8 s), including the product's no-network, capped-tmpfs staging and container cleanup assertions. Exact-SHA CI run `49524423408` for `3668bbf5f953b0b8c26bd113dcfe30b1e9f4fafe` completed success, 19/19 jobs.

This is the first real provider-CLI ACP protocol probe in the project, but it is not a DZ23 task-adapter integration: no `mission_id`/`task_id`/`job_id` lifecycle, task result linkage, MCP executor, prompt execution, real credential, network egress policy, crash recovery, or provider inference was tested. Gemini's personal OAuth option is not enabled by this probe; it remains blocked by the documented third-party OAuth policy. Keep `agent_task_adapter: false` for all catalog entries, keep CLI-01..05 and G08 `NOT_VERIFIED`, and do not promote any parent requirement from this evidence.
