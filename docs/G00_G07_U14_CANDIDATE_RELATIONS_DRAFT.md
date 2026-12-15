# Relações candidatas G07↔U14 — rascunho de crosswalk

Status: **análise lexical/semântica preliminar; nenhuma relação aprovada como duplicata**. A recomendação `MERGE_DUPLICATE` do auditor aponta genericamente `G07 → U14:*`, enquanto as recomendações do U14 apontam a grupos G07/G10/U24. Este documento testa apenas o segmento G07/U14 e registra candidatos para inspeção contra o texto normativo integral.

## Critério usado

- `LEXICAL_MATCH`: os rótulos dos átomos coincidem ou nomeiam claramente a mesma dimensão mensurável. É candidato de relação, não prova de identidade do requisito completo.
- `RELATED_NOT_EQUIVALENT`: há relação temática, mas o alcance, aceite, ator, método ou contexto podem divergir.
- `NO_TARGET_IDENTIFIED`: o wildcard amplo do relatório não foi suficiente para escolher um átomo U14 específico.
- Estado de todas as linhas: `NOT_VERIFIED`; preservar ambos os IDs e obrigações até comparar cláusulas, aceites e testes.

## 13 origens G07 com campo MERGE_DUPLICATE no draft de átomos

| Origem G07 | Proposta G07 | Alvo(s) U14 candidato(s) | Relação | Por que não é merge aceito | Próxima evidência necessária |
|---|---|---|---|---|---|
| V31:P:G07:01 | golden set versionado | V31:P:U14:01 | LEXICAL_MATCH | Ambos nomeiam golden set; comparar escopo do conjunto e governança. | Fonte normativa de ambos, aceites de versionamento e teste de seleção. |
| V31:P:G07:02 | holdout separado | V31:P:U14:02 | LEXICAL_MATCH | Mesmo rótulo, mas G07 pode ser gate do produto e U14 critério de avaliação. | Definir política de isolamento/uso e aceite comum. |
| V31:P:G07:04 | prompts/modelos/parâmetros registrados | V31:P:U14:06 | RELATED_NOT_EQUIVALENT | U14:06 compara com o mesmo modelo quando possível, relacionando-se ao campo “modelos”; não cobre registro de prompts/parâmetros nem prova identidade de aceite. | Definir registro e comparabilidade por modelo, além de registro de prompts/parâmetros; manter as obrigações separadas. |
| V31:P:G07:05 | validade estrutural | V31:P:U14:13 | RELATED_NOT_EQUIVALENT | “validade” U14 é mais ampla; estrutural é uma dimensão. | Definição de validade e critérios por tipo de resultado. |
| V31:P:G07:06 | correção factual com fontes/testes | possível relação temática com V31:P:U14:13 | NO_TARGET_IDENTIFIED | U14:13 mede “validade” sem definir se inclui correção factual; não há alvo específico comprovado. | Só reclassificar como relação temática se definição de validade incluir factualidade/fontes; confrontar G10/U24 sem inferência. |
| V31:P:G07:07 | qualidade | nenhum identificado | NO_TARGET_IDENTIFIED | U14 lista dimensões mensuráveis, mas “qualidade” genérica não elege um alvo. | Definir métrica de qualidade antes de comparar. |
| V31:P:G07:08 | custo | V31:P:U14:17 | LEXICAL_MATCH | Ambos mencionam custo; unidade/escopo de medição podem divergir. | Baseline, unidade, inclusão de retries e janela de contabilização. |
| V31:P:G07:09 | latência | V31:P:U14:16 | RELATED_NOT_EQUIVALENT | p50/p95/p99 são estatísticas de latência, não necessariamente o mesmo aceite. | Workload, unidade, percentis e limites acordados. |
| V31:P:G07:10 | retrabalho | V31:P:U14:15 | LEXICAL_MATCH | Mesmo resultado nominal; universo e fórmula podem diferir. | Definir retrabalho, amostra e contagem comum. |
| V31:P:G07:11 | regressões | V31:P:U14:14; V31:P:U14:30 | RELATED_NOT_EQUIVALENT | U14:14 mede regressão; U14:30 fala em ausência de regressão crítica. Podem ser subcheck e gate diferentes. | Severidades, baseline e limiar de bloqueio. |
| V31:P:G07:13 | definir critérios antes de avaliar | V31:P:U14:04 | LEXICAL_MATCH | Ambos exigem critérios prévios; comparar timing e controle contra viés. | Regra de pré-registro e trilha de mudanças dos critérios. |
| V31:P:G07:14 | não ajustar ao holdout | V31:P:U14:24 | RELATED_NOT_EQUIVALENT | “antes da otimização” não é idêntico à proibição de ajuste no holdout. | Protocolo de holdout, quem pode acessar e teste de não contaminação. |
| V31:P:G07:15 | divergência | nenhum identificado | NO_TARGET_IDENTIFIED | Nenhum átomo U14 nomeia diretamente divergência entre reviewers/modelos. | Verificar se U14 inclui protocolo de divergência fora dos átomos extraídos. |

G07:03, G07:12, G07:16–19 e G07:20–22 não aparecem com o campo `MERGE_DUPLICATE` no draft de átomos consultado e não são tratados como duplicatas aqui. Como o JSON externo não está disponível neste checkout, isto descreve o draft local, não uma revalidação integral do relatório de origem. A recomendação ampla `U14:*` não autoriza incluir esses itens por inferência.

## Direção inversa — candidatos U14

| Origem U14 | Alvo G07 candidato | Relação | Estado/nota |
|---|---|---|---|
| V31:P:U14:01 | V31:P:G07:01 | LEXICAL_MATCH | NOT_VERIFIED; possível mesma obrigação. |
| V31:P:U14:02 | V31:P:G07:02 | LEXICAL_MATCH | NOT_VERIFIED; possível mesma obrigação. |
| V31:P:U14:04 | V31:P:G07:13 | LEXICAL_MATCH | NOT_VERIFIED; critério prévio precisa ser comparado. |
| V31:P:U14:05 | V31:P:G07:19 | RELATED_NOT_EQUIVALENT | Auditor independente é relacionado à revisão independente, mas independência e amostragem/aceite devem ser definidos. |
| V31:P:U14:14 | V31:P:G07:11 | RELATED_NOT_EQUIVALENT | Dimensão regressão versus gate de não regressão crítica. |
| V31:P:U14:15 | V31:P:G07:10 | LEXICAL_MATCH | NOT_VERIFIED; fórmula/universo não conhecidos. |
| V31:P:U14:16 | V31:P:G07:09 | RELATED_NOT_EQUIVALENT | Percentis de latência versus dimensão latência. |
| V31:P:U14:17 | V31:P:G07:08 | LEXICAL_MATCH | NOT_VERIFIED; custo medido pode ter escopos diferentes. |
| V31:P:U14:21 | V31:P:G07:03 | RELATED_NOT_EQUIVALENT | Amostra humana e intervenção humana são conceitos distintos. |
| V31:P:U14:30 | V31:P:G07:20 | RELATED_NOT_EQUIVALENT | Ausência de regressão crítica é parte potencial do gate de superar baseline sem regressão crítica. |
| V31:P:U14:12 | V31:P:G07:20 | RELATED_NOT_EQUIVALENT | Medir sucesso se relaciona ao gate de superar baseline sem regressão crítica; sucesso da tarefa e critério de promoção não têm necessariamente a mesma definição. |
| V31:P:U14:18–20 | nenhum alvo G07 específico confirmado | NO_TARGET_IDENTIFIED | Tokens, throughput e recuperação não aparecem como dimensões explícitas no texto G07; manter como dimensões distintas em U14/G10. |
| V31:P:U14:27 | nenhum alvo G07 específico confirmado | NO_TARGET_IDENTIFIED | Proibir alegação geral a partir de uma amostra é mais amplo que a regra de G07:12 contra tratar consenso como evidência. |
| V31:P:U14:28 | V31:P:G07:12 | RELATED_NOT_EQUIVALENT | Não usar voto de modelos como evidência relaciona-se à regra de consenso de G07:12; a restrição contra alegação geral por amostra em U14:27 continua separada. |
| V31:P:U14:06 | V31:P:G07:04 | RELATED_NOT_EQUIVALENT | A condição de usar o mesmo modelo quando possível toca o campo “modelos” registrado por G07:04, mas não cobre prompts/parâmetros nem constitui o mesmo aceite. |
| V31:P:U14:03,07–11,22–26,29,31–32 | nenhum alvo G07 específico confirmado | NO_TARGET_IDENTIFIED | Links do auditor incluem também G10/U24 e cláusulas gerais; resolver com os respectivos drafts sem presumir equivalência G07. |

## Relações suplementares candidatas V3.2 A/H

Esta seção complementa o recorte G07↔U14 sem inferir backlinks declarados pelo adendo ou equivalência normativa. Os itens abaixo são relações temáticas candidatas; continuam `NOT_VERIFIED` e não criam critérios ou denominadores.

| Origem V3.2 | Relação candidata com G07 | Disposição | Limite |
|---|---|---|---|
| A07 | reviewer independente, falha semeada, conflito swarm e handoff relacionam-se ao processo de avaliação G07 | RELATED_NOT_EQUIVALENT | A07 é subentrega de integração/execução mais ampla; não equivale ao protocolo de benchmark/avaliação G07. |
| H04, H06 | revisão independente e cenários de avaliação podem tocar G07 | RELATED_NOT_EQUIVALENT | Os cenários são testes de homologação; não provam benchmark comparável ou aceites G07. |
| H16 | benchmarking e dimensões de avaliação relacionam-se diretamente a G07/U14 | RELATED_NOT_EQUIVALENT | Cenário suplementar de homologação; métricas, protocolo e aceite ainda precisam ser comparados. |
| H14 | sem alvo G/U declarado/verificado | NO_TARGET_IDENTIFIED | Não atribuir a G07 por inferência temática. |

## Resultado e limites

- Este rascunho lista 13 origens G07 candidatas, classificadas em cinco `LEXICAL_MATCH`, cinco `RELATED_NOT_EQUIVALENT` e três `NO_TARGET_IDENTIFIED`. A proveniência registra 74 recomendações `merge_duplicate` no lote G06–G08/U13–U18. Embora os JSONs não estejam versionados no checkout, a revalidação local de paridade de 2026-12-15 confirmou os IDs e rótulos registrados nos quatro drafts contra os quatro JSONs-fonte (823 IDs, zero divergências); isso confirma a associação consultiva, não a validade semântica da recomendação. Não há base para o total 87 neste lote. A tabela inversa também triou U14:06, U14:12, U14:18–20 e U14:27–28 sem convertê-los em equivalências.
- “Próxima evidência necessária” e os vínculos V3.2 A/H são notas analíticas propostas para orientar verificação; não são novos critérios normativos nem condições de aceite aprovadas. A expressão U14:06 “quando possível” permanece condicional.
- Nenhuma das 13 foi aprovada ou aplicada. A relação textual isolada não fecha o aceite nem permite remover registro do inventário.
- Risco: falso merge pode apagar dimensão ou teste independente; falso não-merge pode supercontar. Decisão depende do objeto, comportamento, perfil, critério/teste e fonte normativa.
- Esforço: revisão lado a lado dos textos V3.1/V3.2, comparação com U14/G10/U24 e aceite mensurável.

## Revisão read-only independente — 2026-12-13

A revisão apontou (a) cabeçalho ambíguo sobre G07:01–22, corrigido para declarar as 13 origens listadas; (b) falta de triagem inversa para U14:12 e U14:27–28, agora mapeados como relações temáticas distintas ou sem alvo; (c) U14:18–20 não identificados como dimensões explícitas de G07, agora listados como sem alvo G07; e (d) evidência insuficiente sobre fontes, corrigida com caminho/hash do relatório em `G00_ATOMIZATION_REPORT_PROVENANCE.md` e referências aos Masters. A revisão não propôs merge comprovado; todos os itens ficam `NOT_VERIFIED`.

EVIDENCE: `docs/G00_ATOMIZATION_REPORT_PROVENANCE.md` -> JSON fonte `DZ23_AUDITORIA_ATOMIZACAO_G06_G08_U13_U18.json`, SHA-256 `356f82159aca989c92d188875c98d92b9e237ab3a1c83fb58406f195bd77d8c7`; revalidação local em 2026-12-15 via `scripts/verify-g00-atomization-parity.mjs` confirmou IDs e classificação consultiva de todos os drafts contra os quatro JSONs. Essa prova é de paridade, não de semântica/aprovação. Plan Master §3 G07, §4 U14, GOAL Master e drafts sustentam a triagem. Contagem local: 13 origens, cinco lexicais, cinco relacionadas, três sem alvo. Nenhuma equivalência aprovada.
