# G00 — Baseline evidence register

Status: **IN_PROGRESS; not frozen and not accepted**
Updated: 2026-12-11

This register records evidence for G00 without treating it as a replacement for
the normative Plan or GOAL. It captures the initial source comparison and the
reproducible baseline currently available. Open items remain visible below.

## Normative source and code checkpoints

| Object | Verified identity | Result |
| --- | --- | --- |
| Plan Master V3.1 | SHA-256 `164A71476F9F1A1C89205BCDC89CF976A56698DF3FA235A729ACB22242905D66` | Normative source of requirements. |
| GOAL Master V3.1 | SHA-256 `981CDB3657F31AA5C49207084E32D1C7F322BFEAF190AEB4E055C3ADB06521DF` | Normative source of execution and state. |
| Official GitHub `main` | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | Clean baseline source commit; package version 4.4.1. |
| User ZIP | `dz23-subagents-universal-mcp-main.zip`, SHA-256 `2102EC93184C31F6D6540EEE2BCE0BA4811E52C207D0A756C377DA07238A94F5` | All 150 file blobs match the Git tree at `main` (150/150). This identifies the ZIP as a snapshot of `main`, not of the later working branch. |
| Latest Git tag | `v4.4.0` -> commit `9b11cb3bad7051b10da4ab2aaba7f4691d1a19b9` | The tagged commit's package version is 4.4.0; no `v4.4.1` tag was present in the local tag inventory. |
| Authorized working branch | `codex/goal-v3.1-g03`, docs SHA `035a203b3940209c462aea495a2ab2daa9f7e2e1`; code checkpoint `66228acb68fa1f084f65b3f2faf7bd594514624a` | `package.json` version 4.4.1. Code CI `48915533021` and docs CI `48915961575` each passed 13/13 on their exact SHAs. |
| npm registry | `npm view @dz23/subagents-universal-mcp version dist-tags --json` -> E404 | `NOT_VERIFIED`: this response does not distinguish a missing package from access restrictions. No publish, tag mutation or registry change was attempted. |

The package/tag mismatch and npm registry result are recorded as unresolved
release-parity risks. README changed on the working branch to describe the
stateless MCP mode, uncertain provider effects, backup/restore commands and the
unverified npm availability. `CHANGELOG.md` has the same Git blob as `main`; it
lists 4.4.1 dated 2026-11-08. The README corrections are documented in the
branch history; they do not establish npm availability or create a matching
Git tag.

## Clean-checkout baseline on `main`

Baseline worktree: detached at `57233db61b4317b9678e217c326d8f7db9fbdb5f`,
initially clean. Environment: Windows x64, Node v26.13.1, npm 11.20.0.

| Check | Result | Interpretation |
| --- | --- | --- |
| `npm ci` | exit 1 (`EUSAGE`: no `package-lock.json`) | The `main` baseline cannot be reproduced through the lockfile-based clean install command because that commit contains no lockfile. The working branch adds one. |
| `npm install --package-lock=false --no-audit --no-fund` | exit 0 | Installed without creating a lockfile. `package.json` declares no npm dependencies, so the run uses Node built-ins; it is not equivalent evidence to a lockfile-pinned install. |
| `npm test` with inherited environment | 292/293 passed; one test failed | `test/advanced.test.js` did not clear inherited `TOGETHER_API_KEY` while testing the `TogetherAIAPI_KEY` alias. The test observed the environment credential instead of its fixture value. No credential value is recorded here. |
| Same failing test with `TOGETHER_API_KEY` removed only from the test process | 1/1 passed | Reproduced and isolated the environment-contamination cause. |
| Full `npm test` with `TOGETHER_API_KEY` removed only from the test process | 293/293 passed, 0 skipped | Baseline suite passes after environment isolation. The working branch has a regression fix that clears/restores both aliases and their credentials in that test. |
| `npm run check` | exit 0; 101 JavaScript files, 0 lint problems | Baseline syntax/lint evidence. |
| `npm run test:contract` | 38/38 passed | Baseline MCP/schema/HTTP/verification contract evidence. |
| `npm run check:release` | PASS, 149 files | Baseline release-file audit. |
| `npm run check:public` | PASS, 150 tracked / 149 listed | Baseline public allowlist audit. |

The main-baseline full test run is therefore reproducible on this environment
after explicitly isolating the inherited variable, but `npm ci` remains
unavailable for this SHA. Do not describe the baseline as lockfile-reproducible.

## Script inventory at `main`

`npm run` listed: `start`, `start:http`, `doctor`, `test`, `test:contract`,
`test:coverage`, `test:gate`, `check`, `check:release`, `check:public`,
`publish:github`, and `check:inspector`. There was no `check:package` script at
this baseline; the later working branch adds a clean package smoke check. The
publication script was not run because publication is not authorized. The
current authorized branch CI independently runs clean package/CLI smoke,
MCP Inspector, native runtime, coverage, platform matrix, contract fixtures
and public audit.

## Initial operating limits and risks

- GOAL V3.1 U17 proposes a starting limit of 2 concurrent workers, delegation
  depth 3, at most 3 attempts per task per cycle, one escalation per level, and
  a deadline specified before each job. These are the normative engineering
  limits; this register does not claim every limit is already enforced by the
  product.
- Incremental paid product spend remains zero without specific authorization;
  unknown cost is not treated as free. The prior external-review ceiling was
  US$0.10, but no paid reviewer call is included in this baseline evidence.
- Local stdio and local multiprocess operation, four operating modes, three
  real clients, and two independent real providers remain mandatory profile
  targets. Their full real interoperability is not proven by this baseline.
- Initial risks: package version 4.4.1 is ahead of latest tag 4.4.0; registry
  existence/access is unknown; `main` has no lockfile; the initial full test
  failure exposed an environment-dependent test; broad branch changes still
  need final integrated-product review.
- No npm publication, tag move, merge to `main`, deploy, or product data
  mutation is authorized by this evidence register.

## Atomic freeze and remaining G00 acceptance

G00 stays open. The current 54-row roll-up is only a provisional row count,
not a frozen atomic denominator. Before freezing, complete the source crosswalk
that preserves all canonical G00–G11/U01–U24 requirements, the 18 acceptance
criteria in Plan §10, the A01–A09 mappings, and H01–H18 scenarios without
double-counting duplicated statements. An initial mapping of Plan §10's 18
criteria now exists in [GOAL_V3.1_18_CRITERIA_CROSSWALK.md](./GOAL_V3.1_18_CRITERIA_CROSSWALK.md);
it is not yet integrated/deduplicated against every atomic G/U/H item. Every
resulting atomic item needs a
stable source-derived ID, exact acceptance text, profile, dependency, owner,
verification, state, evidence and blocker. Resolve the differences among the
historical SHA snapshots in the matrix and V3.2 traceability, record the
selected matrix-candidate SHA, and obtain an independent read-only review of
that exact candidate before freezing it.

The independent G00 crosswalk review found no basis to close G00. It confirmed
that the matrix is not atomic/frozen, the npm result is ambiguous, the clean
lockfile baseline is missing, the script inventory had not been tracked, and
the current evidence is not a whole-project independent review. The script
inventory and first §10 crosswalk have since been recorded; full G/U/H
atomization, deduplication and review of the exact candidate SHA remain open.

## Evidence commands

- `git ls-remote origin refs/heads/main refs/heads/codex/goal-v3.1-g03` -> `main` at 57233db and work branch at 035a203.
- ZIP/Git blob comparison script -> user ZIP SHA above; 150/150 blobs match `main`.
- Baseline worktree commands -> results in the table above; starting and ending tracked worktree status clean.
- `gh run view 48915533021 --json status,conclusion,headSha,jobs` -> success, 13/13, code SHA 66228ac.
- `gh run view 48915961575 --json status,conclusion,headSha,jobs` -> success, 13/13, docs SHA 035a203.
