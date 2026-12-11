# A04 — Operator reconciliation for uncertain system provider attempts

Status: approved by the existing GOAL V3.1/V3.2 execution authorization; slice design recorded before implementation.
Date: 2026-12-11

## Context

System calls (`health_check`, `verify_model`) that may have reached a provider are stored as `unknown` and retain their budget reservation. That historical attempt state must remain immutable. An operator needs a separate, append-only decision record to classify the external effect without retrying it implicitly.

Evidence: `src/system-provider-attempts.js` makes `unknown` terminal; `src/memory.js` and `src/sqlite-memory.js` settle system usage; `src/budget-operations.js` lists active system reservations; `src/tools.js` currently exposes that list under `admin:inventory`.

## Design and safety invariants

1. Reconciliation is a separate append-only ledger. It never rewrites the original attempt events.
2. Every action binds to `attempt_id`, `provider_call_id`, and `reservation_id`, and includes an expected latest-event digest for compare-and-set.
3. `action_id` is idempotent for identical payloads; reuse with different payload is a conflict. Only one terminal resolution may win for an attempt.
4. Actor identity comes from authenticated request context, never from user-supplied tool arguments. A dedicated `budget:reconcile` scope authorizes mutation.
5. Evidence is structured (`evidence_kind` plus SHA-256 digest); raw receipts, prompts, tokens, personal data, and provider secrets are not persisted.
6. `confirmed_not_applied` may release the reservation only with required evidence and successful CAS.
7. `confirmed_applied` must provide authoritative actual usage and exact cost before accounting and reservation removal happen atomically. Missing usage/cost leaves the action unresolved and reservation active.
8. `unresolved` records the operator review while keeping the reservation active. No path retries or redrives a provider call.
9. Filesystem and SQLite have equivalent semantics; schema migration, integrity, backup, snapshot export/import, public projection and erasure are included.
10. No exactly-once provider effect claim is made.

## Acceptance criteria for this implementation slice

- A read-only query exposes the latest attempt digest and any reconciliation state without leaking private data.
- A scoped MCP mutation validates actor, CAS, IDs, evidence, payload, and idempotency.
- Filesystem mutation is recoverable/atomic with existing usage transactions; SQLite uses one transaction.
- Unresolved and failed/conflicting actions retain the active reservation.
- Both final decisions settle audit and reservation/accounting atomically and are idempotent.
- Integrity inspection detects orphan, duplicate, mismatched, or invalid reconciliation records.
- Snapshot, backup, restore/import, schema migration, and erase preserve ledger relations.
- Tests cover accepted/rejected states, races/CAS, replay/conflicting action IDs, crash/transaction rollback, adapter parity, migration and portable snapshots.
- Run the focused tests and existing local project gates; record the exact SHA and remote CI before marking the slice verified.

## Not in this slice

- Automatic provider retry, automatic classification, or a claim of exactly-once effect.
- Inference of actual provider usage or costs from configured estimates.
- Calling a live provider, using paid external AI review, or changing release/deployment state.

## Progress boundary

This slice can make partial progress on A04/G05 but does not close the G05 row or freeze the 54-row denominator. Release remains `NOT_RELEASE_READY` until the complete GOAL acceptance is met.

## Independent design review

A read-only subagent review identified the following required safeguards, accepted into the implementation criteria: `budget:reconcile` must require both the scope and an authenticated principal; integrity relations must recognize a final reconciliation only when its action, original `unknown`, reservation state and any usage receipt all agree; CAS, action-ID replay validation and settlement must be atomic; confirmed-applied settlement must use actual evidence-backed usage rather than estimated reserved cost; the ledger must be carried through every migration/backup/snapshot/import/integrity path; and evidence digest must not be represented as proof of source authenticity. Review also flagged that this slice currently covers only system-scoped attempts; mission-attempt reconciliation remains a distinct open scope question in the full GOAL. The read-only reviewer did not inspect an implementation or run tests.

## Verified discovery sub-slice

The system-reservation inventory now correlates each active reservation to its latest matching system attempt and exposes a SHA-256 digest of that event for a later CAS request. A test verifies filesystem/SQLite parity and confirms listing does not release the reservation. Focused system-attempt and MCP suites: 11/11; contract suite: 45/45; `npm run check`: 153 JS files, 0 lint problems. The reconciliation mutation, authenticated actor enforcement, evidence validation, migration and full A04 acceptance remain unimplemented.

EVIDENCE: `node --test test/system-provider-attempts.test.js test/mcp.test.js` -> 11/11; `npm run test:contract` -> 45/45; `npm run check` -> 153 JS/0 lint; `git diff --check` -> clean after whitespace correction (`test/system-provider-attempts.test.js`, `src/budget-operations.js`, `src/tools.js`).

GitHub Actions run `48900666151` completed SUCCESS 13/13 on corrected SHA `bc43407a3214787b8b17f2eff119cc9e1265bc0c`. The preceding `abad798` run failed manifest integrity due to CRLF/LF normalization; `bc43407` normalized source bytes and regenerated the manifest. Remote CI verifies this discovery/digest sub-slice only. The mutating reconciliation workflow is still open.
