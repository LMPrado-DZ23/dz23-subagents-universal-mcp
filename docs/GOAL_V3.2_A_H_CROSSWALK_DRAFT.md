# V3.2 — Crosswalk analítico de A01–A09 e H01–H18

Status: **rascunho de rastreabilidade; G00 aberto; nenhuma relação analítica foi aprovada como deduplicação**.

As ligações abaixo são uma análise de cobertura proposta, não links declarados pelo adendo. Elas não criam critérios novos, não removem obrigações G/U e não alteram o roll-up provisório. A01–A09 são subentregas; H01–H18 são cenários adicionais de homologação. Fontes: [adendo V3.2 A/H](DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42), [ledger atual](GOAL_V3.2_ADENDUM_TRACEABILITY.md:18), [crosswalk §10](GOAL_V3.1_18_CRITERIA_CROSSWALK.md:11).

## A01–A09 — mapa de resultados, fontes e gaps de aceite

O adendo enumera A01–A09 e declara somente seus vínculos A→G na cláusula de rastreabilidade (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`). Não declara vínculos A→U nem A→§10. Para cada linha abaixo, a existência do vínculo A→G é **SOURCE-DECLARED MAPPING**, mas a equivalência/cobertura do resultado A com o aceite do G correspondente continua `NOT_VERIFIED`; candidatos U e §10 são **ANALYTICAL / NOT SOURCE DECLARED / CANDIDATE / NOT_VERIFIED**. “Candidato” significa apenas possível cobertura temática, nunca equivalência ou aceite. A matriz G00–G11 e U01–U24 continua normativa e íntegra (`STATE/GOAL_MASTER_V3.1.txt:27-29`; `STATE/PLAN_MASTER_V3.1.txt:17-28,31-91`). A01–A09 não criam nem substituem unidades do denominador.

O adendo exige rastrear requisito→arquivo→teste→evidência→status, decisões ADR, checkpoints e SHA (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`); para cada caso H exige comando, versão, SHA, ambiente, exit code, evidência redigida e resultado esperado/observado (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:45`). A lacuna abaixo é a informação de aceite ainda não fixada pela fonte para a subentrega; não é declaração de implementação nem de PASS.

### A01 — baseline, inventário e paridade com a referência

- **Resultado explícito; citação:** inventário baseline e paridade com o plugin de referência; A→G00–G01 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`). G00/G01 definem baseline e contratos como gates (`STATE/PLAN_MASTER_V3.1.txt:17-18`).
- **U candidatos:** U02 (inventário por harness/operação/versão/evidência) e U23 (matriz de compatibilidade e não anunciar suporte não exercitado), ambos candidatos parciais (`STATE/PLAN_MASTER_V3.1.txt:34-35,90-91`). Equivalência `NOT_VERIFIED`.
- **§10 candidatos:** §10.02 baseline reproduzível e §10.17 evidência por claim (`STATE/PLAN_MASTER_V3.1.txt:1019,1034`); §10.03 somente se a comparação envolver contratos/clientes reais (`STATE/PLAN_MASTER_V3.1.txt:1020`). Todos parciais e `NOT_VERIFIED`; §10.15/benchmark não é atribuído a A01: o benchmark está explicitamente em H16/A08 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42,45`).
- **Condições/perfil:** fixar referência, SHA/árvore e escopo comparável; auditar versões, licenças e APIs antes de incorporar código; não alegar superioridade sem benchmark (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:6`). Nenhum perfil/OS/paridade funcional quantitativa específica é definido para A01 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`).
- **Gap de evidência de aceite:** fonte não congela o inventário feature-by-feature, quais fluxos da referência são exigidos, como paridade é decidida, quais diferenças são aceitáveis ou qual revisão aprova o baseline. Faltam esses campos no critério; linha de base reprodutível, SHA, inventário com fonte, claims testados e limitações seriam evidências a registrar, sem inventar threshold. Benchmark comparativo deve ficar no escopo A08/H16.

### A02 — contratos de adapters/runtimes e migrações

- **Resultado explícito; citação:** contratos HostAdapter/ModelProvider/AgentRuntime e migrações; A→G01–G03 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`). A arquitetura exige separar esses componentes, preservar interfaces públicas ou prover migração/compatibilidade versionada, schemas tipados validados em runtime, IDs/campos estáveis e erros classificados (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:12`).
- **U candidatos:** U01 (fronteiras/portas e contratos versionados), U06 (manifesto/contrato de agente), U23 (compatibilidade, migração e rollback), parciais (`STATE/PLAN_MASTER_V3.1.txt:31-33,46-48,90-91`). `NOT_VERIFIED`.
- **§10 candidato:** §10.03 cobre contrato MCP/clientes, apenas parte do objeto A02 (`STATE/PLAN_MASTER_V3.1.txt:1020`). A leitura do conjunto §10.01–§10.18 não encontra critério que nomeie integralmente os três contratos e suas migrações; não há link direto demonstrado para o restante (`STATE/PLAN_MASTER_V3.1.txt:1018-1035`).
- **Condições/perfil:** preservar APIs existentes ou fornecer migração/compatibilidade versionada; schemas precisam de validação runtime e resultados/erros devem manter os campos e classes declarados (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:12`).
- **Gap de evidência de aceite:** não estão definidos a versão anterior de origem, janela N/N-1, conjunto de migrations, política de breaking change, critérios de aceitação para cada campo nem matriz de adapters/runtimes a cobrir. Evidência candidata: contratos e schemas versionados, validação positiva/negativa em runtime, migração e rollback, testes de compatibilidade pública e classificação de erros/secrets; aprovação/equivalência `NOT_VERIFIED`.

### A03 — políticas de execução e workspace isolado

- **Resultado explícito; citação:** políticas e workspace isolado; A→G02/G08 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`).
- **U candidatos:** U09 (registro/permissões/efeitos de ferramentas), U10 (authn/authz e fronteiras entre harness/projetos) e U21 (segurança de agentes e efeitos), candidatos parciais (`STATE/PLAN_MASTER_V3.1.txt:55-60,88-89`).
- **§10 candidatos:** §10.04 autorização server-side, §10.05 isolamento de projeto, §10.11 contexto não confiável e §10.12 execução dentro da política (`STATE/PLAN_MASTER_V3.1.txt:1021-1022,1028-1029`). §10.12 cobre apenas parte do escopo. Todos `NOT_VERIFIED`.
- **Condições/perfil:** perfis declarados: `ANALYSIS_ONLY`, `READ_ONLY_REVIEW`, `PATCH_PROPOSAL`, `ISOLATED_EXECUTION`, `APPROVED_INTEGRATION`; edição/teste só com política e isolamento comprovados; se isolamento de SO/container/VM adequado faltar para código não confiável, recusar execução; não aplicar patch automaticamente ao checkout principal; preservar mudanças locais (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:21`).
- **Gap de evidência de aceite:** não há matriz perfil×operação×permissão nem prova/threshold de isolamento por ambiente. Registrar provas de deny-by-default, broker e escopo de arquivos, symlink/junction/traversal/TOCTOU/hooks/dependências/egress, limites, cancelamento da árvore e efeito incerto, diff e preservação de alterações locais; critérios de aprovação por cenário permanecem `UNKNOWN` (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:21,45`).

### A04 — jobs duráveis, leases, sessões e ledger

- **Resultado explícito; citação:** jobs duráveis, leases, sessões e ledger; A→G03–G06 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`).
- **U candidatos:** U04 (lease/fencing/handoff), U05 (memória/contexto/checkpoints), U08 (reserva/settlement/ledger e routing), U11 (DAG, persistência, recovery e DLQ), todos parciais (`STATE/PLAN_MASTER_V3.1.txt:40-45,52-53,61-62`).
- **§10 candidatos:** §10.06 concorrência/restart/jobs, §10.07 orçamento concorrente e §10.08 contabilização de retries/reviewers/escaladas; §10.08 só cobre esse aspecto quando retries/revisões/escaladas fizerem parte do campo ledger avaliado (`STATE/PLAN_MASTER_V3.1.txt:1023-1025`). São links parciais `NOT_VERIFIED`; não há critério §10 único para A04. §10.14 não é atribuído: backup/restore não está nomeado no resultado A04.
- **Condições/perfil:** estados e transições legais, persistência antes da execução, lease/fencing, reconciliação de efeitos incertos e ausência de promessa exactly-once externo; sessões/checkpoints independentes de harness. Job background persiste após fechar host apenas quando perfil daemon autorizado estiver ativo; stdio sem daemon não promete isso (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:27,30`). Ledger segue os limites de custo e credenciais oficiais (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:33`); consentimento citado em §09 aplica-se ao import/export de transcript (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:30`).
- **Gap de evidência de aceite:** não há matriz completa de stores, falhas/pontos de crash, transições, expiração de lease, retomada, portabilidade de sessão, reconciliação de efeito e atomicidade de reserva/liquidação. Registrar testes por backend, concorrência/restart e efeitos incertos; a fonte não fixa thresholds de disponibilidade/latência nem declara equivalência entre esses campos.

### A05 — adapters P0 e autenticação oficial

- **Resultado explícito; citação:** adapters P0 e autenticação oficial; A→G05/G09 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`).
- **U candidatos:** U02 (combinações de host/runtime e capacidades), U07 (provedores/contas/credenciais), U13 (perfil de implantação), U16 (clientes reais/interoperabilidade), U23 (matriz por versão), candidatos (`STATE/PLAN_MASTER_V3.1.txt:34-35,49-50,67-68,76-77,90-91`).
- **§10 candidatos:** §10.03 é parcial para contrato MCP/clientes alvo e §10.18 para documentação de suporte/perfis (`STATE/PLAN_MASTER_V3.1.txt:1020,1035`). A leitura do conjunto §10.01–§10.18 não encontra critério que demonstre autenticação oficial numa CLI/runtime real; §10.04 trata autorização aplicada no servidor e não deve ser tomado como equivalência da autenticação oficial do adapter (`STATE/PLAN_MASTER_V3.1.txt:1018-1035`).
- **Condições/perfil:** P0 nomeia Claude Code, Codex, Gemini CLI e Qwen Code somente como alvos de execução/host quando interfaces oficiais permitirem. Cada combinação host/runtime tem matriz independente; usar interfaces oficiais não interativas/SDK/app-server suportadas, autenticação legítima, sem extração de cookies ou contorno de quotas; nenhuma marca implica parceria/suporte oficial (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:15`). H02/H03 exigem fluxos reais específicos, incluindo tarefa verificável (`:45`).
- **Gap de evidência de aceite:** a lista exata de pares obrigatórios A05 além dos alvos P0, versões/plataformas por par e limiar de compatibilidade não estão especificados. Evidência por combinação deve distinguir autenticação oficial, instalação, tarefa real, resultado, SHA, versão, plataforma, capacidades, custos/quota e falhas; fixtures/versão detectada não provam fluxo real. Critério de cobertura integral permanece `NOT_VERIFIED` (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:15,45`).

### A06 — operações MCP/CLI/plugins e setup

- **Resultado explícito; citação:** operações MCP/CLI/plugins e setup; A→G07–G09 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`).
- **U candidatos:** U02/U03 (hosts e modos), U09 (tools/skills), U12 (CLI e onboarding), U19 (registry/ciclo de vida) e U22/U23 (operabilidade e compatibilidade), parciais (`STATE/PLAN_MASTER_V3.1.txt:34-38,55-56,64-65,86-90`).
- **§10 candidatos:** §10.03 para operações MCP/clientes, §10.17 para claims demonstrados e §10.18 para perfis/limitações documentados; coberturas parciais (`STATE/PLAN_MASTER_V3.1.txt:1020,1034-1035`). §10.14 não é usado como link de setup: o critério nomeia backup/restore/rollback, não o ciclo de instalação/update/uninstall (`STATE/PLAN_MASTER_V3.1.txt:1031`; `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:18`).
- **Condições/perfil:** MCP/CLI canônicos; plugins, skills, agentes nativos e slash commands somente quando host suportar. Setup detecta sem revelar credenciais e não sobrescreve configuração; instalação idempotente, update, uninstall, rollback e docs por host (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:18`).
- **Gap de evidência de aceite:** inventário canônico operação→tool/CLI→host e versão, comportamento de cada operação e matriz de ciclo de vida por host não estão congelados. Falta definir quais integrações são anunciadas, quais são somente best-effort e critérios de reversibilidade/preservação de configuração; evidência candidata inclui regressão MCP real e instalação/configuração/update/uninstall/rollback em cada combinação anunciada (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:15,18,45`).

### A07 — swarm, revisão, rescue, handoff e integração

- **Resultado explícito; citação:** swarm, revisão, rescue, handoff e integração; A→G07–G09 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`).
- **U candidatos:** U04/U05 (controle e contexto handoff), U06 (papéis e agente auditor), U11 (paralelismo/isolamento de escrita), U16 (interop final) e U21 (autorização/efeitos), parciais (`STATE/PLAN_MASTER_V3.1.txt:40-45,46-48,61-62,76-77,88-89`).
- **§10 candidatos:** §10.06 (jobs concorrentes/restart), §10.09 (auditoria sem contexto compartilhado), §10.12 (patch dentro da política) e §10.03 (clientes/handoff somente na parte de interoperabilidade), parciais e `NOT_VERIFIED` (`STATE/PLAN_MASTER_V3.1.txt:1020,1023,1026,1029`). Nenhum deles, isolado ou em conjunto, prova o fluxo A07 inteiro.
- **Condições/perfil:** revisor distinto do executor; registrar runtime/modelo/tarefa/evidência; paralelizar só trabalho independente; integração serial em conflito. Patch/integração respeitam política, isolamento e autorização; importação nativa só por interface oficial, caso contrário handoff contextual não se apresenta como sessão nativa (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:21,24,30`).
- **Gap de evidência de aceite:** faltam tarefa real/SHA, papéis/independência verificáveis, fixture de falha, conflito controlado, patch isolado, preservação de mudanças concorrentes, formato e checagem de handoff, prova de integração autorizada e critérios por capacidade. H04–H08 dão cenários relacionados, mas não estabelecem thresholds adicionais para A07 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:45`).

### A08 — observabilidade, benchmarks, distribuição e supply chain

- **Resultado explícito; citação:** observabilidade, benchmarks, distribuição e segurança supply chain; A→G06/G10 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`).
- **U candidatos:** U14 (qualidade/benchmarks), U15 (observabilidade/governança), U18 (release), U19 (ciclo de vida), U20 (privacidade), U23 (compatibilidade), U24 (valor/confiabilidade), todos candidatos parciais (`STATE/PLAN_MASTER_V3.1.txt:70-74,82-91`).
- **§10 candidatos:** §10.13 logs/traces, §10.15 golden set/holdout, §10.16 SBOM/licença/provenance, §10.01 consistência SHA/artefato, §10.17 evidência de claims e §10.18 documentação de perfis (`STATE/PLAN_MASTER_V3.1.txt:1018,1030,1032-1035`). Cada link cobre somente seu objeto nomeado. §10.15 não é equivalência para benchmark comparativo; §10.16 não cobre observabilidade/distribuição inteira; todos `NOT_VERIFIED`.
- **Condições/perfil:** medir baseline e comparar com tarefas/ambiente/orçamento equivalentes quando possível; congelar metas antes de otimizar; declarar variabilidade/limites. Release vinculada ao SHA; SBOM/licenças/proveniência e scans; artefato instalável/rollback conforme perfil (`STATE/PLAN_MASTER_V3.1.txt:27,98`; `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:38,45,48`).
- **Gap de evidência de aceite:** protocolo, definições métricas, tamanho de amostra, limites, política/threshold de scan, plataformas e reprodutibilidade não estão definidos por A08. Exigir dados brutos comparáveis e ambiente/SHA; telemetria redigida; SBOM/licenças/provenance/scans ligados ao artefato; instalação e rollback no perfil anunciado. H15/H16 adicionam cenários de release/benchmark, não equivalência total de A08 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:45`).

### A09 — homologação final e auditoria independente

- **Resultado explícito; citação:** homologação e auditoria independente; A→G11 (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`).
- **U candidatos:** U16 (testes reais de interoperabilidade), U18 (release 10/10) e U23 (compatibilidade por versão) são candidatos parciais (`STATE/PLAN_MASTER_V3.1.txt:76-77,82-83,90-91`). G11 exige todos U01–U24 aplicáveis; A09 não os substitui (`STATE/PLAN_MASTER_V3.1.txt:28`).
- **§10 candidatos:** §10.01, §10.17 e §10.18 relacionam SHA/artefato, claims e perfis; §10.03 somente nos cenários de cliente/contrato. São dimensões parciais, não um critério A09 único (`STATE/PLAN_MASTER_V3.1.txt:1018,1020,1034-1035`). Os critérios aplicáveis aos H devem ser ligados por cenário; a leitura de §10.01–§10.18 não fundamenta um mapeamento blanket A09→§10 (`STATE/PLAN_MASTER_V3.1.txt:1018-1035`). `NOT_VERIFIED`.
- **Condições/perfil:** o adendo exige H01–H18; 10/10 vale para todos os MUST do perfil completo, gates anteriores, auditoria independente aprovada e zero falhas críticas/altas conhecidas sem tratamento. Perfil parcial não substitui o completo (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:45,48`).
- **Gap de evidência de aceite:** perfil completo/combinações anunciadas, método e independência do auditor, severidades/thresholds detalhados e artefato de instalação final ainda requerem definição por perfil. Cada H precisa do registro probatório comum; auditoria deve referenciar SHA e artefato final, achados, correções e retestes. A cláusula não autoriza declarar release PASS sem esses registros.

### Regra de interpretação e não deduplicação

Os vínculos A→G acima reproduzem o mapeamento declarado em `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42`; as referências U e §10 são propostas analíticas, nunca vínculos normativos declarados. Para ambos, o estado é `CANDIDATE / NOT_VERIFIED` até comparação campo a campo de objeto, comportamento, condição/perfil e evidência de aceite. Nenhum vínculo prova equivalência, cobertura integral ou deduplicação. A lista A é subentrega; todos os G/U obrigatórios continuam em vigor (`docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:6,42`; `STATE/GOAL_MASTER_V3.1.txt:27-29`). Não se cria denominador, não se agrega nem reduz requisito e não se concede PASS.

H12→§10.16 continua excluído por ausência de objeto comum explícito; H14/H18 continuam sem alvo §10 demonstrado conforme análises preservadas abaixo.


### A01 — baseline verificável da referência (sem declaração de paridade)

**Snapshot da referência:** repositório `openai/codex-plugin-cc`, commit `db52e28f4d9ded852ab3942cea316258ae4ef346` (árvore `ba0f37e8a4d7fbda451b96aa462f2446c9f1e511`). Snapshot público consultado em 2026-12-15. O README descreve explicitamente um plugin de Claude Code que integra o Codex local; não é um orquestrador universal de CLIs. `package.json` desse snapshot declara versão `1.0.6`, `private: true`, Node `>=18.18` e licença `Apache-2.0` no lockfile. O projeto DZ23 tem package `4.4.1`, engines Node `>=22` e licença MIT. Diferenças de pacote/licença/escopo não são nota de qualidade nem autorização para copiar código.

| Capacidade observada na referência | Superfície DZ23 observada no checkout | Disposição A01 |
|---|---|---|
| `/codex:review` read-only, revisa worktree ou branch/base; aceita execução foreground/background | `consensus` pede revisões advisory de 2–5 modelos; `delegate` executa tarefa textual. A semântica e a garantia read-only da referência não são equivalência demonstrada. | Cobertura relacionada; equivalência, processo e resultado real NOT_VERIFIED. |
| `/codex:adversarial-review` read-only e steerable com foco adicional | Há modos de consenso/advisory, mas não se encontrou no contrato MCP uma operação com a mesma seleção explícita de diff/base + foco e garantia read-only específica. | Gap candidato para A01; confirmar contra inventário canônico antes de planejar implementação. |
| `/codex:rescue` delega para subagente `codex:codex-rescue`, via Codex local | `delegate` e `swarm_run` delegam tarefas de texto a provedores/modelos; catálogo de descoberta de CLIs é separado de executor de tarefas. Os registros de progresso dizem que todos os `agent_task_adapter` permanecem `false`. | Distinção material: descoberta/uso de CLI como backend de texto não comprova CLI como agente executor com acesso controlado ao workspace. A01/A05/H03/H05 continuam não verificados. |
| `/codex:status`, `/codex:result`, `/codex:cancel`; jobs background gerenciados pelo plugin | `mission_start`, `mission_status_job`, `mission_pause`, `mission_resume`, `mission_cancel` cobrem ciclo de missão DZ23; contrato de estado/resultado não é a mesma API/semântica. | Relação funcional parcial; testar lifecycle e crash/restart em H07, sem alegar paridade. |
| `/codex:transfer` importa sessão Claude pelo Codex external-agent session importer, sujeito a suporte/versão | `handoff_export` gera briefing Markdown portátil; não declara importação de transcript em sessão nativa do outro harness. | Capacidade distinta; transferência nativa cross-harness segue gap para A07/H08. |
| `/codex:setup` verifica Codex instalado/autenticado e gere gate opcional Stop do Claude | DZ23 oferece `doctor`, configuração e `account_status`; o gate Stop específico Claude/Codex não está declarado como existente. | Cobertura de setup parcial; gate/harness hook é integração opcional a avaliar, sem impor dependência em harness. |
| Integração exige Claude Code, Codex local e Node conforme README | DZ23 é pacote MCP/harness-agnostic declarado, MCP stdio/HTTP, CLI e providers; versões e hosts suportados devem ser verificados por matriz real própria. | Baseline de arquitetura/escopo; não é competição 1:1. |

**Achados A01 que podem virar proposta após confirmação do owner e critérios G00:** (1) finalizar inventário feature-by-feature com identificador, fonte e evidência; (2) decidir explicitamente quais fluxos da referência são objetivo de paridade funcional do DZ23 e quais são específicos ao Claude/Codex; (3) priorizar executor real de CLI/subagente em sandbox e adaptação de resultado, pois o inventário `agent_task_adapter=false` torna a descoberta atual insuficiente para H03/H05; (4) especificar review de diff read-only/adversarial e handoff nativo como capacidades separadas de consenso textual/briefing; (5) deixar benchmark quantitativo e comparativo para protocolo A08/H16, com tarefas, versões, ambiente, orçamento e resultados brutos iguais. Nenhum desses itens é automaticamente aprovado ou entra no denominador por esta nota.

**Fontes e limites:** upstream [README no SHA fixado](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/README.md), [package.json no SHA fixado](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/package.json), [commit e árvore](https://github.com/openai/codex-plugin-cc/commit/db52e28f4d9ded852ab3942cea316258ae4ef346). DZ23: `src/tools.js` (contratos MCP), `src/cli-providers.js` (catálogo/execução como backend), `src/cli.js` (doctor/account status), `docs/GOAL_PROGRESS_STATUS.md` (todos os adapters de tarefa false, limites ACP/native e estado do pacote). Esta é uma leitura estática de README/manifesto/código e ledger; não executa o plugin de referência, não prova suporte atual upstream além do snapshot, não testa runtime DZ23 e não substitui H16.

## H01–H18

Cada texto abaixo resume/quote a lista normativa do adendo. Todos os links G/U e §10 são **ANALYTICAL / NOT SOURCE DECLARED**. Dimensões não explicitadas na fonte são `UNKNOWN`; não inferir hosts, sistemas, versões ou limites.

| ID | Critério fonte | Aplicabilidade explicitada; restante `UNKNOWN` | G/U candidatos — ANALYTICAL | §10 candidatos — ANALYTICAL |
|---|---|---|---|---|
| H01 | Instalação limpa Windows/Linux e macOS quando anunciado; update/uninstall/rollback sem destruir config. | OS conforme texto; versões/arquiteturas e lista anunciada desconhecidas. | G09,G11; U12,U13,U18,U19,U23 | 10.01,10.14,10.18 |
| H02 | Claude Code→Gemini CLI e Claude Code→Qwen Code com tarefa real e resultado verificável. | Pares e tarefa real; OS, versões, transportes, amostra desconhecidos. | G01,G09,G11; U02,U06,U13,U16,U23 | 10.03,10.18 |
| H03 | Codex→runtime independente; outro host compatível→DZ23; mínimo três hosts e três runtimes reais, incluindo Gemini/Qwen para perfil completo. | Requisitos listados; identidade do runtime/host, OS, versão, transporte e tarefa desconhecidos. | G01,G09,G11; U01,U02,U06,U13,U16,U23 | 10.03,10.18 |
| H04 | Revisão read-only sem alterações; revisão adversarial detecta falha semeada. | Workspace e falha; perfil, OS, conjunto e threshold desconhecidos. | G07,G08,G11; U16,U21 | 10.09,10.11 |
| H05 | Rescue corrige defeito reproduzível; testes falham antes e passam depois. | Defeito e antes/depois; seleção, tamanho do patch, host/runtime desconhecidos. | G04,G07,G08,G11; U11,U16,U21 | 10.06,10.09 |
| H06 | Swarm paralelo com conflito controlado, revisão independente e integração sem sobrescrever mudanças. | Requisitos listados; hosts, fixture/conflito, fronteira de integração e OS desconhecidos. | G04,G07,G08,G11; U04,U11,U16,U21 | 10.06,10.09 |
| H07 | Background, status/result, pause/resume/cancel, crash/restart e orphan reconciliation. | Ciclo listado; stores, pontos de crash, concorrência e casos de reconciliação desconhecidos. | G03,G04,G11; U11,U17 | 10.06,10.08,10.10 |
| H08 | Handoff entre hosts sem perda de requisitos ou duplicação; import nativo somente onde comprovado. | Cross-host e condição de prova; pares, formatos, OS e tarefas desconhecidos. | G01,G04,G09,G11; U04,U05,U16,U17 | 10.03,10.06,10.17,10.18 |
| H09 | Fallback quota/timeout/indisponibilidade sem duplicar efeitos. | Falhas listadas; providers, ordem, efeitos e fault matrix desconhecidos. | G04,G05,G11; U07,U08,U11,U17 | 10.06,10.07,10.08 |
| H10 | Ledger concorrente bloqueia custo desconhecido e gasto pago não autorizado. | Condições listadas; concorrência, valores e providers desconhecidos. | G05,G11; U08,U17 | 10.07,10.08,10.10 |
| H11 | Ataques de isolamento, injection, traversal, symlink, egress, secrets, IDOR, privilege escalation, replay e recursão. | Classes listadas; OS/runtime/payloads e threshold desconhecidos. | G02,G08,G11; U09,U10,U20,U21 | 10.04,10.05,10.11,10.12,10.13 |
| H12 | Backup/restore, migração e rollback. | Operações listadas; stores, versões, ambiente e RPO/RTO desconhecidos. | G03,G06,G10,G11; U05,U20,U23 | 10.14 |
| H13 | Compatibilidade MCP real, negociação, schemas, erros, cancelamento, clientes e transporte anunciados. | Lista anunciada condiciona matriz; clientes/transportes, OS e versões precisam ser registrados. | G01,G09,G11; U02,U03,U13,U16,U23 | 10.03,10.18 |
| H14 | Regressão de todas as ferramentas existentes. | Inventário autoritativo, clientes/plataformas e threshold desconhecidos. | G11; G/U específicos `UNKNOWN` até ligar ao inventário de tools. | §10 `UNKNOWN`; overlap transversal não atomizado. |
| H15 | Release reproduzível, SBOM, licenças, provenance, secret/dependency scan e documentação sincronizada. | Artefato final; plataformas, política/threshold dos scans e formato de proveniência desconhecidos. | G00,G10,G11; U18,U19,U23 | 10.01,10.16,10.17,10.18 |
| H16 | Benchmark versus codex-plugin-cc e baseline DZ23; qualidade, latência, custo, sucesso, recuperação; tarefas/ambiente/orçamento iguais, amostras e resultados brutos. | Comparadores e dimensões descritos; tarefas, definições, número de amostras, ambiente, orçamento, valores e thresholds desconhecidos, a fixar antes do teste. | G07,G10,G11; U14,U24 | 10.15; 10.17 apenas para claims resultantes |
| H17 | Auditoria independente do SHA final e artefato instalado. | SHA/artefato e independência; método, perfil/plataforma e escopo desconhecidos. | G10,G11; U18,U23 | 10.01,10.16,10.17 |
| H18 | Falhas externas nunca reportadas como sucesso; testes reais separados de fixtures. | Princípio listado; inventário de integrações/falhas/testes e threshold desconhecidos. | G01,G04,G05,G09,G11; U específico `UNKNOWN` até inventário. | §10 por cenário `UNKNOWN`; sem link declarado. |

### Regra de evidência comum

Para cada H, o adendo requer comando, versão, SHA, ambiente, exit code, evidência redigida e resultado esperado/observado. Essa regra é fonte-declarada e deve ser repetida no registro final por cenário; não é um novo cenário nem critério deduplicado.

## Lacunas e regra de contagem

- A tabela principal de §10 inicialmente não relacionava U01, U06, U07, U12, U19 e U22. Foi acrescentada em `GOAL_V3.1_18_CRITERIA_CROSSWALK.md` uma triagem analítica: U06/U07/U12/U19/U22 têm critérios candidatos com limites explícitos; U01 não tem correspondência direta identificada. Esses vínculos são `NOT_VERIFIED`, não links declarados pela fonte nem equivalências aceitas; U01 continua obrigatório mesmo sem correspondência direta.
- A tabela §10 existente liga critérios a IDs-pai. Isso é rastreabilidade, não prova de equivalência/duplicação. Os links H acima também são candidatos analíticos, não deduplicação.
- A matriz lista todos os 36 pais G/U, mas os reúne em linhas compostas. Não há linhas-filhas atômicas nem denominador atômico final. H01–H18 adicionam cenários de homologação; eventual sobreposição semântica com átomos G/U/§10 deve ser marcada como overlap até que texto e critério de aceite demonstrem equivalência.
- Regra proposta: deduplicar somente proposições com o mesmo objeto, comportamento e evidência de aceite. Evidência compartilhada pode cobrir mais de um átomo, preservando os links; itens de escopo/aceite diferentes permanecem separados. IDs propostos para átomos: `P31.G00.01`, `P31.U01.01`…; IDs de origem §10: `P31.S10.01`…`P31.S10.18`.
- A aceitação numérica ausente nas fontes é `UNKNOWN`; estabelecer metas somente conforme a sequência normativa, antes do teste/implementação pertinente.

EVIDENCE: leitura do Plan §3–§5/§10, GOAL §5–§7 e adendo A/H; inventário independente read-only -> 36 IDs-pai presentes, mas compostos; links H aqui explicitamente analíticos; G00 continua aberto. Este documento não congela nem recalcula o roll-up.

## Reauditoria independente da granularidade A/H — 2026-12-15

Revisões documentais read-only no branch `codex/goal-v3.1-g03`, SHA `2d3bc992b5fc77cf295ecbbec7ca0b2749500896`, compararam o adendo V3.2 com os masters V3.1, este crosswalk e a traceability. A relação A→G/U da tabela original é declarada pelo adendo; qualquer vínculo A/H→§10 ou H→G/U permanece **ANALYTICAL / NOT SOURCE DECLARED**. As observações abaixo refinam lacunas de cobertura, não aprovam IDs, equivalências, critérios, status ou denominador.

### A01–A09 — consolidação da auditoria anterior

A auditoria documental registrada acima identificou gaps de paridade, contratos, perfis/sandbox, estados/ledger, pares oficiais, ciclo de vida, fluxo integrado e homologação final. Esses gaps foram preservados e refinados no mapa fonte-a-fonte em “A01–A09 — mapa de resultados, fontes e gaps de aceite”; a tabela repetida foi removida para evitar que candidatos amplos ou não citados parecessem relações normativas. A relação A→G declarada permanece a da cláusula 13 do adendo; nenhum candidato A→U/§10 foi promovido.

### H01–H18 — cenário e aceite não se reduzem a um link transversal

Para todas as linhas seguintes, a fonte de cenário e os campos de prova comuns estão na mesma linha normativa do adendo: L45. Os vínculos G/U/§10 candidatos permanecem os da tabela H acima e não são equivalência aprovada.

| H | Prova de aceite distintiva que precisa ser demonstrada além de citar o cenário | Limite de cobertura atual |
|---|---|---|
| H01 | Para cada OS efetivamente anunciado, provar instalação limpa, update/uninstall/rollback e preservação da configuração; fixar versões/arquiteturas do perfil. | §10.14 sozinho não prova todo lifecycle/preservação. |
| H02 | Executar tarefa real e autenticada separadamente para Claude Code→Gemini CLI e Claude Code→Qwen Code, com resultado por par. | Contrato MCP ou inferência de modelo não prova execução de CLI. |
| H03 | Identificar e provar combinações reais de ≥3 hosts e ≥3 runtimes; incluir Gemini e Qwen no perfil completo. | A contagem mínima não identifica/valida cada combinação; versões/OS/transporte ainda faltam. |
| H04 | Provar sem escrita a revisão read-only e, separadamente, detecção reproduzível de defeito semeado. | Independência da revisão não prova no-write nem detecção. |
| H05 | Reproduzir defeito, registrar teste falhando antes e passando depois e ligar a correção ao patch isolado. | A fonte não fixa limite de patch; não inventar threshold. |
| H06 | Provocar conflito paralelo, usar reviewer independente e demonstrar integração sem sobrescrever base/mudanças locais. | Jobs concorrentes ou revisão isolada não provam integração segura. |
| H07 | Testar background/status/result/pause/resume/cancel e recuperar crash/restart/orphan com transições confirmadas. | Restart parcial não prova lifecycle/reconciliação integral. |
| H08 | Provar conteúdo/requisitos preservados e não duplicação no handoff entre hosts; declarar `HANDOFF_CONTEXT_ONLY` quando import nativo não foi provado. | Contexto portátil não equivale a importação nativa. |
| H09 | Injetar quota/timeout/indisponibilidade, separar fallback de provider vs runtime e reconciliar efeitos incertos antes de retry. | §10.07/.08 não provam semântica de efeito externo completa. |
| H10 | Provar ledger concorrente e bloqueio de custo desconhecido/pago sem autorização sob a política aprovada. | Fixtures locais não provam autenticação/spend real nem política integral. |
| H11 | Cobrir por superfície/perfil todas as classes: isolamento, injection, traversal, symlink, egress, secrets, IDOR, privilege escalation, replay e recursion. | Um gate/teste isolado de segurança não fecha a campanha. |
| H12 | Demonstrar backup, restore, migração e rollback com integridade por store/versão e medidas de recuperação aplicáveis. | §10.14 cita recovery, mas não torna migração automaticamente verificada. |
| H13 | Homologar clientes/transports MCP realmente anunciados em negotiation/schema/error/cancelamento por combinação. | Fixtures/Inspector são parciais, não a matriz de clientes reais. |
| H14 | Reconciliar o inventário autoritativo de cada ferramenta existente com uma asserção/regressão correspondente. | CI genérico sem mapeamento ferramenta→teste não prova “todas”. |
| H15 | Ligar release reproduzível, SBOM/licenças/proveniência/scans/docs sincronizadas ao mesmo SHA e artefato, com política de scan explícita. | SBOM isolado não prova release completo nem sincronização. |
| H16 | Congelar protocolo e comparar codex-plugin-cc e baseline DZ23 nas dimensões/tarefas/ambiente/orçamento/amostras/resultados brutos exigidos. | Golden set/holdout (§10.15) não equivale ao benchmark comparativo completo. |
| H17 | Revisor independente auditar SHA final e artefato instalado e demonstrar a correspondência entre ambos. | Hash/SBOM sem revisão independente não satisfaz o caso. |
| H18 | Provar classificação verdadeira de falhas externas e rótulo real-vs-fixture para cada integração/teste no inventário. | Não há vínculo §10 direto demonstrado; equivalência com erro unitário é especulativa. |

### Aplicabilidade e evidência por caso

- O adendo define cinco perfis operacionais em §06. §15 estabelece o perfil completo como meta 10/10 e permite entregar perfis parciais com escopo explícito, mas não liga literalmente cada H a todo perfil parcial anunciado. A aplicabilidade H→perfil permanece `UNKNOWN` até uma matriz de escopo; respeitar as condições explícitas como “quando anunciado” em H01/H13 e a exigência de Gemini/Qwen para perfil completo em H03.
- O adendo L45 exige para **cada caso** comando, versão, SHA, ambiente, exit code, evidência redigida e resultado esperado/observado. A traceability, na data da auditoria, informa que nenhum H01–H18 possui esses campos juntos nos documentos examinados; registros parciais não sobem para `VERIFIED_REAL`.
- Nenhum H01–H18 foi considerado ausente da sequência normativa: estão todos enumerados em L45. O achado é falta de matriz por perfil/combinação e de prova caso a caso, não uma permissão para excluir casos.
- Esta reauditoria é documental e não executa os testes. Status, gates, denominador e `NOT_RELEASE_READY` permanecem inalterados.

EVIDENCE: reauditorias read-only dos mapas A01–A09, H01–H18 e GOAL §10 no HEAD acima; nenhuma chamada a provider, nenhum teste e nenhuma aprovação de equivalência. Reconcile item por item no ledger canônico antes de G00 freeze.

## V3.2 §15 — referência ao crosswalk dedicado

As obrigações de 10/10, bloqueios externos, perfis parciais, entregáveis,
restrições de publicação/gastos e continuidade de §15 são rastreadas no
[crosswalk dedicado G00](G00_V32_CLAUSE15_10_OF_10_DELIVERY_CROSSWALK_DRAFT.md).
Esse documento contém os critérios observáveis e os artefatos de entrega; esta
tabela A/H não duplica nem cria uma segunda interpretação de §15. Seus estados,
links candidatos e conclusão permanecem conforme o crosswalk dedicado: não
verificados, sem aprovação de release ou alteração de denominador.
