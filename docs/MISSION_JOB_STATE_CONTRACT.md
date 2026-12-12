# Mission Job and Task State Contract

Status: normative contract; G04 implementation is partial and the acceptance gate remains open.
Scope: local single-user and same-host multiprocess profiles using filesystem and SQLite MemoryStore adapters. Network filesystems, distributed replicas and exactly-once provider execution are not promised.

## Terms

- Job: one execution attempt to advance a mission plan. It has a JobState, deadline, controller lease and execution identity.
- Task: one logical DAG node. Its TaskState persists independently of any particular job attempt.
- Attempt: one provider dispatch with immutable attempt id, idempotency key, budget reservation and effect outcome.
- Fencing epoch: monotonically increasing number assigned on every lease acquisition or takeover. A stale worker cannot commit using an older epoch.
- Uncertain effect: the provider may have accepted or completed a request, but DZ23 did not persist a definitive outcome.

TaskState answers what remains to be done. JobState answers what happened to this execution. Neither is inferred from the other.

### Plan hash representations

The current DAG runner keeps a legacy 16-character checkpoint key (`planHash`) in `task_state`, `dag_state` and `task_attempts`; it is the first 16 hexadecimal characters of the SHA-256 digest. Provider-attempt events and the reconciliation API use the full 64-character SHA-256 (`fullPlanHash`). Reconciliation must compare each checkpoint representation to `fullPlanHash.slice(0, 16)` and compare provider-event hashes to the full digest exactly. The full digest is authoritative for provider-event correlation; the truncated checkpoint key alone is not proof of full-plan identity. Changes to these representations require explicit migration and compatibility tests.

## JobState

| State | Meaning | Terminal |
|---|---|---|
| queued | Admitted durably; no worker claimed it. | no |
| running | A worker holds a live lease and advances the job. | no |
| pause_requested | Stop admitting new attempts; settle or classify in-flight calls. | no |
| paused | No active dispatch is owned; resumable. | no |
| cancel_requested | Stop new work; classify active calls before finalizing. | no |
| completed | Required tasks succeeded and acceptance evidence exists. | yes |
| awaiting_acceptance | Work ended but harness acceptance evidence is missing. | yes |
| failed | Non-retryable or exhausted failure. | yes |
| failed_safe | Stopped by safety or stagnation rule. | yes |
| cancelled | Cancellation durably committed after in-flight calls were settled or marked uncertain. | yes |
| deadline_exceeded | Deadline ended admission; in-flight calls are settled or uncertain. | yes |
| superseded | A newer resume job owns the continuation. | yes |
| dead_letter | Job requires operator review and is not automatically retried. | yes |

Each transition records timestamp, reason, actor, fencing epoch and compare-and-swap version. Terminal states never become active. Resume creates a new Job id linked to resumes_job_id; it does not rewrite old history.

Current implementation persists a schema-v1 `job_state` snapshot for the current job in the mission record, atomically with the legacy `loop_state` compatibility view and under the mission fence. The snapshot stores the execution id, mapped state, progress counters, plan hash, timestamps, parent resume id and lease epoch, but no lease token. When a new job replaces a terminal one, the prior snapshot is appended to `job_history`; resume changes the paused record to `superseded` and links the new record with `resumes_job_id`. Job state changes append schema-v1 rows to `job_transitions` in the same atomic mutation, including job id, from/to state, fixed actor, classified reason, timestamp and mission sequence. Same-state progress updates do not append transition rows; resume records both the new job admission and old job supersession in the same sequence. The history is never age-purged and fails closed at 10,000 entries; mission byte limits can be reached earlier. The guard and transition log cover only the states currently emitted by the loop.

The current implementation persists a per-mission schema-v1 `job_queue` record atomically with JobState. Internal jobs retain a recovery specification containing the goal/prompt and optional `nodes`, `plan_hash`, `resume_plan`, plus `roles`, `routing_strategy`, `acceptance_criteria` and `max_iterations`; the serialized specification is limited to 512 KiB and may therefore retain prompt content in the configured MemoryStore. The server scans immediately at startup and every 15 seconds. Pre-dispatch queued jobs are claimed only after acquiring a mission fence and atomically rechecking matching queued JobState and queue records. Safe DAG `retry_wait` recovery validates its immutable spec, deadline, full plan hash, TaskState checkpoint, task states, attempt history and provider-attempt events, then obtains a fresh fencing epoch and CAS-claims the retry. Running, uncertain, cancelled or inconsistent sibling tasks fail closed; unknown effects are not replayed. Global and per-project admission scans persisted nonterminal jobs under a shared state-root lock; mismatched limits fail closed. The validated policy travels in portable snapshots, while the operational lock is recreated after restore. Authenticated project-scoped `mission_task_reconciliation_preview` and `mission_task_reconciliation_open` provide the call-set preview and append-only `unresolved` review. `mission_task_reconciliation_decide` supports only `confirmed_not_applied`: a distinct token identity with `mission:reconcile:approve` must resolve an existing opening; CAS rechecks mission sequence, plan, task attempt and provider-call digest; exactly one `unknown` call and only `failed_before_effect` siblings are allowed; the matching submitted reservation and terminal audit row are committed atomically in filesystem and SQLite. This operation releases the reservation only and leaves the task `uncertain`, without succeeding it, releasing dependents or dispatching.

The separate `mission_task_reconciliation_redrive` operation requires the exact normalized plan and terminal/call-set digests, a third distinct token identity and `mission:reconcile:redrive`. It durably authorizes a new job and task generation; the provider call goes through normal budget admission and receives a fresh attempt ID. Descendants reopen only if they were skipped with `dependency_failed`, and remain blocked until their predecessor succeeds. Queue recovery validates the full authorization/spec binding before claim and before the first fenced checkpoint. If a process stops after persisting the new task as running but before any provider-attempt event exists for that job, recovery waits for the old fence to expire, validates that all recorded attempts are start-only, obtains a fresh epoch and creates another fresh attempt. A provider event, contradictory task event or mismatched spec blocks recovery; an attempt that may have reached a provider is never replayed. Filesystem and SQLite integrity/snapshot import validate the redrive chain. Evidence digests do not authenticate evidence, and distinct token identities do not prove distinct humans. `confirmed_applied`, authoritative result verification, crash-injection coverage of every redrive boundary, external-fence job takeover, queue depth/age/fairness metrics, network-filesystem or multi-host coordination, and exactly-once provider execution remain open; these limits keep G04 open.

## TaskState

| State | Meaning |
|---|---|
| blocked | At least one dependency is not successful. |
| ready | Dependencies succeeded and work may start. |
| running | A worker owns a live task attempt. |
| retry_wait | A classified safe failure may retry after persisted not_before. |
| succeeded | A definitive successful result was committed. |
| failed | Failure is non-retryable or attempts are exhausted. |
| skipped | A predecessor failed or policy explicitly excludes this task. |
| cancelled | No further attempt is admitted; prior calls are settled or uncertain. |
| uncertain | An attempt may have taken effect; redispatch is forbidden until reconciliation. |
| dead_letter | Retry budget is exhausted or safety requires operator review. |

A task is ready only when every predecessor is succeeded. Failed, skipped and cancelled prerequisites cause explicit dependent outcomes; work is never silently dropped.

## Attempt and effect state

Each provider dispatch has a separate immutable attempt record. EffectState is prepared, submitted, succeeded, failed_before_effect, unknown, reconciled_succeeded or reconciled_not_applied.

Persist submitted immediately before network dispatch. On recovery, a submitted attempt becomes unknown unless a verified provider query or idempotency contract proves its outcome. Unknown attempts never auto-retry. Timeout, abort and client disconnect do not prove the provider did not execute the request.

## Transition rules

- Job: queued to running; running to pause_requested, cancel_requested, deadline_exceeded or a terminal outcome.
- pause_requested to paused and cancel_requested to cancelled only after no dispatch remains active and each attempt has a definitive or unknown outcome.
- paused to superseded only after a replacement resume job is durably admitted; otherwise it stays paused.
- Task: blocked to ready to running; running to succeeded, retry_wait, failed, uncertain or cancelled.
- retry_wait to ready only after not_before, within attempt budget and deadline, with a valid fencing epoch and safe retry classification.
- uncertain remains blocked through an `unresolved` review opening and after the `confirmed_not_applied` reservation-release decision. That decision alone does not authorize readiness, transition the task or prove result completion. A later, separately authorized redrive can start a fresh generation/attempt after validating the exact plan and terminal decision; provider-supported idempotent replay is not implemented.
- Redrive of failed/dead_letter task requires explicit operator identity and reason, increments task generation, and preserves all prior attempts.

The current DAG runner enforces this implemented subset in code: `pending -> pending|running|skipped`, `running -> running|pending|retry_wait|done|failed|uncertain|dead_letter`, `retry_wait -> retry_wait|pending|cancelled`, and terminal `done|failed|skipped|uncertain|cancelled|dead_letter` states may only remain unchanged, except for the explicitly authorized redrive transition `uncertain -> running` into the next generation and the linked `skipped/dependency_failed -> blocked` dependent reopening. Illegal transitions fail with `invalid_task_transition`. The plan-scoped TaskState snapshot maps pending tasks to blocked/ready and done tasks to succeeded; its persisted subset rejects reopens of succeeded, failed, skipped, uncertain or dead-lettered tasks outside the redrive path. Each atomic task snapshot appends `task_transitions` rows with plan hash, task id/generation, from/to state, fixed actor, classified reason, timestamp and checkpoint version. Task dispatches through the DAG append `task_attempts` lifecycle events (`started`, `returned`, `error_returned`, `outcome_unknown`) with stable attempt IDs in the same atomic mission mutation as the checkpoint. These are task-dispatch records, not one record per provider HTTP retry; `error_returned` does not prove that an external effect was not applied. Both histories contain no prompt, result or lease token, have no age purge, and fail closed at 10,000 records or earlier if the MemoryStore byte limit is reached. Concurrent checkpoint writes within one DAG runner are serialized before the per-plan checkpoint-version stale-write guard. Mission JobState transitions use the same atomic persisted-state validation and append-only event approach. Safe retry scheduling, due-time restoration and automatic recovery of validated `retry_wait` jobs after process restart are implemented. Task-level reconciliation history supports append-only `unresolved`, restricted `confirmed_not_applied`, and explicit `redrive_authorized` records. The terminal decision releases only the matching reservation; redrive requires a third token identity and fresh budget admission, while pre-dispatch recovery uses a new epoch and task-attempt ID. Confirmed application, authoritative result artifacts, exhaustive crash-injection coverage, external-fence recovery and the full canonical JobState machine remain open; `budget_system_reconcile` still applies only to system-scope checks such as `health_check` and `verify_model`. The full G04 acceptance remains open.

## Idempotency, budgets and retries

Logical task key: stable hash of project, mission, normalized plan hash, task id and task generation. An attempt key adds the persisted attempt sequence. These keys prevent duplicate local admission and usage receipts; they do not prove provider-side inference or billing deduplication.

Before dispatch, atomically persist the attempt, reserve its authorized budget and record the idempotency key. Settle the reservation once from the provider result or configured conservative unknown-cost rule. Never refund an uncertain attempt as if it did not run.

Retry only a classified transient failure that proves no external effect occurred, or an operation with a verified idempotency contract. Use bounded attempts, persisted not_before and deadline-aware exponential backoff with jitter. Authorization, policy, budget, validation, unknown outcome and non-retryable errors do not retry. Escalation shares the remaining mission budget and has finite depth.

## Lease and fencing

Persist lease owner and epoch with job/task claims. Every worker state write, result commit, task completion, budget settlement and lease renewal checks owner, epoch, expiry and expected record version in the same MemoryStore transaction. Reject stale epochs with a stable lease-lost error. Checking a token only at job start is insufficient.

The current implementation stores a SHA-256 digest of the random lease token and the monotonically increasing epoch in the mission record. The plaintext token for an externally claimed lease is also stored in its lease file; an internally generated job token exists only in the active process and the `mission_start` result given to its caller. Claim/renew/release updates the durable fence through `MemoryStore.mutateMission`; `updateMissionFenced` checks epoch, token digest, release state and expiry inside that same atomic mutation. The job runner carries the fence into loop/DAG state, swarm bookkeeping, consensus reviewer and model-synthesis delegates, swarm/delegate results, provider event writes, handoff checkpoints and public `memory_checkpoint`; it renews the fence while active. DAG execution now persists a plan-hash keyed `task_state` snapshot separate from the attempt-specific `dag_state.job_id`; successful tasks survive resume, legacy running tasks become `uncertain`, and failed/skipped tasks are not redriven automatically. A paused internal job releases its fence and must claim a fresh epoch to cancel or resume. For an externally claimed mission, pause/resume/cancel require the live lease token; cancelling a paused external job serializes with lease release. Expired/released tokens cannot renew or recreate a lease; reacquisition requires an explicit new claim.

This implementation slice persists append-only task-dispatch events (`started`, `returned`, `error_returned`, `outcome_unknown`) with stable attempt ids beside TaskState. These events do not prove provider HTTP attempts or effects; `error_returned` does not prove no external effect occurred. Task redrive requires an explicit third token identity and reason; token identities do not establish distinct humans. Task state remains a bounded snapshot projected from DAG node state. The job transition log does not yet provide independent external actor identity. Some event appends and generic checkpoint mutations are not fenced; provider-side effects are not fenced by DZ23. Usage settlement after a provider may have charged must still be recorded even if the worker lease is lost, without letting the stale worker commit task/job success. Same-process concurrent resume requests are serialized by the mission-start guard and the job's `paused -> resuming` transition. Cross-process recovery covers validated pre-dispatch queued jobs, proven-safe DAG retry-wait jobs and redrive attempts with a start-only task ledger plus no provider-attempt event; all other running-job or provider-effect states remain blocked for operator reconciliation.

Renew before the lease safety margin. If renewal fails, stop admitting work, abort cancellable calls and mark unresolved dispatched attempts unknown. A new owner recovers only with a larger epoch. This covers cooperating same-host processes, not network filesystem lock semantics.

## Durable queue and backpressure

The queue stores one recoverable job record per mission and uses the mission fencing lease plus atomic record recheck to claim it. Mission start now serializes admission under a shared per-store lock and derives global/project occupancy from persisted nonterminal `job_state` (falling back to `loop_state` for legacy records). The configured global limit is `DZ23_MAX_MISSION_JOBS`; the per-project limit is `DZ23_MAX_MISSION_JOBS_PER_PROJECT` (default 2, maximum 16). A small policy record under the operational `leases/` directory makes processes using the same backend fail closed when their limits differ. The lock remains held until the initial queued state is durably persisted, so another process cannot admit against a stale count. Paused, retry-wait, queued, running, and possibly uncertain jobs retain capacity; process death or mission lease expiry alone does not free a slot. The `mission_jobs_busy` error returns current global/project counts and limits.

This is an initial backpressure slice, not the full queue-control contract. Counts are computed by scanning persisted missions on each admission; there is no dedicated read-only queue dashboard, oldest-age metric, historical rejection metric, fairness policy, separate pending/active pool, or remote multi-host coordination. Capacity is shared only by cooperating processes that use the same state root/directory. Network filesystem lock semantics are not claimed. Portable snapshots preserve the validated admission policy as `mission-admission/policy.json`; the active lock remains operational state under `leases/` and is recreated when the store opens. Admission does not itself resolve orphaned jobs or effects; existing conservative recovery/reconciliation rules still apply.

## Crash and recovery matrix

| Crash point | Recovery |
|---|---|
| Before admission commit | No job is visible; retry with same admission key. |
| After queued commit, before claim | Another worker may claim with a higher epoch. |
| Redrive running checkpoint, before any provider-attempt event | After prior fence expiry, validate the full authorization/spec binding, running job/queue, unique start-only attempt history and current task linkage; acquire a fresh fence before relaunch and dispatch with a fresh task-attempt ID. Any provider event or inconsistent state blocks recovery. Integrity/snapshot validation rejects a missing or changed `spec.redrive` while its queue remains active. Redrive uses the internal durable fence; release an external mission lease before admission. |
| After task claim, before attempt prepared | Expired lease permits safe requeue after fencing checks. |
| After prepared, before submitted | Classify as not dispatched and retry after lease recovery. |
| After submitted, before definitive outcome | Mark unknown; reconcile or dead-letter, never blindly redispatch. |
| After success returned, before result commit | Unknown unless provider query/idempotency proves outcome. |
| During result commit | Store transaction publishes task/result/usage together or none; inspect attempt before retry. |
| During pause/cancel | Preserve request state; settle active calls and atomically finalize job and task outcomes. |

## Required acceptance evidence

1. Table-driven tests reject illegal JobState, TaskState and EffectState transitions.
2. Filesystem and SQLite prove atomic admission, claim, fencing, result commit and usage settlement.
3. Two processes racing to claim yield one owner; stale epoch writes fail after takeover.
4. Crash injection covers every recovery row and proves no silent duplicate dispatch or budget refund.
5. Timeout/cancel tests separate definitive pre-dispatch failure from unknown post-dispatch outcome.
6. Retry, backpressure, pause/resume, cancellation and redrive are tested at attempt and job boundaries.
7. DLQ stores classified metadata and attempt references, never prompts, credentials or raw provider bodies.
8. Legacy migration is conservative and versioned: pending derives blocked/ready from dependencies; running with a possibly dispatched call becomes uncertain; done maps to succeeded. Migration is idempotent and crash-tested in both stores.

## Rollback

Keep durable jobs behind explicit opt-in until filesystem and SQLite acceptance suites pass. Rollback disables new queue admission but preserves readable history. Never downgrade schema, erase attempts or resume uncertain work automatically. Existing durable jobs may become read-only; rollback must not silently re-run them.

## Open decisions

Pending queue capacity is not configured or bounded; a 512 KiB per-job recovery-spec limit is not a queue-capacity limit. Lease duration still requires measurement. Provider-specific inference idempotency and outcome reconciliation remain NOT_VERIFIED. Multi-host scheduling, network filesystems and exactly-once inference require separate scope and proof.

## Orphan status effect signal

Persisted `mission_status_job` reports an orphaned job as `effect_outcome: not_dispatched` only when `loop_state`, JobState and queue records all refer to the same job and confirm the pre-dispatch queued state. Missing or conflicting records default to `effect_outcome: unknown` and `reconciliation_required: true`, as do running/iteration jobs. If both JobState and queue are absent for the requested id, the tool returns `job_not_found`; if either references that id while loop state is missing or mismatched, it returns an orphaned unknown-effect result. Status inspection does not reconcile, retry or mutate these jobs. This is an operator safety signal, not a provider-attempt effect ledger.

## Provider-call effect ledger (partial implementation)

Fenced mission calls now append schema-v1 metadata-only lifecycle events to `provider_attempt_events`: `prepared`, `submitted`, then `succeeded`, `unknown`, or `failed_before_effect`. The append is atomic through `MemoryStore.mutateMission`; when a mission fence is supplied it is checked in the same mutation, while standalone calls still append atomically without lease ownership. The event cap is 10,000 and admission fails closed. It stores stable attempt/job/task/provider-call IDs, provider/model/role and timestamps, never prompt, output, credentials, or raw error bodies. The router writes `prepared` before entering the concurrency limiter and writes `submitted` inside the admitted callback immediately before invoking the provider adapter. Ambiguous errors after this boundary are treated as `unknown`; automatic retry and provider failover are blocked, and the DAG marks the task `uncertain`. An HTTP status or error classification alone, including 400/413/422, does not prove a request had no effect. Only an explicit trusted adapter outcome may assert `failed_before_effect`; failures before the dispatch callback also have that state.

All direct and fenced router calls now append lifecycle events; unfenced calls rely on atomic store mutation but do not carry lease ownership. Each `delegate` call derives a bounded task identity from its request ID and optional task ID; when no request ID is available it uses a fresh execution identity. A task rejects another `prepared` event while its latest attempt is `prepared`, `submitted`, `unknown`, or `succeeded`; only a prior `failed_before_effect` permits a new attempt. This check is atomic with append, so simultaneous duplicate requests cannot both claim the same task, while distinct task IDs proceed concurrently. Swarm and consensus assign per-worker/reviewer IDs so an uncertain sibling does not block other siblings. Mission-loop iterations pass an iteration scope into swarm task IDs while retaining the stable job ID for traceability. An identical request/task identity after success is conservatively rejected instead of silently executing twice; response-result replay is not implemented. Usage records carry `attempt_id` and `provider_call_id` so a settlement can be joined to the corresponding lifecycle event. Ambiguous post-dispatch failures keep their conservative durable reservation active and do not record estimated usage as observed usage; terminal reconciliation must release the reservation for confirmed non-application or settle verified usage for confirmed application. The dispatch callback is awaited before `callTarget` invokes the adapter; if persistence commits `submitted` but loses its acknowledgement, the callback rejects and no adapter call occurs, after which the state may safely transition to `failed_before_effect`. A regression injects this lost acknowledgement and verifies zero adapter calls. No production adapter currently proves `failed_before_effect`; HTTP status or error kind alone never supplies that proof. This slice does not automatically reconcile a stranded `submitted`/`unknown` event after process loss or expose task-level terminal reconciliation/redrive; its active durable reservation remains available for operator review. Failed usage writes for other outcomes keep the reservation held in the current process; a normal ambiguous outcome instead retains its durable reservation across process restart. Filesystem and SQLite focused ledger append/fencing tests pass; router/DAG runtime integration on SQLite and multiprocess crash-injection are not verified. Exactly-once effects are not promised. A terminal ledger append failure after a known provider response is logged and returned as `memory_warnings` while preserving the answer; the last durable state may therefore remain `submitted` and must be treated as uncertain on recovery. Errors persisting an ambiguous terminal state likewise leave the durable `submitted` marker, which blocks replay.

## G04 — retry_wait seguro no mission DAG (fatia parcial, 2026-12-12)

### Idempotência persistente de `mission_start` (fatia parcial, 2026-12-12)

Quando o chamador fornece `idempotency_key`, `mission_id` é obrigatório. A chave e uma impressão
digital estável dos argumentos são persistidas como SHA-256 no JobState e seguem para o histórico
terminal; a chave em texto puro não é gravada. A consulta e admissão são serializadas pela trava
compartilhada. A repetição equivalente devolve o mesmo `job_id` sem novo dispatch, inclusive após
reinício; reutilizar a chave com argumentos diferentes falha com `idempotency_conflict`. A garantia
é limitada ao mesmo projeto e missão. Chaves são opcionais e não mudam o fluxo legado sem chave.
Isso evita duplicação da submissão ao DZ23, mas não prova execução exactly-once no provider. A
regressão exercita filesystem e SQLite, reabertura em novo processo, payload conflitante e ausência
de novo dispatch.

O DAG agora agenda retry somente se `all_providers_failed` contiver tentativas não vazias e **todas** forem simultaneamente `retryable=true` e `effect_outcome=failed_before_effect`, sem `budget_denials`. Esse efeito só é emitido por `attemptRecord` quando o adapter confiável fornece explicitamente a classificação. A tarefa persiste `retry_wait`, `next_attempt_at` UTC, tentativa e marcador de efeito; a promoção a `ready` ocorre somente após o prazo, seguida de outro checkpoint antes do dispatch. Backoff exponencial com jitter e Retry-After usa limites validados; configuração inválida, tentativa no limite, validação/orçamento e efeito incerto falham sem novo dispatch. Cancelamento durante a espera persiste `cancelled`.

Evidência local: `node --test test/roadmap-420.test.js test/provider-attempt-ledger.test.js` -> 40/40 no primeiro passe; após os hardenings independentes, regressões dirigidas do retry/unknown/cancelamento -> 9/9. O caminho de Router real que agrega falhas confiáveis foi coberto em teste; o caso seguro passou com filesystem e SQLite. O estado incerto já tinha regressão de não-retry e continua `uncertain`.

Limites não fechados: a recuperação do job após encerramento/restart do processo não foi integrada; `missionRecoverQueued` recupera apenas jobs pré-dispatch. Esta fatia não prova competição entre vários workers admitindo retry, deadline externo enquanto espera, DLQ, backpressure nem reconciliação de efeitos incertos. G04/U11 permanecem `IN_PROGRESS`/`NOT_VERIFIED` conforme a matriz; não há fechamento de requisito pelo teste unitário.
