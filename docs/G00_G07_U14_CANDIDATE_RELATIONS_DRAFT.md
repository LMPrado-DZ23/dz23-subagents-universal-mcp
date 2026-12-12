# Relações candidatas G07↔U14 — rascunho de crosswalk

Status: **análise lexical/semântica preliminar; nenhuma relação aprovada como duplicata**. A recomendação `MERGE_DUPLICATE` do auditor aponta genericamente `G07 → U14:*`, enquanto as recomendações do U14 apontam a grupos G07/G10/U24. Este documento testa apenas o segmento G07/U14 e registra candidatos para inspeção contra o texto normativo integral.

## Critério usado

- `LEXICAL_MATCH`: os rótulos dos átomos coincidem ou nomeiam claramente a mesma dimensão mensurável. É candidato de relação, não prova de identidade do requisito completo.
- `RELATED_NOT_EQUIVALENT`: há relação temática, mas o alcance, aceite, ator, método ou contexto podem divergir.
- `NO_TARGET_IDENTIFIED`: o wildcard amplo do relatório não foi suficiente para escolher um átomo U14 específico.
- Estado de todas as linhas: `NOT_VERIFIED`; preservar ambos os IDs e obrigações até comparar cláusulas, aceites e testes.

## G07:01–22 com recomendação MERGE_DUPLICATE

| Origem G07 | Proposta G07 | Alvo(s) U14 candidato(s) | Relação | Por que não é merge aceito | Próxima evidência necessária |
|---|---|---|---|---|---|
| V31:P:G07:01 | golden set versionado | V31:P:U14:01 | LEXICAL_MATCH | Ambos nomeiam golden set; comparar escopo do conjunto e governança. | Fonte normativa de ambos, aceites de versionamento e teste de seleção. |
| V31:P:G07:02 | holdout separado | V31:P:U14:02 | LEXICAL_MATCH | Mesmo rótulo, mas G07 pode ser gate do produto e U14 critério de avaliação. | Definir política de isolamento/uso e aceite comum. |
| V31:P:G07:04 | prompts/modelos/parâmetros registrados | nenhum identificado | NO_TARGET_IDENTIFIED | U14 não apresenta átomo com o mesmo rótulo no inventário atual. | Verificar cláusula normativa U14 completa e demais candidatos, sem forçar alvo. |
| V31:P:G07:05 | validade estrutural | V31:P:U14:13 | RELATED_NOT_EQUIVALENT | “validade” U14 é mais ampla; estrutural é uma dimensão. | Definição de validade e critérios por tipo de resultado. |
| V31:P:G07:06 | correção factual com fontes/testes | nenhum identificado | NO_TARGET_IDENTIFIED | Nenhum átomo U14 encontrado que nomeie correção factual com fonte/teste. | Conferir texto completo e alvos G10/U24 sem inferência. |
| V31:P:G07:07 | qualidade | nenhum identificado | NO_TARGET_IDENTIFIED | U14 lista dimensões mensuráveis, mas “qualidade” genérica não elege um alvo. | Definir métrica de qualidade antes de comparar. |
| V31:P:G07:08 | custo | V31:P:U14:17 | LEXICAL_MATCH | Ambos mencionam custo; unidade/escopo de medição podem divergir. | Baseline, unidade, inclusão de retries e janela de contabilização. |
| V31:P:G07:09 | latência | V31:P:U14:16 | RELATED_NOT_EQUIVALENT | p50/p95/p99 são estatísticas de latência, não necessariamente o mesmo aceite. | Workload, unidade, percentis e limites acordados. |
| V31:P:G07:10 | retrabalho | V31:P:U14:15 | LEXICAL_MATCH | Mesmo resultado nominal; universo e fórmula podem diferir. | Definir retrabalho, amostra e contagem comum. |
| V31:P:G07:11 | regressões | V31:P:U14:14; V31:P:U14:30 | RELATED_NOT_EQUIVALENT | U14:14 mede regressão; U14:30 fala em ausência de regressão crítica. Podem ser subcheck e gate diferentes. | Severidades, baseline e limiar de bloqueio. |
| V31:P:G07:13 | definir critérios antes de avaliar | V31:P:U14:04 | LEXICAL_MATCH | Ambos exigem critérios prévios; comparar timing e controle contra viés. | Regra de pré-registro e trilha de mudanças dos critérios. |
| V31:P:G07:14 | não ajustar ao holdout | V31:P:U14:24 | RELATED_NOT_EQUIVALENT | “antes da otimização” não é idêntico à proibição de ajuste no holdout. | Protocolo de holdout, quem pode acessar e teste de não contaminação. |
| V31:P:G07:15 | divergência | nenhum identificado | NO_TARGET_IDENTIFIED | Nenhum átomo U14 nomeia diretamente divergência entre reviewers/modelos. | Verificar se U14 inclui protocolo de divergência fora dos átomos extraídos. |

G07:03, G07:12, G07:16–19 e G07:20–22 não receberam `MERGE_DUPLICATE` no relatório e não são tratados como duplicatas aqui. A recomendação ampla `U14:*` não autoriza incluir esses itens por inferência.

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
| V31:P:U14:03,06–12,18–20,22–29,31–32 | nenhum alvo G07 específico confirmado | NO_TARGET_IDENTIFIED | Links do auditor incluem também G10/U24 e cláusulas gerais; resolver com os respectivos drafts sem presumir equivalência G07. |

## Resultado e limites

- 13 das 87 recomendações de merge têm origem em G07; este rascunho identifica cinco correspondências lexicais diretas, quatro relações temáticas candidatas e quatro origens sem alvo U14 específico.
- Nenhuma das 13 foi aprovada ou aplicada. A relação textual isolada não fecha o aceite nem permite remover registro do inventário.
- Risco: falso merge pode apagar dimensão ou teste independente; falso não-merge pode supercontar. Decisão depende do objeto, comportamento, perfil, critério/teste e fonte normativa.
- Esforço: revisão lado a lado dos textos V3.1/V3.2, comparação com U14/G10/U24 e aceite mensurável.

EVIDENCE: JSON `DZ23_AUDITORIA_ATOMIZACAO_G06_G08_U13_U18.json` -> 13 linhas G07 marcadas `merge_duplicate` e seus links wildcard; draft e JSON -> IDs/rótulos G07/U14; inspeção comparativa lexical local -> cinco correspondências nominais diretas, quatro relações temáticas candidatas, quatro sem alvo específico. Classificações são propostas do ledger, não fatos de equivalência.
