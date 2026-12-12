# A04 — operador registra revisão ainda inconclusiva

Data: 2026-12-12
Status: fatia parcial implementada; A04/G05 permanecem abertos.

## Decisão

Adicionar `budget_system_reconcile`, protegido pelo escopo `budget:reconcile` e por identidade realmente autenticada. A única decisão suportada nesta fatia é `unresolved`: registra operador, `action_id`, IDs correlacionados, digest esperado do evento e metadados de evidência, sem armazenar recibo bruto. Mantém a reserva ativa e nunca chama novamente o provider.

O histórico é append-only e separado dos eventos originais. Filesystem grava sob o journal transacional de uso; SQLite grava em transação e schema 7. O mesmo `action_id` e payload retorna o registro anterior; reutilização com payload diferente, digest obsoleto, tentativa diferente de `unknown` ou reserva divergente falha.

## Limites explícitos

- Digest de evidência identifica bytes declarados pelo operador; não autentica origem nem prova conclusão.
- Só chamadas system (`health_check`/`verify_model`) estão cobertas nesta fatia.
- `confirmed_not_applied` e `confirmed_applied`, settlement real e crash process-death coverage continuam pendentes.
- Nenhum uso/custo é inferido e nenhum retry é disparado.
- Revisão independente encontrou action IDs válidos com ponto/comprimento acima do limite do journal filesystem; corrigido usando SHA-256 somente para a chave interna, mantendo o ID original no ledger. Regressão cobre filesystem e SQLite.

## Evidência local

- `node --test test/system-provider-attempts.test.js test/http-security.test.js test/sqlite-memory.test.js` -> 56/56 antes da regressão de recovery.
- `node --test test/system-provider-attempts.test.js` -> 9/9; subprocesso encerra após o rename persistido do journal, e a instância seguinte recupera a transação sem duplicar o action ID.
- `npm run test:contract` -> 46/46.
- `npm run check` -> 154 JavaScript, zero problemas de lint.
- `npm run test:gate` -> exit 0, 476/476 testes, cobertura 93.08% linhas / 83.16% branches / 88.41% funções.
- `npm run check:release` -> PASS, 230 arquivos; `npm run check:public` -> PASS, 231 rastreados/230 listados; `npm run check:package` -> PASS, 143 arquivos, instalação offline.

## Revisão e CI

Revisor independente read-only encontrou um único P2: incompatibilidade dos IDs longos com ponto entre schema e journal. Corrigido e revalidado. GitHub Actions run `48905585370` -> SUCCESS 13/13 no SHA `c9849a3419ae6cf16b20e5d15d263f044460111b`. O primeiro job de cobertura teve um timeout intermitente num teste de concorrência (474/475); o rerun passou sem mudança no código. O teste EIO anterior foi substituído por morte real de subprocesso e passou localmente (9/9). Essa alteração ainda aguarda commit e CI remoto; o SHA anterior `3e3261d` passou CI `48906971261`, 13/13.

EVIDENCE: comandos e execução CI acima -> resultados registrados; código em `src/system-provider-reconciliations.js`, `src/memory-budget-reservations.js`, adapters SQLite, `src/tools.js`, testes `test/system-provider-attempts.test.js` e `test/http-security.test.js`.

EVIDENCE: gh run view 48906971261 --json status,conclusion,headSha,jobs -> success 13/13 no SHA 3e3261d; teste recovery 9/9 local.
