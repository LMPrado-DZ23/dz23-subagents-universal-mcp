# MemoryStore contract (G03)

Status: filesystem `ProjectMemory` remains the compatibility default. The MCP
server supports explicit local SQLite selection with `DZ23_MEMORY_STORE=sqlite-wal`;
it refuses to select SQLite when project or daily-usage filesystem data already
exists in `DZ23_STATE_DIR`. No implicit migration or data deletion occurs.

## Compatibility boundary

Store implementations are supplied to `Router`, MCP handlers, mission
management, budget accounting, resources, CLI maintenance, and handoff tools.
They must preserve the existing asynchronous method names, argument shapes,
return shapes, and `ToolError` codes consumed by those callers. New stores
must expose `storeType` and `storeSchemaVersion` metadata and pass the shared
contract suite before they can be selected.

The structural port is versioned in `src/memory-store.js` by
`MEMORY_STORE_API_VERSION` and `MEMORY_STORE_METHODS`. API v2 adds
`withMissionAdmissionLock(callback)`, which serializes mission admission across
cooperating processes that share the same state root/directory.
The callback receives the store's operational admission directory for its
policy record. The server validates the
selected adapter and maintenance API before constructing the router.
Maintenance operations use a separate versioned port so the domain API and
operational lifecycle can be audited independently.
Budget reservations use a separate optional `budgetApiVersion` capability
(`MEMORY_STORE_BUDGET_API_VERSION`), so existing domain adapters are not silently
reinterpreted as cross-process safe. Filesystem and SQLite implementations
persist reservations atomically with admission under their usage transaction / DB
transaction. Reservation metadata is private and excluded from public daily usage
summaries. Settlement removes the reservation in the same transaction that records
usage. The capability currently keeps reservations durable across process restarts;
active reservations from earlier UTC days continue to count against project and
mission exposure, and settlement on a later day removes the reservation from its
original bucket atomically with usage. The per-day ledger is capped at 10,000
reservations and the active ledger at 100,000; both fail closed at their caps. SQLite
schema v7 stores active reservations, the append-only system provider-attempt event table and a separate reconciliation-action table; the reservation table has day, project and
mission indexes. The filesystem adapter keeps a global JSON index and daily mirrors;
it validates index consistency but still reads and rewrites the global JSON document,
so it does not provide constant-cost admission at large ledger sizes.
Budget capability v3 adds project-scoped and system-scope read-only active-reservation listing.
Both adapters validate the selected index entries against their daily mirrors
before returning them. `budget_reservations_list` also correlates each mission
reservation with the latest persisted attempt only when attempt ID, call ID,
project, mission, provider and model agree; missing or mismatched events remain
visible as distinct states. Pagination is bounded and ordered but is not a snapshot
across calls; settlements may change later pages. This supports operator discovery
but does not mutate, settle, release, or automatically reconcile a reservation.
`budget_system_reservations_list` exposes only system-scope calls such as
`health_check` and `verify_model` and requires `admin:inventory`; it omits owner
host/PID and does not prove provider effect or settle the reservation. A separate
auditable reconciliation operation remains required. To detect mirror-only
reservations even when the index/query returns no rows, filesystem scans the daily
reservation mirrors and SQLite verifies each `usage_daily` day during this system
listing. The added listing cost at long retention horizons is NOT_VERIFIED. Budget
capability v5 adds a separate global system-attempt ledger with bounded append/list
operations. `health_check` and `verify_model` correlate prepared events with
reservations at admission, submitted events with the reservation status transition,
and terminal success or proven-no-effect events with usage settlement in the same
storage transaction. A possible external effect without a verified response is
recorded as `unknown`; its submitted reservation remains active. A failure to persist
the submitted transition is finalized as `failed_before_effect` atomically with
reservation release before any provider dispatch. Integrity inspection cross-checks
nonterminal events against active reservations and terminal events against retained
usage receipts; portable snapshot import runs the same semantic checks. Direct ledger
append is limited to `unknown`, while terminal events must be coupled to settlement.
The authenticated `budget_system_reconcile` operation currently records only an
`unresolved` operator review with action idempotency and event-digest compare-and-set;
it leaves the reservation active and never retries the provider. Confirmed-not-applied
release, confirmed-applied actual-usage settlement, crash injection and independent
review remain unimplemented.
Confirmed memory erasure is blocked while a matching mission
reservation is active; manually cancel/reconcile and release it, then create a new
erasure preview.
`ProjectMemory` advertises API v2 plus its record-schema versions. The SQLite
prototype implements the listed domain API and advertises storage schema v7,
and is selectable as an explicit local profile. It remains experimental. It provides
adapter-specific `backupTo(destination)` and
`SQLiteMemory.restoreBackupTo(source, destination, options)`. Backup uses
SQLite `VACUUM INTO` to create a consistent snapshot including committed WAL
state; both operations stage a copy beside the destination, check schema,
integrity and foreign keys, and publish with no-overwrite semantics. Restore
validates and migrates only the staged copy, then leaves the source and active
store untouched. These APIs do not switch the selected backend or satisfy the
remaining retention, crash/disk-full, RPO/RTO, rollback, cross-OS and full
recovery gates. Passing structural checks or backup tests does not authorize
selecting SQLite. Maintenance API v2 provides read-only `inspectIntegrity`,
transactional `repairIntegrity`, and portable `exportSnapshot`/`importSnapshot`.
Filesystem export captures project trees, usage and provider records under the
writer locks. SQLite export reads all tables in one read transaction and maps
them to the same portable record layout. Import validates the versioned,
SHA-256 checked envelope, paths, record schemas, usage receipts, foreign keys
and integrity before publication. Filesystem import stages and inspects a new
directory before rename; SQLite import validates a staged database and inserts
it into an empty target in one transaction. DZ23 importers serialize publication
through a lock in the destination's parent and reject destinations found before
staging or immediately before publication. This protects cooperating DZ23
processes; an unrelated process that ignores the lock can still race filesystem
publication, and POSIX may replace a directory that it creates empty in that
window. Do not treat this lock as an OS-level no-replace guarantee. Unknown or malformed records, detected secret-like values, and
unsupported journal sequences fail closed. SQLite recovery archives imported
into filesystem memory retain their raw data and metadata in recovery-archives
records. These snapshot operations do not switch the selected backend or close
retention, recovery, RPO/RTO or rollback gates. Its maintenance API also
provides `inspectIntegrity` and transactional `repairIntegrity`: when a
corrupt mission has a valid checkpoint, the repair archives the original
JSON, restores the checkpoint, and appends a recovery event in one
transaction. A future-schema mission is never auto-restored. SQLite repair of
projects, events, usage, and provider state is unsupported.
The validator also uses an explicit supported-schema registry: filesystem
record versions must exactly match `SCHEMA_VERSIONS`, and the experimental
SQLite type must match its supported `user_version`. Unknown adapter types and
future schema versions fail closed; adding an adapter/version requires an
explicit registry update and its migration/compatibility tests.

| Surface | Required operations |
| --- | --- |
| Projects | `initProject`, `getProject`, `listProjects` |
| Missions | `startMission`, `getMission`, `mutateMission`, `updateMission`, `recordAgentResult`, `listMissions`, `checkIds` |
| Events and recovery state | `appendEvent`, `readJournal`, `recentEvents`, `checkpoint`, `recordCheckpoint`, `recordHandoff`, `assertHeadroom` |
| Context | `contextBundleDetailed`, `contextBundle` |
| Usage and providers | `getDailyUsage`, `recordUsage`, `recordSystemUsage`, `usageRecords`, `getProviderStatus`, `updateProviderStatus` |
| Maintenance API v2 | `inspectIntegrity`, `repairIntegrity`, `exportSnapshot`, `importSnapshot` |
| Maintenance implementation details | filesystem path helpers, locks and record I/O; SQLite transactions and backup/restore |

The implementation-specific row is not a portable domain contract. A
compatibility debt remains: `memory-repair.js`, CLI repair and some tests still
reach into filesystem paths and helpers. SQLite is currently selectable as an
explicit experimental local profile, but these filesystem-specific repair
paths are not portable to SQLite. Do not use those repair flows with SQLite
until they are moved behind adapter-neutral operations. Do not emulate a
SQLite database as a tree of JSON paths.

## Atomicity invariants

1. Each state mutation and each journal append is atomic on its own, matching
   the current filesystem API. When a new domain operation must update both,
   expose one combined store operation and commit both in one transaction; do
   not invent journal events for existing state-only mutations.
2. `recordUsage` commits the mission usage, project totals, daily totals, and
   usage record together. Failed accounting must remain detectable and must
   not silently create partially updated totals.
3. Project and mission IDs retain the current validation and case-collision
   behavior on case-insensitive filesystems. Database uniqueness must not
   silently change the externally visible validation error.
4. A checkpoint is a consistent snapshot at a committed sequence. Retention
   may remove only older eligible checkpoints, within the same transaction.
5. A future schema is rejected without rewriting or downgrading it. A migration
   is versioned, transactional, restart-safe, and tested with interruption at
   every migration boundary.
6. Store operations preserve current caps, redaction rules, JSON shapes, and
   retention semantics unless a separately reviewed compatibility change
   explicitly updates them.

## Retention and authorized erasure

Product policy: the memory store does not automatically purge records by age.
Do not add a TTL or age-based background deletion without an explicit owner
decision. Existing capacity limits are measured in bytes for journals and usage
logs, in count for checkpoints and finished in-process jobs, and in both count
and characters for stored agent outputs. These are capacity controls, not a
privacy-retention schedule; they may evict older records when a configured
limit is reached.

Authorized project or mission erasure is exposed through the MCP maintenance
flow for the selected runtime store. Both adapters subtract only known usage
attribution; legacy residuals remain explicit. Configured portable automatic
snapshots are rewritten, while manual external backups remain `NOT_VERIFIED`.
Active jobs and leases require manual cancellation/release. SQLite deletion is
transactional, but selection remains opt-in and startup refuses a non-empty
legacy filesystem memory root instead of guessing a migration.

Daily usage schema 3 adds private project/mission totals and maps retained
usage receipts to their project and mission in both the filesystem and SQLite
adapters. `getDailyUsage` does not expose this metadata. New project usage is
attributable; system usage has no project or mission and remains unattributed.
Upgrading older aggregates does not reconstruct provenance. Preserve any
unattributed portion and report it as a residual; do not estimate it or subtract
it from shared totals. Snapshot import validates
the private attribution structure before publication.

Continue adversarial parity tests for legacy unattributed aggregates and
portable snapshots; keep dedicated server-enforced authorization, exact target
confirmation, and manual job/lease resolution. Both adapters must delete the
same categories atomically or fail closed. Keep historical aggregates that
cannot be attributed explicitly marked as such; never subtract estimates.

## SQLite profile and backup rules

SQLite WAL is supported only for local same-host processes on a validated local
filesystem. It is not a multi-host coordination mechanism and must be refused
or documented unsupported on unvalidated network filesystems. Configure and
verify `journal_mode=WAL`, `foreign_keys=ON`, and a bounded `busy_timeout` on
every connection. Use transactions for all invariants above and indexes for
the measured project, mission, event, and usage queries.

### Recommended initial recovery objectives

For the local single-host profile, use these as proposed engineering targets
for logical state corruption or a failed application migration: RPO no worse
than 24 hours, supported by a verified backup no more than 12 hours old, and
RTO no worse than 1 hour to restore into a separate path and pass integrity
inspection for a store up to 256 MiB on a supported local disk. These are
targets selected by Codex under the owner's explicit delegation, not current
guarantees. They do not cover
host or device loss, power-loss behavior, network filesystems, or remotely
distributed profiles. Both supported adapters expose portable snapshots to
the opt-in scheduled verified-backup job, disabled unless
`DZ23_MEMORY_BACKUP_DIR` is set. Its 12-hour cadence is implemented, but RPO
remains unverified until fault injection under a representative running
workload. The SQLite scheduler path has a focused portability test; this does
not establish production recovery guarantees. Three synthetic event-heavy
SQLite runs on Windows x64/Node 26.13.1 used 266,121,216 source bytes; observed
restore, integrity, and store-readiness times were 18,599.075 ms, 27,247.960 ms, and
38,805.882 ms (median 27,247.960 ms). A separate later run recorded in
`MEMORY_STORE_RECOVERY_RTO.json` used 266,174,464 source bytes and measured a
verified backup in 3,327.623 ms and restore/integrity/readiness in 4,512.108 ms.
The corrected-scope run on source SHA `11be1ddb` used the same database size;
backup took 6,116.676 ms and restore/integrity/store-readiness took 7,876.732
ms, including a 7.668 ms bounded project/mission/journal read. It excludes MCP
server startup and HTTP readiness and is not end-to-end service RTO.
The two artifacts describe different synthetic runs/source SHAs; neither is a
cross-platform guarantee or fault-injection RPO measurement. Raw records are
`MEMORY_STORE_RECOVERY_RTO_SAMPLES.json` and
`MEMORY_STORE_RECOVERY_RTO.json`. The recovery gate remains open.
Keep verified backups until the operator removes them; automatic age-based
purging is disabled by the owner's retention decision. Backup storage growth
must be measured before enabling a schedule.

The portable snapshot benchmark's before/after markers verify only the
point-in-time boundary: committed data before export is restored and a later
committed event is excluded. The SQLite RTO benchmark separately exercises
`backupTo` and `restoreBackupTo` with integrity inspection and a store-ready
read. It does not launch the MCP server or measure HTTP readiness. Neither
benchmark is a failure simulation or measures the elapsed RPO window.
RPO measurement requires a running backup cadence plus fault injection and a
representative workload. Continue measuring RTO on each supported target
profile; snapshot import latency alone is not a service RTO.

The deterministic scheduler regression models a verified snapshot at T0, one
failed export at T+12 hours, and a retry after one hour at T+13 hours. It then
advances the model to T+24 hours, writes new state, restores the latest verified
snapshot, and measures an 11-hour recovery-point age. The restored copy includes
the write committed before the T+13 backup and excludes the write committed at
T+24; both outcomes and integrity are asserted. This is a modeled RPO observation
for one missed cadence and one successful retry, using an injected clock and a
synthetic export error. It does not measure elapsed wall-clock behavior, repeated
failures, production workload, or guarantee the delegated RPO in an enabled
deployment. The operational RPO gate remains `NOT_VERIFIED` pending a
representative fault-injection rehearsal with the scheduler configured.

A separate scheduler restart rehearsal launches two fresh Node processes for
both filesystem and SQLite profiles. The first process creates the initial
verified backup and exits; state is then changed while no scheduler process is
running; the restarted process immediately publishes another verified backup,
which restores the intervening write with zero integrity issues. The clock is
advanced synthetically by 24 hours. This proves startup behavior across process
boundaries and recovers modeled state after a scheduler outage; it does not
measure 24 hours of elapsed wall time, a production workload, real storage or
host failure, nor the delegated RPO target. The RPO gate remains
`NOT_VERIFIED`.

An active WAL database must not be backed up by copying only the main `.db`
file. Use SQLite's online backup API or a documented quiesce/checkpoint plus
verified copy procedure. Restore must target a separate directory, run
integrity/schema checks, and prove records and sequence numbers before any
operator switches state directories. Never overwrite the source in-place as
part of a test.

## Runtime and promotion gate

The package currently advertises Node `>=22`. Built-in `node:sqlite` is
available beginning in 22.5, requires `--experimental-sqlite` before 22.13,
and remains stability 1.1 (active development) on Node 22. The project's
validated support floor for the SQLite adapter is Node `22.13`; this does not
raise the package-wide runtime minimum and does not claim that earlier versions
cannot work. Versions 22.5–22.12 need an experimental flag and remain
`NOT_VERIFIED` for this adapter: a Windows probe on 22.5 created the backup
but returned `EBUSY` while cleaning its staging file, and the test harness
intentionally skips SQLite below 22.13. Node 22.13.1 ran the complete SQLite
suite successfully (27/27), and CI covers the current Node 22 line plus 24/26.
The process-termination test covers an uncommitted writer transaction; it does
not simulate OS or power loss. Keep runtime activation explicit and do not
require an experimental flag. A selected SQLite store requires a separate clean
`DZ23_STATE_DIR` when filesystem memory already exists; no automatic migration
is performed.

Promotion requires: complete parity tests; multi-process contention and crash
tests; interrupted migration; synthetic corruption and disk-full behavior;
consistent backup/restore; export/import round-trip; retention and authorized
deletion; memory-repair parity; comparative benchmark on the same synthetic
workload; measured RPO/RTO; clean rollback/reconciliation rehearsal; and an
independent review of the integrated code. Keep filesystem selection and
rollback available until these pass. Unknown cost, lost writes, unsupported
runtime, or an inconclusive restore is a release blocker.

## Evidence and unverified items

- `src/memory.js` currently exposes the methods in the table and stores project
  state, journal, checkpoints, usage and provider state across files.
- The maintenance port removes `memory-repair.js`'s dispatch dependency on
  filesystem paths for both adapters, while the filesystem implementation
  still uses its own path and lock helpers.
- Baseline measurements and exact environments are recorded in the G03 handoff
  in the shared vault; they are synthetic Windows x64 measurements only.
- `DZ23_MEMORY_STORE=sqlite-wal` selects the SQLite v6 adapter in server and CLI
  store construction. Existing filesystem project/daily-usage entries cause a
  configuration error; automatic migration is not implemented. Benchmark,
  cross-process/crash, measured RPO/RTO and rollback gates remain open.
