# V3.2 addendum traceability inside GOAL V3.1

**Owner decision (2026-12-11):** incorporate V3.2 into the existing V3.1 execution. This does not create a parallel goal or waive G00–G11/U01–U24. V3.2 prevails only over incompatible delegation details and cannot weaken existing safety, budget, privacy, or release gates.

**Initial traceability checkpoint:** branch `codex/goal-v3.1-g03`, HEAD `499bf4c6387984700b577ce06f7fc0a4fdf95231` when this file was created. This is historical evidence, not the current repository head. **Current checkpoint:** code SHA `66228acb68fa1f084f65b3f2faf7bd594514624a` passed CI `48915533021` 13/13; documentation/manifest follow-up SHA `035a203b3940209c462aea495a2ab2daa9f7e2e1` passed CI `48915961575` 13/13. Neither SHA completes V3.2 or the overall goal.

## Reconciliation rules

1. G00–G11 and U01–U24 remain canonical. A01–A09 are mapped subdeliveries; H01–H18 add full-profile homologation cases.
2. V3.1 local/remote profiles, four modes, privacy, zero incremental paid spend absent authorization, identity, recovery, and no-publication gates remain active.
3. A detected CLI version is `DETECTED_ONLY`, not proof of host/runtime compatibility. Statuses are per host/runtime/task/platform: `VERIFIED_REAL`, `FIXTURE_ONLY`, `UNSUPPORTED`, `BLOCKED_EXTERNAL`, or `NOT_IMPLEMENTED`.
4. A worktree is change isolation, not a security sandbox. Untrusted execution requires verified OS/container/VM isolation and tool, credential, and network policy; otherwise block it.
5. Provider inference and agent-runtime execution are separate. A model API call does not prove a real CLI agent, tool use, patch, or isolated execution.
6. Native session IDs/transcripts are opaque. Portable handoff is `HANDOFF_CONTEXT_ONLY` unless official native import/export is proven and consented.
7. Unknown spend fails closed when policy requires a ceiling. Do not call paid reviewers if bounded cost cannot be established under the approved US$0.10 ceiling.
8. Do not claim exactly-once external effects. Unknown effects require reconciliation before retry, runtime substitution, or integration.

## A01–A09 mapping

| ID | Requirement and V3.1 linkage | Current status | Acceptance evidence still required |
|---|---|---|---|
| A01 | Baseline inventory/reference parity (G00–G01) | PARTIAL: repository/docs inspected; reference audit partial; no comparative benchmark. | Reproducible pinned-SHA baseline; inventory and tested parity claims. |
| A02 | HostAdapter/ModelProvider/AgentRuntime contracts and migrations (G01–G03) | NOT_VERIFIED as a complete typed boundary. Existing provider/CLI/MCP code does not prove all abstractions or migration compatibility. | Runtime-validated versioned schemas, stable IDs/provenance/error classes, migration and public API tests. |
| A03 | Execution policies and isolated workspace (G02/G08) | PARTIAL: workspace/sandbox/auth code exists; full OS isolation, brokered execution and adversarial coverage not established. | Enforced profiles; refuse untrusted execution without verified isolation; preserve local changes. |
| A04 | Durable jobs, leases, sessions and budget ledger (G03–G06) | PARTIAL: persisted TaskState/JobState, fencing, pre-dispatch queue recovery, durable reservations, project/system reservation inspection, system provider-attempt records, and authenticated unresolved/terminal reconciliation now exist. `confirmed_not_applied` releases without usage; `confirmed_applied` atomically records supplied observed usage with the receipt and reservation release in filesystem and SQLite. Local focused tests and CI cover replay, snapshots/import, integrity, and process-death recovery. Running/orphan recovery, retry/backoff, DLQ, mission-effect reconciliation, full A04 parity/acceptance and a whole-goal audit remain open. | Crash/restart and concurrency tests per store; legal transitions; uncertain effects block replay; audit and budget settlement atomic under reconciliation. See `docs/G00_BASELINE_EVIDENCE.md`, `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md`, and CI `48915533021` for current checkpoint evidence. |
| A05 | P0 adapters and official auth (G05/G09) | NOT_VERIFIED for real authenticated host→runtime flows. Versions alone are not proof. | Per-pair compatibility results, official auth, real task, version/SHA/platform/result. |
| A06 | MCP/CLI/plugins/setup (G07–G09) | PARTIAL: MCP/CLI exist; canonical parity, reversible setup/update/uninstall/rollback and per-host docs not fully homologated. | Operation-to-tool/CLI map, MCP regression, idempotent reversible setup, real host checks. Slash commands only where supported. |
| A07 | Swarm/review/rescue/handoff/integration (G07–G09) | PARTIAL/NOT_VERIFIED for real host/runtime flows; fixtures are not real homologation. | Independent reviewer, seeded defect, isolated patch, conflict swarm, portable handoff and authorized integration. |
| A08 | Observability/benchmarks/distribution/supply chain (G06/G10) | PARTIAL: release/public checks and SBOM artifacts exist; comparison and final reproducible distribution evidence outstanding. | Freeze benchmark protocol first; raw comparable runs; final SBOM/license/provenance/scans/install artifact. |
| A09 | Final homologation and independent audit (G11) | NOT_STARTED for final SHA/artifact. | H01–H18 for announced profile; independent review of final SHA and installed artifact; no open critical/high finding. |

## H01–H18 homologation ledger

Exact source wording, analytical G/U/§10 links, unknown profile dimensions and A01–A09 acceptance gaps are registered separately in [the draft crosswalk](GOAL_V3.2_A_H_CROSSWALK_DRAFT.md). These candidate links are not source-declared and do not establish deduplication.

Statuses below are conservative. Unit/contract fixtures alone never upgrade a case to `VERIFIED_REAL`.

| ID | Proof required | Current status / next verification |
|---|---|---|
| H01 | Clean install/update/uninstall/rollback on announced OSes, preserving config | NOT_VERIFIED — clean OS matrix for claimed platforms. |
| H02 | Claude Code→Gemini CLI and Claude Code→Qwen Code real tasks | NOT_VERIFIED — controlled tasks with auth/version/SHA/artifact evidence. |
| H03 | Codex→independent runtime; another host→DZ23; ≥3 real hosts and runtimes including Gemini and Qwen | NOT_VERIFIED — separate host/runtime matrix. |
| H04 | Read-only review makes no writes; adversarial review detects seeded flaw | NOT_VERIFIED — workspace manifest before/after and finding proof. |
| H05 | Rescue fixes a reproducible defect; tests fail before and pass after | NOT_VERIFIED — before/after test output and isolated diff. The source does not specify a minimal-patch threshold. |
| H06 | Parallel swarm conflict, independent review, safe integration | NOT_VERIFIED — inject conflict; prove no overwrite and preserve base SHA. |
| H07 | Background/status/result/pause/resume/cancel/crash/restart/orphan reconciliation | PARTIAL — pre-dispatch queued recovery exists; status reports `not_dispatched` only when loop, JobState and queue agree. Missing/conflicting state defaults to `unknown` and requires reconciliation. Actual reconciliation/full lifecycle remain open. |
| H08 | Cross-host handoff without requirement loss or duplicate task | NOT_VERIFIED — provenance; `HANDOFF_CONTEXT_ONLY` unless native transfer proven. |
| H09 | Quota/timeout/unavailability fallback without duplicate effects | NOT_VERIFIED — fault injection and effect reconciliation; separate provider/runtime fallback. |
| H10 | Concurrent budget ledger blocks unknown/unauthorized paid spend | PARTIAL — unit/accounting evidence exists; real end-to-end auth not verified. |
| H11 | Isolation/injection/traversal/symlink/egress/secret/IDOR/privilege/replay/recursion attacks | PARTIAL — existing security tests are not the full delegated-runtime campaign. |
| H12 | Backup/restore/migration/rollback | PARTIAL — storage tests exist; complete profile/release rollback unverified. |
| H13 | Real MCP negotiation/schema/errors/cancel and announced clients/transports | PARTIAL — fixtures/Inspector CI exist; full real-client matrix unverified. |
| H14 | Regression of all existing tools | PARTIAL — latest CI passed; final integrated SHA and full implementation still need regression. |
| H15 | Reproducible release/SBOM/licenses/provenance/scans/synced docs | PARTIAL — checks/artifacts exist; final artifact verification remains. |
| H16 | Fair benchmark versus codex-plugin-cc and DZ23 baseline | NOT_STARTED — predefine tasks, metrics, sample count, environment and budget. |
| H17 | Independent audit of final SHA and installed artifact | NOT_STARTED — final independent review required. |
| H18 | External failures never reported as success; real tests distinguished from fixtures | PARTIAL — existing patterns/tests; full inventory/homologation remains. |

## Reference and architecture boundary

- DZ23 remains the mission orchestrator/execution coordinator and independent auditor when configured. AI Bridge remains optional under the existing modular-boundary decision; this addendum does not require repository merger.
- `openai/codex-plugin-cc` was inspected as a functional reference, not adopted code. The inspected repository declares Apache-2.0 and documents review, adversarial review, rescue, transfer and status/result flows. No superiority claim or benchmark result is made.
- Official Gemini/Qwen/Codex/Claude interfaces, license-vs-service-term boundaries, and the local provider adapter comparison are recorded in [G00_OFFICIAL_RUNTIME_INTERFACE_AND_LICENSE_AUDIT.md](./G00_OFFICIAL_RUNTIME_INTERFACE_AND_LICENSE_AUDIT.md). These sources inform discovery only; they do not prove DZ23 compatibility. Gemini OAuth policy applicability and Claude Code distribution terms must be resolved before advertising the respective integration modes.
- Locally detected versions: Codex 0.172.0, Claude Code 2.1.332, Gemini CLI 0.71.1, Qwen Code 0.29.1. All are `DETECTED_ONLY`; no authenticated host→runtime task was verified by version output.
- No reference code was copied; no comparative benchmark was run.

## Active checkpoint and sequence

G04 remains active on the existing V3.1 branch. Its earlier status-disclosure checkpoint and historical CI `48814564552` are recorded below; the latest branch now also contains A04 terminal system-provider reconciliation. Persisted `mission_status_job` reports `not_dispatched` only when loop, JobState and queue all agree; missing/conflicting state defaults to unknown effects and requires reconciliation. If loop state is absent/mismatched but JobState or queue references the job, status returns orphaned/unknown; absent IDs return `job_not_found`. This is status disclosure only. The queue recovers queued pre-dispatch work only; running/orphaned work is not replayed, and external effects are not exactly-once.

Next: (1) G04 durable safe-retry recovery and basic dead-letter persistence are now implemented on the authorized branch; continue with explicit reconciliation/redrive, cross-process admission, global/project backpressure, broader DLQ and store/worker acceptance; (2) continue independently actionable G00–G11/U01–U24 work, tracked through A01–A09; (3) execute a real vertical host→DZ23→runtime slice only after baseline, contracts, auth and isolation prerequisites; (4) expand adapters and H01–H18; (5) perform final independent audit on integrated SHA and install artifact. Do not mark the goal complete before all mandatory gates and profile criteria pass.

## Evidence ledger

- EVIDENCE: `gh run view 48814564552 --json status,conclusion,headSha,url` → completed/success, 13/13 jobs on `499bf4c6387984700b577ce06f7fc0a4fdf95231`.
- EVIDENCE: `node --test test/audit-410-missions.test.js` → 21/21 on local G04 checkpoint; pushed SHA independently passed CI.
- EVIDENCE: read-only subagent crosswalk → confirmed V3.1 preservation and expanded host/runtime/H01–H18 requirements; reviewer made no code changes/tests.
- EVIDENCE: installed CLI version checks → versions listed above; evidence supports detection only, not compatibility.
- NOT_VERIFIED: any authenticated real cross-harness runtime flow, full H01–H18, benchmark, and final-artifact independent audit.

## 2026-12-11 G04 implementation delta

A local provider-call ledger primitive and router/DAG integration now cover fenced and unfenced mission dispatches: metadata-only append events, bounded at 10,000, with ambiguous post-dispatch results blocking retry/failover and DAG redispatch. Same-task admission is atomic and prevents duplicate active or successful dispatches; orchestration workers/reviewers have distinct IDs, mission-loop iterations add their own scope, and ambiguous calls consume the pre-dispatch usage/cost estimate. Focused tests passed 45/45 before the mission-loop scope correction; after that correction the mission-loop regression passed 1/1 and ledger/budget/fencing passed 31/31. Full-suite validation after the correction is still pending. This is partial A04 progress only. Startup classification/reconciliation of dangling `submitted` events, durable budget reservation recovery after process restart, replay of a previously stored successful response, provider-specific safe retry evidence, and broader G04 queue/DLQ/backpressure acceptance remain unverified. No exactly-once guarantee is claimed. EVIDENCE: focused `node --test` commands -> results above in `GOAL_V3.1_REQUIREMENTS_MATRIX.md`; local worktree based on `ce09956`, not committed.

Checkpoint follow-up: full `npm test` passes 444/444 with 0 skips. `npm run check` passes on 145 JavaScript files with 0 lint findings; release and public-file audits pass. Independent read-only audit returned no findings in the task admission, replay guard, parallel worker identity, mission-loop iteration scope, dispatch boundary, budget estimate, and usage-linkage slice. The first remote run exposed a mixed-line-ending manifest mismatch; after normalizing the matrix, CI `48838575235` passed 13/13 on SHA `00a294b06c71173402a3705eed115be4e264246a`. Restart recovery, cross-process budget reservation, provider-specific dispatch proof, operator reconciliation/redrive and complete G04 queue/DLQ/backpressure acceptance remain open. EVIDENCE: see `GOAL_V3.1_REQUIREMENTS_MATRIX.md` checkpoint entry.

### G04 durable budget reservation continuation — 2026-12-11

Filesystem and SQLite now expose an optional versioned budget capability. Reservations are atomically checked and persisted with task/provider-call correlation; dispatch marks them submitted before the provider adapter; settlement removes the reservation with usage accounting. Child-process tests exercise same-day admission races in both backends, and reopen tests verify a reservation remains held until settlement. Focused results: 31/31; contract tests: 41/41; lint: 0 across 150 JavaScript files. Full test suite was 446/447 under load; the only failure was adaptive-routing ordering, and its isolated suite passed 18/18. This is partial A04 only. Per-day storage means older-day active reservations are not included in a later day’s project/mission reservation sums; stale-attempt reconciliation, operator release, independent review, cross-day reservation accounting, provider-specific safety evidence, and full G04 acceptance remain open. The independent review call was not made because the cost estimate was unknown under the owner’s $0.10 ceiling. No exactly-once claim is made.

Final test-discovery correction: the child-process helper was moved to `test-fixtures/` and included in manifest generation. The latest full suite passes 448/448 with 0 skipped; the latest static check covers 149 JavaScript files with lint 0. This supersedes the interim suite result above. Same-day only reservation bucketing, stale-reservation reconciliation/operator release, external independent review, cross-day reservation accounting, provider-specific safety evidence, and complete G04 acceptance remain open. No exactly-once claim is made.

Final local gates for this checkpoint: contract 41/41; release audit PASS (222 files); public-file audit PASS (223 tracked/222 listed); package smoke PASS (clean offline install and CLI shim, 136 archive files). Remote CI on the integrated work SHA remains pending.

At the time of the preceding local-gate note, remote CI was pending. Final remote validation: CI run `48848081570` completed SUCCESS 13/13 on SHA `7973506bdd75fbb703dfa956415e3bb7c04197d0`, covering Windows/Linux Node 22/24/26, package install/CLI, MCP Inspector, coverage, native runtime, contract fixtures, release and public audits. This validates the integrated checkpoint only; full G04 and the rest of the GOAL remain open. EVIDENCE: `gh run view 48848081570 --json status,conclusion,headSha,jobs` -> completed/success, 13/13.

### G04 CI timing regression — 2026-12-11

CI `48848780562` on documentation SHA `d9b039f758e4465e852b5acbd97a6160d999b573` failed only in Ubuntu/Node 24 regression tests: 446 passed, 1 failed, 1 skipped. `test/audit-round2.test.js` assumed a second concurrent delegation would reach the observable queue within 2 seconds; under full-suite load it had not. The assertion now waits up to 15 seconds for the same observable state. Local Node v26.13.1 full suite after the change -> 448/448 pass, 0 skipped. Windows Node 24/26 in the failed run were cancelled by fail-fast and remain unverified on that SHA. The corrected commit's CI is pending. No product behavior was changed by this timing fix; G04 and all other goal requirements remain open.

EVIDENCE: GitHub job `150208267550` logs for run `48848780562`; local `npm test` -> 448/448, exit 0.

### G05/A04 — UTC rollover and erasure safety follow-up — 2026-12-11

Both MemoryStore backends now count active reservations across UTC-day buckets for cumulative project/mission cost, call and token limits while keeping daily cost scoped to the request day. Settlement after midnight removes the reservation from its original day in the same usage transaction. Reservation entries are validated against their stored day and duplicate active IDs fail closed. Erasure refuses to proceed when a matching active mission reservation exists; the operator must cancel/reconcile/release it and create a fresh erasure preview.

Focused budget tests -> 5/5; usage erasure -> 3/3; `test/hardening-runtime.test.js` -> 13/13 on local Node v26.13.1. The cross-day cap/settlement change passed run `48856391150` with all 13 jobs successful. The indexed-ledger slice was committed/pushed as `e7390df72d159bbcf16171c23f9ad17cca725d86`: filesystem global JSON index, SQLite schema v5 indexed table, legacy migration, atomic settlement, backup/restore and snapshot import integration, integrity checks, and derived filesystem-snapshot omission after validation. SQLite indexes day/project/mission; filesystem still reads/rewrites the full JSON ledger (O(N)). Local full suite -> 453/453; focused suite after final SQL-index/snapshot checks -> 49/49; `npm run check` -> 149 JS/0 lint; contract -> 41/41; release/public/package gates PASS. GitHub Actions run `48862024681` for the commit completed SUCCESS 13/13 across Windows/Linux Node 22/24/26, MCP Inspector, coverage, contracts, native runtimes and public audit. Independent review remains NOT_VERIFIED: agent thread capacity is full and DeepSeek/Gemini cost estimate is unknown under the owner's US$0.10 ceiling. Stale reservation reconciliation/operator release, provider-specific effect proof and complete G04/G05 acceptance remain open.

CI `48852028626` on SHA `0fcee2beb6ba611b71e314da1b68e15ff57f7de3` passed 12 jobs; Windows/Node 26 was cancelled by its 15-minute regression-step timeout. Its log shows the deadline test double did not handle a signal already aborted before listener registration (438 pass, 0 fail, 1 cancelled, 1 skipped). Both affected test doubles now reject immediately for a pre-aborted signal. Corrected cross-day SHA `4986b1c9c5ecd38df5482f15fb2f521a0cc1bf81` passed run `48856391150`, 13/13. The indexed-ledger SHA `e7390df72d159bbcf16171c23f9ad17cca725d86` also passed run `48862024681`, 13/13.

EVIDENCE: GitHub run `48852028626`, job `150219732219`; local focused tests listed above.

Latest local full suite including the indexed-ledger slice: Node v26.13.1 `npm test` -> 453/453, 0 failed, 0 skipped, exit 0. Final SQL-index column validation changes also passed the focused 49/49 run. The integrated commit passed remote CI 13/13; external independent review remains NOT_VERIFIED, so G04/G05 and the overall GOAL are still open.

## 2026-12-11 — current integrated checkpoint

- Current authorized branch: `codex/goal-v3.1-g03`; current documentation SHA at time of this record: `035a203b3940209c462aea495a2ab2daa9f7e2e1`; A04 code SHA `66228acb68fa1f084f65b3f2faf7bd594514624a`. CI `48915533021` and `48915961575` each passed 13/13 on their exact SHAs.
- A04 system-call reconciliation now has append-only `unresolved`, `confirmed_not_applied`, and `confirmed_applied` decisions. Terminal no-effect releases without usage; confirmed application records supplied observed usage with receipt and reservation release atomically in filesystem and SQLite. Independent read-only review found no concrete P1/P2 in this slice; it did not audit the whole product. Caller-supplied evidence digests do not establish authenticity, and different token identities do not prove different people.
- G00 baseline reproduction: `main` SHA `57233db61b4317b9678e217c326d8f7db9fbdb5f`; user ZIP SHA-256 `2102EC93184C31F6D6540EEE2BCE0BA4811E52C207D0A756C377DA07238A94F5`, with 150/150 Git blobs matching. `main` has package 4.4.1 but no lockfile; `npm ci` returns EUSAGE. With no-lock install and `TOGETHER_API_KEY` unset only in the test process, main `npm test` passes 293/293; `check` 101 JS/0 lint; contract 38/38; release 149 files PASS; public 150 tracked/149 listed PASS. The unsanitized first run had 292/293 due inherited environment contaminating one alias test; working branch now saves/clears/restores the relevant env names.
- The latest tag remains v4.4.0 while package version is 4.4.1. Registry query returns E404 and cannot distinguish absent package from access limits; no publish or tag mutation was attempted. See `docs/G00_BASELINE_EVIDENCE.md`.
- `docs/GOAL_V3.1_18_CRITERIA_CROSSWALK.md` now maps Plan §10 criteria 1–18 to G/U/H IDs and initial statuses. It is not yet deduplicated against the complete atomic G/U/H denominator and is not frozen. The independent G00 review found the denominator, complete atomic matrix, lockfile baseline and whole-scope review still open.
- Overall count remains provisional: 0/54 fully accepted; 23/54 partial (42.6%); 31/54 pending. `NOT_RELEASE_READY`.

EVIDENCE: baseline commands and environment -> `docs/G00_BASELINE_EVIDENCE.md`; `gh run view 48915533021 --json status,conclusion,headSha,jobs` and run `48915961575` -> SUCCESS 13/13 exact SHAs.

## 2026-12-13 G08 — bounded staging and local Docker endpoint policy (CI verified; independent review pending)

The Docker staging implementation now streams the reachable Git pack into `/work` tmpfs, where the container initializes, checks out HEAD and applies the diff; the original workspace is not mounted. A local-endpoint preflight runs before `rev-list`/`pack-objects`, refusing explicitly remote or ambiguous Docker endpoint URIs. This classifies the configured URI; it does not authenticate the daemon or detect a local socket proxy. Pack generation uses `--window=0 --threads=1`; this reduces host-side search/thread overhead but is not a kernel CPU or memory quota. Endpoint classification tests cover local Unix/npipe and numeric loopback endpoints, and reject remote TCP/SSH/npipe, credentials, URL suffixes and malformed inputs. A follow-up now captures the Docker CLI environment once and reuses it for inspect and run to avoid an in-process environment swap between the two calls.

EVIDENCE: `node --test test/dashboard-sandbox-420.test.js` -> 8/8 after environment capture (includes remote `DOCKER_HOST` refusal and Docker tmpfs 64 MiB integration); `npm test` -> 594/594; `npm run test:gate` -> 93.29% lines / 82.88% branches / 89.36% functions; contract -> 46/46; check -> 171 JS / 0 lint; release/public/package -> PASS before the follow-up. GitHub Actions `49064504575` -> SUCCESS 13/13 on exact SHA `7b56cb058915b744ad3692983b5b0da6f115a5b3`. The environment-capture follow-up was pushed as `464d868e97dbb9ba8db3487f2a4a01b371aae4b4`; run `49064760537` completed FAILURE because `PUBLIC_FILES.json` did not match `src/sandbox.js` (7 release/public manifest checks failed; regression suites and unrelated protocol/native checks passed). The manifest has since been regenerated locally for the current source/doc state; local release/public checks passed. The follow-up commit `e471723c796d00c591d7faa82e49d94d807cc991` regenerates the canonical manifest; GitHub Actions run `49065684929` completed SUCCESS 13/13 on its exact SHA. The documentation follow-up SHA `ad1667847425a332cab65774be1058d0c7ca767f` also passed run `49066010284`, SUCCESS 13/13. No independent review is available for these latest changes: Gemini/DeepSeek consensus was not invoked because the cost estimate returned unknown maximum cost under the $0.10 cap; native reviewer capacity and the alternate worker tunnel were unavailable. G08/U10 remain unverified; no requirement row closes. Host CPU/memory hard quotas, trusted-writer enforcement, workspace provenance and broad platform/security acceptance remain open.
