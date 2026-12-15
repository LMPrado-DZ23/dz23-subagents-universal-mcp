# G00 — Reconciliação de candidatos G04/U11 (rascunho)

Status: **proposta para revisão; não canônica; não congela denominador**. Este documento resolve relações entre os candidatos já listados em `G00_ATOMS_G03_G05_U07_U12_DRAFT.md`. Não altera o texto normativo, não fecha G04/U11 e não transforma sugestões de aceite em critérios aprovados.

## Fontes e regra de contagem

- Plano V3.1 §3, G04, linha 21: `STATE/PLAN_MASTER_V3.1.txt`.
- Plano V3.1 §4, U11, linhas 61–62: mesmo arquivo.
- V3.2 A04: `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, linha 42; H07/H09: linha 45.
- Ligações A/H são analíticas e não substituem G/U: `docs/GOAL_V3.2_A_H_CROSSWALK_DRAFT.md`.
- Estado e implementações atuais: `docs/GOAL_PROGRESS_STATUS.md`, `src/mission-recovery.js`, `src/mission-dlq-redrive.js`, `src/mission-task-reconciliation.js`, testes correspondentes em `test/`.

IDs permanecem no inventário enquanto a decisão não for aprovada. Para denominador futuro, `SAME_REQUIREMENT`, `SUBCHECK`, `TEST_CASE_ONLY`, `CONSTRAINT` e `AGGREGATE_GATE` não são somados como requisitos separados quando não expressam aceites independentes. `DISTINCT_REQUIREMENT` continua candidato independente. Evidência pode ser compartilhada sem fundir obrigações distintas. Controles de teste mais estritos propostos abaixo (por exemplo, conflito de snapshot/chave, integração sem aprovação e CAS de redrive) não são obrigações expressas pela fonte enquanto não houver contrato/decisão aplicável; permanecem sugestões de verificação e não entram no denominador como requisitos adicionais. Todos os registros abaixo continuam `UNASSESSED` / `NOT_VERIFIED` para fins de G00 até completar a auditoria e aprovar o freeze.

## Relações propostas e candidatos independentes

| Candidato(s) | Classe proposta | Tratamento de contagem | Critério candidato / limite que falta | Evidência a verificar |
|---|---|---|---|---|
| V31:P:G04:01 — TaskState/JobState separados | DISTINCT_REQUIREMENT | Uma obrigação | Inspecionar uma missão ativa e confirmar que estado da tarefa e estado do job têm persistências/semânticas independentes; conflitos entre snapshots devem falhar fechados. | `src/mission-job-state.js`, `src/mission-task-state.js`, testes de estado/schema; testar stores e restart. |
| V31:P:G04:02 — DAG sem ciclos | DISTINCT_REQUIREMENT | Uma obrigação | Plano cíclico é recusado antes de persistência/dispatch; plano acíclico válido respeita a ordem topológica. | `src/mission-dag.js`, testes de validação e DAG. |
| V31:P:U11:01 — DAG com dependências | DISTINCT_REQUIREMENT | Uma obrigação diferente de G04:02 | Tarefa dependente não inicia antes de todas as dependências concluírem; falha/estado incerto do pré-requisito impede dispatch dependente. | `src/mission-dag.js`, testes de dependência e efeitos incertos. |
| V31:P:G04:03 — filas persistentes | DISTINCT_REQUIREMENT | Uma obrigação | Job admitido permanece consultável após reiniciar processo e conserva identidade/estado suficiente para recuperação segura; não afirmar que estado `running` é seguro para replay. | `src/mission-recovery.js`, `src/mission-manager.js`, testes de fila/restart em `test/audit-410-missions.test.js`. |
| V31:P:G04:04 — dependências | SUBCHECK de U11:01 | Não somar em separado sem critério independente | Usar o mesmo critério de execução ordenada de U11:01; manter ambos os vínculos normativos. | Mesmo teste de DAG pode demonstrar ambas as cláusulas, com referências separadas. |
| V31:P:G04:05 + V31:P:U11:06 — lease/fencing | SUBCHECK compartilhado; G04 mantém escopo maior | Contar uma propriedade de fencing; lease lifecycle de G04 permanece candidato distinto se tiver aceite separado | Dono antigo, expirado ou liberado não pode escrever após novo epoch; recuperação só prossegue após adquirir fence válida. Limites/semântica operacional da lease ainda precisam ser congelados. | `src/mission-fencing.js`, testes multi-processo e de escritor obsoleto em ambos stores. |
| V31:P:G04:06 + V31:P:U11:05 — heartbeat | SAME_REQUIREMENT | Uma obrigação compartilhada | Perda/expiração do heartbeat é detectada conforme prazo aprovado e impede o worker antigo de renovar/adquirir autoridade após takeover. O limite temporal deve vir da configuração/requisito aprovado, não ser inventado neste draft. | `src/mission-fencing.js`, testes de renovação, expiração e corrida. |
| V31:P:G04:07 + V31:P:U11:07 — idempotência | SAME_REQUIREMENT | Uma obrigação compartilhada | Repetir a mesma ação/chave e payload retorna o mesmo resultado durável sem novo dispatch; reutilizar chave com payload diferente falha em conflito. Efeitos downstream ainda dependem do contrato do provider. | `mission_start` idempotency tests; `src/mission-dlq-redrive.js`; filesystem/SQLite, restart e concorrência. |
| V31:P:G04:08 + V31:P:U11:11 — retry seguro/não cego | SUBCHECK compartilhado | Não contar duas vezes | Retry só é elegível quando a ausência de duplicação estiver comprovada pelo resultado pré-efeito ou por garantia de idempotência/deduplicação do efeito externo no contrato aplicável do adapter/provider. Estado durável interno, por si só, não prova que o efeito externo não será duplicado. `failed_before_effect` é uma evidência suficiente possível, não a única permitida pela fonte. Estado incerto sem meio seguro de deduplicar bloqueia retry até reconciliação. Limites de tentativas/deadline são os configurados e precisam ser testados nos limites. | `src/mission-dag.js`, provider-attempt ledger, `test/roadmap-420.test.js`, reconciliation/redrive tests; incluir cenários distintos de prova de idempotência externa e efeito incerto. |
| V31:P:G04:09 + V31:P:U11:14 — DLQ | SAME_REQUIREMENT candidata | Uma obrigação compartilhada; confirmar se ambas exigem apenas terminalização ou também gestão operacional | Ao esgotar tentativas elegíveis, registrar estado durável recuperável pela operação autorizada; não redrive sem autorização e prova no-effect; efeitos incertos não entram no caminho seguro. | `src/mission-dag.js`, `src/mission-dlq-redrive.js`, `test/mission-dlq-redrive.test.js`, ambos stores. |
| V31:P:G04:10 + V31:P:U11:04 — cancelamento | SUBCHECK compartilhado | Uma obrigação de cancelamento e uma subobrigação de propagação, se a semântica for independente | Cancelamento alcança tarefas dependentes/em espera; aguarda workers/efeitos em voo conforme semântica explícita; resultado incerto continua exigindo reconciliação. | testes de cancelamento, lease release, DAG dependente e restart. |
| V31:P:G04:11 — deadline | DISTINCT_REQUIREMENT | Uma obrigação | Após deadline absoluto persistido, nenhum novo dispatch é iniciado; job/tarefas terminam em estado consultável. Fronteira e relógio precisam de casos determinísticos. | `src/mission-recovery.js`, `src/mission-dag.js`, testes de deadline e recuperação. |
| V31:P:G04:12 + V31:P:U11:13 — retomada seletiva/recovery | SUBCHECK relacionado, não fundir sem critério | Recovery é ampla; retomada seletiva é propriedade específica | Retomar somente tarefas comprovadamente seguras e autorizadas, preservando resultados concluídos; tarefas incertas não são redispatchadas. | `src/mission-task-state.js`, `src/mission-recovery.js`, testes de resume/retry/redrive. |
| V31:P:G04:13 — backpressure | DISTINCT_REQUIREMENT | Uma obrigação | Quando atingir o limite configurado, negar nova admissão antes de gravar estado parcial ou chamar provider; liberar capacidade apenas após transição terminal persistida. O valor é configuração, não limiar universal. | admission-lock tests, processo concorrente FS/SQLite, configuração global/projeto. |
| V31:P:G04:14 + V31:P:U11:03 — limites por projeto/provedor/recurso | SUBCHECK parcial | Manter uma obrigação para cada escopo independente de limite (global, projeto, provider/recurso) após inventário da política | Cada limite configurado é aplicado atomicamente sob concorrência; excesso falha antes do efeito externo. Inventariar quais recursos/provedores são realmente suportados e defaults por perfil. | `src/mission-manager.js`, provider budget/reservation ledger, child-process race tests. |
| V31:P:G04:15 + V31:P:U11:22 — exactly-once externo | SAME_REQUIREMENT / CONSTRAINT | Uma constraint normativa; não duplicar como capacidade | Documentação/API distingue idempotência interna de efeitos externos e só afirma exactly-once quando o adapter/provider contratualmente comprovar essa semântica. | Claims/documentação + provider adapter contracts e fixtures; real provider evidence por perfil. |
| V31:P:G04:16 — deduplicação | DISTINCT_REQUIREMENT | Uma obrigação distinta de idempotência de submissão | Repetições equivalentes da mesma ação/call dentro do escopo suportado não criam efeitos duplicados; preservar identificador/correlation de tentativa. Não ampliar para exactly-once provider. | Provider attempt ledger, idempotency, concorrência e resultados ambíguos. |
| V31:P:G04:17 + V31:P:U11:10 — reconciliação | SUBCHECK relacionado | U11:10 é o caso obrigatório de efeito externo incerto; manter G04:17 como obrigação geral se incluir outros estados | Estado incerto bloqueia replay; reconciliação registra decisão autorizada, evidencia/digest, identidade/escopo e resultado sem assumir autenticidade de digest fornecido pelo caller. | `src/mission-task-reconciliation.js`, `src/system-provider-attempts.js`, testes authz/CAS/restart e stores. |
| V31:P:G04:25 — sem perda silenciosa ou duplicação indevida | AGGREGATE_GATE | Gate de agregação; não somar como funcionalidade independente além das obrigações de persistência, retry, deduplicação, reconciliação e crash consistency que o satisfazem | Executar fault matrix e verificar que nenhuma transição aceita perde silenciosamente job/task/result nem duplica dispatch fora da semântica declarada; limites da matriz e “indevido” precisam ser definidos por caso. | Vincular cada cenário de crash/race à propriedade específica e conservar um resultado agregado de gate; não inferir cobertura total de uma suíte parcial. |
| V31:P:U11:02 — tarefas independentes paralelas | DISTINCT_REQUIREMENT | Uma obrigação | Tarefas sem dependência podem executar em paralelo até limite configurado; tarefas dependentes continuam bloqueadas; escrita concorrente não corrompe snapshot. | DAG/worker concurrency tests; limite por recurso permanece amarrado a U11:03/G04:14. |
| V31:P:U11:08 — escrita isolada em worktrees ou equivalente | DISTINCT_REQUIREMENT | Uma obrigação | Dois executores não escrevem no mesmo escopo mutável sem isolamento/lease; detectar alterações concorrentes e preservar o conteúdo do dono. Worktree não conta como sandbox de segurança. | workspace/git integration tests, conflito, paths permitidos e preservação local. |
| V31:P:U11:09 — integrar com testes no SHA resultante | DISTINCT_REQUIREMENT / integração | Uma obrigação de integração verificável | SHA integrado é o mesmo SHA em que os testes exigidos foram executados; integração sem aprovação não ocorre; relatório liga commit, testes e resultado. | CI exato por SHA e procedimento de integração; diferenciar push de merge/release. |
| V31:P:U11:12 — checkpoints transacionais | DISTINCT_REQUIREMENT | Uma obrigação | Cada transição/checkpoint publicado é atômico; crash em cada fronteira deixa estado anterior ou posterior consistente, nunca combinação silenciosa. Matriz de fronteiras por storage precisa ser enumerada. | Filesystem journal + SQLite transactions; fault injection. |
| V31:P:U11:21 — semântica at-least-once quando aplicável | CONDITIONAL_REQUIREMENT | Contar apenas em perfis que realmente fazem replay; aplicabilidade deve ser registrada por profile/provider | Para rotas marcadas at-least-once, declarar janela/duplicação possível e exigir deduplicação/reconciliação compatíveis; quando não aplicável, justificar pelo modo/contrato observado. | Matriz provider/runtime/modo e prova real; não inferir da implementação local. |
| V31:P:U11:23 — limite de sessão não apaga estado | DISTINCT_REQUIREMENT | Uma obrigação | Encerramento/limite do harness deixa JobState, TaskState, tentativas, checkpoints e audit logs persistidos e reabríveis, sem iniciar retry implícito. | Restart/session-boundary tests em filesystem/SQLite e host real anunciado. |

## Cenários de teste: não contam como requisitos à parte

Os IDs a seguir são cenários de verificação obrigatórios das propriedades acima. Não devem entrar no denominador isoladamente; cada cenário precisa apontar para o aceite que exercita. Falta ainda completar essa ligação no ledger de testes e provar todos os casos:

| IDs de origem | Cenário | Cobertura de requisito a vincular |
|---|---|---|
| V31:P:G04:18 + V31:P:U11:17 | crash antes/depois de efeito; crash durante commit | G04:03/08/12/17; U11:10/11/12/13, conforme fronteira/efeito. G04:09/U11:14 (DLQ) somente no cenário separado abaixo; crash isolado não prova esgotamento. |
| V31:P:G04:19 + V31:P:U11:16 | worker órfão / restart | G04:03/05/06/12; U11:05/06/13/23; não repetir efeito incerto |
| V31:P:G04:20 + V31:P:U11:19 | lease expirado / lock expirado | G04:05/06; U11:06/19; exercitar lease e lock expirados, takeover e writer antigo bloqueado |
| V31:P:G04:21 | duplicidade | G04:07/15/16; U11:07/22 |
| V31:P:G04:22 | corrida | G04:05/07/13/14; U11:02/03/06/07; testar workers/processos concorrentes |
| V31:P:G04:23 | cancelamento | G04:10/11; U11:04 |
| V31:P:G04:24 | restart | G04:03/12/17; U11:12/13/23 |
| V31:P:U11:15 | dois harnesses e múltiplos workers | H07 / U11:02/06/08/09/13/23; executar hosts reais do perfil anunciado, não fixtures apenas |
| V31:P:U11:18 | disco cheio | G03:20 e U11:12 podem compartilhar injeção de disco cheio; asserts separados: invariantes da store G03 e atomicidade do checkpoint/job U11. Exigir falha observável e estado anterior consistente, sem declarar aceite sem política de storage cheia. |
| V31:P:U11:20 | conflito de merge | U11:08/09; preservar alterações, interromper integração e manter resultado reproduzível |
| V31:P:G04:09 + V31:P:U11:14 | retries elegíveis esgotados | Fonte: terminalização durável após retries elegíveis e recuperação autorizada. Sugestões de segurança adicionais deste draft — reconciliação antes de redrive, CAS de versão/geração e chave de uso único atômica — são controles candidatos, não texto normativo nem aceites adicionais aprovados; não contar separadamente no denominador. Efeito externo incerto não deve ser reaplicado sem prova de idempotência/deduplicação ou confirmação autorizada de não aplicação. Limites não são fixados neste draft; qualquer controle adicional requer critério e teste por store antes de eventual aprovação.

## Relações com V3.2 sem dupla contagem automática

- **A04** mapeia jobs duráveis, leases, sessões e ledger em G03–G06. A fonte exige rastreabilidade (requisito, arquivo, teste, evidência e status), ADRs, checkpoints e SHA. Este parágrafo trata apenas das relações A04 com G04/U11; a tabela de storage abaixo é um crosswalk de cenários G03↔G04/U11. Nenhum dos dois comprova A04 completo, obrigações de processo, ledger em G05/G06 ou cobertura integral de G03–G06.
- **H07** cobre jornada de background/status/result/pause/resume/cancel/restart/orphan reconciliation. É um cenário end-to-end de homologação ligado aos critérios G04/U11 e à seção 10; não colapsar seus subpassos num requisito novo por cada verbo.
- **H09 — texto da fonte:** fallback por quota/timeout/indisponibilidade sem duplicar efeitos. **Proposta de evidência:** fault injection dessas três classes, verificação da rota selecionada e ausência de dispatch duplicado. O crosswalk V3.2 registra providers, efeitos e fault matrix como desconhecidos. Chamada real de provider e sua aplicabilidade ao perfil anunciado são decisão de homologação separada; não são acrescentadas aqui como texto normativo H09.

### Crosswalk de cenários de storage G03↔G04/U11 — proposta

O rascunho G04/U11 inicialmente não apontava G03:17–21. Acrescento links analíticos para compartilhar apenas o cenário/artefato quando houver asserts separados; os átomos G03 de storage e os critérios de estado/recuperação de jobs mantêm aceites distintos.

| Cenário G03 | Relações G04/U11 para possível evidência compartilhada | Limite do crosswalk |
|---|---|---|
| G03:17 processos concorrentes | G04:13/14 (admissão/limites), G04:22 e U11:02/03 (paralelismo/limite por recurso); U11:12 se a disputa atingir publicação de checkpoint | Testar filesystem/SQLite e corrida de storage não prova por si só admissão correta de jobs; afirmar as propriedades e o store em cada assert. U11:15 de dois harnesses é cenário adicional, não requisito igual. |
| G03:18 crash | G04:03/17/18; U11:10/12/13/17 conforme fronteira; ligar a G04:08/U11:11 só se o resultado incerto e a prova de ausência de efeito forem exercitados | Evidência comum de crash/restart pode cobrir consistência da store e estado de job separadamente. Não inferir retry seguro ou DLQ sem a condição própria. |
| G03:19 corrupção sintética | Nenhum átomo G04/U11 equivalente demonstrado; se o armazenamento de job for corrompido, o mesmo fixture pode ser relacionado a G04:03/17 e U11:12/13 | Detecção/reparo e integridade do MemoryStore continuam aceites G03; job fail-closed/recovery é critério distinto. Relação apenas condicional ao alvo e semântica corrompidos. |
| G03:20 disco cheio | U11:18 (mesmo cenário); U11:12 (checkpoint transacional) | Um teste pode compartilhar a injeção, mas prova separadamente tratamento de storage geral e atomicidade do checkpoint. G04:13 backpressure de jobs não equivale a filesystem cheio. |
| G03:21 migração interrompida | Nenhum átomo G04/U11 diretamente equivalente demonstrado | Se dados de job estiverem no esquema migrado, evidência pode ser relacionada a G04:03/17 e U11:12/13 com asserts próprios; não reduzir migração de backend a recovery de job. |

Critério de revisão: não converter esses links de cenário em `SAME_REQUIREMENT`/merge; falta confirmar por store/arquivo se cada execução realmente atinge ambas as camadas. Migração/corrupção permanecem G03 sem alvo direto por enquanto.

## Relações analíticas com Plano V3.1 §10

O crosswalk §10 declara que os 18 critérios são fontes de aceite já ligadas a G/U/H e não devem ser adicionados outra vez ao denominador. Para este recorte:

| Critério §10 | Relação candidata a G04/U11 | Limite da relação |
|---|---|---|
| §10.05 — isolamento entre projetos em memória/logs/cache/jobs | G04:01/03/05/17; U11:06/10/12 | Testar isolamento de job/estado por projeto não absorve os critérios gerais de G02/G03/U10/U20. |
| §10.06 — concorrência e restart em estado/job | G04:03/05/06/07/12/17/18–24; U11:05/06/07/10–14/16–20/23 | Agrega cenários e propriedades; não é mais um requisito atômico por cada palavra do cenário. A matriz de crashes permanece incompleta. |
| §10.08 — retry/review/fallback/escalation contabilizados | G04:08/09/16/17; U11:07/10/11/14/21/22 | Revisor/escalada e custo pertencem também a G05/G07/U08/U17; esta ligação não prova contabilização ou fallback real. |
| §10.10 — limites de custo/tempo/tentativas para escalation | G04:08/11/13/14; U11:03/11/21 | Critério transversal, não duplicar por provider/recurso; limites concretos devem vir do perfil aprovado e do ledger normativo. |

As ligações acima são propostas de rastreabilidade ao [crosswalk §10](GOAL_V3.1_18_CRITERIA_CROSSWALK.md), não uma decisão de equivalência/merge. Critérios §10 relacionados mas fora do recorte também continuam pendentes e devem ser reconciliados no freeze completo.

## Estado após reconciliação proposta

- 48 candidatos fonte G04/U11 identificados (G04:01–25 e U11:01–23). A separação em requisitos, constraints, condições e casos de teste proposta acima **não é aprovada**; nenhuma linha muda de `UNASSESSED`/`NOT_VERIFIED` por estar neste documento.
- A lista de relação é uma hipótese de deduplicação sustentada pela comparação textual, não decisão normativa do owner. O auditor read-only deve revisar as fusões propostas e qualquer candidato fora do mapa antes do freeze.
- A condição U11:03 por recurso, defaults de backpressure, deadline/heartbeat, aplicabilidade de at-least-once, matriz de storage cheio, hosts/harnesses reais e todos os critérios da seção 10 continuam a exigir fonte/decisão/evidência.
- Não recalcular o roll-up 0/54 nem promover percentual até concluir a atomização de todos G/U, relações §10/A/H, aplicabilidade e revisão do SHA exato.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt` G04 linha 21 e U11 linhas 61–62 comparados ao ledger de candidatos G04:01–25/U11:01–23 e `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt` A04 linha 42/H07/H09 linha 45. O presente artefato registra uma proposta de reconciliação; nenhuma suite foi executada nesta fatia documental e os critérios ainda não foram promovidos a matriz canônica.

## Crosswalk analítico U04↔G04 — 2026-12-13

Este quadro foi acrescentado após revisão independente de U04:01–11. É rastreabilidade proposta, não relação normativa já aprovada. Um teste pode compartilhar evidência, mas os critérios U04/G04 permanecem separados; não somar cenários como novos requisitos sem aceite próprio.

| U04 candidato | G04 candidato relacionado | Relação proposta e limite |
|---|---|---|
| U04:01 campos/autoridade da missão | G04:03 filas persistentes; G04:05 lease/fencing | Parcial: G04 não cobre o conjunto owner/orchestrator_id/epoch/versão/política. |
| U04:02 um controlador ativo | G04:05; cenário G04:22 | Relacionado; corrida genérica não prova a propriedade integral de controlador único. |
| U04:03 workers paralelos com leases por tarefa | G04:05; cenário G04:22 | Parcial: lease é compartilhado; paralelismo e leases por tarefa são critérios U04 próprios. |
| U04:04 pausa de atribuições e registro do trabalho em voo | G04:03/12/18/24 | Relacionado: persistência/restart cobrem partes; pausa e registro do handoff permanecem próprios de U04. |
| U04:05 reconciliação de efeitos e checkpoint | G04:03/12/17/18 | Parcial: não assumir equivalência entre checkpoint de handoff e persistência da fila. |
| U04:06 transição atômica de lease/epoch | G04:05 | Parcial: fencing compartilhado; atomicidade do takeover segue critério U04. |
| U04:07 rejeição de escrita antiga | G04:05; cenário G04:20 | Relação forte para evidência de fencing; preservar os critérios de cada pai. |
| U04:08 controle otimista de versão | G04:22 | Só cenário de teste relacionado; G04:22 não exige mecanismo de versão otimista. |
| U04:09 cancelamento/takeover autorizados e auditados | G04:10; cenário G04:23 | Parcial: autorização e auditoria não são demonstradas pelo critério G04 identificado. |
| U04:10 gate agregado de disputa/crash/lease/escrita/retomada | G04:18–24 e propriedades G04:03/05–12/17; gate G04:25 | Ligar cada cenário à propriedade testada e manter dois gates distintos; evitar somar cenários já subordinados como requisitos extras. |
| U04:11 não transferir identidade/credenciais automaticamente | Nenhum G04 direto identificado | Sem mapeamento específico; não inventar. Revisar relação com segurança quando o lote G02 estiver completo. |

Limite de esquema: na tabela U04 do draft, `dependencies=G02,G04` representa dependência declarada do Plano, não sobreposição. O crosswalk acima é mantido separado para evitar interpretar dependência como identidade ou duplicação. Todas as relações continuam `NOT_VERIFIED`; não há efeito no denominador (`NONE`).

EVIDENCE: revisora independente read-only contra `STATE/PLAN_MASTER_V3.1.txt:21,41` e `docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md` G04:03/05/10/12/17–25; conferência local confirma que U04 usa coluna `dependencies` e cada relação foi rotulada com limites; nenhuma aprovação ou implementação alegada.
