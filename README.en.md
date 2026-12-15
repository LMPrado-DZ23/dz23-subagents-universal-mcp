# DZ23 Subagents Universal MCP

**One project. Multiple models. Shared mission memory.**

[Português / full guide](README.md) · [Install](docs/INSTALL_ANY_HARNESS.md) · [Tools](docs/TOOLS.md) · [Operations](docs/OPERATIONS.md) · [Architecture](docs/ARCHITECTURE.md) · [Security](SECURITY.md)

Self-hosted MCP router for delegating text/code tasks to AI models, running parallel
specialists and keeping explicit, versioned mission memory that another harness can resume.
Version 4.3.0 is an **engineering preview**, MIT licensed, Node.js 22+, no npm dependencies.
The linked guides are in Portuguese.

Workers return text/code. They do not execute shell commands, edit repositories, use browsers
or run tests; the host harness owns those operations. Handoff works through persisted state,
not hidden model thoughts or unrecorded client conversations.

## What 4.3.0 provides

- **Accounts before per-token APIs (4.3.0)**: an `account` cost tier between `local` and `free-tier` for
  subscriptions you already pay for. The server runs the official AI CLIs **you** logged in yourself
  (`claude-code`, `codex-cli`, plus experimental adapters for Qwen Code, Copilot CLI, OpenCode
  and Cursor Agent) headless, with no tools, no MCP servers, an empty temporary working directory and an
  environment stripped of anything credential-shaped, so a CLI can never fall back to per-token billing. A CLI
  logged in with an API key is refused instead. Account gateways such as a local OmniRoute (`omniroute`) join
  the same tier. Calls are recorded at cost 0 with `cost_source: subscription`. Off by default:
  `DZ23_ACCOUNT_PROVIDERS=auto` or a list. `account_status` and `doctor` report what is installed, what is
  logged in and the exact login command to run.

  Gemini has three separate routes: `gemini_vertex` uses Google Cloud ADC/OAuth with Vertex AI; `gemini`
  uses the Gemini Developer API key; `gemini-cli` invokes the official CLI with `GEMINI_API_KEY` in an
  isolated temporary profile. Gemini CLI is not an account-subscription or zero-cost route; personal
  Google-account OAuth through third-party orchestration is blocked by the official CLI policy.

### Configure Gemini: three independent choices

Use only the block for your chosen authentication method. Put values in the installation's `.env`;
never put a real key in examples, issues, or Git. Replace `YOUR_MODEL` with a model ID available to
your account. All three routes are classified as `mixed`: with `DZ23_ALLOW_PAID=false`, a route is
eligible only when its exact model is listed in `DZ23_FREE_MODELS` and is truly free for your account;
otherwise, consciously enable paid usage.

**1. Google Cloud ADC/OAuth with Vertex AI (`gemini_vertex`)** — authenticate the server environment
with Google Cloud Application Default Credentials, then set project, location, and model. No
`GEMINI_API_KEY` is needed:

```env
DZ23_GEMINI_VERTEX_PROJECT_ID=my-google-project
DZ23_GEMINI_VERTEX_LOCATION=global
DZ23_GEMINI_VERTEX_MODEL=YOUR_MODEL
DZ23_ROTATION=gemini_vertex:YOUR_MODEL
```

**2. Gemini Developer API (`gemini`)** — use a Gemini Developer API key:

```env
GEMINI_API_KEY=your-developer-api-key
DZ23_GEMINI_MODEL=YOUR_MODEL
DZ23_ROTATION=gemini:YOUR_MODEL
```

**3. Official Gemini CLI (`gemini-cli`) with an explicit API key** — install the official Gemini CLI
and provide a Developer API key. The CLI route is opt-in through `DZ23_ACCOUNT_PROVIDERS`:

```env
GEMINI_API_KEY=your-developer-api-key
DZ23_ACCOUNT_PROVIDERS=gemini-cli
DZ23_CLI_GEMINI_PATH=
DZ23_ROTATION=gemini-cli:YOUR_MODEL
```

Leave `DZ23_CLI_GEMINI_PATH` empty for automatic `PATH` discovery; set it only when the executable
is installed elsewhere. The `gemini-cli` route uses the Developer API and may incur usage charges.
Personal Gemini CLI OAuth cannot be used through this third-party integration under the Gemini CLI
policy; use `gemini_vertex` for Google Cloud OAuth.

You can configure one, two, or all three routes at the same time. For fallback, list each target and
its model in `DZ23_ROTATION`, separated by commas. The default `DZ23_ROUTING_POLICY=free-first` may
reorder targets by cost tier; set `DZ23_ROUTING_POLICY=rotation-order` to honor the listed order. DZ23
keeps each target's authentication method explicit and does not convert OAuth to API automatically;
after a failure it may try another configured target, subject to routing and retry/failover rules.

## What 4.2.0 provides

- **Model choice and graphs (4.2.0)**: the server picks the model (cost tier first, then the best observed free model for the task type, with provider quota headers), `routing_explain`, `cost_estimate`, task-graph missions with parallel nodes and resume, `mission_list`/`playbook_get` for harnesses without MCP resources/prompts, a read-only local `dashboard` and `patch_validate` (off by default) that tests a diff on a throwaway clone.
- **Project and missions (4.1.0)**: read-only access to allowed folders (`DZ23_WORKSPACE_ROOTS`) with credential files blocked and secrets masked, hardened read-only Git, project context attached to prompts, asynchronous missions, leases between harnesses, MCP resources and prompts, hash-chained audit log.
- **MCP**: the 11 tools of 4.0.0 plus 16 new ones, protocol revisions 2025-11-25 and 2025-06-18, enforced closed schemas with
  bounded inputs, standard JSON-RPC errors, tool execution errors with `request_id`. stdio runs up to
  `DZ23_STDIO_MAX_INFLIGHT` requests concurrently and honors `notifications/cancelled`.
- **HTTP (opt-in)**: bearer token from env or file (required even on loopback), optional per-token
  scopes (SHA-256 digests), Host header/Origin and cross-site (`Sec-Fetch-Site`) checks, per-process
  rate limiting with 429 + Retry-After, auth-failure throttling that never locks out valid tokens,
  billable REST routes only via POST with confirmation, body/time/in-flight limits, graceful shutdown.
  No SSE, sessions or OAuth.
- **Providers**: OpenAI-compatible and Anthropic Messages adapters, classified provider errors,
  per-call durable effect ledger, and conservative retry/failover: ambiguous post-submit outcomes
  are not replayed; adapters must explicitly prove `failed_before_effect` before retry or failover.
  No production adapter currently provides that proof. `verify_model` and `health_check` both
  require `confirm_billable: true`.
- **Routing**: `first`, `round_robin`, `provider_diversity`, `model_diversity`, `cost_optimized`,
  `latency_optimized`; requested vs effective strategy and observed diversity are reported.
  `consensus` uses distinct targets and a labeled heuristic synthesis with `possible_divergences`.
  `delegate`, `consensus` and `swarm_run` share an overall deadline (`DZ23_DELEGATE_DEADLINE_MS`).
- **Budgets**: input tokens, mission calls/tokens, per-call/mission/project/daily cost limits,
  `allow_unknown_cost`/`deny_unknown_cost` (`deny_unknown_cost` is the default; billable-capable
  targets require a known price and aggregate budget), prices only from an explicit table, usage
  records with token and cost provenance.
- **Memory**: schema versions with read-time migrations, integrity errors instead of silent resets,
  owner-aware locks with safe orphan recovery, monotonic journal sequence, layered context with
  truncation report, bounded checkpoints, harness-owned `status`/`next_action`/`goal` that tools never
  overwrite, `memory repair`.
- **Operations**: redacted JSON Lines logs on stderr, process metrics (`GET /metrics`), CLI
  (`doctor`, `config validate`, `providers`, `health --yes`, `missions`, `memory repair`, `token hash`).

## Cost tiers

Without `DZ23_ALLOW_PAID=true`, `paid` and `low-cost` targets are blocked, and so are `mixed` targets
(OpenRouter, Gemini, Mistral, Together, Fireworks, Novita, Upstage, Ollama cloud, Hyperbolic, Alibaba,
and local adapters pointed at a non-private host), because those providers bill some models. A mixed
model runs only when its exact `provider:model` is listed in `DZ23_FREE_MODELS` or it is an OpenRouter
`:free` model; list only models that are really free for your account. `:cloud` models served through a
local Ollama count as mixed. Private endpoints are loopback/private IPs, `localhost`,
`host.docker.internal` and hosts listed in `DZ23_PRIVATE_HOSTS`. `doctor` shows every target as
`eligible` or `skipped(reason)`. Tiers are static labels, not proof that usage is free: free-tier
providers can bill beyond the free quota.

## Setup

Run `bash scripts/install-local.sh` on Linux/macOS or
`powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1` on Windows.
The installer creates a private `.env` from `.env.example` only if absent, runs the tests and
generates reviewable snippets in `config/generated/` without changing existing host configuration.
Then run `node src/index.js config validate` and `node src/index.js doctor` (no provider calls).

The sample rotation is local only. For cloud services: configure the key privately, discover models,
verify inference explicitly, then add `provider:model` to the rotation, set a price table, a cost
policy and budget limits, and configure supplier-side spending limits.

## Connect a harness

- **Claude Code** (user scope): run the command from `config/generated/claude_code_add_command.txt`,
  `claude mcp add -s user dz23-subagents -- "<node>" "<folder>/src/index.js" --stdio`, then check with
  `claude mcp get dz23-subagents`. When upgrading, run `claude mcp remove -s user dz23-subagents` first.
- **Codex**: in `~/.codex/config.toml`, replace the existing `[mcp_servers.dz23-subagents]` table
  with `config/generated/codex_config.snippet.toml` (never add a second table). It sets
  `startup_timeout_sec = 30` and `tool_timeout_sec = 900`, because `swarm_run` and `consensus` can take
  minutes.
- **Other stdio clients**: command = Node, args = `["<folder>/src/index.js", "--stdio"]`; map these to
  the client's own format.

Point every harness at the same `DZ23_STATE_DIR` and reuse the same `project_id`/`mission_id` to hand
work over.

## Upgrading

From 2.2.x or 3.0.0 (Windows runbook in [docs/OPERATIONS.md](docs/OPERATIONS.md#atualizando-de-22x300-para-400)):
record each harness's environment (`claude mcp get`, the Codex table) and effective state directory;
close all harnesses and stop only the DZ23 server processes; back up every state directory, the `.env`
files, `~/.codex/config.toml` and `~/.claude.json`; extract 4.0.0 to a new folder and copy the old `.env`
(`.env.example` lists every provider key and supported variable); choose one `DZ23_STATE_DIR`; review
the variable changes (`DZ23_ROUTING_POLICY=ordered` → `rotation-order`, `DZ23_FREE_MODELS` for mixed
rotation entries, `GITHUB_TOKEN` → `GITHUB_MODELS_TOKEN`, `CLOUDFLARE_API_TOKEN` →
`CLOUDFLARE_WORKERS_AI_TOKEN`, `DZ23_<PROVIDER>_BASE_URL`/`_MODEL` for cloud providers, `DZ23_PRIVATE_HOSTS`
for plain-HTTP LAN hosts, an HTTP token); run `config validate` and `doctor` with the harness's
environment; replace both harness entries, re-adding harness env with `claude mcp add -e`; restart and
run a cheap check (`list_models`, `mission_status`). Do not run old and new servers side by side on
the same state directory.

## Boundaries

One instance is one trust domain; `project_id` is never authentication. Rate limits, budgets and
metrics are per process. Memory writes are atomic per file but not transactional across files.
Vision, embeddings, provider tool calling and output streaming are not exposed. Model IDs, catalog
entries and declared capabilities are not live proof.

Run `npm run check`, `npm test`, `npm run check:release` and `npm run check:public`. CI runs lint,
Linux/Windows tests on Node 22/24, MCP contract fixtures, a coverage report and a public-file audit.
See [publishing](docs/PUBLISH_GITHUB.md) and [validation](docs/VALIDATION.md).

MIT copyright notice is retained. API credits and provider terms are separate.
