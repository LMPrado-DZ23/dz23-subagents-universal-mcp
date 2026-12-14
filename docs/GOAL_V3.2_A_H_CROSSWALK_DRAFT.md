# V3.2 — Crosswalk analítico de A01–A09 e H01–H18

Status: **rascunho de rastreabilidade; G00 aberto; nenhuma relação analítica foi aprovada como deduplicação**.

As ligações abaixo são uma análise de cobertura proposta, não links declarados pelo adendo. Elas não criam critérios novos, não removem obrigações G/U e não alteram o roll-up provisório. A01–A09 são subentregas; H01–H18 são cenários adicionais de homologação. Fontes: [adendo V3.2 A/H](DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:42), [ledger atual](GOAL_V3.2_ADENDUM_TRACEABILITY.md:18), [crosswalk §10](GOAL_V3.1_18_CRITERIA_CROSSWALK.md:11).

## A01–A09

| ID | Relação declarada no adendo → G/U | Evidência listada na traceability | Aceite ainda desconhecido |
|---|---|---|---|
| A01 | G00–G01 | Baseline em SHA fixo reproduzível; inventário e paridade testada com referência. | Critério de paridade, completude de inventário e revisão de referência. Benchmark não é critério A01 declarado; ele é tratado em A08/H16. §10: não declarado pela fonte. |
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

## Adendo V3.2 §15 — critério 10/10 e entrega (checklist de obrigações)

Revisão independente confirmou que a tabela A/H não reconcilia o conjunto de
obrigações da seção §15. Esta tabela separa essas obrigações do mapeamento A/H.
Os vínculos a G/U/A/H são analíticos, salvo quando o texto da fonte declara a
relação. Cada linha permanece `NOT_VERIFIED` até o perfil completo e o SHA/artefato
serem avaliados. Não se inferem estados `BLOCKED` sem evidência da dependência.

| ID de origem | Obrigação literal resumida de §15 | Evidência/aceite requerido | Teste/verificação | Estado |
| --- | --- | --- | --- | --- |
| `V32.S15.QUALITY` | Todos os requisitos obrigatórios do perfil completo e gates anteriores comprovados | Matriz congelada, cada requisito obrigatório PASS com evidência vinculada ao perfil e SHA | Reexecutar gates aplicáveis e auditar cada linha da matriz congelada | `NOT_VERIFIED` |
| `V32.S15.FINDINGS` | Zero falhas críticas/altas conhecidas não tratadas e nenhuma regressão obrigatória | Registro de achados e regressões com resolução, exceção autorizada ou estado aberto explícito | Revisão adversarial independente; reproduzir achados e rodar regressões | `NOT_VERIFIED` |
| `V32.S15.CLAIMS` | Nenhuma alegação de compatibilidade sem evidência | Matriz de claims por perfil/host/runtime/versão, ligada a execução real | Verificar cada claim contra evidência real; separar fixture e teste de contrato | `NOT_VERIFIED` |
| `V32.S15.INDEPENDENT_AUDIT` | Auditoria independente aprovada | Revisor distinto da implementação avalia SHA final e artefato instalado, com achados rastreados | Auditoria read-only/adversarial e follow-up no mesmo SHA/artefato | `NOT_VERIFIED` |
| `V32.S15.BENCHMARK_CRITERIA` | Critérios de benchmark definidos antes da execução e não ajustados depois | Protocolo versionado com métrica, amostra, ambiente, orçamento e limiares pré-fixados | Conferir timestamp/histórico do protocolo e repetir benchmark sem alteração de critério | `NOT_VERIFIED` |
| `V32.S15.SCOPE_SEPARATION` | Qualidade do plano, código e release avaliadas separadamente | Relatório com dimensões independentes, critérios e estados próprios | Inspecionar relatório e confirmar que um estado não é inferido do outro | `NOT_VERIFIED` |
| `V32.S15.EXTERNAL_BLOCKERS` | Impedimentos de credencial, quota, hardware, licença ou permissão marcados como dependência externa com evidência e ação mínima do dono | Registro identifica dependência, prova, responsável e ação necessária; sem converter impedimento em sucesso | Verificar dependência com falha real/read-only e auditar classificação/ação | `NOT_VERIFIED` |
| `V32.S15.PARTIAL_PROFILES` | Perfil parcial pode ser entregue com escopo explícito, mas não substitui perfil completo | Matriz distingue perfil parcial/completo e lista claims, exclusões e bloqueios | Comparar pacote e documentação com matriz; confirmar que nenhum claim do completo é herdado | `NOT_VERIFIED` |
| `V32.S15.DELIVERABLE.CODE` | Código integrado e commits rastreáveis | SHA/commits e diff associados ao candidato | Conferir histórico, diff e CI no SHA | `NOT_VERIFIED` |
| `V32.S15.DELIVERABLE.ARTIFACT` | Artefato instalável | Pacote exato e instruções para obter/instalar localmente | Instalação limpa e smoke no artefato | `NOT_VERIFIED` |
| `V32.S15.DELIVERABLE.COMPAT` | Matriz de compatibilidade | Resultados por host, runtime, OS, versão, transporte e perfil, marcando UNKNOWN | Validar amostra real por combinação anunciada e conferir versão/resultado | `NOT_VERIFIED` |
| `V32.S15.DELIVERABLE.DOCS` | Documentação PT/EN e guia por host | Documentos sincronizados para as combinações anunciadas | Verificação de links/comandos e execução dos guias em instalação limpa | `NOT_VERIFIED` |
| `V32.S15.DELIVERABLE.EVIDENCE` | Evidências | Ledger de comando, ambiente, exit code, SHA, resultado e artefato | Reproduzir gates críticos e comparar evidência com ledger | `NOT_VERIFIED` |
| `V32.S15.DELIVERABLE.SECURITY` | Relatório de segurança | Threat model, escopo, métodos, achados e remediações vinculados ao SHA | Revisão de segurança independente e reexecução dos casos críticos | `NOT_VERIFIED` |
| `V32.S15.DELIVERABLE.BENCHMARKS` | Benchmarks | Dados brutos, protocolo congelado e comparação contra referências definidas | Repetir protocolo e verificar orçamento/ambiente/amostra equivalentes | `NOT_VERIFIED` |
| `V32.S15.DELIVERABLE.MIGRATION` | Migração e rollback | Plano/versionamento, compatibilidade de estado e reversão | Exercitar migração e rollback em cópia descartável com validação de dados | `NOT_VERIFIED` |
| `V32.S15.DELIVERABLE.LIMITATIONS` | Limitações e lista de bloqueios | Limites por perfil, `NOT_VERIFIED` e bloqueios com responsável/ação | Revisão cruzada entre documentação, matriz e código/CI | `NOT_VERIFIED` |
| `V32.S15.PUBLICATION_GUARD` | Não publicar npm, fazer deploy, force-push ou gerar gastos sem autorização | Registro de ações confirma nenhuma operação proibida sem autorização específica; custo pago autorizado e limitado | Inspecionar histórico/logs e configuração de workflows; conferir autorizações aplicáveis | `NOT_VERIFIED` |
| `V32.S15.CONTINUITY` | Ao atingir limite de sessão, persistir checkpoint e comando de retomada | Checkpoint com branch, SHA, diff, testes pendentes, tarefas independentes e sequência | Retomada em contexto novo e comparação com estado real | `NOT_VERIFIED` |
| `V32.S15.COMPLETION_CONDITION` | Continuar até gates aprovados ou impossibilidade real; não encerrar após produzir relatório | Estado final apoiado por gates executados ou bloqueio externo/técnico provado, com frentes independentes concluídas | Conferir gates, dependências e tarefas independentes abertas no checkpoint | `NOT_VERIFIED` |

As linhas são decomposição de rastreabilidade de §15, não uma declaração de que
cada frase é um requisito de produto independente ou uma unidade adicional do
denominador. G00 deve decidir unidade de contagem, aplicabilidade, perfil e
eventuais sobreposições sem eliminar assertions distintas. Não há mudança de
status funcional nem de percentual neste draft.
