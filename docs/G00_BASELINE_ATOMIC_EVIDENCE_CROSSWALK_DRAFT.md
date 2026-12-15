# G00:01–27 — crosswalk de evidência do baseline (rascunho)

Data: 2026-12-13
Status: **instrumento de reconciliação; não aprova candidatos, não altera estados e não congela o denominador.**

## Regra de leitura

Esta tabela liga os 27 candidatos derivados de G00 à evidência de baseline já registrada. `Observado` descreve somente o que os artefatos e comandos provam. `Lacuna` informa o que ainda impede tratar o critério como completo. Os estados nos drafts continuam `UNASSESSED` / `NOT_VERIFIED`; uma execução de comando não converte automaticamente um subcheck em requisito independente.

Fontes normativas: Plano Master V3.1 §3 G00, linha 17; GOAL Master V3.1 §§5–10. IDs candidatos e campos completos: `G00_ATOMS_G00_G02_U01_U06_DRAFT.md`, G00:01–27. Registros-base: `G00_BASELINE_EVIDENCE.md`; GOAL matrix e rastreabilidade estão em `GOAL_V3.1_REQUIREMENTS_MATRIX.md` e nos crosswalks G00.

## Comparação e identidade de baseline

| ID | Obrigação candidata | Evidência observada | Lacuna que mantém a decisão aberta |
|---|---|---|---|
| G00:01 | Comparar SHA | SHA da `main`, branch de trabalho e artefatos são registrados no baseline; CIs recentes identificam SHA exato. | A fonte não fixa um único SHA esperado para todos os objetos; registro de comparação não prova qual artefato será release source. |
| G00:02 | Comparar ZIP | O ZIP fornecido corresponde a 150/150 blobs da `main` e seu SHA-256 está registrado. | Prova snapshot da `main`, não identidade com a branch de trabalho atual nem pacote final. |
| G00:03 | Comparar branch | `main` e `codex/goal-v3.1-g03` foram identificadas separadamente; a branch de trabalho foi enviada ao remoto. | A escolha final do source SHA para um release não está aprovada. |
| G00:04 | Comparar tag sem alterá-la | Revalidação remota: `v4.4.0` é uma tag anotada (objeto `9b11cb3…`) que se resolve ao commit `85a60ea…`, cujo `package.json` é 4.4.0; `origin/main` (`57233db…`) declara 4.4.1. Inventário completo de tags não mostra `v4.4.1`; nenhuma tag foi movida. | Divergência de versão permanece não resolvida; não alterar tag sem autorização específica. |
| G00:05 | Comparar estado npm | `npm view @dz23/subagents-universal-mcp version dist-tags --json --registry=https://registry.npmjs.org/` retornou E404 no registry público. | A resposta continua ambígua entre pacote ausente e falta de acesso/autorização; não concluir que o pacote inexiste nem que está público; disponibilidade é `NOT_VERIFIED`. |
| G00:06 | Comparar README e changelog | README da branch difere do da `main`; `CHANGELOG.md` conserva o mesmo blob da `main`. | Paridade com pacote/tag/registro npm não está estabelecida. |
| G00:07 | Identificar fonte de verdade | Decisão do baseline de comparação: snapshot oficial `origin/main@57233db61b4317b9678e217c326d8f7db9fbdb5f`; o ZIP fornecido corresponde a 150/150 blobs. O candidato permanece separado em `codex/goal-v3.1-g03@d70d97598184c42e52249fc7845c8815cbc73ac0`. Tag/npm são referências de distribuição e não substituem o baseline de código. | SHA/artefato de uma eventual release continua sem aprovação e não deve ser inferido do baseline. |
| G00:08 | Reproduzir checkout limpo com lockfile | Em worktree detached limpo no SHA de baseline, gerei lockfile de ensaio offline (SHA-256 `C2899084902DAD4597B314746F5A5021103A18C9BA28483F559EF7CC134D0BD6`), `npm ci` passou e `npm test` executou 293 testes. A branch candidata tem CI exato `49276526927` SUCCESS 19/19, incluindo testes Windows Node 22/24/26. | O lockfile do ensaio não pertence ao commit baseline. A suíte baseline completa teve falhas/timeout locais; o teste de concorrência no candidato também passou do timeout local de 60 s, mas a reprodução direta no SHA candidato terminou corretamente em 185,7 s. Manter resultado histórico da `main` sem lockfile distinto e não declarar baseline integralmente PASS. |

## Scripts, falhas e regressões

| ID | Obrigação candidata | Evidência observada | Lacuna que mantém a decisão aberta |
|---|---|---|---|
| G00:09 | Executar `npm run check` | Baseline `main`: 101 JS, zero lint; execução local revalidada em `fd0779be4c5cb6cfdc4807fdf68ec4c67b3e00fa`: 173 JavaScript, 0 lint. | Evidência por ambiente/SHA deve acompanhar o gate integrado final, não substituir os outros requisitos. |
| G00:10 | Executar `npm test` | Baseline isolado: 293/293 depois de remover do processo de teste uma variável ambiental herdada; gate local anterior registrado no SHA `93f5e2b`; CI exato atual `49166821095` passou 19/19 no SHA `fd0779be4c5cb6cfdc4807fdf68ec4c67b3e00fa`, incluindo suíte e cobertura. | O resultado histórico da `main` sem isolamento foi 292/293; critérios e ambiente do artefato final ainda precisam ser vinculados ao SHA integrado. |
| G00:11 | Executar `npm run check:release` | PASS no baseline e branch atual; branch atual verificou 296 arquivos (revalidado em `fd0779b`). | Não prova compatibilidade do artefato final nem reconcilia a divergência de versão/tag. |
| G00:12 | Executar `npm run check:public` se existir | Script existe; baseline e branch atual passaram (branch: 297 tracked / 296 listados, revalidado em `fd0779b`). | Não aprova release nem torna `PUBLIC_FILES.json` uma lista completa de requisitos. |
| G00:13 | Inventariar scripts reais e equivalentes | `npm run` foi reexecutado na branch em `fd0779be4c5cb6cfdc4807fdf68ec4c67b3e00fa`; lifecycle e scripts disponíveis estão listados na saída do comando e em `package.json`. O inventário da `main` permanece histórico. | Inventário por si só não valida todos os gates do GOAL/V3.2 nem autoriza publicar. |
| G00:14 | Registrar falhas | EUSAGE de `npm ci` na `main`, contaminação ambiental 292/293, recuperação após isolamento e falha E404 ambígua estão registradas. | Falhas futuras precisam ser ligadas à execução, SHA, ambiente, saída e resolução; E404 segue sem causa determinada. |
| G00:15 | Não apagar testes | `git diff --name-status origin/main...HEAD -- test` mostra alterações e adições, sem caminho `D` (deleção). | Esta comparação prova o estado atual da branch; a regra precisa permanecer ativa nos próximos diffs e integrar a revisão final. |
| G00:16 | Corrigir contaminação ambiental com regressão | A falha foi reproduzida quando `TOGETHER_API_KEY` herdada contaminou fixture; `test/advanced.test.js` agora limpa/restaura aliases no cenário isolado. | Isso cobre a contaminação observada; não prova ausência de todas as contaminações ambientais possíveis. |
| G00:17 | Gate agregado source-of-truth + baseline reproduzível | É agregador de G00:07/08 e excluído como candidato independente no crosswalk. | Não passa enquanto reprodutibilidade da `main`, decisão de source e reconciliação global não forem resolvidas. |

## Matriz, controles, riscos e auditoria

| ID | Obrigação candidata | Evidência observada | Lacuna que mantém a decisão aberta |
|---|---|---|---|
| G00:18 | Produzir matriz de requisitos | Requirements matrix, drafts atômicos, crosswalks §10/A/H/V3.2 e inventário nominal 36/36 pais existem. | Matriz não é canônica: critérios, aplicabilidade, overlaps e auditoria do denominador continuam incompletos. |
| G00:19 | Gate agregado de limites, riscos e revisão independente | Limites e riscos aparecem em baseline, GOAL e vários relatórios. | Agregador depende de G00:25–27; nenhum relatório consolidado prova todos os componentes. |
| G00:20 | Corrigir falha de baseline ou isolar bloqueio | Falha ambiental reproduzida foi corrigida; branch tem lockfile e validação limpa. Bloqueios têm impacto/ação mínima: `main` sem lockfile impede `npm ci` no baseline (manter baseline imutável e usar branch reproduzível para seguir); `v4.4.0` vs package/main 4.4.1 impede afirmar paridade de release (reconciliar versão/tag antes da release, sem mover tag agora); E404 não confirma existência/acesso npm (validar com identidade npm autorizada ou manter `NOT_VERIFIED`, sem publicar). | Ação operacional contra esses bloqueios permanece pendente; lockfile e gate na branch não alteram o baseline histórico. O requisito global de isolar/continuar cada bloqueio ainda precisa de aceitação na matriz. |
| G00:21 | Não promover dependentes afetados | Tracker atual registra 0/54 linhas totalmente aceitas (36 pais G/U + 18 cenários H; roll-up provisório); G00 está `IN_PROGRESS`, sem release/merge/tag. | Revalidar dependências e gate de promoção ao fechar cada requisito; status parcial não equivale a promoção aprovada. |
| G00:22 | Matriz cruzada com fontes normativas | Os drafts cobrem nominalmente 36/36 pais; §10, A/H e V3.2 têm crosswalks próprios. | Cobertura nominal não demonstra cada cláusula normativa, requisito do GOAL, cenário H ou aplicabilidade; backlinks e órfãos ainda precisam de auditoria. |
| G00:23 | Rastrear requisito → tarefa/arquivo → teste/evidência → SHA | IDs estáveis, referências de origem, resultados locais e vários CIs exatos são registrados. | O encadeamento bidirecional completo por cada átomo não foi validado; muitos campos `evidence` permanecem `UNKNOWN`. |
| G00:24 | Preencher campos obrigatórios por requisito | O schema candidato inclui origem, perfil, prioridade, dependências, owner, esforço, risco, aceite, teste, evidência, rollback e estado. Um censo estrutural dos 829 IDs principais mede os placeholders por campo. | Muitos campos são `UNKNOWN`; a existência das colunas não satisfaz a exigência de valores verificados. O censo não aprova candidatos nem decide quais entram no denominador. |
| G00:25 | Definir limites iniciais | GOAL/U17 registra defaults; após divergência encontrada, `DZ23_MAX_CONCURRENCY` foi alinhado de 7 para 2 no código e docs. Teste de configuração confirma default 2 e override configurado 5; teto externo de US$0,10 limita somente revisões autorizadas. | Limites de profundidade, escala, deadline por job, tentativas acumuladas, gasto e concorrência ainda não têm enforcement completo comprovado. Esta correção local não verifica o candidato nem fecha G00:25. |
| G00:26 | Registrar riscos | Baseline lista riscos de lockfile, versão/tag, registry, contaminação e revisão; security/privacy e recovery docs listam gaps adicionais. | Não há confirmação de que o risk register cubra cada átomo com owner, mitigação, condição de retomada e evidência; esses valores não podem ser inventados. |
| G00:27 | Revisão independente | Auditoria read-only independente deste crosswalk foi realizada no SHA `fd0779be4c5cb6cfdc4807fdf68ec4c67b3e00fa`, cobrindo G00:01–27. | Escopo limitado ao crosswalk baseline; a matriz canônica completa e seu denominador congelado ainda não receberam auditoria independente no SHA exato. |

## Resultado

Este crosswalk transforma o baseline existente em mapa por candidato, sem declarar qualquer G00:01–27 como aceito ou `VERIFIED`. G00 permanece aberto por falta de matriz canônica clause-level, resolução de aplicabilidade/overlap, campos obrigatórios completos, versão/source final e revisão independente da matriz exata.

Progresso descritivo permanece **0/54 linhas parent `VERIFIED`, 23 parciais e 31 pendentes**; contagem provisória. Denominador e percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: `docs/G00_BASELINE_EVIDENCE.md:14–28,30–60,62–80,82–106,116–149`; `docs/G00_ATOMS_G00_G02_U01_U06_DRAFT.md` G00:01–27; `docs/GOAL_PROGRESS_STATUS.md` -> tracker; `git diff --name-status origin/main...HEAD -- test` -> zero deleções; `test/advanced.test.js:81–82` -> fixture limpa/restaura alias; CI `49155186820` -> SUCCESS 19/19 no SHA `ef734a1dce951e5d198a1a4cfb1f006e30ff87b5`; `npm run test:gate` foi executado no SHA do código `93f5e2b` -> PASS 93.22/82.83/89.65 (alterações posteriores até `ef734a1` foram somente documentais). Nenhum requisito ou denominador promovido.

## Revalidação da origem, tag, lockfile e registry — 2026-12-13

O estado remoto foi reconsultado sem alterar branches ou tags: `origin/main` continua no SHA do baseline `57233db61b4317b9678e217c326d8f7db9fbdb5f`, cuja versão é 4.4.1 e não contém `package-lock.json`; o inventário remoto de tags termina em `v4.4.0`, uma tag anotada cujo objeto `9b11cb3bad7051b10da4ab2aaba7f4691d1a19b9` se resolve ao commit `85a60eaa6463783200dd063e533df7daf357ab7a`, cujo `package.json` é 4.4.0. Portanto a divergência main/tag permanece atual e demonstrada. Consulta explícita ao registry público do npm retorna E404, mas sua mensagem também admite falta de permissão; não prova ausência nem visibilidade privada do pacote.

EVIDENCE: `git ls-remote origin refs/heads/main refs/tags/v4.4.0` -> baseline `57233db…` e objeto tag `9b11cb…`; `git ls-remote --tags origin` -> tags remotas terminam em v4.4.0, objeto `9b11cb…`, peeled commit `85a60e…`, sem ref v4.4.1; `git cat-file -t refs/tags/v4.4.0` -> tag; `git cat-file -t 'refs/tags/v4.4.0^{}'` -> commit; main package 4.4.1, sem lockfile; tag package 4.4.0; consulta npm explícita -> E404 ambíguo; nenhuma ref foi alterada. G00 continua aberto.

## Censo estrutural de campos G00:24 — 2026-12-13

Um parser dos quatro inventários contou as linhas candidatas principais com os 17 campos esperados, sem contar tabelas secundárias de menções: 829 linhas e 829 IDs únicos (130 + 271 + 249 + 179). As ocorrências cujo valor começa por `UNKNOWN`, `UNASSESSED` ou `NOT_VERIFIED` são: `profile` 670; `priority` 829; `dependencies` 1; `owner` 829; `estimate` 829; `risk` 829; `acceptance_criterion` 139; `test` 447; `evidence` 829; `rollback` 822. Além disso, 219 critérios começam `CRITERION_REQUIRED`, e 104 usam o prefixo `YES` de verificabilidade/critério segundo a convenção local dos drafts; nenhum desses rótulos significa aceite aprovado. Todas as 829 linhas mantêm `assessment_status=UNASSESSED`, `implementation_state=UNKNOWN` e `evidence_status=NOT_VERIFIED`.

Esta medição evidencia a lacuna de G00:24 e não autoriza preencher campos por inferência. `829` continua sendo inventário candidato, não denominador; a taxa de placeholders não é progresso funcional. Próximo trabalho deve atribuir valores somente quando a fonte normativa, GOAL ou evidência do repo os sustentar, mantendo o restante explicitamente desconhecido.

EVIDENCE: Node inline parser dos quatro `docs/G00_ATOMS_*_DRAFT.md`, leitura apenas de linhas `V31:P:*` com 17 células conforme o cabeçalho principal -> 829 linhas/IDs únicos; contagens por campo reproduzidas acima; verificou `assessment_status`, `implementation_state` e `evidence_status` invariáveis nos 829; tabelas secundárias excluídas. Nenhum critério, estado ou denominador foi promovido.

Revalidação do crosswalk em `fd0779b` (2026-12-13): `npm run check` -> 173 JavaScript, 0 lint; `npm run check:release` -> PASS, 296 arquivos; `npm run check:public` -> PASS, 297 tracked/296 listados; CI exato `49166821095` -> SUCCESS 19/19. Atualizei as contagens obsoletas do branch; esses gates não resolvem baseline histórico main, paridade de versão/tag nem aceitação de G00.

## Auditoria independente do crosswalk — 2026-12-13

Revisão read-only independente do Avicenna the 2nd examinou G00:01–27 no SHA `fd0779be4c5cb6cfdc4807fdf68ec4c67b3e00fa`. Não encontrou base para declarar qualquer átomo `VERIFIED`: subchecks observados não substituem critérios ainda `UNKNOWN`, escolha da fonte final, evidência completa ou fechamento do gate. Atualizei G00:09–13 para ligar a evidência ao SHA e distinguir o inventário atual de `npm run` do histórico da `main`; atualizei G00:20 para registrar impactos e ações mínimas dos bloqueios; substituí a justificativa obsoleta de limite de threads em G00:27 pelo escopo real desta auditoria. A conclusão não revisou nem congelou a matriz geral.

EVIDENCE: auditoria read-only Avicenna the 2nd -> nenhum G00:01–27 `VERIFIED`, correções apontadas em G00:09–13/G00:20/G00:27; `npm run` -> scripts da branch; `npm run check` -> 173 JavaScript/0 lint no `fd0779b`; `npm run check:release` -> PASS/296; `npm run check:public` -> PASS/297/296; CI `49166821095` -> SUCCESS 19/19 no SHA exato.

## Revalidação dos limites de concorrência — 2026-12-13

O GOAL V3.1 U17 define duas workers concorrentes como default reversível. Encontrei `DZ23_MAX_CONCURRENCY=7` em `src/config.js`, `.env.example` e `docs/OPERATIONS.md`; alterei o default para 2 e corrigi os dois docs, mantendo override de 1–8. O teste focal confirma `config({}).maxConcurrency === 2` e override 5. Isso alinha o default, mas não verifica depth 3, limite de escalada, deadline pré-job ou orçamento total; G00:25/U17 continuam abertos.

EVIDENCE: `STATE/GOAL_MASTER_V3.1.txt:24` -> default de 2 workers; `src/config.js` default alterado de 7 para 2; `.env.example` e `docs/OPERATIONS.md` alinhados; `node --test test/cli-diagnostics.test.js` -> 8/8; `npm run check` -> 173 JavaScript/0 lint; execução está no diff local posterior ao SHA `893e89d`, sem CI próprio ainda.

## Revalidação externa de fonte por tipo de artefato — 2026-12-15

Reconsulta read-only confirmou `origin/main@57233db61b4317b9678e217c326d8f7db9fbdb5f` continua package `4.4.1`, sem `package-lock.json`; a branch de trabalho remota está no SHA `4a8c042cab8e43b67a2370d52fd24557b6be54ec`, também package `4.4.1`; as refs de tag remotas continuam sem `v4.4.1` e terminam em `v4.4.0`, cuja tag anotada `9b11cb3...` resolve ao commit `85a60eaa6463783200dd063e533df7daf357ab7a`, package `4.4.0`. GitHub continua marcando `v4.4.0` como Latest. Consulta npm pública explícita em 2026-12-15 retorna `E404 Not Found` e a mensagem admite falta de permissão; portanto o artefato npm não pode ser comparado e seu estado continua `NOT_VERIFIED`.

Decisão de baseline para esta execução: distinguir fontes por propósito — `origin/main@57233db...` é o baseline remoto de código; `v4.4.0`/`85a60ea...` é o último artefato de release rastreável; `codex/goal-v3.1-g03@4a8c042...` é a árvore de trabalho autorizada e o SHA atual da implementação em andamento; npm público permanece inacessível/ambíguo. Nenhuma fonte substitui silenciosamente outra, nenhuma tag foi alterada e nenhuma publicação foi tentada. Isso resolve qual árvore é avaliada neste trabalho, mas não prova paridade de release/npm nem completa G00.

EVIDENCE: `git ls-remote origin refs/heads/main refs/heads/codex/goal-v3.1-g03 refs/tags/v*` -> refs/SHA acima; `git show origin/main:package.json`, `git show origin/main:package-lock.json` -> version 4.4.1/sem lockfile; `git show 85a60eaa6463783200dd063e533df7daf357ab7a:package.json` -> 4.4.0; `git show HEAD:package.json` -> 4.4.1; `gh release list --repo LMPrado-DZ23/dz23-subagents-universal-mcp --limit 5` -> `v4.4.0 Latest`; `npm view @dz23/subagents-universal-mcp version dist-tags --json --registry=https://registry.npmjs.org/` -> E404 exit 1, disponibilidade pública/permissão ambígua. Sem mutação de ref. G00, baseline de pacote npm e matriz atômica permanecem abertos.
