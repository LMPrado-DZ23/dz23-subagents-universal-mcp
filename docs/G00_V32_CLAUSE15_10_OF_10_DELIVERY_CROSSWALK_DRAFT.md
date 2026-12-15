# V3.2 §15 — critério de 10/10 e entrega (rascunho G00)

Status: **crosswalk analítico; não é decisão de release nem avaliação de nota.** Esta seção traduz as obrigações explícitas do §15 para candidatos existentes do Plano V3.1 e dos artefatos de rastreabilidade. Não cria requisitos canônicos, não aprova a matriz atômica e não altera denominador/status.

## Fontes

- `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, §15, linhas 47–48.
- Plano V3.1: `STATE/PLAN_MASTER_V3.1.txt` (SHA-256 `164A71476F9F1A1C89205BCDC89CF976A56698DF3FA235A729ACB22242905D66`; cópia byte-idêntica ao arquivo de outputs do usuário); G11 linha 28, U18 linhas 82–83, critérios/aceite linhas 97–98.
- GOAL V3.1: `STATE/GOAL_MASTER_V3.1.txt` (SHA-256 `981CDB3657F31AA5C49207084E32D1C7F322BFEAF190AEB4E055C3ADB06521DF`; cópia byte-idêntica ao arquivo de outputs do usuário); condição de parada linhas 10–12, limite de autorização linhas 14–24, perfis/permissões linhas 15 e 40–42.
- Inventários atômicos candidatos ainda em rascunho: `G00_ATOMS_G00_G02_U01_U06_DRAFT.md` para U02; `G00_ATOMS_G03_G05_U07_U12_DRAFT.md` para G03/U12; `G00_ATOMS_G06_G08_U13_U18_DRAFT.md` para U14/U17/U18; `G00_ATOMS_G09_G11_U19_U24_DRAFT.md` para G10/G11. A/H links estão em `GOAL_V3.2_ADENDUM_TRACEABILITY.md` e `GOAL_V3.2_A_H_CROSSWALK_DRAFT.md`. Parent links continuam candidatos, não equivalências aprovadas.

## Crosswalk de obrigações

| §15 obligation | Candidate links (not approved) | V3.1 overlap | Observable acceptance evidence | Status / boundary |
|---|---|---|---|---|
| All mandatory full-profile requirements and prior gates pass; no known critical/high unresolved failure, mandatory blocker, or critical regression | `U18`; `G11`; `H11`, `H17`; `A09` | G11 requires integrated final checks and independent adversarial review; U18 requires all applicable requirements verified. | Frozen profile and atomic denominator; each required G/U/H row linked to implementation, positive/negative checks, integrated SHA and final artifact; severity disposition and independent review recorded. | `NOT_VERIFIED`; a green CI or a 10/10 label is insufficient. |
| Define benchmark criteria before running; do not tune criteria after observing results | `U14`; `G10`; `H16`; §15 clause itself | U14 names benchmark, golden set, holdout and promotion; G10 requires baseline and comparable measurements. | Dated/versioned protocol, task set, environment, budget, metric formulas, sampling and thresholds committed before measurements; raw results retained; any protocol change is versioned and rerun. | `NOT_VERIFIED`; the crosswalk cannot choose missing numeric thresholds for the owner. |
| Score plan quality, implementation quality and release readiness separately | `U18`; `G10`; `G11`; §15 | U18 and Plan §7 define separate rubrics/gates; G11 is the release homologation gate. | Three independent scorecards with frozen weights and evidence; critical requirements still block promotion irrespective of a weighted score. | `PARTIAL SOURCE COVERAGE`; exact scorecard and weights must be reconciled to the normative rubrics before execution. |
| If access, credential, quota, hardware, license or permission prevents mandatory H, record `BLOCKED_BY_EXTERNAL_DEPENDENCY` with evidence and minimal owner action; never claim 10/10 | V3.2 §14, line 45 (per-H evidence fields); V3.2 §15, line 48 (external blockers, 10/10, partial profiles, deliverables, authorization and continuation) | U18 expressly separates external blocks from readiness; the V3.2 source explicitly says blocked mandatory H prevents a 10/10 claim and requires the evidence/action while continuing independent tasks. | Per requirement: named missing capability (never secret value), attempted command/result, external owner, minimum unblock action, affected dependents; independent work continues. | `NOT_VERIFIED`; do not turn a blocked row into pass or remove it from denominator. |
| A partial-profile delivery must be explicit and cannot replace the complete-profile objective | `U02`; `U18`; `H01`–`H18`; profile decisions in GOAL | U02 requires compatibility per operation and truthful statuses; U18 defines universal gate. H02 requires real Claude Code→Gemini CLI and Claude Code→Qwen Code tasks with verifiable results. H03 requires Codex→independent runtime, another compatible host→DZ23, and at least three real hosts plus three real runtimes for the full profile, including Gemini and Qwen. | Profile manifest names included/excluded surfaces and reasons; compatibility statuses reflect actual evidence; record each H02/H03 pair, auth/version/platform/SHA and observed result; full profile remains the goal until all required gates pass. | `NOT_VERIFIED`; profile narrowing requires an owner decision if it changes agreed scope. |
| Deliver integrated code, traceable commits, installable artifact, compatibility matrix, PT/EN docs, host guides, evidence, security report, benchmark, migration/rollback, limitations and blockers | `U12`; `U17`; `U18`; `G03`, `G09`–`G11`; `H01`, `H12`, `H15`, `H17` | U18 enumerates universal artifacts; related gates cover package, docs, recovery and audit. | Release-candidate manifest binds source SHA to artifact hash; artifact installs cleanly; PT/EN and per-host docs match actual matrix; reports link test commands/results, residual risks, rollback and blockers. | `PARTIAL SOURCE COVERAGE`; artifact/reports and their crosslinks remain unverified until final integrated candidate. |
| No npm publication, deploy, force push or cost without authorization; preserve checkpoint and exact resume instruction at session limit | GOAL §§2–3, 10; `U17`; `U18` | GOAL and U17 preserve permission boundaries, checkpointing and resumption. | Git/registry/deploy and billing state inspected; only authorized branch operation occurs; checkpoint records phase, SHA, exact next command and verification. | `SOURCE-EXPLICIT`; current work remains on authorized work branch; external actions are outside this crosswalk. |
| Continue until gates pass or no independent task can advance; do not stop after a report | GOAL §§2, 10; `U17`; `G00`–`G11` | GOAL requires continuing independent work despite localized blocks. | Active-task ledger shows dependencies and runnable items; when stopped by external blockage, demonstrate no independent authorized task remains. | `NOT_VERIFIED`; a session boundary is not completion and does not close the goal. |

### §15 entrega — checklist de rastreabilidade por artefato

Esta decomposição mantém os itens da obrigação composta; não adiciona requisitos canônicos nem conta cada artefato como produto funcional independente. Cada linha exige caminho/hash/estado no SHA candidato e inspeção do artefato final.

| Entregável explícito do §15 | Vínculo candidato (não aprovado) | Evidência de aceite necessária no release candidate | Estado |
|---|---|---|---|
| Código integrado e commits rastreáveis | G00/G11; A09 | HEAD/branch/ancestry e commits listados; diff integrado associado ao checkpoint e manifesto do candidato. | NOT_VERIFIED |
| Artefato instalável | U12; G09; H01 | Hash, instalação limpa nos OS declarados, CLI/MCP smoke, upgrade e remoção/rollback conforme perfil. | NOT_VERIFIED |
| Matriz de compatibilidade | U02/U13/U16/U18; G01/G09; H02/H03/H13 | Host/runtime/provider × operação × transporte × OS/arquitetura × modo, com versão, autorização, estado e evidência real/fixture explícitos. | NOT_VERIFIED |
| Documentação PT/EN e guia por host | U12/U18; G09 | Inventário documental, traduções sincronizadas e comandos/limites comparados ao comportamento instalado por perfil. | NOT_VERIFIED |
| Evidências e relatório de segurança | U10/U18/U20/U21; G02/G11; H11/H17 | Bundle redigido vinculado a SHA/artefato, threat model, testes positivos/negativos, findings e resolução/restrição residual. | NOT_VERIFIED |
| Benchmarks | U14/U24; G07/G10; H16 | Protocolo, tarefas, métricas, orçamento e limiares congelados antes da coleta; dados brutos comparáveis e limitações. | NOT_VERIFIED |
| Migração e rollback | U05/U20/U23; G03/G06/G10; H01/H12 | Versões, dados/config antes/depois, falha de publicação, backup/restore e rollback reproduzidos em cópia autorizada. | NOT_VERIFIED |
| Limitações e bloqueios externos | U02/U13/U18/U17; G00/G11; H01–H18 | Registro por obrigação com status real, dependência/capacidade faltante, tentativa, responsável e ação mínima; bloqueio não reduz denominador. | NOT_VERIFIED |

Nenhum artefato foi aceito por esta tabela; ela é somente um checklist de verificação para compor ao SHA final.

## Reconciliation notes

1. §15's “10/10” is a release/acceptance condition, not an independent claim that a certain number of checks or CI jobs yields 100%.
2. `U18` is the closest explicit V3.1 parent, but does not subsume every §15 obligation: G11, G10/U14, H scenarios and GOAL execution limits remain separately traceable.
3. A01–A09 organize implementation and homologation work; they are not additional canonical requirements and do not replace G00–G11/U01–U24.
4. H01–H18 are scenarios; recording their existence or mapping does not make them passed. A blocked mandatory scenario remains in the applicable denominator.
5. This document does not authorize changing the full-profile target, altering benchmark thresholds after measurement, publishing, deployment or spend.

## Decision required before G00 freeze

- Reconcile the rubric in Plan §7 with §15's separate plan/code/release scoring language; preserve critical gate overrides.
- Decide and document the release profile/platform matrix from the actual product and owner-approved scope. Do not infer exclusions from missing credentials or current CI coverage.
- Freeze benchmark protocol and thresholds before any benchmark run; missing numeric targets remain `NOT_VERIFIED`, not invented here.
- Review the candidate links atom-by-atom against the four draft inventories, then incorporate accepted relationships into one canonical atomic matrix only after independent review.

EVIDENCE: direct comparison of V3.2 §15 lines 47–48, Plan V3.1 G11 line 28/U18 lines 82–83 and acceptance rubric lines 97–98, and GOAL V3.1 §§2–3/10. This is a documentary crosswalk only; it does not verify runtime behavior, score the product, approve links, close G00, or change the 54-row status roll-up.
