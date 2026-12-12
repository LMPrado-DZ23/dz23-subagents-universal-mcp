# DEC-2026-12-12 — reconciliação e redrive de tarefas DAG

- Status: partially implemented on the authorized work branch. Preview/open `unresolved` and a restricted `confirmed_not_applied` terminal decision exist; `confirmed_applied`, result verification and redrive remain open.
- Context: G04 already has fenced jobs, append-only task-dispatch/provider-call histories, safe retry scheduling and recovery, bounded `dead_letter`, and persisted cross-process admission. A DAG task with unknown external effect must remain blocked. `mission_task_reconciliation_preview` and `mission_task_reconciliation_open` now expose a read-only correlated call-set preview and append an authenticated unresolved review; they do not change TaskState, reservations, dependents or dispatch. The separate `budget_system_reconcile` flow still applies only to system-scope checks and cannot safely be reused as a DAG task operation.
- Evidence: `src/mission-task-reconciliation.js` binds task attempt, job, project, plan, generation, mission sequence and provider-call set; it enforces a token actor and `mission:reconcile`, idempotent action IDs, bounded metadata-only history and secret-pattern rejection for the reason. Filesystem and SQLite use atomic `mutateMission`; both integrity scanners validate the record shape. Focused tests cover both adapters, snapshots/import, integrity, auth/project denial, stale CAS, concurrent opens and job mismatch. This verifies only the unresolved opening; evidence authenticity, terminal decisions and redrive remain unverified.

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
- Progress impact: this remains a partial implementation within already-open G04; project roll-up remains 0/54 closed, 22/54 partial, 32 pending, denominator provisional, `NOT_RELEASE_READY`.

## Implementation follow-up — retain unknown-call reservation

The router now leaves the durable conservative reservation active when a provider call reaches `unknown`; it does not convert that estimate into an observed usage record. This keeps budget exposure reserved while the effect is unresolved and lets a later terminal decision settle reported usage or release a confirmed no-effect call. Both filesystem and SQLite focused tests verify reservation retention and absence of usage records. Task-level terminal decision and redrive are still not implemented.

EVIDENCE: `node --test test/hardening-audit.test.js test/hardening-runtime.test.js test/budget.test.js test/provider-attempt-ledger.test.js` -> 64/64, including filesystem and SQLite unknown-effect reservation retention and post-dispatch cancellation (`test/provider-attempt-ledger.test.js`).

Independent review found a P1 cancellation path that still settled estimated usage after dispatch; the code and filesystem/SQLite regressions were corrected. The follow-up read-only review found no remaining P0/P1/P2 in scope.

EVIDENCE: `npm test` -> 523 passed, 0 failed, 1 skipped; `npm run test:gate` -> exit 0 at 93.11% lines / 83.24% branches / 89.00% functions; `npm run check` -> 160 JS, 0 lint; `npm run test:contract` -> 46/46; release/public PASS. CI run `48958166721` -> SUCCESS 13/13 on exact SHA `9c73e9a513b170f500364f58c1b1203595e22edb`.

- Updated by Codex on 2026-12-12.

## G04 task terminal decision — confirmed not applied

The authorized branch now provides `mission_task_reconciliation_decide` for `confirmed_not_applied` only. The authenticated approver needs both `mission:reconcile` and `mission:reconcile:approve`; their token identity must differ from the opener. The request binds the current mission sequence, task/attempt/generation, plan hash, full provider-call-set digest and digest of the existing unresolved opening. It fails closed unless the call set has exactly one `unknown` provider attempt and all other attempts are `failed_before_effect`; any succeeded call blocks the decision. The active submitted budget reservation must match project, mission, provider attempt ID, provider-call ID, provider and model.

Filesystem commits the terminal mission audit record and releases the reservation from active ledger and daily mirror in one recoverable usage transaction while holding the project lock. SQLite commits the mission record, terminal decision, SQL reservation deletion and daily mirror update in one project lock and database transaction. Replay with the same action/payload is idempotent. The task remains `uncertain`; the operation does not create usage, succeed the task, unblock dependents, dispatch or redrive.

The record validator and snapshots/import now accept the schema-2 terminal row. The audit record contains only an operator-supplied evidence digest; authenticity and completeness of the external evidence remain unverified. Token identities are distinct, but distinct humans are not established. Integrity currently validates reconciliation history shape and transactional reservation mirrors; full semantic crash-injection/recovery coverage, confirmed-applied usage/result proof and explicit redrive are still required before G04 can close.

Local evidence after review fixes: `node --test test/mission-task-reconciliation.test.js` -> 17/17 across filesystem and SQLite, including replay, concurrent one-winner, rejection of same opener/missing scope/succeeded-call/duplicate reservation, task remains uncertain, atomic reservation release, history tampering, integrity and snapshot import; `npm test` -> 533 passed, 0 failed, 1 skipped; `npm run test:gate` -> exit 0, 93.09% lines / 83.12% branches / 89.37% functions; `npm run check` -> 162 JavaScript files, 0 lint; `npm run test:contract` -> 46/46; release/public/package checks -> PASS. Independent read-only review first identified three P2 issues (call-list consistency, exact reservation cardinality under lock, global integrity scope); all were fixed with regressions, and the final follow-up found no P0/P1/P2. CI run `48961274010` -> SUCCESS, 13/13 jobs on exact SHA `7bff6ee34d7dbc38b0aa742a9d0ddee06188645f`. Roll-up remains 0/54 closed, 22/54 partial, 32 pending; denominator provisional; `NOT_RELEASE_READY`.
