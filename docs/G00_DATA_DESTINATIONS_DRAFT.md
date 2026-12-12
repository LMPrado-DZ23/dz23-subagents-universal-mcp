# DZ23 data destinations and storage inventory (draft)

Status: source-backed inventory for U20 review; not a complete data-flow audit and not a release approval.

## Scope and counting

This document records destinations directly visible in the inspected source. It does not claim to enumerate every runtime dependency, operating-system artifact, provider retention practice, or user-controlled workspace. U20 candidate rows remain unassessed until applicability, classification, retention, and acceptance are decided against the plan. This inventory does not change the functional progress denominator.

## Observed destinations

| Data / operation | Destination or path | Source evidence | What is verified | Open question |
|---|---|---|---|---|
| Default persistent state | `~/.dz23-subagents` unless `DZ23_STATE_DIR` overrides it | `src/config.js:156` | Config default and override | Platform-specific resolved path and permissions need runtime verification per supported OS. |
| SQLite memory | `<stateDir>/memory.sqlite`; SQLite WAL is required | `src/memory-store-factory.js:27`; `src/sqlite-memory.js:52-54,91` | Source path and WAL requirement | Sidecar files, crash recovery behavior, filesystem and encryption posture need profile-specific evidence. |
| Filesystem-backed memory | configured state directory | `src/memory-store-factory.js:16,20` | Store construction uses state directory | Exact files and data classes require a complete implementation-level schema inventory. |
| Mission coordination leases | `<stateDir>/leases/<project>/<mission>.json` | `src/coordination.js:14-15` | Derived path and explicit lease removal paths | Retention, stale lease cleanup policy, and classification need mapping to requirements. |
| Mission state, journal, usage and checkpoints | `<stateDir>/projects/<project>/missions/<mission>/...`; journal bounded by configured byte limit | `src/memory.js:107,137-145`; `src/journal.js:39-58` | Filesystem layout and journal truncation to newest lines | Per-record classes, export/delete coverage, and retention for state/checkpoints/usage need mapping. |
| Daily usage and provider status | `<stateDir>/usage/daily/` and `<stateDir>/providers/status.json` | `src/memory.js:107,144-145` | Filesystem store layout | Retention and classification require source-specific audit. |
| Routing statistics | `<stateDir>/providers/routing-stats.json`, published via a temporary sibling file | `src/routing-stats.js:150-163` | Persistent path and atomic replacement pattern | Data classes, export/delete coverage, and stale temp cleanup need verification. |
| Cross-process lock metadata | `<stateDir>/**/.lock/owner.json`, with temporary owner files | `src/locks.js:136-169` | Lock directory and owner metadata path | Hostname/PID metadata classification and stale-lock cleanup behavior need policy mapping. |
| Hash-chained audit events | `<root>/audit/events.jsonl`; rotate when over 10 MiB | `src/audit-log.js:8,32-40` | Append path, redaction call, size-triggered rotation | Rotated-file retention, deletion/export behavior, and whether all event fields meet minimization policy remain to verify. |
| Provider CLI request workspace | OS temp directory `dz23-cli-*`, with `last-message.txt`; cleanup in `finally` | `src/cli-providers.js:253-254,268` | Temporary path and cleanup attempt | Crash/power-loss residue and OS temp ACL behavior need verification; provider CLI may also maintain its own external state. |
| Patch validation sandbox | OS temp directory `dz23-sandbox-*`, including a detached repository copy, isolated home and `change.diff`; cleanup in `finally` | `src/sandbox.js:96-107` and cleanup in its `finally` | Temporary destination and cleanup attempt | Crash residue, temp-volume ACLs, and which project content is included need per-profile verification. |
| Backup verification workspace | OS temp directory `dz23-backup-verify-*`; cleanup attempted | `src/memory-backup-scheduler.js:39,59-60` | Temporary verification path | Crash residue and platform-specific permissions need verification. |
| SQLite backup staging and lock metadata | Temporary directory `.dz23-sqlite-copy-*` beside the selected backup destination; per-destination lock metadata under `.dz23-sqlite-copy-locks/<target-hash>/.lock` | `src/sqlite-memory-backup.js` | Staging destination and coordination metadata; staging owner marker contains local PID/host/start timestamps | Crash residue recovery is tested for backup/restore; filesystem ACLs and residual lock metadata handling still need verification. Empty or unattributed staging paths are preserved. |
| Scheduled memory backups | opt-in configured `DZ23_MEMORY_BACKUP_DIR`; scheduled snapshots append, with no age purge in scheduler | `src/config.js:158`; `src/memory-backup-scheduler.js:14,42-57` | Opt-in destination, append behavior and snapshot verification | Authorized erasure rewrites configured snapshots (`src/memory-erasure-backups.js:86-113`); failure recovery and destination access controls need verification. |
| Backup erasure staging | `.erasure-*.partial` and `.dz23-erasure-pending-*.json` in configured backup directory; `dz23-erasure-verify-*` in OS temp | `src/memory-erasure-backups.js:81,86-117` | Temporary/staged destinations used to verify and recover rewrites | Crash recovery, residual temp cleanup, and partial rewrite recovery require verification. |
| External provider requests | Request body sent over HTTP to configured provider endpoint; response bounded and consumed in process | `src/providers.js:168-172` | Local code serializes and sends request body | Provider retention, training/use policy, regional processing and deletion are **NOT_VERIFIED** by repository source. |
| User-requested memory export | caller-selected directory; temp file then publish and byte/integrity verification | `src/cli.js:329-364` | Destination validation and publication flow | User-selected path policy, permissions and filesystem durability vary by platform. |
| Memory restore | caller-supplied snapshot into a new destination; active state is not changed | `src/cli.js:372-391` | Input checks, import verification, separate destination | Whether all imported record classes are covered by U20 classification must be mapped. |
| User project workspace reads | configured/selected workspace roots; canonical path checks | `src/workspace.js:31,40,50,56-73` | Read paths are resolved and checked | Full write surface, excluded files, symlink race behavior, and data sent to each provider require separate evidence. |
| Process logs and metrics | logger defaults to stderr and redacts fields; metrics are process-local | `src/logger.js:6-14`; `src/metrics.js:9-13,68-76` | Default log sink/redaction and in-memory metric scope | Every caller's logged fields and any harness-level capture/retention are not established by these files alone. |

## U20 review actions

1. Map each destination above to a data class and purpose, including provider and harness destinations, with evidence for each adapter/profile. Independent review found the initial inventory omitted mission journal/state, routing statistics, lock metadata, HTTP providers, sandbox temp files and SQLite staging; these are now listed, but the inventory is still not a complete trace of every call path.
2. Specify access controls and encryption expectations for state, backups, exports, temporary workspaces, and user workspaces; verify them on supported operating systems.
3. Define retention separately for state, audit rotation, opt-in backups, exports, temp files, provider-side data, and external logs. The owner's prior decision is no automatic age-based purge for memory history; do not generalize it to every destination without a source decision.
4. Trace project deletion through active state, audit records, scheduled backups, temporary files, exported copies, and provider/harness stores. Existing manual copies outside configured destinations cannot be assumed discoverable.
5. Record which destinations are conditionally applicable and keep unverified provider/harness behavior as `NOT_VERIFIED`.

## Limits

This is a source-location inventory, not an observed filesystem trace, privacy assessment, or proof of deletion. It does not establish encryption at rest, OS ACL correctness, provider data retention, or cleanup after abrupt process termination. No such claim should be counted as verified from this document alone.
