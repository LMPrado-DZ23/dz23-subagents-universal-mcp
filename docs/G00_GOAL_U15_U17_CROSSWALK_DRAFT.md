# G00 — crosswalk GOAL MASTER para U15/U17 (rascunho)

Status: **draft de reconciliação; não é matriz canônica e não fecha G00/U15/U17.** O Plano liga explicitamente G00 a U15/U17, e o GOAL MASTER define os registros, estados, orçamento, checkpoints e gates. As linhas abaixo conservam os requisitos normativos sem assumir que o artefato documental prove execução.

## Fontes e proveniência

- Plan Master V3.1: U15 §4, linhas 73–74; U17 §4, linhas 79–80.
- GOAL Master V3.1: §5 linhas 22–24 (estado, campos e limites); §6 linhas 27–29 (gates e execução); §8 linhas 34–35 (artefatos e handoff); §9 linha 38 (métrica); §10 linhas 41–42 (entrega e retomada).
- Hashes das duas cópias foram revalidados localmente em 2026-12-13 e correspondem a `docs/G00_BASELINE_EVIDENCE.md`.
- Candidatos `V31:P:*` e relatórios 823 são insumos de auditoria, não obrigações aceitas nem denominador.

## Crosswalk candidato

| Fonte e obrigação | Artefato/evidência atual relacionada | Estado de cobertura | Próxima prova/critério proposto |
|---|---|---|---|
| Plan G00; GOAL §5 L22: inventariar Git, untracked, versões, stack, ferramentas, credenciais por nome, permissões e limites | `docs/G00_BASELINE_EVIDENCE.md` e snapshot de status têm parte do baseline; não incluem inventário completo por cada perfil/ambiente | PARTIAL / NOT_VERIFIED no gate completo | Reproduzir inventário em checkout limpo; valores secretos nunca lidos/impressos; registrar só nomes de variáveis, versões, comando, exit code e SHA; apontar todos os itens ausentes |
| GOAL §5 L22: registrar REQUIREMENTS/TASKS/DECISIONS/CAPABILITIES/TEST_RESULTS/BLOCKERS/CHECKPOINT/RELEASE_MATRIX; campos e estados por requisito | Matrix, status, drafts G00 e memória compartilhada cobrem subconjuntos; drafts ainda têm UNKNOWN e sem aceitar átomos | NOT_VERIFIED | Cruzar cada campo obrigatório por requisito e localizar o artefato único que o mantém; evidenciar órfãos, duplicação, status fora do enum e campo desconhecido sem justificativa |
| GOAL §5 L23–24: limites de tempo/tokens/custo/concurrency/retries/escalation e defaults | Mission limits, past decisions and code config are separate partial evidence; cost ceilings sometimes have unknown provider estimates | PARTIAL / NOT_VERIFIED | Por job, registrar deadline/tokens/custo/concorrência antes do dispatch; provar tentativas acumuladas, uma escalada por nível, sem reset artificial; unknown cost fail-closed; nunca inferir custo zero |
| Plan U15 L74: eventos com mission/task/job/harness/provider/model/trace/SHA/epoch/state sem segredos | Logger, usage, mission records and audit sinks exist; no single cross-sink schema acceptance is frozen here | NOT_VERIFIED | Inventory every event sink and its schema; synthesize a canary; verify required IDs and redaction at writer and export for filesystem/SQLite/HTTP/MCP/CLI |
| Plan U15 L74: registro de decisão, autor, revisão, efeito, custo conhecido e evidência | Checkpoints, audit and provider-call ledger store portions, not a complete end-to-end decision record for every workflow | PARTIAL / NOT_VERIFIED | Seed a real task; follow proposal→executor→review→effect→cost/evidence and confirm actor separation, known/unknown fields and immutable correlation on the integrated SHA |
| Plan U15 L74: métricas por harness/provider sem misturar dados privados | Usage/health metrics exist, but full harness/provider cross-cut and privacy proof not established | NOT_VERIFIED | Define allowed labels, cardinality and privacy; query fixture data for two harnesses/projects and prove no cross-project or secret exposure |
| Plan U15 L74: redaction desde G00 e canários sintéticos | Multiple redaction tests and docs exist; not a complete sink inventory | PARTIAL | Enumerate every sink and field, seed synthetic secrets/PII, and assert absence in results, errors, logs, traces, exports, package artifacts and temporary files |
| Plan U15 L74: runbooks for provider loss, harness switch, corruption, stalled queue, quota, rollback and incident | Operational and recovery docs exist as separate topics | PARTIAL / NOT_VERIFIED | Map each named incident to an executable runbook with preconditions, command, expected outcome, owner, evidence and rollback; rehearse without production data |
| Plan U15 L74: define retention/export; backup consistent and restore measured; logs not sole state source | Existing store backup, retention decisions and measured synthetic RTO evidence cover pieces; event/store retention parity and RPO evidence remain open | PARTIAL / NOT_VERIFIED | Map each store/event class to owner, retention, export, erase and backup semantics; rehearse restore/corruption; prove state remains reconstructible from authoritative store rather than logs |
| GOAL §6 L27–28: per-gate lifecycle, independent read-only audit, fix/retest/integrate exact SHA | CI and some read-only reviews exist; current G00 matrix and full final scope are not independently accepted | PARTIAL / NOT_VERIFIED | For each slice, predeclare acceptance/check, review exact integrated SHA read-only, record findings and retest; author self-review must not satisfy independence |
| GOAL §6 L29: G00 maps U17/U15; continue independent work during local blockers | Status and handoffs record some active/blocked tasks; full requirement dependency graph remains draft | PARTIAL / NOT_VERIFIED | Map each blocker to affected dependents; demonstrate eligible independent tasks continue; no whole-mission freeze due to a localized external blocker |
| GOAL §9 L38: progress = required VERIFIED / total required, including blocked; no reclassification to inflate | `GOAL_PROGRESS_STATUS.md` now distinguishes verified, partial, pending and says denominator provisional | PARTIAL / NOT_VERIFIED | Freeze an atomic, owner-reviewed denominator only after G00; derive numerator from statuses with exact acceptance evidence; until then report the 54-row provisional roll-up, `0 VERIFIED`, not 42.6% as functional completion |
| GOAL §10 L41–42: final report includes SHA, profile, PASS/FAIL/BLOCKED, commands, exit codes, costs, risks, decisions, preserved functions, owner/action and next command | Handoffs and progress files contain some fields; not a release-final report and not tied to artifact SHA | NOT_VERIFIED | Generate a final report from a release candidate and independently reconcile each field with the integrated SHA and artifact; do not mark completion from this draft |

## Limites e decisões em aberto

- A tabela é um source-to-evidence crosswalk, não uma declaração de implementation state or acceptance.
- U15 and U17 are cross-cutting; do not count their same evidence twice unless it proves distinct acceptance propositions.
- Numeric thresholds undefined by the source stay `UNKNOWN` until measured and decided; do not invent a quality, RPO/RTO, cost or retention target.
- The 54 parent/H roll-up is provisional. This document adds no rows to it.

EVIDENCE: `Get-FileHash -Algorithm SHA256` on Plan and GOAL masters -> hashes match `docs/G00_BASELINE_EVIDENCE.md`; line-level crosswalk -> Plan U15/U17 and GOAL §§5/6/8/9/10 mapped above; no requirement promoted.
