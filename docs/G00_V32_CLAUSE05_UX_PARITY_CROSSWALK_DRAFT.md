# V3.2 §05 — experiência de uso e paridade funcional (rascunho G00)

Status: **crosswalk documental; comandos, skills, plugins e capacidades por host não são declarados implementados**. O V3.2 §05 propõe uma interface de uso ampla; o V3.1 U12 define CLI/configuração guiada e não promete esses nomes. Esta análise mantém propostas, requisitos e compatibilidade anunciada separados.

## Fontes e candidatos

- Adendo versionado `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, §05, linha 18.
- Plano master §4 U12 linha 65; §4 U03/U04/U05/U06/U08 e §3 G05/G07/G09/G11.
- Candidatos nos quatro drafts: U12 (25 linhas), U03 (10), U04 (11), U05 (13), U06 (13), U08 (32), U22 (18), G05 (46), G07 (22), G09 (22), G11 (29). Os links abaixo referem IDs candidatos, não aceites.

## Operações citadas em V3.2

| Família de operações/nome V3.2 | IDs candidatos relacionados | O que V3.1 cobre / limite | Critério/teste a propor na matriz final | Estado |
|---|---|---|---|---|
| MCP canônico e CLI DZ23 | V31:P:U12:01–09,15–16; V31:P:U03:01–04 | U12:01 enumera CLI/config guiada; U03 descreve modos MCP/CLI. Não define lista de tools MCP nem comprova schema/capabilities. | Inventariar tools MCP e comandos CLI existentes; registrar schema/inputs/outputs/erros e autorização; executar conformance via cliente oficial; stdout protocol limpo e logs no canal autorizado. | NOT_VERIFIED |
| `/dz23:setup`, `doctor` | V31:P:U12:01–04,17–22; V31:P:U22:01–02,08; V31:P:G09:01,19–22 | CLI guiada, diagnóstico, validação e instalação/update são tópicos relacionados. A sintaxe slash é proposta, não promessa; ambiente/status real por host precisa de prova. | Setup detecta versão e estado sem mostrar segredo; mudanças são reversíveis e não sobrescrevem; config global pede autorização; doctor detecta estado real e fornece instrução acionável. Testar instalação limpa/upgrade/rollback/uninstall preservando dados. | NOT_VERIFIED |
| `/dz23:agents` | V31:P:U12:06; V31:P:U06:01–13; V31:P:U07:01–12 | Lista de capabilities e registry/manifesto relacionam-se; agentes nativos e providers não são equivalentes automáticos. | Exibir somente agentes/runtime/capabilities realmente descobertos; distinguir provider de runtime; unavailable/unsupported é explícito; teste contra registry e serviço real. | NOT_VERIFIED |
| `/dz23:delegate`, `swarm` | V31:P:U03:01–05,10; V31:P:U06:01–04,08,12; V31:P:G05:01–46; V31:P:U11:01–12 | Modos, papéis, adapters, DAG e concorrência aparecem no V3.1; delegação real depende de autoridade, limites, custo e runtime, não da palavra “agente”. | Seleção natural e explícita resultam no mesmo contrato autorizado; respeitar escopo, política, deadline, budget e retry; swarm paraleliza só tarefas independentes e não perde mudanças concorrentes. Evidenciar runtime/model/provider escolhido. | NOT_VERIFIED |
| `/dz23:review`, `adversarial-review` | V31:P:G07:01–22; V31:P:G11:22–23; V31:P:U16:01–23 | Benchmark/revisão independente e homologação existem como assuntos; V3.1 não prova revisor independente, adversarial pass nem revisão do SHA exato. | Review read-only não altera checkout; comparar SHA base; seeded defect reproduzível detectado; registrar provider/runtime/reviewer e limitações; não chamar consensus heurístico de auditoria aprovada. | NOT_VERIFIED |
| `/dz23:rescue` | V31:P:G05:39–46; V31:P:G11:23; V31:P:U16:01–23 | Correção/reteste/aceite se relacionam ao processo de release; rescue não aparece como nome funcional garantido em U12. | Registrar falha de entrada; patch mínimo em worktree; testes falham antes e passam depois; diff revisado e sem sobrescrever mudanças existentes; nenhuma integração externa sem autorização. | NOT_VERIFIED |
| `/dz23:transfer` | V31:P:U04:01–11; V31:P:U05:01–13; V31:P:U12:08 | Handoff, checkpoint e export/import são obrigações; transferência não move credenciais/identidade por padrão nem prova continuidade nativa. | Dois hosts retomam missão via checkpoint autorizado após restart; comparar requisito/estado/efeitos, sem exigir transcript igual; preservar lease/fencing e não duplicar tarefa. | NOT_VERIFIED |
| `/dz23:status`, `result` | V31:P:U12:05,07; V31:P:U22:03–04,07; V31:P:U11:01–12 | Status de execução e status/progresso de missão são relacionados; modelos de dados e erro acionável precisam estar sincronizados. | Status/result consultam IDs autorizados, refletem estado durável e estado de efeito incerto, não mostram dados cross-project; resultado contém resumo/evidências/limitações reais. | NOT_VERIFIED |
| `/dz23:cancel`, `pause`, `resume` | V31:P:U04:04–10; V31:P:U11:04–12; V31:P:U22:05–06 | Cancelamento, handoff, tarefas e retomada são exigidos; `pause`/`cancel_requested` e efeitos incertos podem ter semânticas distintas. | Provar transições autorizadas/idempotentes; processo ativo não é reportado como cancelado; pause impede nova atribuição e registra trabalho em voo; resume reconcilia efeitos antes do retry. | NOT_VERIFIED |
| `/dz23:budget`, `explain` | V31:P:U08:05–23; V31:P:U07:01–12; V31:P:U12:09 | Orçamento, quota, custo unknown e routing explanation sanitizada existem como assuntos; UX precisa distinguir medido/estimado/desconhecido. | Exibir orçamento/custo com fonte/unidade e estado unknown; explain não revela segredo/contexto privado; sem orçamento pago autorizado, não há gasto incremental. | NOT_VERIFIED |

## Paridade por modo, host e política

- Nomes slash e linguagem natural são modalidades de UX, não prova de que todo host suporte comandos idênticos. Para cada host, registrar mecanismo real (MCP, CLI, plugin, skill, app-server ou unsupported) com fonte/versão. Candidatos relacionados: U02:01–14, U03:01–10, U12:10–14.
- “Peça ao Gemini revisar e Qwen corrigir” deve resultar em papéis/runtime autorizados e disponíveis, ou erro explicativo; o nome de modelo/provider não garante agente executor. Candidatos: U06:01–12, U07:01–12, U08:01–04.
- Review é read-only por padrão; adversarial review, rescue e integration são efeitos diferentes e devem exigir escopo/política. Candidatos: U04:09–11, U09:20–25, U10:01–29, U21:01–14.
- Review gate opcional inicia desligado, com teto de rodadas, custo e critério de convergência; nenhum gate pode bloquear indefinidamente. V3.1 G07/U08 cobre benchmark/custo, mas os limites do loop e default UX não têm correspondência atômica aprovada.
- UI só entra se existir no produto/perfil; U12:24–25, U22:12–18 e G11:16–19 preservam a condição e vedam inventar dashboard.

## Critérios de aceite propostos (não aprovados)

1. Matriz por operação×host×mecanismo×perfil indica suportado, `FIXTURE_ONLY`, `UNSUPPORTED`, `BLOCKED_EXTERNAL` ou `NOT_IMPLEMENTED`; não inventar comandos que ainda não foram descobertos.
2. Para operação anunciada: entrada/saída, authz, efeito, timeout/cancel, persistência/result, erro e teste são documentados e exercitados no cliente/runtime indicado.
3. Setup/upgrade/uninstall respeita autorização, configurações preexistentes, dados e rollback; instalação limpa feita sem ferramentas privadas do mantenedor.
4. Review read-only e adversarial têm evidência diferenciada; rescue exige bug reproduzível, patch rastreável e regressão que passa.
5. Transfer/status/result/cancel/pause/resume são duráveis e não duplicam efeitos; cross-project é recusado.
6. Gate de review tem default off, orçamento e número máximo de ciclos configuráveis, critério de parada e caminho manual de conclusão. Valores numéricos não são inventados: derivar de medição/decisão de perfil.

## Decisões e gaps restantes

- Não canonicalizar os slash names como interface obrigatória até inventário U12 e decisão de UX.
- A lista de funcionalidades e exemplos em V3.2 expande o escopo V3.1; não pode ser descartada sob a alegação de que “CLI/MCP já existe”.
- Fluxos runtime reais e disponibilidade por provider/harness não foram testados neste crosswalk. Todos os aceites e relações permanecem `NOT_VERIFIED`; nenhuma linha foi promovida no GOAL.

EVIDENCE: V3.2 §05 linha 18 comparada ao Plano V3.1 U02/U03/U04/U05/U06/U08/U12/U16/U22, G05/G07/G09/G11; IDs citados conferidos nos drafts. Isso é análise de fontes, não execução de comandos slash, clientes MCP ou agentes reais.
