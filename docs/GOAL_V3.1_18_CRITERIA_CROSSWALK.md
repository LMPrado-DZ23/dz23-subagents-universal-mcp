# Plano V3.1 §10 — Crosswalk dos 18 critérios de aceite

Status: **crosswalk inicial; G00 ainda não congelado**
Fonte normativa: arquivo master V3.1 de entrada deste GOAL, identificado pelo SHA-256 `164A71476F9F1A1C89205BCDC89CF976A56698DF3FA235A729ACB22242905D66`; a cópia local está em `STATE/PLAN_MASTER_V3.1.txt`. Essa pasta é ignorada por `.gitignore`, portanto o arquivo-fonte não existe no commit `628ea31603dcfe60cf47a0852133e28a3e0d87d7`; a referência anterior a esse commit como proveniência do texto foi incorreta. A cópia local e o arquivo de entrada foram conferidos com o mesmo hash.
Regra de contagem: estes 18 critérios são gates transversais de aceite. Os IDs abaixo são relações de escopo iniciais, não mapeamentos atômicos comprovados nem IDs canônicos adicionais; não somá-los outra vez ao roll-up provisório. G00 ainda precisa reconciliar cada dimensão com átomos, testes e evidências e congelar a regra e o denominador obrigatório.

| Fonte e critério literal | IDs-pai / escopo candidato (não equivalência) | Verificação necessária para fechar o critério | Estado atual | Falta/bloqueio |
| --- | --- | --- | --- | --- |
| §10.01 — Código, tag, pacote e documentação correspondem ao mesmo SHA. | G00, G10, G11, U18 | Comparar SHA do código, tag, pacote, README/changelog e artefato instalado. | NOT_VERIFIED | `main`/package é 4.4.1, tag mais recente é 4.4.0; npm retorna E404 ambíguo; pacote final não foi publicado nem inspecionado do registry. |
| §10.02 — Baseline reproduzível em ambiente limpo. | G00, U17 | Checkout limpo com instalação travada, executar suíte e registrar ambiente/SHA/exit codes. | PARTIAL | SHA `main` não tem `package-lock.json`; `npm ci` falha. Suíte 293/293 passou após instalação sem lock e isolamento de `TOGETHER_API_KEY`; lockfile/CI do branch atual passou separadamente. |
| §10.03 — Contrato MCP e clientes alvo testados. | G01, G09, U02, U03, U13, U16 | Executar clientes reais prioritários em operações, transporte, cancelamento, handoff e retomada; registrar versão e artefato. | PARTIAL | Fixtures, Inspector e contratos passaram; matriz real Codex/Claude/terceiro e quatro modos não estão homologados. |
| §10.04 — Identidade e autorização aplicadas no servidor. | G02, U04, U10 | Matriz de escopos/objetos, testes negativos e revisão independente em superfícies HTTP/MCP/CLI. | PARTIAL | Testes existentes cobrem casos relevantes; campanha completa de authz/IDOR e revisão independente integrada pendentes. |
| §10.05 — Projetos não atravessam memória, logs, cache ou jobs. | G02, G03, G04, U10, U20 | Testes cruzados por projeto nas quatro superfícies e nos dois armazenamentos, incluindo restart. | PARTIAL | Há testes isolados; cobertura integrada e homologação por perfil incompletas. |
| §10.06 — Estado e jobs sobrevivem a concorrência e restart. | G03, G04, U04, U11, U21 | Injetar corrida/crash em fila, lease, tentativa, checkpoint e recuperação nos dois armazenamentos; verificar não duplicação. | PARTIAL | Fencing, fila e recovery pré-dispatch têm cobertura, mas retry/backoff, DLQ, reconciliação ampla e crash matrix permanecem abertos. |
| §10.07 — Orçamento impede ultrapassagem concorrente. | G05, U08 | Ensaiar limites concorrentes, custos desconhecidos, timeout, quota e reserva/liquidação nos perfis autorizados. | PARTIAL | Ledger e reservas locais são testados; fallback real entre provedores e prova end-to-end de exposição ainda faltam. |
| §10.08 — Retries, reviewers e escaladas são contabilizados. | G04, G05, G07, U08, U17 | Verificar chamadas/tokens/custo em retry, revisão, fallback e escalada; provar limites e idempotência. | PARTIAL | Contabilização local tem testes; avaliação real de modelos/provedores e orçamento de auditoria não foram homologados. |
| §10.09 — Auditoria não compartilha o contexto do executor. | G07, U16 | Semear defeito, fornecer contexto independente read-only, verificar isolamento de entradas e detecção. | PARTIAL | Teste de isolamento de delegates existe; auditoria adversarial independente com defeito semeado não está concluída. |
| §10.10 — Escalada tem limite de custo, tempo e tentativas. | G00, G05, U17 | Para cada dimensão aplicável, identificar fonte e valor configurado/aprovado; ensaiar orçamento, deadline, profundidade e cooldown e conferir parada/registro sem retry ilimitado. | PARTIAL | Há limites iniciais de engenharia em U17, mas este crosswalk não demonstra valores normativos aprovados para todas as dimensões nem homologação completa do ciclo. Referenciar a fonte/valor por dimensão antes de alegar limite definido. |
| §10.11 — Prompt injection e contexto não confiável são testados. | G02, G08, U09, U10, U21 | Casos adversariais com instruções externas maliciosas, tool poisoning, egress e tentativa de elevar escopo. | PARTIAL | Marcadores e algumas proteções têm testes; campanha de runtime/workspace completo continua aberta. |
| §10.12 — Sandbox não executa comandos fora da política. | G08, U09, U10, U21 | Provar isolamento OS/container/VM, rede, credenciais e filesystem; comandos fora da política devem falhar fechados. | NOT_VERIFIED | Backend nativo é experimental e não distribuído; worktree não prova sandbox nem isolamento contra escritor não confiável. |
| §10.13 — Logs e traces não vazam segredo ou PII. | G02, G06, U15, U20 | Canários sintéticos em eventos/logs/erros/exports, revisão de correlação e retenção por perfil. | PARTIAL | Redaction e casos sintéticos existem; auditoria integrada de todas as superfícies e política de retenção/export ainda faltam. |
| §10.14 — Backup, restore e rollback foram ensaiados. | G03, G06, U05, U20 | Criar backup, corromper/publicar falha, restaurar em destino novo, verificar perda/RPO e RTO e rollback. | PARTIAL | Backup/restore e ensaios sintéticos existem; RPO permanece NOT_MEASURED e a matriz completa de publicação/rollback está aberta. |
| §10.15 — Golden set e holdout medem qualidade. | G07, G10, U14, U24 | Congelar critérios/amostra, executar conjunto de desenvolvimento e holdout separado, comparar baseline e regressões. | NOT_VERIFIED | Não há avaliação reproduzível completa congelada. |
| §10.16 — SBOM, licença e provenance estão disponíveis. | G10, G11, U18, U23 | Relacionar SBOM/licenças/hash/proveniência ao SHA e pacote finais; auditar dependências e artefato instalado. | PARTIAL | SBOM e checks de pacote existem; reconciliação final de licença/provenance e artefato ainda falta. |
| §10.17 — Cada claim de produto tem evidência. | G00, G11, U18 | Inventariar claims publicados e ligar cada um à evidência reproduzível do perfil e SHA anunciado. | PARTIAL | Matriz e README têm evidências/limitações, mas não há inventário integral reconciliado de todos os claims em todos os perfis. |
| §10.18 — Limitações e perfis suportados estão documentados. | G00, G09, G11, U13, U18 | Matriz por perfil/cliente/operação/plataforma, distinguindo verificado, fixture-only, não suportado e desconhecido. | PARTIAL | Documentação distingue alguns limites; quatro modos, hosts/runtime reais e release final ainda não homologados. |

## Relações analíticas candidatas com requisitos U ainda não ligados

A tabela normativa acima lista os IDs-pai inicialmente associados a cada critério. A comparação abaixo registra temas relacionados que haviam ficado fora dessa lista. São **candidatos analíticos**, não vínculos declarados pela fonte, equivalência de aceites ou aprovação de deduplicação. Eles não criam linhas nem alteram denominador.

| Requisito U | Critérios §10 candidatos | Base e limite da relação | Estado |
|---|---|---|---|
| U01 arquitetura/portas e adaptadores | §10.02 e §10.03 apenas contextuais; nenhum direto identificado. | Baseline reproduzível e contrato MCP/clientes relacionam-se à compatibilidade; não provam a separação domínio/adaptadores nem o teste de adicionar/remover adaptador sem alterar o domínio. | `NO_DIRECT_MATCH` / `NOT_VERIFIED` |
| U06 contrato de agentes e capacidades | §10.03, §10.08, §10.09, §10.10, §10.15 | Clientes/contratos, contabilização de revisores/escaladas, auditor independente, limites de custo/tempo/tentativas e qualidade multiagente são relacionados; nenhum critério cobre sozinho todo o manifesto/contrato U06. | `ANALYTICAL_CANDIDATE` / `NOT_VERIFIED` |
| U07 adaptadores/provedores e capacidades | §10.07, §10.08, §10.10 | Orçamento, retries/fallback/revisores e limites de escalada relacionam-se aos provedores; não cobrem inventário completo nem todos os campos CAPABILITIES. | `ANALYTICAL_CANDIDATE` / `NOT_VERIFIED` |
| U12 CLI, configuração, instalação e ciclo de vida | §10.01, §10.03, §10.14, §10.18 | SHA de pacote/documentação, clientes/operações, rollback/restore e perfis documentados são relacionados; não cobrem setup/upgrade/uninstall e preservação de dados integralmente. | `ANALYTICAL_CANDIDATE` / `NOT_VERIFIED` |
| U19 registry e ciclo de vida de componentes | §10.01, §10.03, §10.14, §10.16, §10.18 | Package/SHA, compatibilidade, rollback/restore, provenance/licenças e perfis são relacionados; registry de componente, dependências, ativação/desativação e rollback de versão exigem aceite próprio. | `ANALYTICAL_CANDIDATE` / `NOT_VERIFIED` |
| U22 onboarding, status/progresso e interface | §10.03, §10.06, §10.18 | Operações de clientes, persistência de estado/job e documentação de perfis são relacionadas; os 18 critérios não especificam diretamente onboarding, estados UX, cancelamento visível, acessibilidade ou ausência de ações falsas. | `ANALYTICAL_CANDIDATE` / `NOT_VERIFIED` |

`NO_DIRECT_MATCH` significa que não foi encontrada correspondência direta no texto dos 18 critérios, não que o requisito U seja dispensável. Promover qualquer relação exige comparação do texto normativo completo e dos critérios/testes por perfil.

## Interpretação

Nenhum dos critérios desta tabela está integralmente aceito para o produto final.
`PARTIAL` significa que há alguma evidência local ou implementação relevante,
mas não que o critério passou. `NOT_VERIFIED` significa que a prova necessária
está ausente ou inadequada. Esta tabela não altera o roll-up 0/54 completo e
23/54 parcial (42.6% das linhas), 31/54 pendente; esse roll-up continua
provisório até o freeze da matriz G00. Os 42.6% representam apenas linhas com
evidência parcial e não são o percentual funcional. O GOAL MASTER define o
percentual funcional como requisitos obrigatórios verificados / total
obrigatório; atualmente há 0/54 linhas totalmente verificadas.

## Evidência por dimensão e semântica do vínculo

Os estados nesta tabela são uma leitura do status agregado do tracker e ainda não têm ledger reproduzível individual por critério. `PARTIAL` só pode ser mantido como estado do tracker quando houver evidência identificável para uma parte nomeada; sem caminho/linha e SHA ou comando/run/resultado, a evidência dessa dimensão é `NOT_VERIFIED`. Um vínculo a G/U/H indica apenas escopo candidato até que o crosswalk atômico mostre requisito-fonte, dimensão coberta, teste e evidência. Lacunas permanecem `NO_DIRECT_MATCH`/`NOT_VERIFIED`; os 18 critérios continuam gates transversais e não alteram o denominador por inferência.

EVIDENCE: leitura literal do Plan Master §10 e comparação com a matriz/traceability
atuais, corroborada por revisão independente read-only de G00 -> critérios §10
ligados a IDs-pai e não somados como novas linhas do roll-up provisório; isso não
prova equivalência nem deduplicação no nível atômico; G00 segue aberto.

## GOAL V3.1 §10 — entrega e retomada (checklist separado)

Revisão independente apontou que os 18 critérios acima são do **Plano V3.1 §10**,
e não cobrem os entregáveis da seção **GOAL V3.1 §10**. A tabela abaixo rastreia
cada obrigação textual do GOAL. Os vínculos são analíticos; nenhuma obrigação é
considerada concluída só por existir documentação relacionada. Todas permanecem
`NOT_VERIFIED` até conferência do artefato, conteúdo, SHA e aceite no checkpoint
canônico.

| ID de origem | Obrigação literal resumida do GOAL §10 | Evidência/artefato a conferir | Critério de aceite verificável | Teste/verificação | Estado |
| --- | --- | --- | --- | --- | --- |
| `GOAL.S10.CODE` | Código integrado localmente | Checkout e diff do SHA candidato | Código requerido integrado sem sobrescrever alterações alheias; SHA registrado | `git status`, `git diff`, revisão dos commits e CI do SHA | `NOT_VERIFIED` |
| `GOAL.S10.PACKAGE` | Pacote instalável | Arquivo/artefato construído e manifesto | Instalação limpa do pacote exato executa a CLI e contém os arquivos necessários | Build e smoke de instalação isolada, com versão/SHA/exit code | `NOT_VERIFIED` |
| `GOAL.S10.CONFIG` | Configuração de exemplo sem segredos | `.env.example` e configuração distribuída | Chaves/documentação correspondem ao schema atual e não contêm segredos | Validador de configuração + busca de padrões de segredo; inspeção do pacote | `NOT_VERIFIED` |
| `GOAL.S10.CLIENT_GUIDES` | Instruções por cliente/perfil | Guias por host, perfil e versão | Cada combinação anunciada tem setup, uso, limites e evidência; desconhecidos são explícitos | Revisão de matriz; seguir instruções em instalação limpa por perfil | `NOT_VERIFIED` |
| `GOAL.S10.ARCH` | Arquitetura | Documento de arquitetura versionado | Componentes, fronteiras e fluxos refletem o SHA real | Comparar diagrama/texto com entrypoints e módulos; reviewer read-only | `NOT_VERIFIED` |
| `GOAL.S10.ADR` | ADRs | Diretório/registro de decisões | Decisões arquiteturais materiais têm contexto, escolha, alternativas e estado | Conferir decisões contra implementação e histórico | `NOT_VERIFIED` |
| `GOAL.S10.TOOLS` | Inventário de tools/provedores | Inventário versionado com capacidades e limites | Cada integração usada/anunciada tem identidade, versão/capacidade e estado verificado ou desconhecido | Comparar inventário com registro/código/config e probes permitidos | `NOT_VERIFIED` |
| `GOAL.S10.TEST_REPORTS` | Testes e relatórios | Resultados associados a SHA/ambiente | Comandos aplicáveis, resultados, exit codes e limites registrados sem tratar fixture como integração real | Reexecutar suite/gates requeridos e conferir relatórios do SHA | `NOT_VERIFIED` |
| `GOAL.S10.SBOM` | SBOM | SBOM do artefato candidato | Componentes e versões correspondem ao pacote instalado e ao SHA | Gerar/validar SBOM e comparar com inventário de dependências do pacote | `NOT_VERIFIED` |
| `GOAL.S10.HASHES` | Hashes | Manifesto de hashes | Hashes identificam exatamente fonte, pacote e evidências referidas | Recalcular SHA-256 e comparar manifesto | `NOT_VERIFIED` |
| `GOAL.S10.RUNBOOKS` | Runbooks | Procedimentos operacionais | Procedimentos cobrem operação, falha e recuperação das capacidades anunciadas | Exercício controlado documentado por runbook | `NOT_VERIFIED` |
| `GOAL.S10.BACKUP_RESTORE` | Backup/restore | Procedimento e artefato de ensaio | Restauração demonstrada com integridade e limitações/RPO/RTO medidos declarados | Restore isolado, validação de dados e registro de duração/perda | `NOT_VERIFIED` |
| `GOAL.S10.ROLLBACK` | Rollback | Plano e artefato/versão anterior | Reversão restaura serviço/dados conforme escopo sem perda não declarada | Exercício de rollback isolado e verificação pós-rollback | `NOT_VERIFIED` |
| `GOAL.S10.REPORT.SHA_PROFILE` | Relatório: SHA e perfil | Relatório final por candidato | SHA completo e perfil avaliado identificam o objeto de homologação | Comparar relatório, checkout e pacote instalado | `NOT_VERIFIED` |
| `GOAL.S10.REPORT.REQUIREMENTS` | Relatório: requisitos PASS/FAIL/BLOCKED | Matriz de aceite final | Cada requisito obrigatório tem estado, evidência e bloqueio rastreável | Conferência contra matriz canônica congelada e reexecução amostral | `NOT_VERIFIED` |
| `GOAL.S10.REPORT.COMMANDS` | Relatório: comandos e exit codes | Log de execução redigido | Comandos e códigos são reproduzíveis e associados a ambiente/SHA | Reexecutar comandos críticos e comparar resultados | `NOT_VERIFIED` |
| `GOAL.S10.REPORT.METRICS` | Relatório: métricas antes/depois | Registros brutos comparáveis | Ambiente, método, amostra e métricas antes/depois são comparáveis; ausência é declarada | Repetir benchmark/protocolo congelado e verificar dados brutos | `NOT_VERIFIED` |
| `GOAL.S10.REPORT.COSTS` | Relatório: custos reais conhecidos | Ledger/redação do custo | Custos observados e desconhecidos separados, sem estimativa apresentada como gasto real | Reconciliar ledger, chamadas e faturas quando disponíveis | `NOT_VERIFIED` |
| `GOAL.S10.REPORT.RISKS` | Relatório: riscos residuais | Registro de riscos | Riscos abertos, impacto, mitigação e evidência são explícitos | Revisão adversarial contra diff e threat model | `NOT_VERIFIED` |
| `GOAL.S10.REPORT.DECISIONS` | Relatório: decisões autônomas | Registro de decisões | Decisões assumidas sem orientação estão identificadas e justificadas | Comparar alterações materiais e ADRs com instruções/GOAL | `NOT_VERIFIED` |
| `GOAL.S10.REPORT.PRESERVED` | Relatório: funcionalidades preservadas | Matriz de regressão | Funcionalidades preexistentes relevantes têm cobertura/regressão rastreada | Executar testes existentes e regressões por ferramenta | `NOT_VERIFIED` |
| `GOAL.S10.REPORT.BLOCKERS` | Relatório: bloqueios, responsável e ação mínima | Registro de bloqueio | Cada bloqueio externo tem evidência, responsável e próxima ação mínima | Revisão contra dependências externas e tentativa registrada | `NOT_VERIFIED` |
| `GOAL.S10.REPORT.NEXT` | Relatório: próximo comando exato | Checkpoint retomável | Comando seguinte é seguro, específico e compatível com o estado/branch/SHA | Validar pré-condições e executar quando autorizado | `NOT_VERIFIED` |
| `GOAL.S10.CHECKPOINT` | Se houver limite de sessão, checkpoint com branch, SHA, arquivos alterados, testes pendentes, tarefas independentes e ordem de retomada | Checkpoint persistente e legível | Todos os campos obrigatórios refletem estado real e permitem retomada sem inferência | Retomar em sessão limpa e validar branch/SHA/diff e próximo passo | `NOT_VERIFIED` |

Este checklist não cria IDs de produto adicionais nem altera denominador. É uma
reconciliação de entregáveis e campos de relatório expressamente exigidos pelo
GOAL §10. A cobertura e o estado precisam ser incorporados ao G00 canônico e
revisados no mesmo SHA antes de qualquer freeze.
