# DEC-2026-12-12 — reconciliação e redrive de tarefas DAG

- Status: recommended for implementation under the active GOAL authorization; no task-level operation is implemented by this record.
- Context: G04 already has fenced jobs, append-only task-dispatch/provider-call histories, safe retry scheduling and recovery, bounded `dead_letter`, and persisted cross-process admission. A DAG task with unknown external effect must remain blocked; the product has no task-level operator reconciliation/redrive operation. The separate `budget_system_reconcile` flow applies only to system-scope checks and cannot safely be reused as a DAG task operation.
- Evidence: current `src/mission-task-state.js` keeps `failed`, `uncertain` and `dead_letter` terminal; `src/mission-recovery.js` validates task attempt/provider call correlation for safe automatic retry, but exposes no operator transition. `docs/MISSION_JOB_STATE_CONTRACT.md` defines redrive as requiring external actor/reason and a new generation. Independent read-only review on HEAD `b906cb6` identified this as the highest-priority remaining implementable G04/U11 gap.

## Recommended protocol

1. An opening review binds one `project_id`, `mission_id`, `job_id`, full plan hash, task ID, task generation, task attempt ID, exact provider-call attempt set, expected mission sequence/checkpoint version, action ID, reason, evidence kind and digest. Persist only metadata; never prompts, provider bodies, tokens or raw evidence. A digest identifies an artifact but does not prove its authenticity.
2. Require an authenticated token principal from server context and project authorization. Use dedicated `mission:reconcile` and `mission:reconcile:approve` scopes. A final decision that permits a new dispatch requires a different authenticated token identity from the opener. Distinct token identities do not prove distinct humans.
3. `unresolved` records a review and keeps TaskState, provider reservations, budget and dependents unchanged.
4. `confirmed_not_applied` is accepted only if the decision covers every provider call for the selected task attempt and CAS still matches. Record the resolution and settle the corresponding reservation safely; do not dispatch inside the reconciliation call. A separate explicit `mission_redrive` uses a fresh admission/budget reservation, a new task generation and new attempt IDs. It must preserve prior task/provider history and atomically persist the redrive authorization before any provider call.
5. `confirmed_applied` may record an external effect decision only with authoritative usage where billing applies. It must not mark a DAG task `succeeded` or release dependents without a separately verified result artifact. Until that result contract exists, keep task completion blocked.
6. Reconciliation, CAS result, generation change and history survive MemoryStore integrity inspection, portable snapshot/import, backup/restore and project erasure. Filesystem and SQLite semantics must match. Failed persistence never admits a redrive.

## Acceptance tests required before implementation can be called verified

- Unauthenticated, missing scope, wrong project, absent/expired lease, altered expected sequence/hash/generation/attempt, or incomplete provider-call coverage causes no state change and no provider dispatch.
- Opening and decision action IDs are idempotent for identical payloads and reject conflicting reuse.
- Concurrent approvers produce one CAS winner; a second token identity is required for dispatch-enabling decisions.
- `unresolved` and `confirmed_applied` do not reopen task state or run dependents.
- `confirmed_not_applied` plus explicit redrive preserves prior history, increments generation, allocates new attempt IDs, obtains fresh budget admission, and runs once across restart/race.
- Crashes before and after each durable commit cannot produce a dispatch without a durable authorization record or duplicate dispatch under recovery.
- Stale worker epochs cannot commit after takeover. `mission_resume` and `mission_start(resume_plan=true)` cannot bypass the reconciliation gate.
- Filesystem and SQLite tests cover API authorization, CAS, audit, provider-call linkage, budget settlement, backup/snapshot/import, integrity, erasure and crash recovery.

## Unresolved source-level choices

The master plan does not define acceptable evidence kinds or an evidence authority, whether two separately scoped token identities must be held by separate humans, how to prove applied-call usage for every provider adapter, or how a reconciled applied effect becomes a verified DAG result. Keep these limitations explicit; do not infer truth from an operator-supplied digest.

- Recommendation: implement `unresolved` and evidence-bound `confirmed_not_applied` first; leave `confirmed_applied` unable to complete a task until a result artifact contract exists.
- Rollback: disable the new tools and preserve ledger/state as read-only; never clear uncertain/terminal history or auto-dispatch.
- Progress impact: none yet; project remains 0/54 closed, 22/54 partial, 32 pending, denominator provisional, `NOT_RELEASE_READY`.
