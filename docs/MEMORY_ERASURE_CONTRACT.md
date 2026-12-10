# Contrato de exclusão autorizada da memória

Status: **implementado localmente em branch de trabalho; exige auditoria independente e CI antes de declarar o gate**.

Este contrato cobre exclusão deliberada de uma missão ou de um projeto. Não cria
expurgo por idade. A decisão do proprietário é conservar snapshots automáticos
por idade e reescrevê-los apenas quando um projeto/mission tiver exclusão
explicitamente confirmada.

## Fluxo de autorização

1. `preview` é somente leitura. Informa escopo, registros que seriam removidos,
   totais diários atribuíveis, resíduos sem atribuição, leases/jobs ativos e
   backups no diretório automático configurado.
2. A confirmação exige scope dedicado `memory:erase`, acesso autorizado ao
   projeto e um desafio aleatório de uso único, expirável, vinculado ao alvo,
   escopo e estado observado. A confirmação repete o alvo e o escopo; não aceita
   nomes inferidos, curingas ou `--yes` global como autorização suficiente.
3. Se houver job ativo ou lease vivo em qualquer missão do escopo, a operação
   falha fechada e pede cancelamento/liberação manual. Não cancela jobs nem
   rouba leases automaticamente. Estado `queued`/`running` persistido sem job
   local também bloqueia até recuperação explícita do estado órfão.
4. Auditoria registra resultado, contagens e identificador pseudonimizado; não
   grava conteúdo apagado, prompt, chaves, token de lease nem o ID em texto puro.
   `operation_id` correlaciona a conclusão normal ou recuperada após reinício.

## Dados e stores

- Missão: árvore da missão (estado, journal, usage, checkpoints e arquivos de
  recuperação), totais da missão na linha diária, recibos idempotentes de posse
  conhecida e contribuição para `project.usage_totals`.
- Projeto: todos os arquivos sob `projects/<id>/`, todas as missões, totais de
  posse conhecida nas linhas diárias e os recibos com attribution compatível.
- Totais legados/sem attribution são preservados como não atribuídos; não se
  subtrai estimativa. A resposta informa o resíduo e não afirma exclusão integral
  quando a origem não pode ser atribuída.
- SQLite executa remoção das linhas de projeto/missão e ajuste de projeções
  diárias em uma transação; constraints `ON DELETE CASCADE` cobrem eventos,
  usage records e checkpoints. O fluxo público ainda precisa da paridade completa
  de operação/configuração do adapter SQLite antes de ser anunciado para ele.
- Filesystem usa intent de recuperação idempotente e projeções diárias exatas.
  Cada estágio precisa ser reexecutável após queda; mismatch ou conteúdo futuro
  bloqueia sem sobrescrever estado desconhecido.
- A confirmação grava um guard durável com `operation_id`, alvo e caminho
  configurado de backup antes de reescrever backups. Se o processo cair entre a
  reescrita e a exclusão primária, o startup do mesmo estado e configuração
  reexecuta a reescrita idempotente, conclui a exclusão e grava o evento de
  auditoria antes de remover o guard. Se o caminho configurado mudou, se há
  atividade ou se a recuperação/auditoria falha, o guard permanece e o projeto
  continua bloqueado.
- Todo arquivo `memory-*.json` no diretório automático configurado é validado,
  reescrito sem o alvo e revalidado antes da substituição. A troca por arquivo é
  atômica; um intent durável lista somente nomes de backup, nomes de temporários
  e hashes. Se o processo cair durante a troca, o próximo startup/scheduler avança
  o conjunto inteiro antes de criar novos snapshots. O histórico de backups é
  preservado, sem expurgo etário.
- Backups manuais em diretórios externos não são descobertos pelo servidor.
  Preview/resultado os reporta como `NOT_VERIFIED`; a exclusão não pode alegar
  remoção deles. O operador deverá removê-los manualmente conforme autorização.

## Invariantes e gates de aceite

- Nunca apagar por idade, wildcard, caminho fornecido livremente ou erro de
  parsing. Validar IDs pelo mesmo contrato Windows/Unix dos stores.
- Não efetuar mutação até challenge + alvo + escopo + autorização passarem.
- Serializar com gravações do store, transações de usage, locks de lease e
  scheduler de backups; escritas de missão e `recordUsage` verificam o guard sob
  o lock do projeto; `mission_start`, `mission_resume` e `mission_claim` verificam
  guards junto dos locks de início/lease. O scheduler não cria snapshot enquanto
  houver exclusão confirmada. Intents de backup e filesystem e operações
  confirmadas são recuperados antes de remover o guard.
- Uma tentativa repetida do mesmo challenge não repete a exclusão; nova
  tentativa exige novo preview. Falha durante filesystem inicia/recontinua
  intent e nunca reporta `complete` antes de verificar store e backups.
- Atualizar a projeção diária sem remover chamadas legadas ou de outros
  projetos; preservar recibos não atribuídos e de terceiros.
- Reabrir ambos os adapters e comprovar que alvo não aparece em listagem, estado,
  journal, usage, checkpoints, archives, resources, daily usage attribution e
  snapshots configurados; terceiros continuam intactos.
- Testar concorrência com `mission_start`, lease claim/release, `recordUsage`,
  scheduler, processos concorrentes, queda entre cada estágio, backup inválido,
  disk full, Windows/Linux e SQLite/Filesystem.
- Preview e execução não revelam corpo apagado nem IDs de outros projetos.
- Só declarar G03 gate `PASS` com adapter parity, crash recovery e audit/replay
  demonstrados. A transformação de snapshot é apenas um componente do fluxo.

## Estado verificado nesta revisão

- Implementado localmente: primitivas de exclusão para adapters filesystem e
  SQLite; transformação portátil; reescrita de backups automáticos configurados;
  intent filesystem durável e recuperação no startup; ferramenta pública
  `memory_erase_preview` + `memory_erase_confirm`, scope dedicado `memory:erase`,
  desafio de uso único e bloqueio por leases/jobs/estado órfão.
- Testado em fixtures temporárias: remoção de missão/projeto, ajuste exato de
  uso atribuível, preservação de vizinhos, reescrita de snapshots, challenge
  single-use, bloqueio de lease e replay de intent.
- Verificado nesta fatia local: retomada de confirmação após backup já reescrito
  e memória primária ainda presente; mismatch do caminho de backup permanece
  bloqueado; recuperação obsoleta revalida `operation_id` sob o lock de lease;
  escritas de missão e snapshots automáticos falham enquanto o guard está ativo.
  Testes focados de memória/exclusão: 30/30; `npm test`: 380/380, sem skips;
  `npm run check`: 132 arquivos JavaScript, lint 0; `npm run test:contract`:
  40/40; `npm run check:release`: PASS (184 allowlisted, sem padrões de segredo);
  `npm run check:public`: PASS (185 tracked / 184 allowlisted). CI run
  `48614121746` concluiu success com 11/11 jobs no SHA `70942a55f9bbe7eefef1388c50b391c7d3328ff6`.
- Verificado adicionalmente: subprocesso escreve um guard durável, encerra, e o
  `serve()` real recupera antes de emitir `server_started`; o teste confirma
  exclusão do alvo na memória primária e no backup automático, preserva um
  projeto vizinho, registra auditoria e remove o guard.
- Ainda não comprovado: crash injection em cada fronteira do fluxo real de
  confirmação/reescrita de múltiplos backups, corrida entre versões diferentes
  do processo e cobertura em todos os sistemas/runtime anunciados. Backups
  manuais externos permanecem `NOT_VERIFIED`.
- Snapshot portátil ignora diretórios operacionais `audit/`, `leases/` e
  `erasures/`; se houver intent pendente, export falha fechado até recuperação.
- Não execute exclusão sobre a memória real do operador durante testes. Gate G03
  permanece aberto até auditoria e verificações listadas acima.

EVIDENCE: `node --test --test-reporter=spec test/memory-erasure-startup.test.js` -> 1 pass, 0 fail; subprocesso owner foi encerrado e o servidor recuperou a exclusão antes de iniciar o transporte.
