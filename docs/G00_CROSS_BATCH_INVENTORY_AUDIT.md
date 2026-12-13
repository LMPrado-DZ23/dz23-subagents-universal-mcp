# Auditoria de inventário dos quatro lotes G00 — rascunho

Status: **inventário/recomendações conferidos; nenhuma recomendação é aceite de requisito.** Este relatório valida a correspondência entre os registros principais dos quatro drafts e os relatórios JSON independentes, e separa referências repetidas de IDs candidatos. Não congela a matriz nem o denominador.

## Resultado reproduzível

| Lote | Draft | Registros candidatos principais | Menções de ID em todas as tabelas | Menções secundárias | IDs únicos no relatório | Paridade ID/recomendação | Recomendações normalizadas |
|---|---|---:|---:|---:|---:|---|---|
| G00–G02/U01–U06 | `G00_ATOMS_G00_G02_U01_U06_DRAFT.md` | 124 JSON + 6 draft additions | 134 | 4 secondary + 6 additions | 124 JSON / 130 draft | `PASS` for 124 JSON IDs | AGGREGATE_GATE=7, CONDITIONAL=12, CONSTRAINT=28, DISTINCT_REQUIREMENT=38, NOT_VERIFIED=2, SUBCHECK=37 (JSON only) |
| G03–G05/U07–U12 | `G00_ATOMS_G03_G05_U07_U12_DRAFT.md` | 271 | 342 | 71 | 271 | `PASS` | AGGREGATE_GATE=3, CONDITIONAL=36, CONSTRAINT=24, DISTINCT_REQUIREMENT=76, MERGE_DUPLICATE=9, SUBCHECK=123 |
| G06–G08/U13–U18 | `G00_ATOMS_G06_G08_U13_U18_DRAFT.md` | 249 | 249 | 0 | 249 | `PASS` | AGGREGATE_GATE=31, CONDITIONAL=21, CONSTRAINT=43, DISTINCT_REQUIREMENT=13, MERGE_DUPLICATE=74, NOT_VERIFIED=7, SUBCHECK=60 |
| G09–G11/U19–U24 | `G00_ATOMS_G09_G11_U19_U24_DRAFT.md` | 179 | 179 | 0 | 179 | `PASS` | AGGREGATE_GATE=5, CONDITIONAL=31, CONSTRAINT=16, DISTINCT_REQUIREMENT=40, MERGE_DUPLICATE=4, SUBCHECK=83 |

**Agregado atual:** 823 registros candidatos dos quatro JSONs-fonte; 829 IDs únicos nos quatro drafts Markdown (os 823 IDs-fonte mais seis adições locais G00:22–27); nenhum ID duplicado entre os lotes. O parse conta 904 menções de ID em linhas de inventário/tabelas: 823 registros-fonte + seis adições + 75 referências de suporte. As referências de suporte são quatro cenários-filhos de U06:12 no primeiro draft e 71 linhas de ledgers secundários no segundo draft (62 relações potenciais de overlap e nove links `MERGE_DUPLICATE`). Os candidatos principais do segundo draft continuam 271; as linhas dos ledgers não elevam seu inventário.

## Cobertura dos requisitos-pai normativos

Uma recontagem das linhas candidatas nos quatro drafts encontrou 904 menções, 829 IDs únicos e candidatos associados a todos os 36 IDs-pai normativos G00–G11/U01–U24; nenhum pai ficou sem representação em pelo menos uma linha candidata. O número de linhas candidatas por pai varia de 10 a 64. Isso confirma apenas cobertura nominal de pai: não demonstra que cada cláusula atômica, perfil, aplicabilidade, critério de aceite ou relação com §10/A/H esteja reconciliada, nem aprova os IDs como denominador.

As quatro recomendações JSON foram comparadas por ID com o campo separado `independent_audit_recommendation` no draft. As 428 recomendações dos terceiro e quarto lotes foram agora copiadas para esse campo, sem sobrescrever `record_class` ou estados anteriores. Em todos os 823 registros, a tripla original permanece: `assessment_status=UNASSESSED`, `implementation_state=UNKNOWN`, `evidence_status=NOT_VERIFIED`. A coluna consultiva não é aprovação, evidência de implementação ou decisão de denominador.

## Classes recomendadas (somente agregação informativa)

- `AGGREGATE_GATE`: 46
- `CONDITIONAL`: 100
- `CONSTRAINT`: 111
- `DISTINCT_REQUIREMENT`: 167
- `MERGE_DUPLICATE`: 87
- `NOT_VERIFIED`: 9
- `SUBCHECK`: 303

Os totais somam 823 recomendações, não requisitos aceitos. Recomendações `MERGE_DUPLICATE` não foram aplicadas automaticamente; texto livre de link não é ID canônico e equivalência semântica precisa de objeto, comportamento, critério de aceite e evidência comparados. Overlaps de grupos, critérios vagos, perfil/aplicabilidade, cruzamento com §10/A/H e lacunas normativas V3.2 continuam pendentes.

### Auditoria dos 87 MERGE_DUPLICATE recomendados

A expansão por ID, com justificativa, fonte, link bruto e teste indicado de cada relatório, está em [G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md](./G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md). A triagem focal dos wildcards G07↔U14 e G08↔U09/U10/U21 está em [G00_G07_U14_CANDIDATE_RELATIONS_DRAFT.md](./G00_G07_U14_CANDIDATE_RELATIONS_DRAFT.md) e [G00_G08_U09_U10_U21_CANDIDATE_RELATIONS_DRAFT.md](./G00_G08_U09_U10_U21_CANDIDATE_RELATIONS_DRAFT.md). O ledger inclui 87/87 recomendações (0/9/74/4 nos quatro lotes). Após auditoria independente, decisão integradora: rejeitar as 87 operações de merge/redutoras de contagem; manter IDs e assertions candidatas. O estado de aceitação/evidência de cada candidato permanece `NOT_VERIFIED`; nenhum merge ou redução de denominator foi aplicado.

O número 87 é de **recomendações consultivas**, não de merges efetivados. Um registro (U16:22) contém IDs candidatos explícitos U18:19/20. Dos onze links shorthand normalizados para IDs existentes na triagem (nove no lote 2 e dois G09→U19), nove apontam a alvos candidateáveis: sete do lote 2 e os dois G09→U19. Os dois restantes (U12:15–16) citam alvos semanticamente incompatíveis. Somados a U16:22 explícito, há 10 origens endereçáveis; as outras 77 não têm alvo candidato válido, incluindo os dois U12 incompatíveis (71 referências generalizadas, quatro sem `duplicate_links`, duas incompatíveis). A normalização resolve endereço, não equivalência. A decisão atual rejeita reduzir/mesclar os 87 IDs; referências e evidência comum podem ser compartilhadas somente com aceites separados. U16:22 resume cenários de interoperabilidade, enquanto U18:19/20 são checks de release; permanecem obrigações distintas.

### Revisão consultiva externa — limites e decisão local

Foi solicitada revisão a dois providers. O conector retornou duas respostas Gemini 3.1 Flash-Lite e uma tentativa DeepSeek Flash com `response_invalid: No assistant content`; a telemetria confirmou diversidade observada de um provider e um modelo. Portanto **não houve revisão independente entre providers**. As duas respostas Gemini recomendam manter G00 sem freeze e completar o crosswalk/testes V3.2, pontos compatíveis com o estado atual. Alguns trechos trataram 823 como denominador inflado e o `record_class=CANDIDATE_NEEDS_REVIEW` como se ocultasse a classe recomendada; isso não procede: 823 está explicitamente definido como inventário, e a coluna consultiva separada preserva a classe original. Interpretações adicionais não foram adotadas sem ID/fonte/critério verificável.

Decisão: manter 823 como inventário de candidatos, sem convertê-lo em denominador; manter os 87 merge recommendations pendentes até que os alvos semânticos, critérios e evidências estejam resolvidos; manter a trilha de deltas V3.2 em `NOT_VERIFIED` por átomo/teste. A opinião externa reforça a necessidade de G00, mas não é aprovação nem prova de execução.

## Proveniência dos relatórios JSON

- `DZ23_AUDITORIA_ATOMIZACAO_G00_G02_U01_U06.json` SHA-256 `E1C4DAD556A8ABCF94CAA295F78F09B240A3ACF3C7149D8DDCE837C53D23D5AD`.
- `DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12.json` SHA-256 `DABD8D6DF02AD27B00BCEC4ACDFE1B3E8FE95334FD6ECAC59539BCA93268662A`.
- `DZ23_AUDITORIA_ATOMIZACAO_G06_G08_U13_U18.json` SHA-256 `356F82159ACA989C92D188875C98D92B9E237AB3A1C83FB58406F195BD77D8C7`.
- `DZ23_AUDITORIA_ATOMIZACAO_G09_G11_U19_U24.json` SHA-256 `6464BBCC63609CF179925CBABAC923B1B3835DE0EF21916B7FA08E46B2B13DD1`.

## Verificação e limites

O parse leu os quatro drafts e os quatro relatórios locais: por lote, o conjunto de IDs do draft principal é idêntico ao conjunto de IDs do JSON; recomendação por ID coincide em todos os quatro; a união resulta em 823 IDs distintos sem colisão entre lotes. Também confirmou a preservação dos três estados acima. A revisão não prova que as classificações sejam corretas, que os 823 sejam requisitos independentes, nem que todos os requisitos V3.1/V3.2 estejam representados.

**Decisões e trabalho ainda necessários para G00:** a rejeição das 87 operações de merge redutoras foi registrada no ledger e nesta auditoria, sem excluir IDs; continua pendente a classificação individual dos candidatos (independência, aplicabilidade e aceites). Também faltam completar o crosswalk de pais/átomos com §10 e A/H; decidir aplicabilidade dos alvos condicionais; ligar cada delta V3.2 a átomos e critérios/testes verificáveis; preencher os campos obrigatórios/evidência por requisito; emitir matriz atômica canônica e revisar independentemente esse SHA integrado com diversidade efetiva de providers. Enquanto isso, 823 é inventário de candidatos-fonte e 829 IDs Markdown, não denominador. Roll-up permanece 0/54 fechados, 23/54 parciais, 31 pendentes (base histórica provisória), release `NOT_RELEASE_READY`.

EVIDENCE: parser PowerShell comparando cabeçalhos do Plano §3–§5 aos IDs de linha nos quatro drafts -> 36/36 pais cobertos, 904 menções, 829 IDs únicos, nenhum pai ausente; provenance JSON -> 823 IDs-fonte + seis adições G00:22–27; contagem secundária pré-existente -> 75 referências (4 + 71). A contagem confirma cobertura nominal, não equivalência semântica ou denominator. Nenhum teste de implementação foi usado para sustentar esta conferência documental.

### Errata da revisão independente do lote G06–G08/U13–U18 — 2026-12-13

Uma revisão de follow-up do JSON com SHA-256 `356f82159aca989c92d188875c98d92b9e237ab3a1c83fb58406f195bd77d8c7` e do inventário Markdown confirmou as 249 decisões, a paridade de classes e os 249 IDs únicos. Corrigiu a interpretação anterior de “uma duplicidade + 72”: são 74 linhas recomendadas para merge, incluindo as duas linhas do par proposto G07:01↔U14:01, mais 72 outras linhas sem equivalência direta demonstrada. O par permanece apenas proposta de equivalência; não foi fundido.

O campo `false_or_weak_criteria` do JSON contém faixas que não correspondem integralmente ao inventário atual: G07 `01–27` (draft `01–22`), G08 `01–34` (draft `01–29`), U14 `01–37` (draft `01–32`) e U15 `01–31` (draft `01–32`, omitindo U15:32). As outras cinco faixas conferidas (G06, U13, U16, U17, U18) não apresentam a mesma divergência de limite. O JSON original, fora do repositório, não foi alterado; esta nota registra a discrepância para reconciliação da fonte.

A contagem anterior de 45 candidatos independentes não foi reproduzida: a resposta não trouxe os 45 IDs, e `retain_distinct=13` no JSON é recomendação-fonte, não uma decisão canônica. Teste pass/fail isolado também não basta para provar independência de um requisito. A hipótese de 45 não é adotada nem usada no denominador. Os candidatos permanecem rascunhos; a classificação semântica e a aplicabilidade ainda precisam de decisão por ID.

EVIDENCE: auditoria read-only independente; parser Python do JSON e dos IDs no draft -> 249 decisões/IDs, distribuição de classes 13/60/7/21/31/74/43 reproduzida; contagem das linhas MERGE_DUPLICATE por grupo 13+17+20+10+1+13=74; confronto de `false_or_weak_criteria` com IDs do draft -> quatro discrepâncias acima; sem mudança de estado, implementação ou denominador. Progresso funcional permanece 0/54 verificados, 23 parciais e 31 pendentes; denominador provisório; `NOT_RELEASE_READY`.

### Regra comum proposta e limite das contagens — 2026-12-13

Uma obrigação só pode ser candidata independente se for normativa e aplicável, tiver resultado próprio pass/fail, não for apenas etapa/evidência/caso de teste de um pai e não duplicar o mesmo objeto, comportamento e aceite. Restrição/proibição pode ser independente quando há violação observável própria; quando apenas limita como cumprir o aceite do pai, fica como critério do pai. Um teste isolado não prova independência. Gates agregados, condicionais, critérios incompletos e relações de merge permanecem categorias separadas até decisão por ID.

Somas reproduzidas nos quatro JSONs: `DISTINCT_REQUIREMENT`/`retain_distinct`=167 (`38+76+13+40`); `CONSTRAINT`=111 (`28+24+43+16`); inventário de origem=823; recomendações condicionais=100; agregadores=46; subchecks=303; critérios incompletos `NOT_VERIFIED`=9; recomendações `MERGE_DUPLICATE`=87. Esses são rótulos e contagens de relatórios-fonte; nenhum é denominador aprovado. As seis adições locais G00:22–27 permanecem fora dos 823 registros-fonte.

Auditorias independentes anteriores reportaram 240 candidatos (52+103+45+40), mas não foi possível reproduzir as listas completas por ID; no lote 3, a alegação de 45 não foi reproduzida. Os 73 de diferença para 167 não estão atribuídos a IDs confirmados. O cenário aritmético `167–351` não é um limite demonstrado: assume que 73 candidatos adicionais e 111 restrições são disjuntos, sem evidência disso. Não publicar faixa numérica de denominador até cruzar as listas completas por ID e resolver independência, aplicabilidade, subchecks, merges e critérios incompletos.

EVIDENCE: soma por classes nos quatro JSONs conforme hashes registrados nesta página -> 167 DISTINCT/retain, 111 CONSTRAINT, 100 CONDITIONAL, 46 AGGREGATE, 303 SUBCHECK, 9 NOT_VERIFIED, 87 MERGE_DUPLICATE (total 823); auditorias read-only independentes das classificações -> listas completas dos 240 não reproduzidas; follow-up matemático -> 167–351 é apenas cenário com disjunção não provada. Nenhuma mudança em aceite, denominador funcional ou prontidão.

## Disposição independente das 87 recomendações de merge — 2026-12-13

Goodall the 2nd revisou em leitura somente o ledger e os crosswalks G07/U14, G08/U09/U10/U21, além das cláusulas Plan/GOAL/V3.2. Conclusão integrada: rejeitar as 87 operações como merge/redutoras de contagem; manter IDs e assertions candidatas. Permitir evidência compartilhada somente quando as assertions de aceite de cada ID forem aprovadas em separado. Recontagem dos JSONs confirmou 87/87 IDs únicos, distribuídos 0/9/74/4. Campos raw, estados e denominator não foram alterados. G00 ainda exige classificação individual de atomicidade/aplicabilidade/aceite, crosswalk global §10/A/H/V3.2, campos/evidência completos, freeze e auditoria independente do SHA final da matriz.

EVIDENCE: parse schema-aware dos quatro JSONs -> 87 IDs únicos, 0+9+74+4; auditoria read-only Goodall the 2nd -> nenhuma proposta de merge sustentada como redução; decisão e IDs agrupados em `G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md`. Tracker permanece 0/54 VERIFIED, 23 parciais, 31 pendentes; `NOT_RELEASE_READY`.

## U13:08 — dependência herdada do requisito-pai — 2026-12-13

O draft de atomização define que dependências dos candidatos U13–U18 vêm das dependências declaradas nos títulos do Plano. O pai U13 declara `(G09)`, e U13:08 (“testar em ambiente isolado”) era o único dos candidatos U13:01–26 sem esse valor; os vizinhos U13:07 e U13:09–26 usam `G09`. Corrigi a célula de dependência de U13:08 para `G09`, sincronizando-a com a dependência normativa do pai. Isto corrige apenas metadado de rastreabilidade; não demonstra que o teste exista, não promove o candidato e não altera o denominador.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:67–68` -> U13 depende de G09; cabeçalho de `docs/G00_ATOMS_G06_G08_U13_U18_DRAFT.md:9` -> dependências de U13–U18 são as declaradas no Plano; comparação das linhas U13:01–26 -> U13:08 era o único valor ausente; linha corrigida `docs/G00_ATOMS_G06_G08_U13_U18_DRAFT.md`.

## U02:14 — dependências conforme o esquema do lote — 2026-12-13

O cabeçalho do inventário G00–G02/U01–U06 define `deps` como as dependências declaradas no título do requisito-pai. O pai U02 declara `(G01, G09)`; U02:14 continha somente `G01`, embora a descrição seja mais estreita (“outros clientes MCP pertinentes”). Corrigi o campo para `G01, G09` conforme o esquema de origem. A correção não afirma que G09 seja uma dependência causal individual do recorte, nem promove o candidato: apenas restaura a regra uniforme de herança de deps declarados para o lote.

EVIDENCE: Plano U02 em `STATE/PLAN_MASTER_V3.1.txt:34–35` -> `(G01, G09)`; cabeçalho do draft G00–G02/U01–U06 -> deps é dependência do pai; comparação pós-edição confirma U02:14=`G01, G09`.

## G00:27 — auditoria de herança do campo dependencies — 2026-12-13

Reexecutei a comparação schema-aware nas linhas candidatas principais (17 campos, sem as tabelas secundárias) dos quatro drafts. Para os 35 pais G00–G10/U01–U24, 800 registros tiveram o campo `dependencies` comparado com o cabeçalho do pai; após normalizar espaços na lista, houve zero divergências. Esse resultado inclui as correções U02:14 e U13:08. G11 foi analisado separadamente: seu pai agrega “todos obrigatórios, inclusive U01–U24 aplicáveis”, enquanto G11:23 registra a dependência interna G11:22 para a sequência revisão → correção/reteste; não é uma divergência de herança simples. A checagem valida somente o mapeamento de dependências no draft, não causalidade, atomicidade, aplicabilidade ou aceite dos candidatos.

EVIDENCE: parser Node inline nos 4 drafts + `STATE/PLAN_MASTER_V3.1.txt` -> 800 linhas primárias de 35 pais comparadas, 0 mismatches após normalização; linhas do cabeçalho e candidatos G11:22–23 -> G11:23 aponta para G11:22. Excluídas tabelas secundárias por formato/schema; não houve promoção de estado nem alteração do denominador.
