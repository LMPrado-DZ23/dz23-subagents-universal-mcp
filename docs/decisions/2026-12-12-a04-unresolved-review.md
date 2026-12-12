# A04 — operador registra revisão ainda inconclusiva

Data: 2026-12-12
Status: fatia parcial implementada; A04/G05 permanecem abertos.

## Decisão

Adicionar `budget_system_reconcile`, protegido pelo escopo `budget:reconcile` e por identidade realmente autenticada. A primeira decisão suportada é `unresolved`: registra operador, `action_id`, IDs correlacionados, digest esperado do evento e metadados de evidência, sem armazenar recibo bruto. Mantém a reserva ativa e nunca chama novamente o provider.

O histórico é append-only e separado dos eventos originais. Filesystem grava sob o journal transacional de uso; SQLite grava em transação e schema 7. O mesmo `action_id` e payload retorna o registro anterior; reutilização com payload diferente, digest obsoleto, tentativa diferente de `unknown` ou reserva divergente falha.

## Limites explícitos

- Digest de evidência identifica bytes declarados pelo operador; não autentica a origem nem prova a conclusão.
- Só chamadas system (`health_check`/`verify_model`) estão cobertas nesta fatia.
- `confirmed_not_applied` e `confirmed_applied`, settlement real, crash injection da reconciliação e revisão independente da implementação continuam pendentes.
- Nenhum uso/custo é inferido e nenhum retry é disparado.

## Evidência

- `src/system-provider-reconciliations.js` valida formato, idempotência, CAS e relação com tentativa/reserva.
- `src/memory-budget-reservations.js` persiste e inspeciona o ledger filesystem; `src/sqlite-system-provider-attempts.js` persiste o ledger SQLite.
- `src/sqlite-memory-migration.js` cria a tabela no schema 7; backup, snapshot, import e integridade carregam a tabela/arquivo.
- `src/tools.js`, `src/mcp.js` e `src/http.js` adicionam escopo, ferramenta e verificação da identidade autenticada.
- `node --test test/system-provider-attempts.test.js test/mcp.test.js` -> 13/13; inclui filesystem/SQLite, CAS obsoleto, replay idempotente, conflito de payload, snapshot portátil e autorização.
- `npm run test:contract` -> 45/45; `npm run check` -> 154 JS/0 lint.
- `npm run test:gate` -> exit 0; cobertura 93,11% linhas, 83,30% branches, 88,41% funções. `npm run test:contract` -> 46/46. `npm run check` -> 154 JS/0 lint. `npm run check:release` -> PASS 230 arquivos; `npm run check:public` -> PASS 231 rastreados/230 listados; `npm run check:package` -> PASS 143 arquivos, instalação offline. Revisão independente P2 de action_id corrigida; regressão focada totalizou 56/56.\n- O diff ainda não tem commit, push ou CI remoto; decisão aplicada e settlement real continuam não implementados.

EVIDENCE: comandos acima -> 13/13, 45/45 e check 154 JS/0 lint (tests `test/system-provider-attempts.test.js`, `test/mcp.test.js`, `test/sqlite-memory.test.js`).

- CI remoto do commit c9849a3419ae6cf16b20e5d15d263f044460111b: gh run view 48905585370 --json status,conclusion,headSha,jobs -> completed/success, 13/13, SHA exato. A execução inicial teve 474/475 testes e falhou por timeout intermitente em esume_plan preserves failed tasks and dependents instead of silently redriving them; rerun do job de cobertura passou sem mudança de código. A fatia continua parcial, e o release do GOAL continua NOT_RELEASE_READY.
EVIDENCE: GitHub Actions run 48905585370 -> 13/13 SUCCESS no SHA c9849a3.