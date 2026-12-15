# V3.2 — Crosswalk analítico de A01–A09 e H01–H18

Status: **rascunho de rastreabilidade; G00 aberto; nenhuma relação analítica foi aprovada como deduplicação**.

As ligações abaixo são uma análise de cobertura proposta, não links declarados pelo adendo. Elas não criam critérios novos, não removem obrigações G/U e não alteram o roll-up provisório. A01–A09 são subentregas; H01–H18 são cenários adicionais de homologação. Fontes: [adendo V3.2 A/H](DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42), [ledger atual](GOAL_V3.2_ADENDUM_TRACEABILITY.md:18), [crosswalk §10](GOAL_V3.1_18_CRITERIA_CROSSWALK.md:11).

## A01–A09

| ID | Relação declarada no adendo → G/U | Evidência listada na traceability | Aceite ainda desconhecido |
|---|---|---|---|
| A01 | G00–G01 | Baseline estático do snapshot upstream `db52e28` e mapa inicial referência→superfícies DZ23 em “A01 — baseline verificável”; sem execução comparativa. | Critério de paridade, completude do inventário e revisão da referência ainda não congelados. Benchmark não é critério A01 declarado; está em A08/H16. §10: não declarado pela fonte. |
| A02 | G01–G03 | Schemas validados em runtime; IDs/proveniência/classes de erro; testes de migração/API. | Adapters/runtimes e versões requeridas, janela de compatibilidade e thresholds. §10: não declarado. |
| A03 | G02/G08 | Perfis enforced; recusa de execução não confiável sem isolamento provado; preservação das alterações locais. | Perfis source-declared: `ANALYSIS_ONLY`, `READ_ONLY_REVIEW`, `PATCH_PROPOSAL`, `ISOLATED_EXECUTION`, `APPROVED_INTEGRATION` (adendo line 21); associação perfil→cenário e padrão verificável de isolamento/preservação permanecem desconhecidos. §10.12 é candidato analítico para a parte de execução segundo política; não cobre os demais elementos de A03. `NOT_VERIFIED`. |
| A04 | G03–G06 | Crash/restart e concorrência por storage; transições legais; efeito incerto bloqueia replay; auditoria e budget settlement atômicos. | Matriz completa de estados/falhas, paridade e aceite integral permanecem abertos. §10.06 é candidato para jobs/leases/restart; §10.07 para ledger/orçamento concorrente. Relações parciais, analíticas e `NOT_VERIFIED`; não cobrem A04 inteiro. |
| A05 | G05/G09 | Resultados por par, auth oficial, tarefa real, versão/SHA/plataforma/resultado. | O adendo declara globalmente Claude Code, Codex, Gemini CLI e Qwen Code como alvos P0 de execução/host quando interfaces oficiais permitirem. A lista exata de adapters/pares host-runtime requerida especificamente por A05 e o threshold de compatibilidade não estão explicitados; manter matriz independente por combinação. §10: não declarado. |
| A06 | G07–G09 | Mapa operação→tool/CLI, regressão MCP, setup idempotente/reversível e hosts reais; slash command apenas quando suportado. | Inventário canônico de operações/hosts e matriz de ciclo de vida. §10: não declarado. |
| A07 | G07–G09 | Reviewer independente, falha semeada, patch isolado, conflito swarm, handoff portátil e integração autorizada. | Cenários e critérios por capacidade; thresholds não especificados. §10: não declarado. |
| A08 | G06/G10 | Protocolo de benchmark congelado, execuções comparáveis brutas, SBOM/licenças/proveniência/scans e artefato final. | Protocolo, metas numéricas, política de scan e reprodutibilidade. §10.15 é candidato para benchmark/holdout; §10.16 para SBOM/licenças/proveniência. São relações analíticas parciais e `NOT_VERIFIED`; não cobrem distribuição, observabilidade nem A08 inteiro. |
| A09 | G11 | H01–H18 para cada perfil anunciado; auditoria independente do SHA/artefato; nenhum achado crítico/alto aberto. | Homologar um perfil anunciado não substitui a condição §15 de 10/10 para todos os critérios obrigatórios do perfil completo. Perfil e método de auditoria permanecem desconhecidos; registrar cada evidência/artefato por caminho, SHA, critério e estado. Outros níveis de severidade e thresholds detalhados não são definidos. §10: não declarado. |

A fonte declara a relação A→G/U acima. Nenhuma relação A→§10 está declarada no adendo; qualquer proposta deve ser marcada `ANALYTICAL / NOT SOURCE DECLARED`.

Candidatos A→§10 nesta revisão: A03→10.12 (somente policy/sandbox); A04→10.06 (jobs/leases/restart) e 10.07 (ledger/orçamento); A08→10.15 (benchmark/holdout) e 10.16 (SBOM/licenças/proveniência). São links parciais de rastreabilidade, todos `NOT_VERIFIED`; não implicam equivalência, cobertura integral nem promoção. H12→10.16 foi removido por falta de objeto comum explícito na fonte H12; H14 e H18 continuam sem alvo §10 demonstrado.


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

### A01–A09 — proposições ainda não cobertas integralmente por §10

| A | Vínculo A→G/U declarado | Lacuna de aceite/§10 encontrada | Evidência necessária para decidir cobertura |
|---|---|---|---|
| A01 | G00–G01 | Baseline (§10.02) e clientes/contratos (§10.03) são parciais; critério de paridade com referência e completude do inventário não têm aceite direto demonstrado. Benchmark é A08/H16, não requisito presumido de A01. | Inventário com escopo/método; baseline no SHA; versões/capacidades comparadas; critério explícito de paridade e limites. |
| A02 | G01–G03 | §10.03 cobre contratos MCP/clientes apenas em parte; não prova separação de HostAdapter/ModelProvider/AgentRuntime, migrações e compatibilidade das APIs públicas nem todos os campos runtime. | Schemas e contratos versionados, validação runtime, testes de migração/compatibilidade, campos de resultado e classes de erro, proteção de segredo. |
| A03 | G02/G08 | §10.12 cobre apenas execução conforme política/sandbox; não fecha os cinco perfis, broker, path/link/dependency/egress, cancelamento da árvore, diff/integridade e preservação de alterações locais. | Matriz perfil→permissão; provas de recusa/isolamento; adversarial; cancelamento/efeitos; diff e mudanças locais preservados. |
| A04 | G03–G06 | §10.06/.07/.08/.14 cobrem partes de jobs, orçamento, retries e backup; não demonstram juntos matriz completa de estado/falha, sessões portáveis, reconciliação de efeito externo e ledger atômico. | Crash/restart/concorrência por store, transições, handoff, reconciliação, reservas/liquidações e falha incerta. |
| A05 | G05/G09 | Não há vínculo §10 específico declarado para autenticação oficial e tarefa real por par host/runtime; testes de provider ou versão detectada não homologam CLI real. | Resultado por par com auth oficial, tarefa, versão, SHA, plataforma, capacidade e limite/quota observado. |
| A06 | G07–G09 | §10.03/.18/.14 são adjacentes, mas não cobrem catálogo canônico MCP/CLI, extensão apenas se suportada e ciclo idempotente/reversível de setup/update/uninstall/rollback por host. | Mapa operação→host/MCP/CLI, testes por operação e lifecycle reversível, documentação por host. |
| A07 | G07–G09 | §10.06/.09 são parciais; não equivalem ao fluxo integrado de swarm, conflito, reviewer distinto, rescue, handoff e integração sem sobrescrita. | Tarefa real no SHA, papéis identificados, falha semeada, conflito, patch isolado, preservação da base e integração autorizada. |
| A08 | G06/G10 | §10.15/.16 são parciais; não cobrem por si observabilidade, distribuição reproduzível, artefato final e resultados brutos comparáveis. | Telemetria real; protocolo congelado; dados comparáveis; pacote/SBOM/licenças/proveniência/scans ligados ao mesmo SHA. |
| A09 | G11 | Não há critério §10 único para homologar H01–H18, revisar independentemente SHA final e artefato instalado e demonstrar todos os MUST do perfil completo. | Evidência H por perfil, artefato/SHA correspondentes, auditoria independente, achados/retestes e gates obrigatórios completos. |

Resultado conservador: A01–A09 já têm vínculos G declarados e relacionados no Plan; lacuna observada é a granularidade e a cobertura integral do crosswalk §10, não ausência automática em G/U. Não inferir requisitos adicionais ou equivalência sem comparar objeto, comportamento e aceite da cláusula normativa.

### H01–H18 — cenário e aceite não se reduzem a um link transversal

Para todas as linhas seguintes, a fonte de cenário é o adendo L45; os campos de prova comuns estão em L46. Os vínculos G/U/§10 candidatos permanecem os da tabela H acima e não são equivalência aprovada.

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
- O adendo L46 exige para **cada caso** comando, versão, SHA, ambiente, exit code, evidência redigida e resultado esperado/observado. A traceability, na data da auditoria, informa que nenhum H01–H18 possui esses campos juntos nos documentos examinados; registros parciais não sobem para `VERIFIED_REAL`.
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
