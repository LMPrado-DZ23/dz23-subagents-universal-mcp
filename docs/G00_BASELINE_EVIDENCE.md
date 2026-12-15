# G00 — Baseline evidence register

Status: **IN_PROGRESS; not frozen and not accepted**
Updated: 2026-12-13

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
| Latest Git tag | annotated tag `v4.4.0` object `9b11cb3bad7051b10da4ab2aaba7f4691d1a19b9` -> commit `85a60eaa6463783200dd063e533df7daf357ab7a` | The peeled commit's package version is 4.4.0; full remote tag inventory has no `v4.4.1` ref. |
| Authorized working branch | `codex/goal-v3.1-g03`, docs SHA `035a203b3940209c462aea495a2ab2daa9f7e2e1`; code checkpoint `66228acb68fa1f084f65b3f2faf7bd594514624a` | `package.json` version 4.4.1. Code CI `48915533021` and docs CI `48915961575` each passed 13/13 on their exact SHAs. |
| npm registry | `npm view @dz23/subagents-universal-mcp version dist-tags --json --registry=https://registry.npmjs.org/` -> E404 | `NOT_VERIFIED`: this response does not distinguish a missing package from access restrictions. No publish, tag mutation or registry change was attempted. |

The package/tag mismatch and npm registry result are recorded as unresolved
release-parity risks. README changed on the working branch to describe the
stateless MCP mode, uncertain provider effects, backup/restore commands and the
unverified npm availability. `CHANGELOG.md` has the same Git blob as `main`; it
lists 4.4.1 dated 2026-11-08. The README corrections are documented in the
branch history; they do not establish npm availability or create a matching
Git tag.

Revalidation on 2026-12-13 confirms the remote `main` remains at the baseline
SHA and tag inventory still ends at v4.4.0. `git ls-remote --tags origin`
distinguishes the annotated tag object (`9b11cb3…`) from the peeled commit
(`85a60ea…`); the latter contains package version 4.4.0. Querying the explicit
public npm registry still yields an E404 whose text allows either missing
package or insufficient permission, so publication/visibility remains
`NOT_VERIFIED`.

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

The independent G00 crosswalk review found no basis to close G00. It confirmed that the matrix is not atomic/frozen, the npm result is ambiguous, and the current evidence is not a whole-project independent review. The script inventory, first §10 crosswalk and a complete clean-clone run of the current working SHA have since been recorded. The original `main` baseline still has no lockfile (`npm ci` fails there); current branch reproducibility does not rewrite that historical result. Full G/U/H atomization, deduplication and review of the exact candidate matrix SHA remain open.

## Evidence commands

- `git ls-remote origin refs/heads/main refs/heads/codex/goal-v3.1-g03` -> `main` at 57233db and work branch at 035a203.
- ZIP/Git blob comparison script -> user ZIP SHA above; 150/150 blobs match `main`.
- Baseline worktree commands -> results in the table above; starting and ending tracked worktree status clean.
- `gh run view 48915533021 --json status,conclusion,headSha,jobs` -> success, 13/13, code SHA 66228ac.
- `gh run view 48915961575 --json status,conclusion,headSha,jobs` -> success, 13/13, docs SHA 035a203.

## Revalidação de fontes e registro npm — 2026-12-12

- `git ls-remote origin refs/heads/main refs/heads/codex/goal-v3.1-g03 refs/tags/v4.4.1` -> `main` permanece `57233db61b4317b9678e217c326d8f7db9fbdb5f`; branch autorizada está em `538eed7fda89dc64b7de38d964e8528ffe55e684`; não há ref remota `v4.4.1`.
- `Get-FileHash C:\Users\lmpra\Downloads\dz23-subagents-universal-mcp-main.zip -Algorithm SHA256` -> `2102EC93184C31F6D6540EEE2BCE0BA4811E52C207D0A756C377DA07238A94F5`, igual ao digest anterior do baseline ZIP.
- `npm view @dz23/subagents-universal-mcp version dist-tags --json` -> E404 em 2026-12-12. Resultado não distingue pacote inexistente de acesso negado; disponibilidade permanece **NOT_VERIFIED**. Nenhuma publicação/tag foi alterada ou tentada.
- `gh run view 48929595071` -> SUCCESS, 13/13, no SHA exato `538eed7fda89dc64b7de38d964e8528ffe55e684`.
- A revisão independente de `V31:P:G00:01–21` foi registrada em `G00_ATOMIZATION_AUDIT_DECISIONS.md`; não foi aceita automaticamente nem altera o denominador.

## Clean clone on the current authorized branch — 2026-12-12

Clean clone path: `C:\Users\lmpra\AppData\Local\Temp\dz23-g00-clean-538eed7`.
`git rev-parse HEAD` -> `538eed7fda89dc64b7de38d964e8528ffe55e684`, equal to
remote branch SHA at clone time.

| Check | Result | Interpretation |
| --- | --- | --- |
| `npm ci` | exit 0; up to date, audited 1 package, 0 vulnerabilities | Current branch has a lockfile and reproduces from a fresh remote clone. |
| `npm test` | 482/482 pass, 0 skipped | Full regression suite on the clean clone. |
| `npm run test:contract` | 46/46 pass | MCP/schema/HTTP/verification contracts on the clean clone. |
| `npm run check` | exit 0; 155 JavaScript files, 0 lint problems | Syntax/lint on the clean clone. |
| `npm run check:package` | PASS v4.4.1, 156 packaged files, clean offline install and CLI help | Package smoke; native runtime payload is intentionally excluded from that package artifact. |
| `npm run check:release` | PASS v4.4.1, 245 files, no matched secret patterns | Release manifest on clean clone. |
| `npm run check:public` | PASS 246 tracked / 245 listed | Public allowlist on clean clone. |

This closes reproducibility for the current branch SHA in the tested Windows
x64/Node v26.13.1 environment. It does not close the original `main` no-lockfile
result, other OS/architecture environments, npm registry availability, matrix
freeze or whole-project independent review. The checked clone is preserved in
local temp storage for inspection.

## CI do checkpoint documental atual — 2026-12-12

- gh run view 48931456475 -> SUCCESS, 13/13 jobs, SHA fc9ca3f5a8697e880687d9c997241cb603ea3609.
- Gates incluem Windows/Linux, Node 22/24/26, MCP Inspector oficial, fixtures de contrato, runtime N-API Linux, prova/build nativo Windows, cobertura e auditoria de arquivos públicos.
- A execução 48931230419 falhou por hash divergente entre CRLF e blobs LF; não é contada como sucesso. O commit atual normalizou arquivos e hashes para LF e o CI seguinte aprovou.
- Isto confirma os gates desse SHA; não fecha G00, não congela denominador e não muda o roll-up provisório de 0/54 completos e 22/54 parciais.

## Reconciliation audit inventory — 2026-12-12

The four candidate tables contain 823 globally unique candidate IDs across 36 parent requirements: 124 + 271 + 249 + 179. This is inventory size only and does not define the functional denominator. Per-candidate machine-readable reports enumerate 699 IDs (271 + 249 + 179); 21 more decisions for G00:01–21 are in the audit table. The remaining 103 IDs in G01/G02/U01–U06 have only thematic review evidence. The original grouped review has since been recovered and expanded into per-ID dispositions; 76 distinct, 24 constraints, 36 conditional, 123 subchecks, 3 aggregates and 9 merges. The raw/normalized digests and limits are in G00_ATOMIZATION_AUDIT_DECISIONS.md. See G00_ATOMIZATION_AUDIT_DECISIONS.md.

- gh run view 48932360318 -> SUCCESS, 13/13 jobs, exact SHA e34a940e92da6181eca99113372fd0365418ee4e; this validates the prior documentation checkpoint only.

## Reconciliation audit inventory — 2026-12-12

The four candidate tables contain 823 globally unique candidate IDs across 36 parent requirements: 124 + 271 + 249 + 179. This is inventory size only and does not define the functional denominator. Machine-readable per-candidate reports now cover 699 IDs (271 + 249 + 179); G00:01–21 have individual decisions in the audit table. The remaining 103 IDs in G01/G02/U01–U06 have only thematic review evidence.

The G03–G05/U07–U12 report expands the independent grouped audit to all 271 IDs: 76 distinct, 24 constraints, 36 conditional, 123 subchecks, 3 aggregate gates and 9 merges. These are source-classification recommendations, not implementation verification or approval. Every entry has evidence NOT_VERIFIED, implementation NOT_ASSESSED and denominator_effect NONE. The exact original grouped review is preserved in a separate raw JSON with its own digest. See G00_ATOMIZATION_AUDIT_DECISIONS.md.

## Correção de estado do inventário — 2026-12-12

As notas acima que dizem haver decisões por máquina para 699 IDs e somente decisão temática para 103 estão superadas. O relatório independente do primeiro lote agora contém decisões por ID para 124/124 registros: `DZ23_AUDITORIA_ATOMIZACAO_G00_G02_U01_U06.json`, SHA-256 `e1c4dad556a8abcf94caa295f78f09b240a3acf3c7149d8ddce837c53d23d5ad`. Os quatro relatórios cobrem decisões de classificação para 823/823 candidatos. São recomendações de classificação, não aprovação de requisito nem evidência de implementação; G00 segue aberto até a reconciliação normativa e freeze.

EVIDENCE: validação JSON e comparação dos IDs dos drafts -> 124/124 primeiro lote; os quatro lotes totalizam 823 IDs únicos (docs/G00_ATOMIZATION_AUDIT_DECISIONS.md).

## Revalidação de proveniência dos masters — 2026-12-13

Os hashes locais do Plan e do GOAL Master foram recalculados antes da continuidade da auditoria G00; ambos correspondem à tabela de proveniência acima.

EVIDENCE: `Get-FileHash -Algorithm SHA256` -> Plan `164A71476F9F1A1C89205BCDC89CF976A56698DF3FA235A729ACB22242905D66`; GOAL `981CDB3657F31AA5C49207084E32D1C7F322BFEAF190AEB4E055C3ADB06521DF` (match).

## G00 continuation — raw merge targets and current documentary CI — 2026-12-13

- The source JSON inventories contain 823 IDs; current Markdown drafts contain 829 unique IDs after six local G00 additions. These are candidate inventories, not the functional denominator.
- The 87 `MERGE_DUPLICATE` records remain `NOT_VERIFIED`. Twelve have explicit or context-normalized candidate targets; 75 source links remain without exact/normalizable targets. Six further G07/U14 and G08/U09 crosswalk pairs are analytical candidates only.
- Independent read-only triage of raw U14/U15/U17/U21 links found no canonical target IDs. Broad section/group references do not select an atom. No merges or requirement promotions were made.
- Commit `99eba80dfee5705c127a0b94048027d8012be243`; GitHub Actions run `49074199437` -> SUCCESS, 13/13 jobs, exact SHA. Local release/public checks passed (293 allowlisted; 294 tracked/293 listed).
- G00 remains open: full G/U/§10/A/H reconciliation, semantic disposition, atomic matrix freeze, and independent review of that exact matrix are still required. Functional roll-up is 0/54 verified, 23 partial, 31 pending; provisional denominator; `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49074199437 --json status,conclusion,headSha,jobs` -> completed/success, 13 jobs, exact SHA; `npm run check:release` -> PASS/293; `npm run check:public` -> PASS/294 tracked/293 listed; `git diff --check` -> PASS before commit.

## Baseline decision and clean-checkout reproduction — 2026-12-14

- **Baseline for comparison is fixed to the public source snapshot `origin/main@57233db61b4317b9678e217c326d8f7db9fbdb5f`.** The supplied ZIP matches 150/150 blobs in that Git tree. The working candidate is measured separately at `codex/goal-v3.1-g03@d70d97598184c42e52249fc7845c8815cbc73ac0`. The v4.4.0 tag and ambiguous npm E404 remain distribution-parity findings; neither changes which source snapshot is the baseline. This does not choose or approve a future release SHA.
- Recreated a detached clean worktree at the baseline SHA on Windows x64, Node v26.13.1/npm 11.20.0. The source commit has no tracked lockfile. For a clean-install experiment only, generated an offline lockfile from its zero-dependency `package.json`, SHA-256 `C2899084902DAD4597B314746F5A5021103A18C9BA28483F559EF7CC134D0BD6`; it remains untracked in the separate baseline worktree and is not part of the baseline commit. `npm ci --ignore-scripts --no-audit --no-fund --offline` passed.
- `npm test` on the baseline with inherited `TOGETHER_API_KEY` removed from the test process: 293 tests, 288 pass, 3 fail, 1 cancelled, 1 skipped. The failure/cancellation cases were graceful-shutdown fetch socket closure, installation subprocess timeout at 10 s, concurrent-reader timeout at 60 s, and transient-rename expectation mismatch; Node reports the reader timeout as cancelled. Focused reruns passed graceful shutdown, env precedence, and rename retry; the concurrent-reader case again exceeded 60 s.
- On the **candidate branch** `d70d975`, a direct reproduction of the same 60 mission updates + 60 usage records and four readers completed in 185,711 ms with 60 usage calls, sequence 60, cost 0.06, and four read cycles; reads completed only after the queued writes. The branch's focused test also exceeded its 60 s limit locally, while its exact-SHA Windows CI job passed. This records local contention/latency without asserting a deadlock or hiding it by extending the test timeout.
- Candidate branch CI `49276526927` completed SUCCESS, 19/19 jobs, exact SHA `d70d97598184c42e52249fc7845c8815cbc73ac0`; Windows Node 22/24/26 test jobs and native workspace proof all passed. This is candidate-branch CI evidence, not a rewrite of the historical baseline result or full G00 acceptance.
- Baseline decision G00:07 is now explicit. G00:08 remains partial because the historical source has no tracked lockfile and the full baseline run did not pass cleanly on this local environment. No requirement or parent was promoted; G00 freeze and denominator remain open.

EVIDENCE: `git worktree add --detach ... 57233db61b4317b9678e217c326d8f7db9fbdb5f` -> clean baseline SHA; `npm install --package-lock-only --ignore-scripts --no-audit --no-fund --offline` -> exit 0; `npm ci --ignore-scripts --no-audit --no-fund --offline` -> exit 0; `npm test` -> exit 1, counts above; focused baseline `node --test --test-name-pattern=...` -> 3 pass/1 timeout; candidate direct stress reproduction -> exit 0, 185,711 ms and expected final state; GitHub run `49276526927` -> SUCCESS 19/19 exact candidate SHA. The external trial lockfile remains outside the candidate repository.

## Rechecagem de baseline do candidato e CI — 2026-12-15

- Fonte de comparação continua discriminada por finalidade: `origin/main@57233db61b4317b9678e217c326d8f7db9fbdb5f` é a base upstream; `codex/goal-v3.1-g03@148490cbfe11908c073cd1c13fab70a2c0a080e9` é o candidato de trabalho autorizado; o checkout estava limpo na captura. O tamanho do diff acumulado não é medida de progresso nem aceite de requisito.
- `origin/main` e candidato declaram `4.4.1`; o candidato tem `package-lock.json` de 10,816 bytes, enquanto a base upstream não tem esse arquivo. A tag anotada mais recente continua `v4.4.0` (commit descascado `85a60eaa...`, package `4.4.0`) e o GitHub segue marcando-a como Latest. O npm público retorna E404 cuja mensagem também cobre falta de permissão; presença/privacidade do pacote permanece NOT_VERIFIED.
- O artefato ZIP local ainda existe e o inventário anterior verificou 150/150 blobs contra a base `origin/main`; ele não é o candidato atual e não comprova correspondência com a tag ou pacote publicado.
- CI do commit funcional `25e37100815c09335cfd0a513cd63cdb82607808`, run `49597237015`, concluiu `completed/success` após a matriz configurada. O commit documental `148490cbfe11908c073cd1c13fab70a2c0a080e9` também concluiu `completed/success` no run exato `49599576918`.
- No SHA funcional anterior, `npm test` registrou 775 PASS/12 SKIP/0 FAIL, `npm run check` (198 JS/0 lint), `check:release`, `check:public`, `check:package` PASS e CI success. Esses resultados não substituem o run remoto exato do SHA documental.

EVIDENCE: `git rev-parse HEAD` -> `148490cbfe11908c073cd1c13fab70a2c0a080e9`; `git rev-parse origin/main` -> `57233db61b4317b9678e217c326d8f7db9fbdb5f`; `git status --short` -> limpo antes do apêndice; `Get-Item package-lock.json` -> 10,816 bytes; `npm --version` -> 11.20.0; `node --version` -> v26.13.1; `npm view @dz23/subagents-universal-mcp version --registry https://registry.npmjs.org` -> E404 ambíguo; `gh release list --limit 10` -> Latest `v4.4.0`; `gh run view 49597237015` -> success, SHA funcional exato; `gh run view 49599576918 --json status,conclusion,headSha` -> completed/success, SHA documental exato. Nenhuma tag, release, publicação ou deploy foi alterado.

## Revalidação de proveniência G00 — 2026-12-15

- `scripts/verify-g00-atomization-parity.mjs` executado contra as quatro fontes JSON externas -> `G00_ATOMIZATION_PARITY=PASS source_ids=823 missing=0 unexpected=0 recommendation_mismatches=0 schemas=4 remaining_candidates=86`, exit 0. Confirma IDs, schemas e paridade do campo de classificação com os drafts; não confirma semântica, aplicabilidade, completude normativa nem denominador.
- `scripts/verify-g00-plan10-ledger.mjs` executado contra o arquivo exato do Plano Master -> `G00_PLAN10_LEDGER=PASS source_items=18 ledger_items=18`, SHA-256 integral da fonte `164a71476f9f1a1c89205bcdc89cf976a56698df3fa235a729acb22242905d66`, zero divergência de texto/hash, exit 0. Isso verifica proveniência textual dos 18 critérios; não aprova seus backlinks semânticos.
- `docs/G00_CANONICAL_ATOMIZATION_RULES_DRAFT.md` continua rotulado `DRAFT / NOT FROZEN / NOT INDEPENDENTLY APPROVED`. O documento registra exigência de reconciliação por cláusula, comparação campo a campo de merges, backlinks individuais §10, cobertura V3.2 A/H, completude por perfil e auditoria independente dos hashes finais. O inventário de 823 recomendações, inclusive os 87 `MERGE_DUPLICATE`, não substitui esses passos; nenhum merge foi aceito aqui.
- A revisão independente da versão exata da matriz candidata e das atomizações integrais não foi concluída nesta atualização. G00 segue aberto e o denominador/percentual oficial continua `NOT_VERIFIED`; nenhum requisito foi promovido.

EVIDENCE: `node scripts/verify-g00-atomization-parity.mjs 'C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs'` -> exit 0, 823 source IDs, 0 missing/unexpected/recommendation mismatches, 4 schemas, 86 remaining candidates; `node scripts/verify-g00-plan10-ledger.mjs 'C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\DZ23_PLANO_MASTER_V3.1_HARNESS_AGNOSTIC_10_DE_10.txt'` -> exit 0, 18/18, source SHA listed, zero line/hash mismatches; method status inspected in `docs/G00_CANONICAL_ATOMIZATION_RULES_DRAFT.md`; no denominator or functional status change.
