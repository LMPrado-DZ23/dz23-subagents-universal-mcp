# G00 — GOAL MASTER V3.1 §§5–10 crosswalk (draft)

**Status:** `DRAFT / TRACEABILITY ONLY / NOT CANONICAL / NO ACCEPTANCE / NO IMPLEMENTATION STATUS CHANGE`

## Scope and method

This artifact compares only the exact normative text in `STATE/GOAL_MASTER_V3.1.txt` §§5–10 with the current Plan/GOAL candidate matrices and recorded G00 audit decisions. It inventories independently verifiable outcomes; atom labels below are local locators for this draft, not canonical requirement IDs, denominator units, or status changes. Repeated source obligations are retained even when a Plan criterion looks similar. A candidate link means topical or partial relation only unless explicitly established by the normative source; it never means equivalence or acceptance.

The source text is quoted verbatim below, including punctuation. Source line hashes are SHA-256 over each exact line's UTF-8 bytes after Unicode NFC normalization, excluding line terminators. Whole source file SHA-256: `981CDB3657F31AA5C49207084E32D1C7F322BFEAF190AEB4E055C3ADB06521DF`.

### Deterministic source inventory

| Section | Source line(s) | Exact normative source lines | Line count | Line-hash manifest |
|---|---:|---:|---:|---|
| §5 | 22–24 | 3 | 3 | `89AF81E120F3ADE7B40679ED273090D7DECECBACB826540F8BB1DE7299ACCE50`; `FA103EBA3C3DD739E28C84E9FB354702C6161AC527045D9CFFB00F48C44DA551`; `D8778133D69D7BB06C283172BD2475BB5FC169223CD41E5FF2841432AB9CF768` |
| §6 | 27–29 | 3 | 3 | `26B293DD4B71C2218A9643ACBF017F22192BD75824C6EDE95B5563392FAA1AB4`; `80F66D5BE3C20941FD153621F7F9EE47EA472BF1ED19686906B17973FDD08210`; `DA23E3A73BEB6C62E22EC9455F30A89C13BCE350ECAD73DE00B26EDA70560E64` |
| §7 | 32 | 1 | 1 | `474299B0ABE167480A06ECBB4579B683A222803905043E4267755CFD0377DC41` |
| §8 | 35 | 1 | 1 | `CDFA0F0D69E37BD747679FCF9124F6CD69D2236E4968D80D0727DCCE1F9CBECB` |
| §9 | 38 | 1 | 1 | `099C5CF1A5DB594799B3059B0C7F656A84177B701CB9DB672402A3C6E0E30697` |
| §10 | 41–42 | 2 | 2 | `1149B572847A4A912BDD13DEC1551CB50DEC26DE3B3E48FD84F16A7FEE2BA64E`; `02D6E68F5617ED38EEE38A597890C30FA3953FDBF2E1BDF7E8B18EF9224FD0D9` |
| **Total** | **22–42 (selected normative lines)** | **11** | **11** | Ordered manifest SHA-256 (UTF-8 of `line-number SP uppercase-line-hash LF` records, ascending line order): `11C8C1D04A5E049A530012BE045D2F43C4AB7AF24F37A963C366409B2928E6B8` |

The numbered items in §§5–10 are the six section numbers (5, 6, 7, 8, 9, 10). Source paragraphs also contain enumerations, semicolon-separated obligations, and named fields; these are decomposed below without treating the draft atom count as a denominator. Every normative body line is represented in the source register and every numbered section is represented. No non-normative heading text is treated as an obligation.

## §5 — Controle e estado

### Source §5, line 22 — SHA-256 `89AF81E120F3ADE7B40679ED273090D7DECECBACB826540F8BB1DE7299ACCE50`

> Inventarie Git, arquivos não rastreados, versões, stack, ferramentas, testes, credenciais disponíveis sem imprimir valores, permissões e limites. Não sobrescreva alterações do dono. Registre estado em diretório de evidências sanitizadas, sem segredos: REQUIREMENTS, TASKS, DECISIONS, CAPABILITIES, TEST_RESULTS, BLOCKERS, CHECKPOINT, RELEASE_MATRIX. Use IDs estáveis R/G/T; cada requisito tem origem, perfil, prioridade, dependências, dono, estimativa, risco, teste, evidência, rollback e estado. Estados de requisito: NOT_STARTED, IN_PROGRESS, VERIFIED, FAILED, BLOCKED, NOT_APPLICABLE (justificado e aprovado quando altera escopo). TaskState lógico separado de JobState de execução. Defina transições e invariantes antes de persistir. Atualize checkpoint após cada tarefa e integração. Registre comando, exit code, ambiente, SHA, data e artefato; não registre conteúdo sensível.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G56-01 | Inventory Git state. | Each repository/worktree in scope. | Inventory Git. | Candidate: G00, U18; relevant to baseline and evidence provenance, not full inventory equivalence. | Actual inventory and scope completeness NOT_VERIFIED. |
| G56-02 | Inventory untracked files. | Each repository/worktree in scope. | Inventory untracked files. | Candidate: G00/U18; Plan10-02 only clean baseline related. | Collection and treatment of owner files NOT_VERIFIED. |
| G56-03 | Inventory versions. | Components/tools in scope. | Inventory versions. | Candidate: G00/G09/U02/U19; Plan10-03/.18 related to compatibility claims only. | Version inventory and completeness NOT_VERIFIED. |
| G56-04 | Inventory stack. | Project in scope. | Inventory stack. | Candidate: G00/U01; thematic relation only. | Actual stack map NOT_VERIFIED. |
| G56-05 | Inventory tools. | Tools discoverable in authorized environment. | Inventory tools. | Candidate: G00/G09/U02/U09; Plan10-03 related to clients/contracts, not tool inventory equivalence. | Tool inventory and observed capabilities NOT_VERIFIED. |
| G56-06 | Inventory tests. | Test suites present/in scope. | Inventory tests. | Candidate: G00/G07/U18; Plan10-02/.03/.17 related but do not prove inventory. | Test inventory NOT_VERIFIED. |
| G56-07 | Inventory credential availability without printing credential values. | Credentials encountered; do not disclose values. | Inventory availability, omit values. | Candidate: G02/U10/U20; Plan10-13 relates to non-disclosure but is not the same inventory obligation. | Availability record, redaction and output review NOT_VERIFIED. |
| G56-08 | Inventory permissions. | Applicable identities/tools. | Inventory permissions. | Candidate: G02/U04/U10; Plan10-04 related to server identity/authorization. | Effective permission inventory NOT_VERIFIED. |
| G56-09 | Inventory limits. | Applicable tools, providers, profiles. | Inventory limits. | Candidate: G00/G05/U08/U17; Plan10-07/.10 related to budget/escalation limits. | Limit source and enforced values NOT_VERIFIED. |
| G56-10 | Preserve owner changes; do not overwrite them. | Whenever owner changes exist or may be concurrent. | Compare state/diff before and after operations. | Candidate: G00/U18, G04/U11; relation to baseline/concurrency only. | Proof of preservation in all edit/integration paths NOT_VERIFIED. |
| G56-11 | Record state in a sanitized evidence directory, without secrets. | Mission/project state; storage location is a directory or authorized equivalent per source. | Inspect recorded artifacts and secret handling. | Candidate: G00/U15/U20; Plan10-13 is related to leakage, not evidence-store completeness. | Directory/store policy, sanitization and actual contents NOT_VERIFIED. |
| G56-12 | Maintain a REQUIREMENTS record. | Each mission. | Evidence directory contains REQUIREMENTS. | Candidate: G00/U18; Plan10-17 relates to claim evidence, not full requirements register. | Required fields and persistence NOT_VERIFIED. |
| G56-13 | Maintain a TASKS record. | Each mission. | Evidence directory contains TASKS. | Candidate: G04/U11; Plan10-06 related to state/jobs. | DAG/lease/attempt/deadline/budget record completeness NOT_VERIFIED. |
| G56-14 | Maintain a DECISIONS record. | Decisions made. | Evidence directory contains DECISIONS. | Candidate: G00/U18; no Plan10 item directly proves decision register. | Alternatives/evidence/impact completeness NOT_VERIFIED. |
| G56-15 | Maintain a CAPABILITIES record. | Capabilities discovered/used. | Evidence directory contains CAPABILITIES. | Candidate: G09/U02/U09/U19; Plan10-03/.18 related to clients and profile claims. | Capability record coverage NOT_VERIFIED. |
| G56-16 | Maintain a TEST_RESULTS record. | Tests executed. | Evidence directory contains TEST_RESULTS. | Candidate: G07/U18/U23; Plan10-02/.03/.17 related to reproducibility/evidence. | Test result record coverage NOT_VERIFIED. |
| G56-17 | Maintain a BLOCKERS record. | Blockers identified. | Evidence directory contains BLOCKERS. | Candidate: G00/U17; Plan10-10 related only to bounded escalation. | Blocker cause/impact/owner/action record NOT_VERIFIED. |
| G56-18 | Maintain a CHECKPOINT record. | After each task and integration, per subsequent sentence. | Evidence directory contains CHECKPOINT; update after each task/integration. | Candidate: G00/G04/U11/U18; Plan10-06 related to restart/concurrency. | Update cadence and required checkpoint fields NOT_VERIFIED. |
| G56-19 | Maintain a RELEASE_MATRIX record. | Release/profile scope. | Evidence directory contains RELEASE_MATRIX. | Candidate: G11/U13/U18/U23; Plan10-18 related to supported profiles. | Matrix dimensions and completeness NOT_VERIFIED. |
| G56-20 | Assign stable R/G/T IDs. | Each requirement/task/gate record using these classes. | Inspect IDs and stability across revisions. | Candidate: G00/U18; Plan10-17 is evidence traceability, not ID stability. | ID registry and stability NOT_VERIFIED. |
| G56-21 | Each requirement records its source. | Every requirement. | Inspect each requirement record. | Candidate: G00/U18; Plan10-17 related to claims evidence. | Source traceability NOT_VERIFIED. |
| G56-22 | Each requirement records profile. | Every requirement. | Inspect each requirement record. | Candidate: G00/G09/G11/U13/U18; Plan10-18 related, not equivalent by itself. | Profile coverage NOT_VERIFIED. |
| G56-23 | Each requirement records priority. | Every requirement. | Inspect each requirement record. | Candidate: G00/U18. | Priority values and completeness NOT_VERIFIED. |
| G56-24 | Each requirement records dependencies. | Every requirement. | Inspect each requirement record. | Candidate: G00/G04/U11. | Dependency accuracy and graph NOT_VERIFIED. |
| G56-25 | Each requirement records owner. | Every requirement. | Inspect each requirement record. | Candidate: G00/U18. | Ownership assignment NOT_VERIFIED. |
| G56-26 | Each requirement records estimate. | Every requirement. | Inspect each requirement record. | Candidate: G00/U17. | Estimate basis/completeness NOT_VERIFIED. |
| G56-27 | Each requirement records risk. | Every requirement. | Inspect each requirement record. | Candidate: G00/G02/U10/U21. | Risk analysis and completeness NOT_VERIFIED. |
| G56-28 | Each requirement records test. | Every requirement. | Inspect each requirement record. | Candidate: G00/G07/U18; Plan10-17 related to evidence but not full test mapping. | Test mapping and executable coverage NOT_VERIFIED. |
| G56-29 | Each requirement records evidence. | Every requirement. | Inspect each requirement record. | Candidate: G00/G11/U18; Plan10-17 is topical overlap. | Evidence quality and SHA linkage NOT_VERIFIED. |
| G56-30 | Each requirement records rollback. | Every requirement. | Inspect each requirement record. | Candidate: G03/G06/U05/U20; Plan10-14 related, but per-requirement rollback is distinct scope. | Rollback definition per requirement NOT_VERIFIED. |
| G56-31 | Each requirement records state. | Every requirement. | Inspect each requirement record. | Candidate: G00/G04/U11. | State records and valid transitions NOT_VERIFIED. |
| G56-32 | Use the six source-defined requirement states exactly. | Every requirement. | Compare status values against the enumerated set. | Candidate: G00/U18; Plan10 criteria are release gates, not status equivalence. | State schema and transition validation NOT_VERIFIED. |
| G56-33 | Keep logical TaskState separate from execution JobState. | Persisted mission state. | Inspect schemas and transition behavior. | Candidate: G04/U11; Plan10-06 related to state/jobs survival, not separation proof. | Runtime/storage separation NOT_VERIFIED. |
| G56-34 | Define transitions before persistence. | Each persisted state machine. | Review transition definition precedes write path. | Candidate: G04/U11; Plan10-06 related but does not assert this ordering. | Transition model and enforcement NOT_VERIFIED. |
| G56-35 | Define invariants before persistence. | Each persisted state model. | Review invariant specification and persistence checks. | Candidate: G04/U11/U21. | Invariants, coverage and enforcement NOT_VERIFIED. |
| G56-36 | Update checkpoint after every task. | Each task completion/change. | Compare task events to checkpoint updates. | Candidate: G00/U18; Plan10-17 related to evidence, not cadence equivalence. | Event-to-checkpoint trace NOT_VERIFIED. |
| G56-37 | Update checkpoint after every integration. | Each integration. | Compare integration events to checkpoint updates. | Candidate: G00/G11/U18. | Integration-to-checkpoint trace NOT_VERIFIED. |
| G56-38 | Record command. | Each recorded test/action in scope. | Inspect evidence records. | Candidate: G00/G11/U18; Plan10-02/.17 related. | Command records complete NOT_VERIFIED. |
| G56-39 | Record exit code. | Each recorded command. | Inspect evidence records. | Candidate: G00/G11/U18; Plan10-02/.17 related. | Exit-code completeness NOT_VERIFIED. |
| G56-40 | Record environment. | Each recorded command. | Inspect evidence records. | Candidate: G00/G11/U18/U23; Plan10-02 related to reproducible environment. | Environment detail and reproducibility NOT_VERIFIED. |
| G56-41 | Record SHA. | Each evidence item/change as applicable. | Compare recorded SHA with artifact/repository state. | Candidate: G00/G10/G11/U18; Plan10-01/.17 related. | SHA-to-artifact consistency NOT_VERIFIED. |
| G56-42 | Record date. | Each evidence record. | Inspect timestamp/date. | Candidate: G00/U18. | Date presence/time basis NOT_VERIFIED. |
| G56-43 | Record artifact. | Each evidence record. | Inspect referenced artifacts. | Candidate: G00/G11/U18; Plan10-17 related. | Artifact links/integrity NOT_VERIFIED. |
| G56-44 | Do not record sensitive content. | All state/evidence records. | Inspect sanitization and representative outputs. | Candidate: G02/G06/U10/U15/U20; Plan10-13 related to leak prevention. | Sensitive-data inventory, sink coverage and redaction behavior NOT_VERIFIED. |

### Source §5, line 23 — SHA-256 `FA103EBA3C3DD739E28C84E9FB354702C6161AC527045D9CFFB00F48C44DA551`

> Desde a primeira chamada: política de menor privilégio, redaction, limite de tempo, tokens, concorrência e custo. Sem autorização de gasto, orçamento incremental pago = zero; custo desconhecido não é gratuito. Use somente acessos autorizados, respeite termos e cotas, não contorne autenticação ou limites. Defina limites numéricos locais por missão antes de chamar agentes; quando não houver limite autorizado, não assuma gasto. Máximo de três tentativas por tarefa antes de replanejamento fundamentado; uma escalada automática por nível, profundidade finita, cooldown, sem recursão. Falha transitória: backoff com jitter e deadline; falha de provedor: fallback permitido; falha lógica: causa raiz e teste regressivo; efeito externo incerto: reconciliar antes de retry. Não reinicie contadores para burlar orçamento. Escale segurança, dinheiro, migração e concorrência para revisão especializada. Bloqueie apenas dependentes afetados.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G56-45 | Apply least privilege from the first call. | Every mission/provider/tool call. | Inspect effective permissions from first call. | Candidate: G02/U04/U10/U21; Plan10-04 related to server authorization. | Actual least-privilege boundary NOT_VERIFIED. |
| G56-46 | Apply redaction from the first call. | Any sensitive-capable input/output. | Inspect redaction behavior from first call. | Candidate: G02/G06/U10/U15/U20; Plan10-13 related, not equivalent. | Redaction coverage and bypass paths NOT_VERIFIED. |
| G56-47 | Set a time limit from the first call. | Every call/job. | Inspect configured/enforced timeout. | Candidate: G05/U08/U17; Plan10-10 related to bounded escalation. | Numeric limits and enforcement NOT_VERIFIED. |
| G56-48 | Set a token limit from the first call. | Every call/job. | Inspect configured/enforced token budget. | Candidate: G05/U08/U17; Plan10-07/.10 related. | Numeric budget and accounting NOT_VERIFIED. |
| G56-49 | Set a concurrency limit from the first call. | Every mission. | Inspect configured/enforced concurrency. | Candidate: G04/G05/U08/U11; Plan10-06/.07 related. | Numeric limit and concurrent enforcement NOT_VERIFIED. |
| G56-50 | Set a cost limit from the first call. | Paid or potentially billable work. | Inspect configured/enforced cost budget. | Candidate: G05/U08/U17; Plan10-07/.10 related. | Numeric authorization, unknown-cost handling and enforcement NOT_VERIFIED. |
| G56-51 | With no spend authorization, paid incremental budget is zero. | No explicit spend authorization. | Verify no paid incremental call occurs. | Candidate: G05/U08/U17; Plan10-07/.10 related. | Enforcement against all paid dispatch paths NOT_VERIFIED. |
| G56-52 | Unknown cost is not treated as free. | Cost unavailable/uncertain. | Inspect deny/reserve/reconciliation behavior. | Candidate: G05/U08; Plan10-07 related to budget enforcement. | Unknown-cost policy implementation NOT_VERIFIED. |
| G56-53 | Use only authorized access. | Every access/provider/harness. | Verify authorization at access boundary. | Candidate: G02/G09/U02/U04/U09/U10; Plan10-04 related to server-side authorization. | Authorization inventory/runtime enforcement NOT_VERIFIED. |
| G56-54 | Respect terms. | Every provider/tool used. | Record applicable terms and compliance evidence. | Candidate: G09/G10/U19/U23; Plan10-16 may overlap supply-chain/licensing only. | Applicable terms and compliance NOT_VERIFIED. |
| G56-55 | Respect quotas. | Provider/API quota applies. | Inspect quota accounting and responses. | Candidate: G05/U08/U17. | Quota sources and enforcement NOT_VERIFIED. |
| G56-56 | Do not bypass authentication. | Every authentication boundary. | Negative/inspection evidence that bypass is not attempted/permitted. | Candidate: G02/U04/U10/U21; Plan10-04 related. | Complete boundary and bypass tests NOT_VERIFIED. |
| G56-57 | Do not bypass limits. | Every provider/system limit. | Inspect dispatch decisions and limit handling. | Candidate: G05/U08/U17. | Limit bypass resistance NOT_VERIFIED. |
| G56-58 | Define numeric local limits per mission before agent calls. | Before any agent call. | Inspect mission limits and call chronology. | Candidate: G00/G05/U08/U17; Plan10-10 related to escalation bounds. | Values, authorization and ordering NOT_VERIFIED. |
| G56-59 | If no limit is authorized, do not assume spend. | No authorized numeric spend limit. | Verify dispatch blocked or strictly non-billable. | Candidate: G05/U08/U17; Plan10-07 related. | No-assumption enforcement NOT_VERIFIED. |
| G56-60 | Allow at most three attempts per task before evidence-based replanning. | Each task/cycle; replanning is required after max. | Count attempts and inspect replan evidence. | Candidate: G04/G05/U11/U17; Plan10-08/.10 related. | Attempt counter persistence and cycle semantics NOT_VERIFIED. |
| G56-61 | Permit at most one automatic escalation per level. | Automatic escalation path. | Inspect escalation traces/counter. | Candidate: G05/G07/U08/U17; Plan10-08/.10 related. | Definition of level and counter enforcement NOT_VERIFIED. |
| G56-62 | Bound delegation depth finitely. | Delegation enabled. | Inspect depth limit and a boundary test. | Candidate: G07/U16/U17/U21; Plan10-10 related to bounded escalation. | Chosen numeric depth and enforcement NOT_VERIFIED. |
| G56-63 | Enforce cooldown. | Repeated/escalated calls where cooldown applies. | Inspect timestamps/dispatch decisions. | Candidate: G05/U08/U17. | Cooldown duration and bypass resistance NOT_VERIFIED. |
| G56-64 | Prohibit recursive escalation. | Automatic escalation path. | Inspect dispatch graph and boundary test. | Candidate: G05/G07/U17/U21; Plan10-10 related. | Runtime recursion prevention NOT_VERIFIED. |
| G56-65 | For transient failure, use backoff with jitter and deadline. | Transient failures. | Observe retry timing and deadline termination. | Candidate: G04/G05/U08/U11/U17; Plan10-08/.10 related. | Classification, jitter distribution and deadline enforcement NOT_VERIFIED. |
| G56-66 | For provider failure, use fallback only when permitted. | Provider fails; eligible fallback exists. | Inspect policy decision and provider trace. | Candidate: G05/G09/U08/U19; Plan10-08 related to retries/reviewers/escalations. | Fallback eligibility and classification enforcement NOT_VERIFIED. |
| G56-67 | For logical failure, identify root cause. | Logical failure. | Record root-cause analysis. | Candidate: G00/G07/U17/U18; Plan10-08 relation is indirect. | Causal record and quality threshold NOT_VERIFIED. |
| G56-68 | For logical failure, add/run regression test. | Logical failure correction. | Regression test result on integrated SHA. | Candidate: G07/G11/U18; Plan10-02/.17 related to reproducibility/evidence. | Regression tests and SHA evidence NOT_VERIFIED. |
| G56-69 | Reconcile uncertain external effect before retry. | External effect may have occurred. | Inspect reconciliation evidence before any retry. | Candidate: G04/U11/U21; Plan10-06 related to job/state recovery, not sufficient equivalence. | Receipt/source of truth and no-replay behavior NOT_VERIFIED. |
| G56-70 | Escalate security concerns to specialist review. | Security concern. | Review assignment and independent result. | Candidate: G02/G07/U10/U16/U21. | Specialist capability/independence and findings NOT_VERIFIED. |
| G56-71 | Escalate money concerns to specialist review. | Money/cost concern. | Review assignment and evidence. | Candidate: G05/G07/U08/U16. | Review scope and independent result NOT_VERIFIED. |
| G56-72 | Escalate migration concerns to specialist review. | Migration concern. | Review assignment and evidence. | Candidate: G03/G07/U05/U16/U20. | Migration review result NOT_VERIFIED. |
| G56-73 | Escalate concurrency concerns to specialist review. | Concurrency concern. | Review assignment and evidence. | Candidate: G04/G07/U11/U16. | Concurrency review result NOT_VERIFIED. |
| G56-74 | Block only affected dependents. | A blocker exists in dependency graph. | Compare blocked tasks to dependency graph. | Candidate: G00/G04/U11/U17; Plan10-06 related to state and job recovery. | Dependency-aware blocking behavior NOT_VERIFIED. |
| G56-86 | Do not reset counters to evade budget. | Retries/replanning across a mission budget. | Reconcile counters across replans and inspect that cumulative usage is preserved. | Candidate: G05/U08/U17; Plan10-07/.08/.10 related to accounting and bounded escalation, without proving counter continuity. | Counter persistence across retries, escalation and replanning NOT_VERIFIED. |

### Source §5, line 24 — SHA-256 `D8778133D69D7BB06C283172BD2475BB5FC169223CD41E5FF2841432AB9CF768`

> Defaults reversíveis: 2 workers concorrentes, profundidade de delegação 3, até 3 tentativas por tarefa por ciclo, uma escalada por nível; prazo e teto de tokens definidos antes de cada job. Replanejar somente com hipótese nova e orçamento restante; registrar total acumulado. Três rodadas sem avanço material bloqueiam a tarefa, não toda missão. Separar orçamento de engenharia e do produto. Nunca usar fallback que viole classificação de dados.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G56-75 | Default to two concurrent workers. | Reversible defaults; override policy not stated. | Inspect default and dispatch concurrency. | Candidate: G04/G05/U08/U11; Plan10-06/.07 related to concurrency/state and budget. | Default behavior and override authority NOT_VERIFIED. |
| G56-76 | Default delegation depth to three. | Reversible defaults. | Inspect configured default and boundary behavior. | Candidate: G07/U16/U17/U21; Plan10-10 related. | Runtime depth enforcement NOT_VERIFIED. |
| G56-77 | Default to at most three attempts per task per cycle. | Each task/cycle. | Count task attempts per cycle. | Candidate: G04/G05/U11/U17; Plan10-08/.10 related. | Cycle definition and persistent counter NOT_VERIFIED. |
| G56-78 | Default to one escalation per level. | Each automatic escalation level. | Inspect escalation trace. | Candidate: G05/G07/U17; Plan10-08/.10 related. | Level model and runtime enforcement NOT_VERIFIED. |
| G56-79 | Define deadline before each job. | Every job. | Compare job creation time with deadline configuration. | Candidate: G04/G05/U11/U17; Plan10-10 related. | Deadline values and enforcement NOT_VERIFIED. |
| G56-80 | Define token ceiling before each job. | Every job. | Compare dispatch with job budget. | Candidate: G05/U08/U17; Plan10-07/.10 related. | Token accounting, reservation and enforcement NOT_VERIFIED. |
| G56-81 | Replan only with a new hypothesis. | Replanning. | Compare replan record to changed hypothesis. | Candidate: G00/G05/U17; Plan10-08/.10 related. | Hypothesis-delta criterion NOT_VERIFIED. |
| G56-82 | Replan only if budget remains. | Replanning. | Inspect cumulative budget before/after replan. | Candidate: G05/U08/U17; Plan10-07 related. | Budget accounting through replan NOT_VERIFIED. |
| G56-83 | Record cumulative total. | Across retries/escalations/jobs in mission scope. | Reconcile totals against provider/job usage. | Candidate: G05/U08/U17; Plan10-07/.08 related. | Source of truth and reconciliation coverage NOT_VERIFIED. |
| G56-84 | Separate engineering budget from product budget. | Both budget classes exist. | Inspect independent ledgers/limits. | Candidate: G05/U08/U17; Plan10-07 related to concurrent budget only. | Classification, isolation and enforcement NOT_VERIFIED. |
| G56-85 | Never use fallback violating data classification. | Fallback proposed; classification applies. | Compare source/target classifications and dispatch decision. | Candidate: G02/G05/G09/U10/U19/U20/U21; Plan10-11/.13 related only to injection/leak tests. | Classification taxonomy and fallback enforcement NOT_VERIFIED. |
| G56-87 | Three rounds without material progress block the task, not the entire mission. | Three rounds without material progress. | Inspect progress history, task status and mission status. | Candidate: G00/G04/U11/U17; Plan10-08/.10 related to retries/escalation but not the scoped blocking rule. | Material-progress definition, round boundary and task-vs-mission enforcement NOT_VERIFIED. |

## §6 — Execução por gate

### Source §6, line 27 — SHA-256 `26B293DD4B71C2218A9643ACBF017F22192BD75824C6EDE95B5563392FAA1AB4`

> Use o roadmap detalhado do Plano, sem criar uma segunda numeração. Sequência de referência: G00 baseline; G01 contratos; G02 segurança; G03 memória; G04 jobs; G05 gateway/ledger; G06 operação; G07 qualidade; G08 workspace; G09 interoperabilidade/distribuição; G10 performance/supply chain; G11 homologação. Paralelizar somente dependências satisfeitas e escrita isolada. Segurança e redaction desde G00; testes contínuos, não somente G11.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G67-01 | Use the detailed Plan roadmap. | Project execution. | Compare execution tracking to Plan roadmap. | Candidate: all G/U matrix rows; Plan §3–§5 is the named roadmap; this is the source-declared relationship, not acceptance of its contents. | Current roadmap source/version reconciliation NOT_VERIFIED. |
| G67-02 | Do not create a second numbering scheme. | Roadmap tracking. | Inspect identifiers and crosswalk. | Candidate: G00 parent decomposition; exact canonical mapping remains open. | No duplicate numbering and preservation of Plan IDs NOT_VERIFIED. |
| G67-03 | Execute G00 baseline before G01 contracts. | Reference sequence. | Gate records/order. | Candidate: G00/G01; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-04 | Sequence includes G02 security after G01. | Reference sequence. | Gate records/order. | Candidate: G02; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-05 | Sequence includes G03 memory after G02. | Reference sequence. | Gate records/order. | Candidate: G03; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-06 | Sequence includes G04 jobs after G03. | Reference sequence. | Gate records/order. | Candidate: G04; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-07 | Sequence includes G05 gateway/ledger after G04. | Reference sequence. | Gate records/order. | Candidate: G05; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-08 | Sequence includes G06 operation after G05. | Reference sequence. | Gate records/order. | Candidate: G06; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-09 | Sequence includes G07 quality after G06. | Reference sequence. | Gate records/order. | Candidate: G07; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-10 | Sequence includes G08 workspace after G07. | Reference sequence. | Gate records/order. | Candidate: G08; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-11 | Sequence includes G09 interoperability/distribution after G08. | Reference sequence. | Gate records/order. | Candidate: G09; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-12 | Sequence includes G10 performance/supply chain after G09. | Reference sequence. | Gate records/order. | Candidate: G10; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-13 | Sequence includes G11 homologation after G10. | Reference sequence. | Gate records/order. | Candidate: G11; Plan §3. | Actual gate order/status NOT_VERIFIED. |
| G67-14 | Parallelize only after dependencies are satisfied. | Parallel work. | Compare schedule/admission to dependency graph. | Candidate: G00/G04/U11; Plan10-06 related to concurrency but not dependency readiness. | Dependency satisfaction enforcement NOT_VERIFIED. |
| G67-15 | Parallelize only with isolated writes. | Parallel work. | Inspect worktree/write isolation and integration. | Candidate: G00/G04/U11/U18; Plan10-06 related to concurrency, not write isolation. | Actual isolation and conflict handling NOT_VERIFIED. |
| G67-16 | Apply security from G00 onward. | Entire project lifecycle. | Inspect G00 and every later gate for security controls. | Candidate: G00/G02/U10/U21; Plan10-11/.12/.13 related to specific security gates only. | Continuous security coverage NOT_VERIFIED. |
| G67-17 | Apply redaction from G00 onward. | All evidence/calls from G00. | Inspect first-call and later data paths. | Candidate: G00/G02/G06/U15/U20; Plan10-13 related, not lifecycle equivalence. | Redaction timing and all sinks NOT_VERIFIED. |
| G67-18 | Run tests continuously, not only in G11. | Every gate/change. | Correlate tests to gates and changes. | Candidate: G07/G11/U18; Plan10-02/.03/.17 related to tests/evidence. | Gate-by-gate test history NOT_VERIFIED. |

### Source §6, line 28 — SHA-256 `80F66D5BE3C20941FD153621F7F9EE47EA472BF1ED19686906B17973FDD08210`

> Para cada gate: (1) ler requisitos e estado; (2) reproduzir baseline e falha; (3) planejar menor mudança completa com testes e rollback; (4) delegar por contexto mínimo e permissões; (5) implementar; (6) executar testes positivos, negativos e regressão; (7) inspecionar diff e efeitos; (8) auditor independente; (9) corrigir causa raiz e retestar; (10) integrar e testar SHA resultante; (11) atualizar evidências, checkpoint e liberar dependentes. Falha de gate impede promoção do dependente, não investigação ou trabalho independente seguro.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G68-01 | Read requirements and state for each gate. | Every gate. | Gate record shows read inputs/state. | Candidate: G00/G11/U18; Plan10-17 related to evidence. | Per-gate trace NOT_VERIFIED. |
| G68-02 | Reproduce baseline and failure for each gate. | Baseline/failure is reproducible. | Reproduce and record baseline/failure. | Candidate: G00/G07/U18; Plan10-02 related to clean reproducibility. | Reproducibility per gate NOT_VERIFIED. |
| G68-03 | Plan the smallest complete change. | Each gate change. | Inspect plan/scope against requirement. | Candidate: G00/G01; no direct Plan10 criterion. | Completeness and minimality criteria NOT_VERIFIED. |
| G68-04 | Include tests in each change plan. | Each gate change. | Inspect plan and executed tests. | Candidate: G07/G11/U18; Plan10-02/.03/.17 related. | Test mapping/coverage NOT_VERIFIED. |
| G68-05 | Include rollback in each change plan. | Each gate change. | Inspect rollback plan. | Candidate: G03/G06/U05/U20; Plan10-14 related, but per-change planning is broader. | Rollback coverage NOT_VERIFIED. |
| G68-06 | Delegate using minimum context. | Delegation used. | Inspect task capsule/context given to agent. | Candidate: G07/U16/U17; Plan10-09 related to audit context isolation, not executor delegation generally. | Context minimization NOT_VERIFIED. |
| G68-07 | Delegate using minimum permissions. | Delegation used. | Inspect delegated access and permissions. | Candidate: G02/G07/U10/U16/U21. | Effective delegated permissions NOT_VERIFIED. |
| G68-08 | Implement each approved gate change. | Gate change authorized. | Inspect integrated diff/runtime. | Candidate: G00–G11/U01–U24 broadly; not a specific equivalence. | Implementation completeness NOT_VERIFIED. |
| G68-09 | Run positive tests. | Each gate change. | Positive test results. | Candidate: G07/G11/U18; Plan10-03/.17 related. | Test inventory/results NOT_VERIFIED. |
| G68-10 | Run negative tests. | Each gate change. | Negative test results. | Candidate: G02/G07/U10/U21; Plan10-11/.12 related. | Negative scenario coverage NOT_VERIFIED. |
| G68-11 | Run regression tests. | Each gate change. | Regression results. | Candidate: G07/G11/U18; Plan10-02/.17 related. | Regression scope/results NOT_VERIFIED. |
| G68-12 | Inspect the diff. | Each gate change. | Review resulting diff. | Candidate: G00/G11/U18. | Diff inspection evidence NOT_VERIFIED. |
| G68-13 | Inspect effects. | Each gate change, including external effects. | Inspect effects/state/records. | Candidate: G04/G05/U11/U21. | Complete effect inspection NOT_VERIFIED. |
| G68-14 | Obtain an independent auditor for each gate. | If independent reviewer is available/authorized; source supplies fallback in §5 line 19. | Independent review evidence, or explicitly pending independence per source fallback. | Candidate: G07/U16; Plan10-09 related to auditor context separation. | Independent audit per gate NOT_VERIFIED. |
| G68-15 | Correct root cause. | Defects/findings exist. | Link finding to cause and correction. | Candidate: G00/G07/U18. | Root cause correctness NOT_VERIFIED. |
| G68-16 | Retest after correction. | Correction made. | Retest corresponding cases. | Candidate: G07/G11/U18. | Post-fix retest on integrated SHA NOT_VERIFIED. |
| G68-17 | Integrate changes. | Parallel or sequential contributions. | Inspect integrated state. | Candidate: G00/G04/U11/U18. | Integration evidence NOT_VERIFIED. |
| G68-18 | Test the resulting integrated SHA. | Every integration. | Execute tests on resulting SHA. | Candidate: G00/G11/U18; Plan10-01/.02/.17 related. | Integrated SHA coverage NOT_VERIFIED. |
| G68-19 | Update evidence after each gate. | Every gate. | Compare gate events to evidence records. | Candidate: G00/G11/U18; Plan10-17 related. | Evidence update completeness NOT_VERIFIED. |
| G68-20 | Update checkpoint after each gate. | Every gate. | Compare gate events to checkpoint. | Candidate: G00/U18. | Checkpoint trace NOT_VERIFIED. |
| G68-21 | Release dependents only after gate evidence permits. | Dependents exist. | Inspect dependency promotion state. | Candidate: G00/G04/U11/U17. | Promotion guard and dependency graph NOT_VERIFIED. |
| G68-22 | Failed gate blocks promotion of dependent gates. | Gate fails. | Verify dependent remains unpromoted. | Candidate: G00/G04/U11/U17. | Failure-to-promotion enforcement NOT_VERIFIED. |
| G68-23 | Gate failure does not block investigation. | Gate fails. | Verify investigation work remains admissible. | Candidate: G00/U17. | Workflow behavior NOT_VERIFIED. |
| G68-24 | Gate failure does not block safe independent work. | Independent safe task exists. | Verify unrelated task remains admissible. | Candidate: G00/G04/U11/U17. | Dependency/safety classification NOT_VERIFIED. |

### Source §6, line 29 — SHA-256 `DA23E3A73BEB6C62E22EC9455F30A89C13BCE350ECAD73DE00B26EDA70560E64`

> Matriz: G00 U17/U15; G01 U01/U02/U03/U06/U19/U23; G02 U04/U10/U20/U21; G03 U05/U20; G04 U03/U04/U11/U21; G05 U07/U08; G06 U15/U20/U22; G07 U06/U14/U19/U24; G08 U09/U10/U19/U21; G09 U02/U03/U12/U13/U22/U23; G10 U14/U18/U23/U24; G11 todos U01–U24, incluindo U16 (interoperabilidade final). Requisitos transversais são retestados em cada superfície nova.

Each listed G-to-U relation is retained as a separate source-declared mapping obligation; this is not a statement that the current matrix has accepted it.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G69-01 | Map G00 to U17. | G00 baseline. | Compare gate matrix to exact source mapping. | Candidate G00/U17; link is source-declared, implementation/atom relation unverified. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-02 | Map G00 to U15. | G00 baseline. | Compare gate matrix to exact source mapping. | Candidate G00/U15. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-03 | Map G01 to U01. | G01 contracts. | Compare gate matrix to exact source mapping. | Candidate G01/U01. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-04 | Map G01 to U02. | G01 contracts. | Compare gate matrix to exact source mapping. | Candidate G01/U02. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-05 | Map G01 to U03. | G01 contracts. | Compare gate matrix to exact source mapping. | Candidate G01/U03. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-06 | Map G01 to U06. | G01 contracts. | Compare gate matrix to exact source mapping. | Candidate G01/U06. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-07 | Map G01 to U19. | G01 contracts. | Compare gate matrix to exact source mapping. | Candidate G01/U19. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-08 | Map G01 to U23. | G01 contracts. | Compare gate matrix to exact source mapping. | Candidate G01/U23. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-09 | Map G02 to U04. | G02 security. | Compare gate matrix to exact source mapping. | Candidate G02/U04. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-10 | Map G02 to U10. | G02 security. | Compare gate matrix to exact source mapping. | Candidate G02/U10. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-11 | Map G02 to U20. | G02 security. | Compare gate matrix to exact source mapping. | Candidate G02/U20. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-12 | Map G02 to U21. | G02 security. | Compare gate matrix to exact source mapping. | Candidate G02/U21. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-13 | Map G03 to U05. | G03 memory. | Compare gate matrix to exact source mapping. | Candidate G03/U05. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-14 | Map G03 to U20. | G03 memory. | Compare gate matrix to exact source mapping. | Candidate G03/U20. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-15 | Map G04 to U03. | G04 jobs. | Compare gate matrix to exact source mapping. | Candidate G04/U03. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-16 | Map G04 to U04. | G04 jobs. | Compare gate matrix to exact source mapping. | Candidate G04/U04. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-17 | Map G04 to U11. | G04 jobs. | Compare gate matrix to exact source mapping. | Candidate G04/U11; Plan10-06 related to state/jobs, not equivalent. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-18 | Map G04 to U21. | G04 jobs. | Compare gate matrix to exact source mapping. | Candidate G04/U21. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-19 | Map G05 to U07. | G05 gateway/ledger. | Compare gate matrix to exact source mapping. | Candidate G05/U07. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-20 | Map G05 to U08. | G05 gateway/ledger. | Compare gate matrix to exact source mapping. | Candidate G05/U08; Plan10-07/.08/.10 related, not equivalence. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-21 | Map G06 to U15. | G06 operation. | Compare gate matrix to exact source mapping. | Candidate G06/U15. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-22 | Map G06 to U20. | G06 operation. | Compare gate matrix to exact source mapping. | Candidate G06/U20. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-23 | Map G06 to U22. | G06 operation. | Compare gate matrix to exact source mapping. | Candidate G06/U22. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-24 | Map G07 to U06. | G07 quality. | Compare gate matrix to exact source mapping. | Candidate G07/U06. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-25 | Map G07 to U14. | G07 quality. | Compare gate matrix to exact source mapping. | Candidate G07/U14; Plan10-15 related to golden/holdout. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-26 | Map G07 to U19. | G07 quality. | Compare gate matrix to exact source mapping. | Candidate G07/U19. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-27 | Map G07 to U24. | G07 quality. | Compare gate matrix to exact source mapping. | Candidate G07/U24. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-28 | Map G08 to U09. | G08 workspace. | Compare gate matrix to exact source mapping. | Candidate G08/U09; Plan10-12 related to sandbox policy. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-29 | Map G08 to U10. | G08 workspace. | Compare gate matrix to exact source mapping. | Candidate G08/U10. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-30 | Map G08 to U19. | G08 workspace. | Compare gate matrix to exact source mapping. | Candidate G08/U19. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-31 | Map G08 to U21. | G08 workspace. | Compare gate matrix to exact source mapping. | Candidate G08/U21. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-32 | Map G09 to U02. | G09 interoperability/distribution. | Compare gate matrix to exact source mapping. | Candidate G09/U02; Plan10-03 related to real client tests. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-33 | Map G09 to U03. | G09 interoperability/distribution. | Compare gate matrix to exact source mapping. | Candidate G09/U03. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-34 | Map G09 to U12. | G09 interoperability/distribution. | Compare gate matrix to exact source mapping. | Candidate G09/U12. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-35 | Map G09 to U13. | G09 interoperability/distribution. | Compare gate matrix to exact source mapping. | Candidate G09/U13; Plan10-18 related to supported profiles. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-36 | Map G09 to U22. | G09 interoperability/distribution. | Compare gate matrix to exact source mapping. | Candidate G09/U22. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-37 | Map G09 to U23. | G09 interoperability/distribution. | Compare gate matrix to exact source mapping. | Candidate G09/U23. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-38 | Map G10 to U14. | G10 performance/supply chain. | Compare gate matrix to exact source mapping. | Candidate G10/U14. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-39 | Map G10 to U18. | G10 performance/supply chain. | Compare gate matrix to exact source mapping. | Candidate G10/U18; Plan10-16 related to SBOM/provenance. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-40 | Map G10 to U23. | G10 performance/supply chain. | Compare gate matrix to exact source mapping. | Candidate G10/U23. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-41 | Map G10 to U24. | G10 performance/supply chain. | Compare gate matrix to exact source mapping. | Candidate G10/U24. | Matrix parity/acceptance NOT_VERIFIED. |
| G69-42 | Map G11 to U01. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U01. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-43 | Map G11 to U02. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U02. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-44 | Map G11 to U03. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U03. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-45 | Map G11 to U04. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U04. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-46 | Map G11 to U05. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U05. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-47 | Map G11 to U06. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U06. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-48 | Map G11 to U07. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U07. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-49 | Map G11 to U08. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U08. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-50 | Map G11 to U09. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U09. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-51 | Map G11 to U10. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U10. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-52 | Map G11 to U11. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U11. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-53 | Map G11 to U12. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U12. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-54 | Map G11 to U13. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U13. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-55 | Map G11 to U14. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U14. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-56 | Map G11 to U15. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U15. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-57 | Map G11 to U16, including final interoperability. | Final homologation. | Compare matrix and final interoperability evidence. | Candidate G11/U16; Plan10-09 related to independent auditor only, not full interoperability. | Final interoperability matrix/evidence NOT_VERIFIED. |
| G69-58 | Map G11 to U17. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U17. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-59 | Map G11 to U18. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U18; Plan10-17 related to evidence claims. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-60 | Map G11 to U19. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U19. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-61 | Map G11 to U20. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U20. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-62 | Map G11 to U21. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U21. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-63 | Map G11 to U22. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U22. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-64 | Map G11 to U23. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U23. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-65 | Map G11 to U24. | Final homologation. | Compare matrix and final test evidence. | Candidate G11/U24. | Final matrix parity/acceptance NOT_VERIFIED. |
| G69-66 | Retest each cross-cutting requirement on every new surface. | Whenever a new surface is added. | Identify new surface and rerun applicable cross-cutting tests. | Candidate: G02/G07/G11 and U04/U10/U20/U21; Plan10-11/.13 related to specific security/privacy cases. | Cross-cutting requirement set and surface inventory NOT_VERIFIED. |

## §7 — Checklist operacional de homologação

### Source §7, line 32 — SHA-256 `474299B0ABE167480A06ECBB4579B683A222803905043E4267755CFD0377DC41`

> Executar scripts reais descobertos, incluindo npm run check, npm test, npm run check:release, npm run check:public se existentes. Não inventar comandos ou resultados. Lint, typecheck, unit, integration, contrato MCP, API, E2E, authz, isolamento, migrations, build, security scan, carga, crash, backup/restore, smoke e instalação limpa. Testar três clientes reais e quatro modos; handoff A→B e B→A, terceiro auditor, disputa de lease, restart, provider fallback real, orçamento concorrente, revogação, export/import, upgrade/rollback, tool maliciosa, execução standalone. Testar Windows/Linux e arquiteturas anunciadas. UI existente: navegador real, console/network, formulários, menus, estados, responsividade e acessibilidade. Não substituir integração por mock. Testes externos sem credenciais: preparar comandos, marcar bloqueio e continuar independentes. Auditor independente recebe requisitos e artefatos, acesso read-only; reexecuta casos críticos no SHA final. Se indisponível, não declarar independência.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G7-01 | Execute real discovered scripts. | Scripts discovered in repository/environment. | Execute actual scripts; include named npm scripts only if they exist. | Candidate: G00/G07/G11/U18; Plan10-02 related to reproducibility. | Script existence/discovery and execution results NOT_VERIFIED in this artifact. |
| G7-02 | Do not invent commands or results. | All verification reporting. | Compare claims with executed commands/output. | Candidate: G00/G11/U18; Plan10-17 related to evidence-backed claims. | Claim-to-output audit NOT_VERIFIED. |
| G7-03 | Run lint. | Where applicable/available. | Lint result. | Candidate: G07/G11/U18; Plan10-17 related to evidence. | Actual lint command/result NOT_VERIFIED. |
| G7-04 | Run typecheck. | Where applicable/available. | Typecheck result. | Candidate: G07/G11/U18. | Actual typecheck command/result NOT_VERIFIED. |
| G7-05 | Run unit tests. | Applicable suites. | Unit-test result. | Candidate: G07/G11/U18. | Coverage/results NOT_VERIFIED. |
| G7-06 | Run integration tests. | Applicable integrations. | Integration result; mocks cannot substitute. | Candidate: G07/G09/G11/U02/U03/U19; Plan10-03 related. | Real integration evidence NOT_VERIFIED. |
| G7-07 | Run MCP contract tests. | MCP interfaces. | MCP contract result. | Candidate: G01/G09/G11/U01/U02/U03/U06; Plan10-03 related. | Contract/client coverage NOT_VERIFIED. |
| G7-08 | Run API tests. | API surfaces. | API test result. | Candidate: G01/G07/G11/U01/U04. | API test results NOT_VERIFIED. |
| G7-09 | Run E2E tests. | User flows/applicable profiles. | E2E result. | Candidate: G07/G11/U18/U19. | E2E flows/results NOT_VERIFIED. |
| G7-10 | Test authorization. | Protected operations. | Authorization tests. | Candidate: G02/G07/U04/U10/U21; Plan10-04 related. | Role/negative coverage NOT_VERIFIED. |
| G7-11 | Test isolation. | Applicable projects/tenants/workspaces. | Isolation tests. | Candidate: G02/G03/G08/U10/U20/U21; Plan10-05 related. | Boundaries and results NOT_VERIFIED. |
| G7-12 | Test migrations. | Schema/data migrations exist. | Migration test. | Candidate: G03/G06/U05/U20; Plan10-14 is related to recovery only. | Migration scenarios/results NOT_VERIFIED. |
| G7-13 | Test build. | Buildable artifact. | Build result. | Candidate: G09/G10/G11/U18/U23. | Build outputs/SHA NOT_VERIFIED. |
| G7-14 | Run security scan. | Applicable code/package. | Security scan result. | Candidate: G02/G08/G10/U10/U21/U23; Plan10-11/.12/.13 related. | Scanner/scope/result NOT_VERIFIED. |
| G7-15 | Run load tests. | Announced/required load profile. | Load result. | Candidate: G10/U14/U24. | Load profile/threshold/result NOT_VERIFIED. |
| G7-16 | Run crash tests. | Crash/recovery behavior in scope. | Crash test result. | Candidate: G04/G06/U11/U15; Plan10-06/.14 related. | Crash points/recovery evidence NOT_VERIFIED. |
| G7-17 | Test backup/restore. | Backup-supported profile. | Exercise backup and restore. | Candidate: G03/G06/U05/U20; Plan10-14 related. | Restore proof/targets NOT_VERIFIED. |
| G7-18 | Run smoke tests. | Each relevant artifact/profile. | Smoke result. | Candidate: G07/G09/G11/U18/U23. | Smoke matrix/results NOT_VERIFIED. |
| G7-19 | Test clean installation. | Installable package/client profile. | Clean-install result. | Candidate: G09/G10/U12/U18/U23; Plan10-02 related to clean environment. | Install profiles/results NOT_VERIFIED. |
| G7-20 | Test three real clients. | Three real clients; identify which are supported/available. | Real client execution, not fixtures alone. | Candidate: G01/G09/U02/U03/U13/U16/U23; Plan10-03 directly related but not presumed equivalent. | Client identities/handshakes/results NOT_VERIFIED. |
| G7-21 | Test four modes. | Four modes as intended by current profile/Plan; source does not enumerate them here. | Exercise and record each mode. | Candidate: G09/U12/U13/U23; Plan10-03/.18 related. | Mode definitions and observed coverage NOT_VERIFIED. |
| G7-22 | Test handoff A→B. | Handoff capability/profile. | Exercise direction A→B. | Candidate: G04/G07/U11/U16; Plan10-06/.09 related only partially. | Handoff result NOT_VERIFIED. |
| G7-23 | Test handoff B→A. | Handoff capability/profile. | Exercise direction B→A. | Candidate: G04/G07/U11/U16. | Handoff result NOT_VERIFIED. |
| G7-24 | Test a third auditor. | Independent auditor capability available. | Auditor reviews evidence read-only. | Candidate: G07/U16; Plan10-09 related to auditor independence/context. | Third party identity/capability and review NOT_VERIFIED. |
| G7-25 | Test lease contention. | Lease-based tasks. | Simultaneous claim/dispute result. | Candidate: G04/U11; Plan10-06 related to concurrency. | Contention scenario/result NOT_VERIFIED. |
| G7-26 | Test restart. | Persistent jobs/state. | Restart and inspect recovered state. | Candidate: G04/G06/U11/U15; Plan10-06 related. | Restart recovery result NOT_VERIFIED. |
| G7-27 | Test real provider fallback. | Real provider integrations and permitted fallback. | Real call/trace showing fallback. | Candidate: G05/G09/U08/U19; Plan10-08 related. | Provider access/call/policy result NOT_VERIFIED. |
| G7-28 | Test concurrent budget enforcement. | Concurrent billable jobs/budget. | Concurrent scenario and accounting result. | Candidate: G05/U08; Plan10-07 related. | Atomic ceiling proof NOT_VERIFIED. |
| G7-29 | Test revocation. | Revocable authorization/credential/policy exists. | Revoke and verify future action denied. | Candidate: G02/U04/U10/U21. | Revocation latency and enforcement NOT_VERIFIED. |
| G7-30 | Test export/import. | Export/import capability/profile. | Exercise both operation flow as applicable. | Candidate: G03/G06/U05/U15/U20. | Export/import integrity and access result NOT_VERIFIED. |
| G7-31 | Test upgrade/rollback. | Upgradeable install/profile. | Upgrade then rollback. | Candidate: G09/G10/U12/U18/U23; Plan10-14 related to rollback. | Upgrade and rollback results NOT_VERIFIED. |
| G7-32 | Test malicious tool handling. | Tool execution capability. | Malicious-tool negative test. | Candidate: G02/G08/U09/U21; Plan10-11/.12 related. | Threat payloads and denial proof NOT_VERIFIED. |
| G7-33 | Test standalone execution. | Standalone mode is supported/announced. | Execute standalone and record result. | Candidate: G09/U12/U13/U23; Plan10-18 related only to supported profile docs. | Standalone profile availability/result NOT_VERIFIED. |
| G7-34 | Test Windows. | Windows announced/supported or required by scope. | Runtime tests on Windows. | Candidate: G09/G11/U13/U23; Plan10-18 related. | Windows architecture/runtime evidence NOT_VERIFIED. |
| G7-35 | Test Linux. | Linux announced/supported or required by scope. | Runtime tests on Linux. | Candidate: G09/G11/U13/U23; Plan10-18 related. | Linux architecture/runtime evidence NOT_VERIFIED. |
| G7-36 | Test every announced architecture. | Each announced architecture. | Match architecture claims to execution evidence. | Candidate: G09/G10/G11/U13/U18/U23; Plan10-18 related. | Architecture claim inventory and results NOT_VERIFIED. |
| G7-37 | If UI exists, inspect it in a real browser. | UI exists. | Browser inspection. | Candidate: G01/G07/G09/U02/U12/U13/U19. | UI existence and browser evidence NOT_VERIFIED. |
| G7-38 | If UI exists, inspect console/network. | UI exists. | Inspect browser console and network. | Candidate: G07/G09/U12/U19. | Console/network results NOT_VERIFIED. |
| G7-39 | If UI exists, test forms. | UI exists/forms exist. | Exercise forms in browser. | Candidate: G07/U12/U13/U19. | Form behavior NOT_VERIFIED. |
| G7-40 | If UI exists, test menus. | UI exists/menus exist. | Exercise menus in browser. | Candidate: G07/U12/U13/U19. | Menu behavior NOT_VERIFIED. |
| G7-41 | If UI exists, test states. | UI exists. | Inspect applicable UI states. | Candidate: G07/U12/U13/U19. | State coverage NOT_VERIFIED. |
| G7-42 | If UI exists, test responsiveness. | UI exists. | Inspect responsive layouts. | Candidate: G07/U12/U13/U19. | Viewport coverage NOT_VERIFIED. |
| G7-43 | If UI exists, test accessibility. | UI exists. | Accessibility check. | Candidate: G07/U12/U13/U19. | Standard/coverage/results NOT_VERIFIED. |
| G7-44 | Do not replace integration tests with mocks. | Integration claims. | Compare test method with actual integration boundary. | Candidate: G07/G09/U02/U03/U19; Plan10-03 related. | Mock-vs-real audit NOT_VERIFIED. |
| G7-45 | Without external credentials, prepare commands. | External test requires credentials that are unavailable. | Prepare exact commands. | Candidate: G00/G09/U18/U23; Plan10-17 related to evidence. | Prepared commands and missing credentials NOT_VERIFIED. |
| G7-46 | Without external credentials, mark the test blocked. | Same condition. | Record blocker. | Candidate: G00/U17/U18. | Blocker record and cause NOT_VERIFIED. |
| G7-47 | Without external credentials, continue independent work. | Independent tasks remain. | Verify independent tasks continue. | Candidate: G00/G04/U11/U17. | Task dependency/safety assessment NOT_VERIFIED. |
| G7-48 | Give independent auditor requirements. | Independent auditor available. | Inspect auditor input package. | Candidate: G07/U16; Plan10-09 related. | Requirement package completeness NOT_VERIFIED. |
| G7-49 | Give independent auditor artifacts. | Independent auditor available. | Inspect auditor input package. | Candidate: G07/U16/U18. | Artifact package and integrity NOT_VERIFIED. |
| G7-50 | Auditor access is read-only. | Independent review. | Inspect effective permissions and attempted writes. | Candidate: G07/U16/U21; Plan10-09 related to audit separation. | Read-only enforcement NOT_VERIFIED. |
| G7-51 | Auditor re-executes critical cases on final SHA. | Independent auditor available. | Match rerun results and SHA. | Candidate: G07/G11/U16/U18; Plan10-17 related to evidence. | Critical case set/final SHA results NOT_VERIFIED. |
| G7-52 | If independent auditor unavailable, do not claim independence. | Auditor unavailable. | Check report language and status. | Candidate: G07/U16; Plan10-09 related. | Current reviewer availability/status NOT_VERIFIED. |

## §8 — Registros e handoff de engenharia

### Source §8, line 35 — SHA-256 `CDFA0F0D69E37BD747679FCF9124F6CD69D2236E4968D80D0727DCCE1F9CBECB`

> Persistir em diretório versionado ou store autorizado: REQUIREMENTS (ID/origem/perfil/prioridade/dependências/dono/critério/estado/evidência), TASKS (DAG/lease/attempt/deadline/budget), CAPABILITIES (versões/operações/limites), DECISIONS (alternativas/evidência/impacto), TEST_RESULTS (comando/exit code/SHA/ambiente/artefato), BLOCKERS (causa/impacto/dono/ação mínima), CHECKPOINT (missão/branch/SHA/diff/epoch/jobs em voo/efeitos incertos/próxima tarefa/comando), RELEASE_MATRIX (perfil/modo/cliente/OS/arquitetura/operação). Sanitizar segredos. Na troca de executor: verificar SHA, alterações do dono, lease e checkpoint, reconciliar efeitos, assumir autoridade atomicamente quando motor disponível; antes disso usar coordenação Git e arquivo de lock seguro, sem alegar handoff de runtime comprovado. Não depender de histórico privado de chat. Adaptar AGENTS.md/CLAUDE.md ou instruções nativas somente como ponte para fonte única, preservando arquivos existentes.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G8-01 | Persist records in a versioned directory or authorized store. | Every record type below. | Inspect persistence location/versioning/authorization. | Candidate: G00/G04/G06/U11/U15/U18; Plan10-17 related to evidence. | Chosen store and persistence guarantees NOT_VERIFIED. |
| G8-02 | REQUIREMENTS includes ID. | Each requirement record. | Inspect record field. | Candidate: G00/U18. | Field presence and uniqueness NOT_VERIFIED. |
| G8-03 | REQUIREMENTS includes source. | Each requirement record. | Inspect record field. | Candidate: G00/U18; Plan10-17 related. | Source provenance NOT_VERIFIED. |
| G8-04 | REQUIREMENTS includes profile. | Each requirement record. | Inspect record field. | Candidate: G00/G09/G11/U13/U18; Plan10-18 related. | Profile field/coverage NOT_VERIFIED. |
| G8-05 | REQUIREMENTS includes priority. | Each requirement record. | Inspect record field. | Candidate: G00/U18. | Priority field/values NOT_VERIFIED. |
| G8-06 | REQUIREMENTS includes dependencies. | Each requirement record. | Inspect record field. | Candidate: G00/G04/U11. | Dependency field/graph NOT_VERIFIED. |
| G8-07 | REQUIREMENTS includes owner. | Each requirement record. | Inspect record field. | Candidate: G00/U18. | Owner field/assignment NOT_VERIFIED. |
| G8-08 | REQUIREMENTS includes criterion. | Each requirement record. | Inspect record field. | Candidate: G00/G07/U18; Plan10-17 related. | Acceptance criterion field/quality NOT_VERIFIED. |
| G8-09 | REQUIREMENTS includes state. | Each requirement record. | Inspect record field. | Candidate: G00/G04/U11. | State field and permitted values NOT_VERIFIED. |
| G8-10 | REQUIREMENTS includes evidence. | Each requirement record. | Inspect record field and artifact reference. | Candidate: G00/G11/U18; Plan10-17 related. | Evidence field integrity NOT_VERIFIED. |
| G8-11 | TASKS includes DAG. | Each task graph. | Inspect task record. | Candidate: G04/U11. | DAG completeness/correctness NOT_VERIFIED. |
| G8-12 | TASKS includes lease. | Lease-based execution. | Inspect task record/lease events. | Candidate: G04/U11; Plan10-06 related. | Lease persistence/ownership NOT_VERIFIED. |
| G8-13 | TASKS includes attempt. | Each attempt. | Inspect task record/counter. | Candidate: G04/G05/U11/U17. | Attempt accounting NOT_VERIFIED. |
| G8-14 | TASKS includes deadline. | Each task. | Inspect task record. | Candidate: G04/G05/U11/U17; Plan10-10 related. | Deadline field/enforcement NOT_VERIFIED. |
| G8-15 | TASKS includes budget. | Each task/job. | Inspect task record and accounting. | Candidate: G05/U08/U17; Plan10-07/.10 related. | Budget basis/accounting NOT_VERIFIED. |
| G8-16 | CAPABILITIES includes versions. | Each capability. | Inspect record. | Candidate: G09/U02/U09/U19. | Capability version inventory NOT_VERIFIED. |
| G8-17 | CAPABILITIES includes operations. | Each capability. | Inspect record. | Candidate: G09/U02/U09/U19. | Operation inventory NOT_VERIFIED. |
| G8-18 | CAPABILITIES includes limits. | Each capability. | Inspect record. | Candidate: G00/G05/G09/U02/U08/U19. | Limit inventory NOT_VERIFIED. |
| G8-19 | DECISIONS includes alternatives. | Each decision. | Inspect record. | Candidate: G00/U18. | Alternative record completeness NOT_VERIFIED. |
| G8-20 | DECISIONS includes evidence. | Each decision. | Inspect record. | Candidate: G00/U18; Plan10-17 related. | Evidence traceability NOT_VERIFIED. |
| G8-21 | DECISIONS includes impact. | Each decision. | Inspect record. | Candidate: G00/U18. | Impact field/content NOT_VERIFIED. |
| G8-22 | TEST_RESULTS includes command. | Each test record. | Inspect record. | Candidate: G07/G11/U18; Plan10-02/.17 related. | Command field/completeness NOT_VERIFIED. |
| G8-23 | TEST_RESULTS includes exit code. | Each test record. | Inspect record. | Candidate: G07/G11/U18; Plan10-17 related. | Exit code field/completeness NOT_VERIFIED. |
| G8-24 | TEST_RESULTS includes SHA. | Each test record. | Compare recorded SHA to tested artifact. | Candidate: G00/G11/U18; Plan10-01/.17 related. | Tested SHA integrity NOT_VERIFIED. |
| G8-25 | TEST_RESULTS includes environment. | Each test record. | Inspect record. | Candidate: G00/G11/U18/U23; Plan10-02 related. | Environment field/reproducibility NOT_VERIFIED. |
| G8-26 | TEST_RESULTS includes artifact. | Each test record. | Inspect record/reference. | Candidate: G00/G11/U18. | Artifact field/integrity NOT_VERIFIED. |
| G8-27 | BLOCKERS includes cause. | Each blocker. | Inspect record. | Candidate: G00/U17. | Cause evidence NOT_VERIFIED. |
| G8-28 | BLOCKERS includes impact. | Each blocker. | Inspect record. | Candidate: G00/U17. | Impact/dependency analysis NOT_VERIFIED. |
| G8-29 | BLOCKERS includes owner. | Each blocker. | Inspect record. | Candidate: G00/U17. | Owner assignment NOT_VERIFIED. |
| G8-30 | BLOCKERS includes minimum action. | Each blocker. | Inspect record. | Candidate: G00/U17. | Action specificity NOT_VERIFIED. |
| G8-31 | CHECKPOINT includes mission. | Each checkpoint. | Inspect record. | Candidate: G00/U18. | Mission identity NOT_VERIFIED. |
| G8-32 | CHECKPOINT includes branch. | Each checkpoint. | Compare to Git. | Candidate: G00/G11/U18; Plan10-01 related. | Branch parity NOT_VERIFIED. |
| G8-33 | CHECKPOINT includes SHA. | Each checkpoint. | Compare to repository SHA. | Candidate: G00/G11/U18; Plan10-01 related. | SHA parity NOT_VERIFIED. |
| G8-34 | CHECKPOINT includes diff. | Each checkpoint. | Compare checkpoint to actual diff. | Candidate: G00/U18. | Diff completeness NOT_VERIFIED. |
| G8-35 | CHECKPOINT includes epoch. | Each checkpoint/runtime epoch. | Inspect record. | Candidate: G04/U11. | Epoch semantics and field NOT_VERIFIED. |
| G8-36 | CHECKPOINT includes in-flight jobs. | Each checkpoint. | Compare record to job state. | Candidate: G04/U11; Plan10-06 related. | In-flight job snapshot NOT_VERIFIED. |
| G8-37 | CHECKPOINT includes uncertain effects. | Effects may be uncertain. | Compare record to effect ledger. | Candidate: G04/U11/U21. | Effect reconciliation/data NOT_VERIFIED. |
| G8-38 | CHECKPOINT includes next task. | Each checkpoint. | Inspect record. | Candidate: G00/U18. | Next-task accuracy NOT_VERIFIED. |
| G8-39 | CHECKPOINT includes exact command. | Each checkpoint. | Inspect record and rerunability. | Candidate: G00/U18; Plan10-02 related. | Command exactness NOT_VERIFIED. |
| G8-40 | RELEASE_MATRIX includes profile. | Each supported/release combination. | Inspect matrix. | Candidate: G09/G11/U13/U18/U23; Plan10-18 related. | Profile dimensions NOT_VERIFIED. |
| G8-41 | RELEASE_MATRIX includes mode. | Each supported/release combination. | Inspect matrix. | Candidate: G09/U12/U13/U23. | Mode dimensions NOT_VERIFIED. |
| G8-42 | RELEASE_MATRIX includes client. | Each supported/release combination. | Inspect matrix. | Candidate: G01/G09/U02/U13/U23; Plan10-03/.18 related. | Client dimensions NOT_VERIFIED. |
| G8-43 | RELEASE_MATRIX includes OS. | Each supported/release combination. | Inspect matrix. | Candidate: G09/G11/U13/U23; Plan10-18 related. | OS dimensions NOT_VERIFIED. |
| G8-44 | RELEASE_MATRIX includes architecture. | Each supported/release combination. | Inspect matrix. | Candidate: G09/G10/U13/U18/U23; Plan10-18 related. | Architecture dimensions NOT_VERIFIED. |
| G8-45 | RELEASE_MATRIX includes operation. | Each supported/release combination. | Inspect matrix. | Candidate: G09/G11/U13/U18. | Operation dimensions NOT_VERIFIED. |
| G8-46 | Sanitize secrets in persisted records. | All record stores. | Inspect stored data and sanitizer. | Candidate: G02/G06/U10/U15/U20; Plan10-13 related. | All-store secret scan NOT_VERIFIED. |
| G8-47 | On executor change, verify SHA. | Executor handoff. | Compare checkpoint/repository SHA. | Candidate: G00/G04/U11/U18; Plan10-01 related. | Handoff SHA parity NOT_VERIFIED. |
| G8-48 | On executor change, verify owner changes. | Executor handoff. | Compare current diff/files to owner baseline. | Candidate: G00/U18. | Owner-change preservation NOT_VERIFIED. |
| G8-49 | On executor change, verify lease. | Lease mechanism exists. | Inspect lease validity/ownership. | Candidate: G04/U11; Plan10-06 related. | Lease reconciliation NOT_VERIFIED. |
| G8-50 | On executor change, verify checkpoint. | Executor handoff. | Compare checkpoint with actual state. | Candidate: G00/U18. | Checkpoint validity NOT_VERIFIED. |
| G8-51 | Reconcile effects at executor change. | Effects may exist/uncertain. | Inspect effect records/reconciliation. | Candidate: G04/U11/U21. | Reconciliation evidence NOT_VERIFIED. |
| G8-52 | Atomically assume authority when runtime engine is available. | Runtime authority engine available. | Verify atomic authority transition. | Candidate: G04/U11; Plan10-06 related to state/job race. | Engine availability and atomicity NOT_VERIFIED. |
| G8-53 | Before runtime engine availability, use Git coordination. | Runtime engine unavailable. | Inspect Git coordination procedure. | Candidate: G00/G04/U11/U18. | Coordination behavior NOT_VERIFIED. |
| G8-54 | Before runtime engine availability, use a safe lock file. | Runtime engine unavailable. | Inspect lock creation/ownership/release/concurrency. | Candidate: G04/U11. | Lock safety NOT_VERIFIED. |
| G8-55 | Do not claim runtime handoff proved before the engine is available. | Runtime authority engine unavailable. | Audit claims against runtime evidence. | Candidate: G00/G04/U18; Plan10-17 related to evidence-backed claims. | Current claim audit NOT_VERIFIED. |
| G8-56 | Do not depend on private chat history. | Handoff/continuation. | Test continuation from persisted records alone. | Candidate: G00/U18. | Independent resumability NOT_VERIFIED. |
| G8-57 | Adapt AGENTS.md/CLAUDE.md/native instructions only as a bridge to one source of truth. | Such instruction files exist/are adapted. | Compare instructions to canonical source. | Candidate: G00/U18; no Plan10 criterion directly establishes this. | Canonical source and instruction parity NOT_VERIFIED. |
| G8-58 | Preserve existing instruction files during adaptation. | Existing files present. | Compare before/after and retain unrelated content. | Candidate: G00/U18. | Preservation proof NOT_VERIFIED. |

## §9 — Definição de pronto e nota

### Source §9, line 38 — SHA-256 `099C5CF1A5DB594799B3059B0C7F656A84177B701CB9DB672402A3C6E0E30697`

> Aplicar integralmente seção 7 do Plano V3.1. Percentual = requisitos obrigatórios verificados / total obrigatório, incluindo bloqueados. Não reclassificar requisitos para inflar nota. Separar nota do plano, implementação e release. Zero alta/crítica aberta, zero bloqueador obrigatório, zero regressão crítica, auditoria independente e evidência no SHA final. 100/100 somente com todos os critérios obrigatórios. Nenhum teste removido, segurança reduzida, erro engolido ou hardcode para simular funcionamento. Não prometer ausência absoluta de bugs.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G9-01 | Apply Plan V3.1 §7 in full. | Completion/release evaluation. | Compare evaluation to all normative Plan §7 items. | Candidate: Plan §7 and G11; Plan10 gates are related but do not alone prove whole §7. | Plan §7 item-by-item evaluation NOT_VERIFIED here. |
| G9-02 | Calculate percentage as verified mandatory requirements divided by all mandatory requirements. | Progress reporting. | Inspect requirement denominator and verified numerator. | Candidate: G00/U18; Plan10-17 related to evidence. | Frozen mandatory denominator/numerator NOT_VERIFIED. |
| G9-03 | Include blocked requirements in total mandatory denominator. | Mandatory requirement is blocked. | Reconcile denominator with blocked set. | Candidate: G00/U17/U18. | Blocked-item accounting NOT_VERIFIED. |
| G9-04 | Do not reclassify requirements to inflate score. | All progress/score updates. | Compare historical classifications and reasons. | Candidate: G00/U18. | Classification audit NOT_VERIFIED. |
| G9-05 | Keep Plan score separate from implementation score. | Scores reported. | Inspect report fields and calculation. | Candidate: G00/G11/U18; no Plan10 criterion alone defines separate score types. | Separate score basis NOT_VERIFIED. |
| G9-06 | Keep implementation score separate from release score. | Scores reported. | Inspect report fields and calculation. | Candidate: G00/G11/U18; Plan10 gates are release evidence, not a substitute for separate scores. | Separate score basis NOT_VERIFIED. |
| G9-07 | Have zero open high findings. | Before 100/100 completion. | Review open finding register. | Candidate: G02/G07/G11/U10/U16/U21. | Severity taxonomy and open count NOT_VERIFIED. |
| G9-08 | Have zero open critical findings. | Before 100/100 completion. | Review open finding register. | Candidate: G02/G07/G11/U10/U16/U21. | Severity taxonomy and open count NOT_VERIFIED. |
| G9-09 | Have zero mandatory blockers. | Before 100/100 completion. | Review blockers against mandatory matrix. | Candidate: G00/G11/U17/U18. | Mandatory blocker classification NOT_VERIFIED. |
| G9-10 | Have zero critical regressions. | Before 100/100 completion. | Regression evidence on final SHA. | Candidate: G07/G11/U18. | Critical regression inventory and final rerun NOT_VERIFIED. |
| G9-11 | Obtain independent audit. | Before 100/100 completion. | Independent audit report. | Candidate: G07/G11/U16; Plan10-09 related to independent auditor context. | Auditor independence and scope NOT_VERIFIED. |
| G9-12 | Retain evidence on final SHA. | Before 100/100 completion. | Match evidence SHA to final integrated SHA. | Candidate: G00/G11/U18; Plan10-01/.17 related. | Final SHA and evidence set NOT_VERIFIED. |
| G9-13 | Assign 100/100 only when every mandatory criterion passes. | Score 100/100. | Reconcile all mandatory criteria and statuses. | Candidate: G00/G11/U18; Plan10-17 related to evidence. | Complete mandatory set and verified statuses NOT_VERIFIED. |
| G9-14 | Do not remove tests. | Changes to tests/quality gates. | Compare test inventory/history/diff. | Candidate: G07/G11/U18. | Test deletion audit NOT_VERIFIED. |
| G9-15 | Do not reduce security. | Changes affecting security controls. | Compare security baseline and controls. | Candidate: G02/G08/U10/U21. | Security regression audit NOT_VERIFIED. |
| G9-16 | Do not swallow errors. | Error-handling paths. | Inspect/execute failure paths and telemetry. | Candidate: G04/G05/G06/U11/U15. | Error propagation/visibility NOT_VERIFIED. |
| G9-17 | Do not use hardcoding to simulate functionality. | Product behavior and tests. | Inspect code/config and real integration behavior. | Candidate: G07/G09/U02/U03/U19. | Mock/fixture and runtime audit NOT_VERIFIED. |
| G9-18 | Do not promise absolute absence of bugs. | Product/report claims. | Review public/internal claims. | Candidate: G00/G11/U18; Plan10-17 related to evidence-backed claims. | Claim audit NOT_VERIFIED. |

## §10 — Entrega e retomada

### Source §10, line 41 — SHA-256 `1149B572847A4A912BDD13DEC1551CB50DEC26DE3B3E48FD84F16A7FEE2BA64E`

> Entregar código integrado localmente, diff/commits locais conforme política do repo, pacote instalável, configuração exemplo sem segredos, instruções por cliente/perfil, arquitetura, ADRs, inventário de tools/provedores, testes e relatórios, SBOM, hashes, runbooks, backup/restore e rollback. Relatório final: SHA, perfil, requisitos PASS/FAIL/BLOCKED, comandos e exit codes, métricas antes/depois, custos reais conhecidos, riscos residuais, decisões autônomas, funcionalidades preservadas, bloqueios com responsável e ação mínima, próximo comando exato. Se faltar capacidade externa, declarar BLOCKED_BY_EXTERNAL_DEPENDENCY e não simular. Se limite de sessão, checkpoint com branch, SHA, arquivos alterados, testes pendentes, tarefas independentes e ordem de retomada. Não declarar conclusão só por gerar relatório. Comece agora G00 e avance automaticamente nos gates autorizados.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G10-01 | Deliver locally integrated code. | Authorized local project delivery. | Inspect integrated checkout and SHA. | Candidate: G00/G11/U18; Plan10-01 related to artifact identity, not local integration equivalence. | Integrated local state NOT_VERIFIED. |
| G10-02 | Deliver local diff/commits according to repository policy. | As repository policy permits/requires. | Compare diff/history to repository rules. | Candidate: G00/G11/U18; Plan10-01 related to code/tag/package/docs SHA only partially. | Repo policy compliance NOT_VERIFIED. |
| G10-03 | Deliver an installable package. | Package is part of deliverable. | Install exact package. | Candidate: G09/G10/G11/U12/U18/U23; Plan10-01/.02/.16 related but not equivalent. | Installability and package profiles NOT_VERIFIED. |
| G10-04 | Deliver example configuration without secrets. | Example configuration delivered. | Inspect configuration and scan for secrets. | Candidate: G02/U10/U20; Plan10-13 is related to non-leakage, not example config acceptance. | Package contents/secret scan NOT_VERIFIED. |
| G10-05 | Deliver instructions per client. | Each supported client. | Reconcile supported clients to instructions. | Candidate: G09/G11/U02/U12/U13/U18/U23; Plan10-03/.18 related. | Client inventory and instructions NOT_VERIFIED. |
| G10-06 | Deliver instructions per profile. | Each supported profile. | Reconcile profiles to instructions. | Candidate: G09/G11/U13/U18/U23; Plan10-18 related. | Profile inventory and instructions NOT_VERIFIED. |
| G10-07 | Deliver architecture documentation. | Project delivery. | Compare docs to implemented architecture. | Candidate: G00/G01/U01/U18; no direct Plan10 outcome. | Documentation/implementation parity NOT_VERIFIED. |
| G10-08 | Deliver ADRs. | Decisions warrant ADRs per project policy. | Inspect decision register and ADR set. | Candidate: G00/U18; no direct Plan10 item. | ADR applicability/completeness NOT_VERIFIED. |
| G10-09 | Deliver tools inventory. | Tools in scope. | Reconcile inventory to discovered/runtime tools. | Candidate: G00/G09/U02/U09/U19; Plan10-03/.18 related. | Inventory accuracy NOT_VERIFIED. |
| G10-10 | Deliver providers inventory. | Providers in scope. | Reconcile inventory to configuration/observed access. | Candidate: G00/G05/G09/U07/U08/U19; Plan10-03/.18 related. | Provider capability/status accuracy NOT_VERIFIED. |
| G10-11 | Deliver tests. | Applicable test artifacts. | Inspect test suite and results. | Candidate: G07/G11/U18; Plan10-02/.03 related. | Test artifact completeness NOT_VERIFIED. |
| G10-12 | Deliver reports. | Project closeout. | Inspect report set and SHA linkage. | Candidate: G00/G11/U18; Plan10-17 related. | Report inventory/completeness NOT_VERIFIED. |
| G10-13 | Deliver SBOM. | Package/release. | Inspect SBOM and link to artifact. | Candidate: G10/G11/U18/U23; Plan10-16 related but exact artifact matching remains separate. | SBOM presence/correspondence NOT_VERIFIED. |
| G10-14 | Deliver hashes. | Delivered artifacts/evidence. | Recompute and compare hashes. | Candidate: G00/G10/G11/U18/U23; Plan10-01/.16 related. | Hash manifest and artifact matching NOT_VERIFIED. |
| G10-15 | Deliver runbooks. | Announced operations. | Map operations/recovery to runbooks. | Candidate: G06/G11/U15/U22; Plan10-14 only partially related. | Runbook completeness/usability NOT_VERIFIED. |
| G10-16 | Deliver backup/restore. | Applicable state/data stores. | Document and demonstrate backup and restore. | Candidate: G03/G06/U05/U20; Plan10-14 related. | Artifact and restore evidence NOT_VERIFIED. |
| G10-17 | Deliver rollback. | Applicable changes/releases. | Document and demonstrate rollback. | Candidate: G06/G09/G10/U12/U19/U23; Plan10-14 related. | Rollback scope/results NOT_VERIFIED. |
| G10-18 | Final report states SHA. | Final report. | Compare report SHA to final integrated state. | Candidate: G00/G11/U18; Plan10-01/.17 related. | SHA identity NOT_VERIFIED. |
| G10-19 | Final report states profile. | Each evaluated profile. | Compare report to profile matrix. | Candidate: G00/G09/G11/U13/U18; Plan10-18 related. | Profile coverage NOT_VERIFIED. |
| G10-20 | Final report lists requirement PASS/FAIL/BLOCKED. | Requirements evaluated. | Reconcile statuses to requirement matrix and evidence. | Candidate: G00/G11/U17/U18; Plan10-17 related. | Status vocabulary/coverage NOT_VERIFIED. |
| G10-21 | Final report lists commands. | Verification commands. | Compare report to execution logs. | Candidate: G00/G11/U18; Plan10-02/.17 related. | Command inventory NOT_VERIFIED. |
| G10-22 | Final report lists exit codes. | Verification commands. | Compare report to actual command exit codes. | Candidate: G00/G11/U18; Plan10-17 related. | Exit-code fidelity NOT_VERIFIED. |
| G10-23 | Final report lists before/after metrics. | Metrics are available/applicable. | Compare metric values and measurement context. | Candidate: G10/U14/U24; no exact Plan10 counterpart. | Metric selection, baseline and results NOT_VERIFIED. |
| G10-24 | Final report lists known actual costs. | Costs observed/available. | Reconcile with provider invoices/usage/accounting. | Candidate: G05/U08/U17; Plan10-07/.10 related. | Cost source/completeness NOT_VERIFIED. |
| G10-25 | Final report lists residual risks. | Closeout. | Compare report to risk register. | Candidate: G00/G11/U18; Plan10-17 related to evidence-backed claims. | Risk register reconciliation NOT_VERIFIED. |
| G10-26 | Final report lists autonomous decisions. | Autonomous decisions made. | Compare report to decision log. | Candidate: G00/U18. | Decision log coverage NOT_VERIFIED. |
| G10-27 | Final report lists preserved functionality. | Existing functionality in scope. | Compare baseline flows to final release. | Candidate: G00/G07/G11/U18/U19. | Baseline inventory/regression evidence NOT_VERIFIED. |
| G10-28 | Final report lists blockers with owner. | Blockers exist. | Compare blocker entries and assigned owner. | Candidate: G00/U17/U18. | Blocker ownership NOT_VERIFIED. |
| G10-29 | Final report lists minimum action for each blocker. | Blockers exist. | Inspect action specificity. | Candidate: G00/U17/U18. | Action and dependency NOT_VERIFIED. |
| G10-30 | Final report gives exact next command. | Work remains or continuation needed. | Execute/validate that command if applicable. | Candidate: G00/U18. | Command accuracy/rerunnability NOT_VERIFIED. |
| G10-31 | If external capability is missing, declare `BLOCKED_BY_EXTERNAL_DEPENDENCY`. | Required external capability unavailable. | Verify missing dependency and report exact state. | Candidate: G00/G09/U17/U18/U23. | External dependency inventory/status NOT_VERIFIED. |
| G10-32 | Do not simulate missing external capability. | Same condition. | Compare claims with real external execution evidence. | Candidate: G09/U02/U03/U19/U23; Plan10-03 related to real clients. | Mock-vs-real claim audit NOT_VERIFIED. |
| G10-33 | On session limit, checkpoint branch. | Session limit occurs. | Inspect checkpoint. | Candidate: G00/U18; Plan10-01 related. | Session-limited checkpoint NOT_VERIFIED. |
| G10-34 | On session limit, checkpoint SHA. | Session limit occurs. | Compare checkpoint SHA to repository. | Candidate: G00/G11/U18; Plan10-01 related. | SHA parity NOT_VERIFIED. |
| G10-35 | On session limit, checkpoint changed files. | Session limit occurs. | Compare checkpoint to diff/status. | Candidate: G00/U18. | Changed-file inventory NOT_VERIFIED. |
| G10-36 | On session limit, checkpoint pending tests. | Session limit occurs. | Compare checkpoint to test plan/results. | Candidate: G00/G07/U18. | Pending-test completeness NOT_VERIFIED. |
| G10-37 | On session limit, checkpoint independent tasks. | Session limit occurs. | Compare tasks/dependencies. | Candidate: G00/G04/U11/U17. | Independence assessment NOT_VERIFIED. |
| G10-38 | On session limit, checkpoint resumption order. | Session limit occurs. | Inspect ordered continuation steps. | Candidate: G00/U18. | Resume order validity NOT_VERIFIED. |
| G10-39 | Do not declare completion merely because a report was generated. | Any final report. | Compare completion claim to requirements/evidence. | Candidate: G00/G11/U18; Plan10-17 related. | Completion claim audit NOT_VERIFIED. |
| G10-40 | Start at G00. | Goal execution. | Inspect gate history. | Candidate: G00; source-declared start gate. | G00 baseline and current status NOT_VERIFIED by this artifact. |
| G10-41 | Advance automatically through authorized gates. | Further gates authorized and dependencies satisfied. | Inspect gate progression and authorization. | Candidate: G00–G11/U01–U24; related to roadmap, not blanket authorization for external/destructive actions. | Current authorization boundary and progression NOT_VERIFIED. |

### Source §10, line 42 — SHA-256 `02D6E68F5617ED38EEE38A597890C30FA3953FDBF2E1BDF7E8B18EF9224FD0D9`

> Relatório final inclui matriz U01–U24, G00–G11, requisitos históricos D/N rastreados, decisões autônomas, riscos residuais, bloqueios externos, evidências e comandos. Entregar pacote local e documentação por perfil; não publicar sem autorização. Se faltar acesso, declarar BLOCKED_BY_EXTERNAL_DEPENDENCY com operação exata e responsável, sem expor segredo. Se ainda há tarefa independente executável, continuar.

| Draft locator | Independently verifiable outcome / action / invariant | Conditionality / profile | Acceptance or evidence method prescribed by source | Candidate-only links and rationale | Explicit gap (`NOT_VERIFIED`) |
|---|---|---|---|---|---|
| G10-42 | Final report includes U01–U24 matrix. | Final report. | Compare report to all U IDs. | Candidate: G00/G11/U18; Plan10-17 related to evidence, not matrix equivalence. | Complete matrix/status evidence NOT_VERIFIED. |
| G10-43 | Final report includes G00–G11 matrix. | Final report. | Compare report to all G IDs. | Candidate: G00/G11/U18. | Complete matrix/status evidence NOT_VERIFIED. |
| G10-44 | Trace historical D/N requirements. | Historical D/N requirements exist. | Trace each historical item to current disposition. | Candidate: G00/G11/U18; Plan10-17 related but not full historical traceability. | Historical D/N inventory and trace NOT_VERIFIED. |
| G10-45 | Final report includes autonomous decisions. | Decisions made autonomously. | Compare report to decision register. | Candidate: G00/U18. | Completeness NOT_VERIFIED. |
| G10-46 | Final report includes residual risks. | Final report. | Compare to risk register. | Candidate: G00/G11/U18. | Risk reconciliation NOT_VERIFIED. |
| G10-47 | Final report includes external blockers. | External blockers exist. | Compare to blocker register and evidence. | Candidate: G00/U17/U18/U23. | Blocker completeness NOT_VERIFIED. |
| G10-48 | Final report includes evidence. | Final report. | Inspect references, SHA and artifacts. | Candidate: G00/G11/U18; Plan10-17 related. | Evidence completeness/integrity NOT_VERIFIED. |
| G10-49 | Final report includes commands. | Final report. | Compare to command records. | Candidate: G00/G11/U18. | Command completeness NOT_VERIFIED. |
| G10-50 | Deliver local package. | Local delivery. | Inspect package artifact/install. | Candidate: G09/G10/U12/U18/U23; Plan10-01/.02 related. | Package presence/installability NOT_VERIFIED. |
| G10-51 | Deliver documentation per profile. | Each supported profile. | Reconcile profile matrix and documentation. | Candidate: G09/G11/U13/U18/U23; Plan10-18 related. | Profile/documentation coverage NOT_VERIFIED. |
| G10-52 | Do not publish without authorization. | Publication action. | Verify authorization before publication. | Candidate: G00/G09/G11/U18; no Plan10 criterion itself grants authorization. | Publication history/authorization NOT_VERIFIED. |
| G10-53 | If access is missing, declare external dependency blocker. | Required access is missing. | Record dependency and status. | Candidate: G00/G09/U17/U18/U23. | Missing access and blocker record NOT_VERIFIED. |
| G10-54 | State the exact operation blocked by missing access. | External blocker reported. | Inspect blocker description. | Candidate: G00/U17/U18. | Operation specificity NOT_VERIFIED. |
| G10-55 | Assign a responsible party for missing-access blocker. | External blocker reported. | Inspect blocker owner. | Candidate: G00/U17/U18. | Responsibility assignment NOT_VERIFIED. |
| G10-56 | Do not expose secrets when reporting missing access. | External blocker report. | Inspect report for secrets. | Candidate: G02/U10/U15/U20; Plan10-13 related. | Secret scan of report NOT_VERIFIED. |
| G10-57 | Continue if an independent executable task remains. | Such task exists and is safe/authorized. | Compare task graph/blocker and work performed. | Candidate: G00/G04/U11/U17; Plan10-06 related only to jobs/concurrency. | Independence, authorization and continuation NOT_VERIFIED. |

## Candidate-link reconciliation and distinction from Plan §10

The Plan §10 ledger contains 18 criteria (`PLAN10-01`…`PLAN10-18`) and explicitly keeps their canonical backlinks `NOT_MAPPED`. The present source has additional obligations around governance, state, gate procedure, operational records, scoring, delivery and continuation. The following are **candidate-only** relations and preserve source obligations even where a Plan criterion is adjacent:

| GOAL source outcomes | Candidate Plan §10 links | Relationship; why not presumed equivalent |
|---|---|---|
| §§5–6 inventory, exact evidence and checkpoint requirements | PLAN10-02, PLAN10-17 | Overlap on reproducibility/evidence. GOAL additionally prescribes inventory dimensions, fields, update cadence and state handling. |
| §5 cost, retries, escalation and concurrency | PLAN10-06, PLAN10-07, PLAN10-08, PLAN10-10 | Overlap on job survival/budget/retries/escalation. GOAL adds pre-call limits, no-spend default, unknown-cost rule, attempt/depth/cooldown rules and error-specific actions. |
| §§5–6 auditor requirements | PLAN10-09 | Overlap on auditor independence/context. GOAL also prescribes per-gate review, input requirements/artifacts, read-only access, rerun on final SHA and truthful fallback when reviewer unavailable. |
| §§6–7 client/mode/platform tests | PLAN10-03, PLAN10-18 | Overlap on target clients and profiles. GOAL explicitly requires three real clients, four modes, two handoff directions, Windows/Linux and every announced architecture, plus many other scenarios. |
| §§5,7,8 secrecy/redaction | PLAN10-11, PLAN10-13 | Overlap on injection/security and leakage. GOAL explicitly states timing, sanitized records, named stores/fields, and no secret exposure. |
| §§7–8 recovery/lease/backup/handoff | PLAN10-06, PLAN10-14 | Overlap on state/jobs and backup/restore/rollback. GOAL includes restart, lease dispute, export/import, upgrade/rollback and executor handoff records/procedure. |
| §9 score and completion gate | PLAN10-17, PLAN10-18 | Overlap on claims/evidence and profiles. GOAL prescribes a distinct numerator/denominator rule, blocked-item denominator, separate plan/implementation/release scores and zero-finding conditions. |
| §10 release artifacts and report | PLAN10-01, PLAN10-02, PLAN10-14, PLAN10-16, PLAN10-17, PLAN10-18 | Overlap on SHA, reproducibility, recovery, SBOM, evidence and profiles. GOAL separately requires local package/config/docs/ADRs/inventories/runbooks, report fields, historical D/N tracing and session handoff. |

Plan source links above are candidate relations taken from the current canonical backlink ledger; they remain `NOT_MAPPED`. They do not erase the GOAL rows. This draft crosswalk does not repeat all Plan criterion text because the source of each GOAL obligation remains the exact GOAL line quoted above.

### Candidate V3.2 A/H relations

| Source outcomes | V3.2 candidate links | Relationship and boundary |
|---|---|---|
| §6 gate mapping / §7 execution profile and tests | A01, A02, A03, A08, A09; H01–H18 where the existing A/H source ledger ties compatibility, execution, tests, release or report evidence to the corresponding topics | Candidate crosswalk only. A/H mappings may overlap a topic or test family; no A/H ID substitutes for the exact GOAL action, its conditions, its evidence requirements, or the independent outcomes above. |
| §5 and §8 orchestration, budgets, state, handoff | A04–A07; H04–H10, H12–H14 where related in the source ledger | Candidate relation to orchestration/job/recovery concerns. Preserve independent source outcomes and unverified runtime/evidence gaps. |
| §9/§10 quality, release evidence, package provenance | A08–A09; H13, H15–H18 where related in the source ledger | Candidate relation to evaluation, artifacts and final claims. Does not prove 100/100, final SHA, release readiness, or implementation status. |
| §7 malicious-tool/security cases | A03 and H11 (as linked by relevant source ledger entries) | Candidate security/test relation only. Does not establish attack coverage or runtime denial. |

No A/H mapping is asserted as a direct source-declared equivalence here. Where this document gives an A/H family rather than an individual ID on a row, it flags only a search lead; the row remains `NOT_VERIFIED` pending exact candidate-row reconciliation. The A/H candidate inventory is incomplete as a per-atom mapping and must not be interpreted as exhaustive equivalence evidence.

## Structural coverage check

- Normative body lines selected from the source: **11/11 represented** — 22, 23, 24, 27, 28, 29, 32, 35, 38, 41, 42.
- Numbered sections in scope: **6/6 represented** — §§5–10.
- Explicit numeric/enumerated requirements: section gate mapping in §6 line 29 is decomposed into 66 rows; §7 line 32 test/client/mode/platform/UI/auditor clauses are decomposed into 52 rows, with source conditionality retained.
- Every draft row has a locator, outcome, conditionality/profile, source-prescribed acceptance/evidence method, candidate-only relation/rationale and explicit `NOT_VERIFIED` gap.
- This is a manual structural coverage check against the 11 exact source lines and the enumerated content visible in them. It is **not** an automated semantic parser, exhaustive verification of every candidate matrix row, or certification that no compound proposition remains inside a draft outcome.
- Hash reproducibility can be checked by hashing exact source lines using UTF-8 after NFC normalization and excluding line terminators; whole-file raw SHA-256 is recorded above. The ordered manifest digest was independently recalculated from these exact line hashes during this turn; it validates the recorded line-hash list, not semantic completeness of the decomposition.

## Explicit limits and unresolved work

1. This is a draft traceability artifact, not canonical acceptance. Do not use its row count as denominator or progress percentage.
2. No implementation state, test PASS, release state, or completion claim is established by this document.
3. G/U, Plan10 and A/H links are analytical candidates; source overlap is distinguished from equivalence. Exact A/H per-row backlinks still require row-by-row review of the V3.2 source ledger and G00 decisions.
4. Existing G00 decisions and matrices may contain partial or provisional conclusions. Their current status was not promoted or rewritten here; semantic equivalence remains `NOT_VERIFIED` unless the source itself states a mapping (the G/U matrix in §6 line 29 does so for its listed pairs).
5. Numeric limits in §§5 are reproduced as source obligations; this draft does not claim the runtime enforces them or select additional numeric thresholds.
6. Conditional requirements (e.g. UI, external credentials, missing access, runtime engine availability, announced architectures, available auditors, session limits) are not treated as universally applicable without the source condition.
7. Exact source text hashes were computed for every source body line listed. The ordered manifest digest was recomputed against the source-line hashes and recorded above; semantic decomposition and candidate mapping remain `NOT_VERIFIED`.
