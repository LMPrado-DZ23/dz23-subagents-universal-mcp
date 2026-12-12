# A04 — resolução terminal sob revisão independente

Data: 2026-12-12
Status: decisão técnica para implementação local; A04/G05 permanecem abertos até gates e auditoria.

## Contexto

O ledger atual registra apenas `unresolved`. Seu histórico permite uma decisão por tentativa; a tabela SQLite usa unicidade por attempt_id; a integridade pressupõe que uma tentativa `unknown` conserva sua reserva. Acrescentar `confirmed_not_applied` ou `confirmed_applied` ao enum isoladamente corromperia essas relações.

Pré-requisito de armazenamento agora implementado localmente: SQLite schema 8 remove a unicidade por `attempt_id` preservando `action_id` como chave primária e copiando os registros antigos. O focused suite de migração e ledger passou 40/40. A persistência terminal e a liquidação atômica continuam pendentes; esta nota não declara o slice concluído.

## Decisão

Implementar as decisões administrativas como eventos append-only no ledger de reconciliação, mantendo intacto o histórico de eventos que descreve o que o provider retornou.

- `unresolved` abre revisão por um principal autenticado com `budget:reconcile`.
- Uma decisão terminal é gravada por uma identidade autenticada distinta, com escopo de aprovação dedicado; ela referencia a decisão aberta e o digest do evento `unknown`.
- Só pode existir uma decisão terminal por attempt_id. Replays idênticos retornam o resultado existente; action_id reutilizado com payload diferente e decisões conflitantes falham.
- `confirmed_not_applied` fecha a reserva e registra a decisão sem criar uso/custo de provider.
- `confirmed_applied` exige tokens de uso observados na evidência revisada. O custo deve ser custo reportado pelo provider ou `null` com `cost_source: unknown`; nunca usar a estimativa da reserva como custo real.
- A decisão, o ledger, recibo quando aplicável e encerramento da reserva são uma única operação lógica: journal transacional no filesystem, transação SQLite.
- Evidência fica referenciada por tipo e SHA-256, sem persistir conteúdo bruto. Digest não autentica a origem; o aprovador precisa verificar independentemente a fonte. A identidade distinta comprova separação de principals, não de pessoas ou modelos.
- A recuperação não chama providers nem reexecuta a operação externa.

## Critérios de aceite antes do slice

1. Uma tentativa `unknown` preserva seu evento original após qualquer decisão.
2. Terminal sem evento de abertura, com digest stale, principal igual, aprovação sem escopo ou payload conflitante é negado.
3. `confirmed_not_applied` remove a reserva sem registrar provider usage/cost.
4. `confirmed_applied` requer input/output/total tokens observados; custo desconhecido permanece explícito e conta em `unknown_cost_calls`.
5. Tentativa, estado terminal, decisão, reserva e recibo mantêm integridade nos dois adaptadores, import/export e backup/restore.
6. Falha ou encerramento abrupto deixa estado recuperável sem duplicar uso nem reexecutar provider.
7. Limite de uma decisão terminal por tentativa e idempotência por `action_id` são concorrentes/atômicos.
8. Auditoria independente no diff integrado não encontra P1/P2 aberto; testes de contrato, gate completo, release/public/package e CI no SHA integrado passam.

## Riscos e limites

- O digest sozinho não prova origem nem completude do registro externo; a pessoa/agente aprovador precisa inspecionar evidência fora da MCP.
- Token distinto não prova pessoa/modelo distinto. A implantação deverá dar o token de aprovação ao revisor independente, sem compartilhar contexto privado do executor.
- Provider sem prova suficiente permanece `unresolved`, reserva retida e sem retry automático.
- Provider usage com tokens ausentes não pode ser liquidado como aplicado nesta versão; permanece `unresolved` até evidência suficiente.

## Plano de rollback

Feature terminal fica protegida por scopes separados. Em caso de regressão, negar novas aprovações por configuração/escopo e manter tentativas em `unresolved`. Migrations e journal devem ser reversíveis via cópia isolada/restore antes de qualquer rollback de código.

EVIDENCE: arquitetura revista por leitura read-only em `src/system-provider-reconciliations.js`, `src/system-provider-attempts.js`, `src/sqlite-memory-migration.js`, `src/usage.js`, adaptadores de settlement e integridade; revisão independente retornou requisitos e riscos específicos sem executar comandos.
