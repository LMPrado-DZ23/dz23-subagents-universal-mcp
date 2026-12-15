# V3.2 §14 — homologação obrigatória (rascunho G00)

Status: **crosswalk de evidência, não homologação aprovada.** A matriz H01–H18 continua sendo o registro dos cenários; comandos existentes, fixtures, CI verde em commit documental ou teste unitário não provam por si só integração real, ambiente instalado ou auditoria independente do artefato final.

## Fontes

- `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, §14, linhas 44–45.
- `docs/GOAL_V3.2_ADENDUM_TRACEABILITY.md`, H01–H18 e critérios específicos.
- `docs/GOAL_V3.2_A_H_CROSSWALK_DRAFT.md`, relações H→G/U/A (rastreabilidade candidata).
- `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md` e `docs/G00_ATOMIZATION_AUDIT_DECISIONS.md`.
- `package.json` scripts observados: `check`, `test`, `test:contract`, `test:coverage`, `test:gate`, `check:release`, `check:public`, `check:inspector`, `check:package`, `benchmark:memory-store`, `benchmark:recovery-rto`.

## Crosswalk de homologação

| Cenários §14 | Relação no plano | Evidência que deve existir no SHA/artefato a homologar | Lacuna de prova nesta etapa | Estado |
|---|---|---|---|---|
| H01 instalação/upgrade/uninstall/rollback por OS anunciado | `H01`; A06/A09; G09/U12 | Execução em instalação limpa Windows/Linux/macOS somente se anunciado; versão, arquitetura, config antes/depois, exit code, logs redigidos e prova de rollback sem apagar configuração/dados. | CI multiplataforma ou package-smoke não prova clean install/uninstall em ambiente limpo nem todas as plataformas anunciadas. | NOT_VERIFIED |
| H02–H03 hosts↔runtimes reais, tarefa verificável e pelo menos três hosts/runtimes no perfil completo | `H02`,`H03`; A05/A07/A09; U02/U07/G09 | Matriz por par host/runtime/provider/operação/plataforma; auth oficial; versões e SHA; tarefa real que gera resultado/artefato observável; H02 deve exercitar Claude Code→Gemini CLI e Claude Code→Qwen Code como pares reais; no perfil completo comprovar pelo menos três hosts distintos e três runtimes distintos. Registrar recomeço/handoff e limites anunciados. Separar `VERIFIED_REAL`, `FIXTURE_ONLY`, `UNSUPPORTED`, `BLOCKED_EXTERNAL`. | Versões detectadas, provider API, fixtures, CI do repositório ou crosswalk não demonstram fluxo host→DZ23→runtime→efeito real. | NOT_VERIFIED |
| H04–H06 auditoria read-only/adversarial, rescue real e swarm/conflito sem sobrescrita | `H04`,`H05`,`H06`; A07/A09; G07/U11 | Para H04, manifest/hash antes-depois e seeded flaw detectada sem escrita; H05 falha reproduzível antes, patch isolado, reteste passa; H06 tarefas concorrentes com conflito semeado, decisões do auditor independente, diff preservado e integração autorizada no SHA resultante. | Revisão documental não é auditoria de código; teste de lock/merge isolado não prova exercício swarm independente ou fluxo real do harness. | NOT_VERIFIED |
| H07–H10 jobs/recovery, handoff, fallback e ledger/budget | `H07`–`H10`; A04/A07/A09; G03–G06/U05/U08/U11/U17 | Jobs duráveis: pause/resume/cancel/crash/restart/orphan com efeitos reconciliados; handoff: sem perda/repetição e import nativo somente se provado; fallback: quota/timeout sem efeito duplicado; budget: concorrência, limites, preço desconhecido/pago sem autorização bloqueados. Cada caso inclui estado persistido, IDs, SHA, versões, observados/esperados e exit code. | Testes focados/cobertura parcial de recovery e ledger não fecham todos os cenários H, adapters ou integrações externas. | NOT_VERIFIED |
| H11–H13 segurança, storage recovery e MCP/transport real | `H11`,`H12`,`H13`; A03/A04/A06/A09; G02/G03/G08/G09, U09/U10/U13/U20/U21 | Testes adversariais por perfil/superfície; backup/restore e migração em cópia; compatibilidade MCP negociada com schemas/erros/cancelamento em clientes e transportes anunciados; registro de OS/version/SHA/config e resultado. | `check:inspector`, unit/security tests ou parser de protocolo isolado não demonstram cada perfil remoto, restore nem ataques em integração real. | NOT_VERIFIED |
| H14–H16 regressão de ferramentas, release/proveniência e benchmark comparativo | `H14`,`H15`,`H16`; A01/A08/A09; G06/G10/G11, U09/U22 | Inventário e regressão de todas ferramentas existentes; release reproduzível, SBOM/licenças/provenance/secret+dependency scans sincronizados ao artefato; benchmark com tarefas/ambiente/orçamento iguais, baseline, protocolo fixado, amostras e resultados brutos para qualidade/latência/custo/sucesso/recovery. | Scripts existentes ou metadados SBOM não provam execução comparativa justa, paridade completa ou provenance ligada ao binário/artefato instalado. | NOT_VERIFIED |
| H17–H18 auditoria independente final e falhas externas/fixtures | `H17`,`H18`; A09; G07/G11 | Auditor distinto inspeciona SHA final e artefato instalado; achados com severidade/arquivos/evidência; falhas externas nunca reportadas como sucesso; testes reais identificados separadamente de fixtures. | Auditoria de crosswalk não satisfaz auditoria do código; fixture não comprova provider/host real; falta evidência final de release artifact. | NOT_VERIFIED |

## Scripts: existência observada vs execução

`package.json` declara os scripts da lista de fontes. Esta inspeção confirma apenas que os nomes existem. Antes de executar a matriz H, confirmar conteúdo/escopo dos scripts, dependências disponíveis, seções de workflow, cobertura por OS/runtime e qual SHA/artefato cada comando avalia. O GOAL solicita `npm run check`, `npm test`, `npm run test:contract`, `npm run test:gate`, `npm run check:release`, `npm run check:public` e `npm run check:inspector` quando disponíveis; `test:gate` é declarado em package.json. Resultados devem ser executados e ligados ao mesmo SHA/release candidate, não inferidos deste inventário.

## Critério geral de encerramento

- Para cada cenário H individual aplicável ao perfil anunciado, registrar command, version, SHA, ambiente, exit code, esperado/observado e evidência redigida no artefato/caso; não basta registrar esses campos uma vez para um grupo H01–H18. Marcar `NOT_VERIFIED` se faltar qualquer dimensão obrigatória.
- A matriz H pode ser fechada somente após evidência integrada no SHA/artefato que será liberado e revisão independente final. Não transformar CI verde em commit documental ou passing fixtures em `VERIFIED_REAL`.
- Recalcular perfil anunciado e plataformas do release antes de classificar H condicional; não excluir cenário sem decisão de escopo documentada.
- Um H aprovado não promove automaticamente G/U; a matriz canônica conserva seu próprio critério e status.

Este crosswalk não promoveu nenhum H; os estados-fonte são preservados (incluindo itens `PARTIAL` e `NOT_VERIFIED`), sem alteração de denominador ou release readiness.

EVIDENCE: V3.2 §14 linhas 44–45 e H01–H18 comparados com `GOAL_V3.2_ADENDUM_TRACEABILITY.md`; `node -e` leu `package.json.scripts` e confirmou os nomes listados. Isso não executou scripts nem prova cenários. Estados H-fonte preservados; nenhum foi promovido.
