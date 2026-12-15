# G00 — auditoria e decisões da atomização (rascunho)

Status: **trabalho em andamento; não é matriz canônica e não congela denominador**. As quatro planilhas `G00_ATOMS_*_DRAFT.md` são inventários de registros candidatos. Quantidade de linhas, ID único ou cobertura de temas não prova quantidade de requisitos independentes.

Proveniência dos relatórios externos de revisão por ID: [G00_ATOMIZATION_REPORT_PROVENANCE.md](G00_ATOMIZATION_REPORT_PROVENANCE.md). Os hashes/contagens foram revalidados localmente; as recomendações seguem consultivas e os JSONs não estão versionados no repositório.

Reconciliação proposta dos 48 candidatos G04/U11, com relações entre IDs, cenários de teste e vínculos A04/H07/H09, está em [G00_G04_U11_RECONCILIATION_DRAFT.md](G00_G04_U11_RECONCILIATION_DRAFT.md). A proposta não é canônica, não altera `UNASSESSED`/`NOT_VERIFIED` e não congela contagem. Revisões read-only corrigiram fonte/escopo A04 e esclareceram H09; o follow-up G03↔G04/U11 foi aprovado somente como crosswalk analítico. Critérios por store, execução e decisão de freeze ainda permanecem pendentes.

Reconciliação candidata do lote G05/U07, com 76 IDs e ligações a A05/H09/H10 e §10.07/.08/.10, está em [G00_G05_U07_RECONCILIATION_DRAFT.md](G00_G05_U07_RECONCILIATION_DRAFT.md). Propostas de relação/capability/target não foram aprovadas, nenhuma chamada real de provider foi usada como evidência, e o inventário/denominador não muda. Revisão independente adicional ainda não ocorreu; cost estimate de DeepSeek/Gemini continua sem limite máximo conhecido, então não foram chamados sob teto de US$0,10.

## Evidência da revisão independente

### Follow-up independente do crosswalk G03↔G04/U11 — 2026-12-13

Hume the 2nd confirmou que os links G03:17–21 são relações de cenário condicionais, com assertions G03 e job separadas; o parágrafo A04 não afirma cobertura completa. A revisão identificou uma lacuna material no critério DLQ: “prova de no-effect” não detalhava revalidação nem exclusão de redrives concorrentes/obsoletos. O critério candidato foi refinado para exigir reconciliação atual com resultado semântico de ausência de efeito, revalidação de autorização no ponto de execução, CAS de versão/geração com consumo atômico de chave de uso único e fencing/idempotência. O auditor confirmou o follow-up como suficiente para fechar a lacuna sem introduzir requisito literal novo, desde que `failed_before_effect` e `confirmed_not_applied` permaneçam exemplos semânticos e não enums canônicos; isso está explícito no draft.

A revisão é somente documental. Mecanismos específicos são propostas de prova, não mandato normativo. Nenhuma implementação, suite ou aceite por store foi verificado; nada foi promovido a requisito, estado, merge ou denominador. Roll-up permanece 0/54 fechados, 23 parciais e 31 pendentes, denominador provisório, percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: auditoria Hume the 2nd -> draft `docs/G00_G04_U11_RECONCILIATION_DRAFT.md:51,61,65,75–81`; fontes `STATE/PLAN_MASTER_V3.1.txt:20–21,62` e adendo A04/H07/H09; follow-up considerou revalidação/CAS/chave/fencing suficiente, com ressalva dos nomes semânticos incorporada.

Quatro revisões read-only compararam os lotes G00–G11/U01–U24 com o Plano V3.1 e o GOAL V3.1. Não houve confirmação de que os lotes possam servir como denominador.

| Lote | Resultado verificado | Prioridade dos achados |
|---|---|---|
| G00–G02/U01–U06 | Cobertura ampla de tópicos; faltavam clientes realmente usados e outros clientes pertinentes; G00:17 repetia G00:07/08; `NOT_VERIFIED` não era estado GOAL. | 3 P2 no primeiro passe. |
| G03–G05/U07–U12 | Nenhum pai inteiro omitido no passe; `YES` não era critério de aceite; estado inválido; cenários de teste e integrações condicionais estavam como requisitos; refs de §/ID ambíguas. | 2 P1 e 5 P2 **no primeiro passe**; as reauditorias posteriores não encontraram P1 atual. P2 de critérios e dedup continuam abertos. |
| G06–G08/U13–U18 | Temas cobertos, mas estado/schema inválido; atomização de métricas/listas e sobreposição G↔U podem inflar o denominador; restrições e gates aparecem como linhas independentes. | 1 P1 e 5 P2 **no primeiro passe**; estado corrigido, nenhuma P1 remanescente nas reauditorias. P2 de critérios e dedup continuam abertos. |
| G09–G11/U19–U24 | Sem omissão de pai identificada; `NOT_VERIFIED` inválido; agregadores G11 duplicáveis; aceites fracos ou condições por perfil indefinidas. | 2 P2 e achados P3 **no primeiro passe**; nenhum P1 remanescente nas reauditorias. P2 de critérios/aplicabilidade continuam abertos. |

## Resultado das reauditorias e pendências atualizadas

- G00–G02/U01–U06: reauditoria confirmou clientes e agregador corrigidos, mas identificou que o estado real não pode ser presumido como `NOT_STARTED`. O lote agora usa `UNASSESSED` como marcador de rascunho; não é valor do enum GOAL.
- G03–G05/U07–U12: reauditoria confirmou campos e estado de rascunho separados, mas 219 critérios seguem pendentes; cenários devem ser classificados como casos de teste e provedores/ferramentas como alvos condicionais, fora da contagem individual.
- G06–G08/U13–U18: reauditoria confirmou estrutura/estado provisório separado; permanecem riscos de subchecks no denominador (U14, U15, U18), critérios vagos e crosswalk G↔U incompleto.
- G09–G11/U19–U24: reauditoria confirmou agregadores/condições de G11 fora da contagem, teste desktop/tablet/mobile e critérios U20/U22 atualizados; permanece pendente o protocolo de reprodutibilidade (G10:29), além dos inventários de destinos/stores e da aplicabilidade final.
- A reauditoria posterior confirmou a correção de G11:16 e a separação do marcador de inventário; os demais itens continuam candidatos, sem critérios/estado de aceite aprovados.

**Status consolidado atual da revisão:** nenhum P1 remanescente foi identificado. Os bloqueios listados abaixo são P2; P1 citados na tabela histórica foram achados iniciais depois corrigidos ou refinados nas reauditorias.

### Regra de contagem proposta após auditoria independente — 2026-12-15

Uma auditoria documental read-only no SHA `97885d84f7202297852b38bc8468addae348de73` comparou este audit log, a matriz, os quatro drafts, o crosswalk §10, a traceabilidade V3.2 e os dois masters normativos. A conclusão foi que a evidência atual não permite congelar o denominador nem validar 54 pais, 829 registros candidatos ou 904 menções como total de requisitos.

**Interpretação de contagem proposta, ainda não congelada nem aprovada como unidade normativa:** contar uma unidade por obrigação distinta, obrigatória, aplicável ao perfil aprovado e testável independentemente, originada de cláusula normativa. O aspecto “testável independentemente” é uma interpretação para operacionalizar a matriz atômica exigida pelo Plano, não wording literal dos masters; deve ser aceito ou corrigido no freeze de G00. Cada unidade deve conservar a referência literal da fonte e uma proposição de aceite observável. Cláusulas diferentes que expressam a mesma proposição apontam para uma unidade, com todas as fontes preservadas; proposições diferentes permanecem unidades separadas mesmo quando compartilham teste/evidência. Obrigações obrigatórias bloqueadas entram no denominador; só entram no numerador com evidência `VERIFIED` da própria unidade, no perfil e SHA aplicáveis.

Tratamento proposto para evitar dupla contagem: G/U são fontes/agrupadores a reconciliar, não contagens automáticas; as 18 dimensões do Plano §10 são gates transversais e só criam unidade adicional quando contêm obrigação independente não mapeada; A01–A09 são subentregas; H01–H18 são casos de homologação/evidência, exceto quando o ledger demonstrar proposição normativa independente; testes, artefatos e pais não entram por si mesmos como unidades. Não aplicar os 87 merges consultivos sem disposição individual com fonte e justificativa; nenhum merge foi aprovado nesta auditoria.

**Lacunas confirmadas para o ledger canônico:**

1. §10.01–§10.18 têm relações candidatas com pais G/U, mas não equivalência proposição a proposição; continuam sem correspondência direta indicada: U01 substituição/remoção de adaptadores sem alteração do domínio; partes do contrato U06; inventário/capacidades completas de U07; ciclo de vida/rollback de U12 e U19; e onboarding, estados UX, acessibilidade e ações falsas de U22.
2. GOAL §10 contém obrigações de entregáveis (código/pacote/configuração/guias/arquitetura/ADRs/ferramentas e provedores/relatórios/SBOM/hashes/runbooks/backup-restore/rollback/esquema de evidências/checkpoint) que não são cobertas automaticamente pelas 18 dimensões do Plano §10; devem ser mapeadas uma a uma.
3. A01–A09 ainda não têm ledger cláusula-para-unidade; H01–H18 apontam para crosswalk analítico e não têm evidência por caso com todos os campos do GOAL §14 nos documentos examinados.
4. Quatro inventários e 87 recomendações de merge precisam de reconciliação por proposição e aplicabilidade; labels/IDs de draft não autorizam inclusão, exclusão ou deduplicação.

**Critério para retomar o freeze:** completar ledger de todas as fontes normativas com local exato, perfil, obrigatoriedade/aplicabilidade, uma proposição de aceite, teste/evidência e unidade; dispor cada overlap como mesma obrigação/adicional/gate/subcheck/teste/condicional com justificativa; reconciliar todos os candidatos e A/H; registrar o SHA da matriz; obter auditoria independente do SHA exato de completude, deduplicação, aplicabilidade e aritmética. Até lá a regra acima é proposta analítica. Linhas e IDs dos quatro drafts não entram automaticamente como unidades nem são excluídos como fonte de obrigações: toda obrigação normativa encontrada neles ainda precisa ser conciliada e incluída conforme a decisão final de obrigatoriedade e aplicabilidade. Estados não mudam, percentual permanece `NOT_VERIFIED` e o release `NOT_RELEASE_READY`.

EVIDENCE: revisão read-only pelo subagente Leibniz, task de reconciliação de denominador, worktree correto `C:\Users\lmpra\.codex\worktrees\goal-dz23\dz23-subagents-universal-mcp`, HEAD `97885d84f7202297852b38bc8468addae348de73`; fontes e limites detalhados em `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md:26–36`, `docs/GOAL_V3.1_18_CRITERIA_CROSSWALK.md:5–7,28–41,64–103`, `docs/GOAL_V3.2_ADENDUM_TRACEABILITY.md:9,18–40`, `STATE/PLAN_MASTER_V3.1.txt:97–98`, `STATE/GOAL_MASTER_V3.1.txt:38`. Revisão não alterou arquivos, não executou testes e não verificou implementação/provedores.

Uma segunda revisão do lote G00–G02 confirmou a separação de campos, mas apontou que `NOT_STARTED` não pode ser atribuído em massa sem evidência de que cada item ainda não começou; os drafts foram alterados para `UNASSESSED`. As revisões completas e rastreáveis estão nos retornos dos agentes desta sessão. Fontes normativas verificadas: Plano V3.1, §§3–5, linhas 17–91; GOAL V3.1, §5 linha 22 e §§7–8, linhas 97–98. Os retornos apontam, entre outros exemplos, para Plano linhas 20–28, 31–91 e GOAL linha 22.

### Reauditoria independente do primeiro lote — reconciliação das recomendações (2026-12-12)

Uma revisão read-only posterior reportou cinco achados P2. Quatro foram convertidos em correções de rastreabilidade no draft, sem aceitar candidatos: (1) agora há coluna separada `independent_audit_recommendation`, preservando `record_class` e a taxonomia original; (2) U06:12 mantém quatro chaves de cobertura de teste, sem novos IDs de requisito; (3) foi acrescentado mapa candidato da cláusula V3.2 §07 para a reconciliação global, marcando ligações como analíticas e incompletas; (4) G00:17 permanece agregado e excluído de qualquer contagem de candidatos funcionais, com os componentes G00:07/08 preservados.

O relato de que `related_candidate_ids` de G00:17 estaria vazio **não se reproduziu** na inspeção do artefato atual: o JSON externo `DZ23_AUDITORIA_ATOMIZACAO_G00_G02_U01_U06.json` tem SHA-256 `e1c4dad556a8abcf94caa295f78f09b240a3acf3c7149d8ddce837c53d23d5ad`, igual à proveniência versionada, e `V31:P:G00:17` contém links para `V31:P:G00:07` e `V31:P:G00:08`. A declaração `duplicate_decisions` não atribuir `MERGE_DUPLICATE` é compatível com links de agregação/containment; as relações não são sinônimos. O primeiro achado dessa revisão, portanto, é `NOT_REPRODUCED` contra o JSON validado, não uma correção aplicada ao relatório.

EVIDENCE: validação PowerShell do draft e JSON -> 124/124 IDs únicos e correspondentes; 124 linhas agora têm 17 colunas, 0 divergências entre ID e recomendação, e todos os campos `assessment_status=UNASSESSED`, `implementation_state=UNKNOWN`, `evidence_status=NOT_VERIFIED` foram preservados; U06:12 tem quatro chaves de cenário; JSON G00:17 links 07/08; `Get-FileHash` confere a proveniência. O revisor não examinou implementação, e a reconciliação completa com GOAL §§5–7, §10, A/H e requisitos não enumerados continua `NOT_VERIFIED`. Nenhuma alteração no denominador ou status de release.

### Segundo lote G03–G05/U07–U12 — recomendações, lacunas e overlaps (2026-12-12)

A auditoria independente apontou falta de disposição por ID no inventário, cenários/gates/restrições/alvos condicionais como candidatos genéricos, dez cláusulas V3.2 ausentes dos candidatos, risco de dupla contagem entre 62 grupos, e critérios de aceite insuficientes. O relatório cobre os 271 IDs; `candidate_approval=NOT_GRANTED`, `implementation_status=NOT_ASSESSED`, `evidence_status=NOT_VERIFIED`, `denominator_effect=NONE`. O JSON externo SHA-256 `DABD8D6DF02AD27B00BCEC4ACDFE1B3E8FE95334FD6ECAC59539BCA93268662A` declara `source_draft_sha256=3F35A967F5B26381933A0236F0A54B411B6ECFF61AB4A4E920C66F6D7C4BC84D`. Esse snapshot foi recuperado no histórico Git no commit `2a404507de4521508898b3015497e23a7cbcac67`; o hash dos bytes coincide exatamente. O draft atual evoluiu e seu SHA é `5439143C531F7DF1D3FD5BC6A425646DD0280C984902CADD5A3F4326BDF91646`, sem invalidar a proveniência do snapshot original. As recomendações seguem consultivas e a implementação/denominador continuam não aprovados.

Aplicações de rastreabilidade: `G00_ATOMS_G03_G05_U07_U12_DRAFT.md` contém uma coluna própria para as recomendações (76 distintos, 24 restrições, 36 condicionais, 123 subchecks, 3 agregadores, 9 merges), sem alterar `record_class` ou status. As dez lacunas V3.2, cinco alertas de crosswalk e 62 relações de overlap do relatório foram registrados sem criar IDs/requisitos novos. Os nove `MERGE_DUPLICATE` preservam seus `duplicate_links` brutos e ficam `NOT_VERIFIED`; várias ligações são texto livre ou o literal `7`, não IDs canônicos, então nenhum merge foi aplicado. Os drafts específicos referenciam 185 dos 271 IDs (61 G03/U08, 48 G04/U11, 76 G05/U07); 86 não aparecem nesses recortes específicos, sem que isso prove ausência de qualquer cobertura noutro crosswalk.

Revisão independente pós-estado anterior encontrou cinco achados (4 P1/P2 de modelagem do lote e P2 de critérios). O achado de ausência da coluna e lacunas foi endereçado como rastreabilidade consultiva; não equivale a aprovação. Permanecem `NOT_VERIFIED`: reconciliação cláusula a cláusula V3.2, resolução dos 62 overlaps, destino exato dos nove merges, relação átomo-a-átomo com §10/A/H, e todos os aceites/implementação/evidências. Roll-up permanece 0/54 fechado, 23/54 parcial, 31 pendente; denominador provisório.

EVIDENCE: PowerShell parse -> 271/271 IDs únicos e paridade exata com o JSON; source draft SHA pré-patch confere; referências a reconciliações específicas -> 61+48+76=185 IDs únicos; nenhuma decisão de status funcional foi alterada nesta fatia. CI/manifest desta alteração ainda pendentes.

## Decisões aplicadas aos rascunhos

1. Os rascunhos não atribuem um estado real de requisito sem verificar cada item. Usam `assessment_status=UNASSESSED` apenas como marcador do inventário, sem nomear um campo de estado GOAL; `implementation_state=UNKNOWN` e `evidence_status=NOT_VERIFIED` ficam separados. A matriz canônica usará o enum GOAL depois de auditar o estado real por requisito.
2. `YES` foi removido dos critérios nos lotes G03–G05/U07–U12 e G06–G08/U13–U18. Onde o texto-fonte não determina resultado de aceite, o critério é explicitamente pendente, sem inventar limiares.
3. G01:15/G01:16 e U02:14 registram os clientes DZ23 efetivamente usados, clientes adicionais como best effort e outros clientes MCP pertinentes.
4. G00:17 foi marcado como agregador de G00:07/G00:08 e excluído da contagem independente até reconciliação.
5. G11:19–21, G11:25, G11:26 e G11:29 foram marcados como restrição, condição transversal ou rollup, sem contagem independente.
6. U20:06 não apresenta negação não autorizada como aceite originário de U20; essa checagem fica derivada de G02/U10/U21.
7. As quatro tabelas têm 16 campos-base comuns (ID, origem, perfil, prioridade, dependências, dono, estimativa, risco, critério de aceite, teste, evidência, rollback, assessment_status, implementation_state, evidence_status e record_class) e uma 17ª coluna consultiva, `independent_audit_recommendation`. Essa coluna preserva a recomendação externa por candidato; não substitui `record_class`, não é decisão canônica e não altera estado nem denominador.
8. Os lotes permanecem drafts. Ainda faltam atomização por resultado verificável, classificação de casos de teste versus requisitos, crosswalk cruzado G↔U↔§10/A/H e referência inequívoca seção+ID+linha.

## Achados que ainda bloqueiam o denominador

- **P2 aberto:** G03–G05/U07–U12 tem critérios `CRITERION_REQUIRED` sem resultado de aprovação definido. Cenários de teste e integrações condicionais ficam excluídos; ainda falta confirmar os relacionamentos com requisitos-pai. As referências foram normalizadas para seção+ID+linha do Plano.
- **P2 aberto:** G06–G08/U13–U18 tem campos explícitos, mas várias aceites continuam vagas (por exemplo, “métrica observável”); há subchecks e requisitos compostos divididos em linhas, sem prova de independência.
- **P2 aberto:** estados reais por requisito ainda não foram aferidos; `assessment_status=UNASSESSED` fica fora da matriz GOAL; preencher o estado permitido depois de verificar cada implementação/evidência. Relações duplicadas/transversais precisam de mapa que rotule `SAME_REQUIREMENT`, `AGGREGATE_GATE`, `SUBCHECK`, `CROSS_CUTTING_CONDITION` ou `DISTINCT_REQUIREMENT`, com evidência de origem e decisão de contagem.
- **P2 aberto:** em G09, a preservação de dados ainda precisa de critério por operação do ciclo; G10:29 aguarda protocolo/tolerâncias; U20 aguarda inventário de destinos/stores. G11:16 cita desktop/mobile diretamente conforme G11 e aplica tablet condicionalmente conforme U22; os subchecks U22:11–18 ficam condicionais e fora da contagem se não houver UI aplicável.
- **P2 aberto:** condições por perfil, plataforma, cliente e disponibilidade têm de se tornar aplicabilidade explícita; não podem ser contadas como obrigatórias sem condição definida.
- **P2 aberto:** falta classificar cada registro e seu vínculo com requisitos-pai. Os 16 campos-base comuns, a 17ª coluna consultiva e os IDs únicos foram confirmados; isso não resolve duplicatas nem independência dos candidatos.
- P3 anterior em G00–G02/U01–U06 foi corrigido: `YES (...)` virou `SOURCE_CRITERION — ...`, sem sugerir aprovação.
- **P2 aberto:** atributos exigidos pelo GOAL devem estar presentes por registro ou ser herdados por regra inequívoca. Estimativa, dono, prioridade e risco permanecem UNKNOWN/pending quando não fornecidos.

## Regra de contagem temporária

**Não somar linhas candidatas. Não converter `YES`, `assessment_status=UNASSESSED`, evidência presente ou teste enumerado em requisito verificado.** Um requisito só entra no denominador após decisão explícita de independência, aplicabilidade e aceite; só conta no numerador com estado `VERIFIED` e evidência que satisfaça seu critério. Agregadores, condições transversais e casos de teste ficam fora do denominador e ligados ao requisito que verificam.

## Relações entre requisitos-pai — preliminar

Esta tabela evita fusões automáticas por semelhança de tema. É uma decisão conceitual no nível do pai; não substitui o vínculo por ID candidato.

| Relação | Classe preliminar | Justificativa / contagem |
|---|---|---|
| G01 ↔ U02/U23 | `DISTINCT_REQUIREMENT`, evidências podem ser compartilhadas | G01 cobre contrato MCP/compatibilidade geral; U02 descreve clientes/operações e U23 evolução/versionamento. O mesmo teste de cliente pode sustentar mais de uma proposição, com ligações separadas. |
| G03 ↔ U05/U20 | `DISTINCT_REQUIREMENT`, evidências podem ser compartilhadas | G03 cobre integridade/recuperação de armazenamento; U05 portabilidade de contexto; U20 classificação, destino, retenção/exportação/exclusão. Não fundir pelo uso comum do store. |
| G04 ↔ U04/U11 | `DISTINCT_REQUIREMENT`, evidências podem ser compartilhadas | G04 cobre execução durável e efeitos; U04 autoridade/lease/handoff; U11 concorrência/recuperação. Um cenário crash/restart pode ser um subcheck comum, sem unificar os critérios. |
| G05 ↔ U07/U08 | `DISTINCT_REQUIREMENT`, com subchecks por adapter/rota | G05 cobre gateway/budget/ledger; U07 capacidades e integração real; U08 elegibilidade/roteamento/fallback. Cada provider nomeado é alvo de inventário condicional, salvo perfil aprovado que o exija. |
| G06 ↔ U15 | `DISTINCT_REQUIREMENT`, evidência/eventos compartilhados | G06 cobre operação/observabilidade/restore; U15 contrato de evento/auditoria. Campos de um evento são subchecks, não requisitos independentes até decisão. |
| G07 ↔ U14/U24 | `DISTINCT_REQUIREMENT`, protocolo de avaliação compartilhável | G07 cobre avaliação de agentes e fluxo executor→auditor→integrador; U14 comparação controlada; U24 valor/confiabilidade end-to-end. Não contar dimensões de um protocolo várias vezes. |
| G08 ↔ U09/U10/U21 | `DISTINCT_REQUIREMENT`, testes de segurança compartilháveis | G08 cobre isolamento da execução; U09 registry de tools/skills; U10 identidade/autorização; U21 classificação de efeitos/enforcement. Um teste de ataque pode cobrir múltiplos critérios sem os fundir. |
| G09 ↔ U12/U13/U23 | `DISTINCT_REQUIREMENT`, aplicabilidade por perfil | G09 ciclo de instalação/remote autorizado; U12 CLI/config/ciclo de vida; U13 perfis e transportes; U23 compatibilidade por versão/operação. Condições de UI/HTTP/plataforma não são universais sem perfil. |
| G10 ↔ U14/U18/U23 | `DISTINCT_REQUIREMENT`, artefato/protocolo compartilhado | G10 benchmark e supply chain; U14 avaliação comparativa; U18 pacote/release gate; U23 compatibilidade. Ligar a mesma execução/artefato a cada critério sem somar o artefato como requisito novo. |
| G11 ↔ todos os G/U obrigatórios, especialmente U16/U18 | `AGGREGATE_GATE` | G11 agrega matriz/evidências e release readiness. G11:26/:29, SHA/artefato e U18 gate não substituem os requisitos subjacentes nem devem gerar contagem repetida. |
| Plano §10 ↔ G/U | `CROSS_CUTTING_CONDITION` / critérios de gate | O crosswalk existente liga §10 aos G/U; os 18 critérios §10 não entram novamente no denominador. Reusar evidência com links a cada proposição coberta. |
| Adendo A01–A09 ↔ G/U | `SOURCE_DECLARED` somente conforme tabela A→G/U | Preservar as relações declaradas no adendo; A não elimina requisitos G/U nem cria cópia automática do denominador. A→§10 não foi declarado pela fonte. |
| Adendo H01–H18 ↔ G/U/§10 | `ANALYTICAL / NOT SOURCE DECLARED` | Continuar como mapa analítico de testes de perfil; nenhum H deve ser contado como linha separada ou tratado como relação normativa sem evidência de origem. |

Essas relações ainda precisam ser ligadas aos IDs candidatos nos quatro lotes e revisadas contra o texto literal das fontes. `DISTINCT_REQUIREMENT` aqui significa hipótese de preservação separada no nível do pai, não conclusão de deduplicação comprovada. O mapa orienta a próxima revisão, mas não constitui o freeze.

Contagem estrutural relatada na verificação inicial de 2026-12-12: 124 + 271 + 249 + 179 = 823 registros-fonte dos quatro JSONs externos. Na revisão posterior foram acrescentados seis candidatos locais `V31:P:G00:22–27`; por isso o inventário Markdown atual tem 130 + 271 + 249 + 179 = 829 IDs únicos. O lote G03–G05/U07–U12 classifica 37 linhas como casos de teste e 21 como alvos condicionais; os demais lotes também marcam subchecks, restrições, agregadores e UI condicional. A auditoria final confirmou o schema comum e a regra de exclusão por padrão, mas identificou inconsistência de referência no lote G03–G05/U07–U12, já corrigida, e a classe do G00:17, agora explicitada como `AGGREGATE_GATE`. Isso não valida nem congela o denominador.

Snapshot histórico de progresso (2026-12-12, superado): **0/54 totalmente aceitos; 22/54 parciais (40,7%)**. A contagem de 823 referia-se aos registros nos JSONs-fonte; seis candidatos locais G00:22–27 foram acrescentados depois, elevando o inventário Markdown a 829. Nenhuma dessas contagens altera o roll-up funcional provisório.

## Crosswalk independente dos 21 candidatos G00

Em 2026-12-12, revisão independente read-only comparou os 21 registros `V31:P:G00:01–21` da fonte de Plano com a cláusula normativa G00 e as regras de evidência/dependência do GOAL. As classificações abaixo são recomendações para reconciliar o rascunho; não aceitam os itens no denominador e não congelam a matriz.

| Candidato | Classificação recomendada | Decisão e limite da fonte |
|---|---|---|
| G00:01 SHA | SUBCHECK | Registrar SHA de cada objeto comparado; a fonte não define valor esperado nem regra de resolução. |
| G00:02 ZIP | SUBCHECK | Comparação sem alvo/arquivo/método explícito; registrar identidade e diferenças sem presumir paridade. |
| G00:03 branch | SUBCHECK | Registrar branch/ref e divergência; a fonte não declara a branch esperada. |
| G00:04 tag | SUBCHECK | Comparar sem alterar tags; manter a restrição explícita. |
| G00:05 npm | SUBCHECK, objeto a esclarecer | “npm” não significa necessariamente metadados; registrar pacote/versão/lockfile que foi consultado, comando e resposta literal sanitizada. Não interpretar E404 como prova de inexistência. |
| G00:06 README/changelog | SUBCHECK | Comparar e registrar divergência; nenhuma exigência de igualdade foi especificada. |
| G00:07 fonte de verdade | CANDIDATO A REQUISITO DISTINTO | Registrar qual artefato prevalece e evidência, sem esconder divergências. Não duplicar baseline reproduzível. |
| G00:08 checkout limpo + lockfile | CANDIDATO A REQUISITO DISTINTO | Provar SHA, estado limpo, ambiente, instalação e comandos/exit codes. “Limpo” e “reproduzível” precisam de critérios explícitos antes do freeze. |
| G00:09 `npm run check` | SUBCHECK DE EXECUÇÃO | Comando nomeado pela fonte; registrar existência no package.json e exit code real. |
| G00:10 `npm test` | SUBCHECK DE EXECUÇÃO | Comando nomeado pela fonte; registrar existência, ambiente isolado e exit code real. |
| G00:11 `npm run check:release` | SUBCHECK DE EXECUÇÃO | Comando nomeado pela fonte; registrar existência e exit code real. |
| G00:12 `npm run check:public` | SUBCHECK CONDICIONAL | Executar se existir; se ausente, registrar ausência. No package.json atual existe. |
| G00:13 inventário de scripts/equivalentes | CANDIDATO A REQUISITO DISTINTO | Preservar inventário literal e justificativa para qualquer equivalência; não inventar substituto. |
| G00:14 registro de falhas | SUBCHECK DE EVIDÊNCIA | Aplicável aos comandos/comparações; cada ocorrência registra comando, resultado/exit code, ambiente e SHA. Não é nova entrega de produto. |
| G00:15 não apagar testes | RESTRIÇÃO TRANSVERSAL | Auditar diff/inventário de testes em correções; não contar como feature autônoma. |
| G00:16 contaminação ambiental + regressão | CONDICIONAL | Só se aplica a contaminação reproduzida; registrar causa e regressão que reproduz/previne. |
| G00:17 fonte de verdade + baseline reproduzível | AGGREGATE_GATE | Agrega G00:07 e G00:08; não somar separadamente. |
| G00:18 matriz de requisitos | CANDIDATO A REQUISITO DISTINTO | Saída nomeada do gate; precisa reconciliar fontes e preservar origem, perfil, critério e relação/deduplicação. |
| G00:19 limites, riscos, revisão independente | GATE COM TRÊS EVIDÊNCIAS | Manter cada componente rastreável; a fonte não define critérios mínimos suficientes para classificá-los como três requisitos autônomos. |
| G00:20 corrigir causa ou isolar bloqueio | CONDICIONAL | Aplica-se quando o baseline falha; exige causa corrigida ou bloqueio com impacto e ação mínima, não apenas registrar a falha. |
| G00:21 não promover dependentes afetados | CONDIÇÃO DE GATE | Segurar somente dependentes afetados; permitir investigação e execução independente segura. Não contar como requisito adicional independente. |

O revisor também observou que redaction e a relação de G00 com U15/U17 são obrigações transversais nas fontes, não átomos adicionais da lista `V31:P:G00:*`. Elas precisam aparecer no crosswalk geral G/U, sem duplicação artificial dentro de G00.

**Síntese:** os candidatos 07, 08, 13 e 18 são os principais critérios G00 potencialmente distintos; 01–06 e 09–12 permanecem subchecks rastreáveis; 17 é agregador; 14–16 e 20–21 são evidência, restrição ou ramos condicionais; 19 reúne três evidências de gate. Nenhuma recomendação muda a contagem antes do crosswalk completo e do freeze revisado.

**Evidência da revisão:** agente independente `Hilbert`, somente leitura, comparou Plano §3 linha 17, Plano §7 (matriz/freeze), GOAL §5 (campos/estado/evidência), GOAL §6 (transições e dependências) e GOAL §7 (testes). A revisão não examinou implementação nem comprovou o aceite dos candidatos.

## Auditorias independentes por lote — registro complementar (2026-12-12)

Uma revisão read-only adicional dos 271 candidatos não aprovou candidatos nem verificou implementação. Identificou lacunas de cobertura V3.2 nas famílias HostAdapter/ModelProvider/AgentRuntime/Orchestrator/JobStore/SessionStore/WorkspaceBroker/CredentialBroker/BudgetLedger/ArtifactStore/AuditSink; matriz host/runtime; perfis e limites; independência/ancestralidade/profundidade/fan-out/orçamento do auditor; estado durável e efeitos incertos; checkpoint/handoff; credenciais/quota; políticas de segurança/falha; condições UI/observabilidade; retenção e exclusão em todos os stores. Há sobreposição U07/U08 com G05, e faltam critérios para RPO/RTO, retry seguro, DLQ e backpressure. Decisão: reconciliar como faltas no crosswalk; não promover candidatos nem alterar denominador. A fonte normativa V3.2 é a cópia versionada em docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt conforme decisão do proprietário e traceability; identidade byte a byte de anexo autônomo continua NOT_VERIFIED.

A auditoria read-only dos 249 candidatos G06–G08/U13–U18 produziu C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\DZ23_AUDITORIA_ATOMIZACAO_G06_G08_U13_U18.json, SHA-256 356F82159ACA989C92D188875C98D92B9E237AB3A1C83FB58406F195BD77D8C7. Disposições: 13 distintos, 74 duplicatas a mesclar, 60 subchecks, 21 condicionais, 43 restrições, 31 agregadores e 7 NOT_VERIFIED. São recomendações, não aprovação final; critérios, vínculos G/U, cobertura A/H e cláusulas normativas precisam ser reconciliados antes do freeze.

Auditoria independente dos 179 candidatos G09–G11/U19–U24 concluída; usar como recomendação de crosswalk, não como aprovação de requisitos ou implementação. O artefato e os limites estão registrados abaixo.

### Auditoria independente G09–G11/U19–U24 — concluída (2026-12-12)

Artefato externo: C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\DZ23_AUDITORIA_ATOMIZACAO_G09_G11_U19_U24.json; SHA-256 6464bbcc63609cf179925cbabac923b1b3835de0ef21916b7fa08e46b2b13dd1. JSON válido, 179 decisões e IDs únicos; draft tem 191 linhas físicas (179 registros). Revisão somente leitura: não aprova candidatos, não verifica implementação e não altera denominador.

Classificação recomendada: 40 distintos, 31 condicionais, 16 restrições, 5 agregadores, 83 subchecks e 4 duplicatas a mesclar. Nenhum NOT_VERIFIED foi necessário na classificação; implementação/evidência permanecem NOT_ASSESSED/NOT_VERIFIED por limite de escopo.

Achados centrais: critérios YES/UNKNOWN não provam aceite; faltam matrizes congeladas de host/runtime/OS/arquitetura/operação e versões; protocolo reproduzível de avaliação com workload, comparador, baseline, amostra, limiares e falha crítica; cadeia de evidência supply-chain ligada ao SHA; inventário/registry e proveniência dos componentes; política de egress e ciclo verificável de retenção/exportação/exclusão; approval vinculado a ação/escopo/validade e limites de ancestry/depth/fan-out; observabilidade por jornadas e fonte autoritativa de progresso; migração/depreciação/rollback com estados esperados. Candidatos de perfil remoto ficam condicionais; constraints, agregadores e vetores de teste não devem inflar o denominador; revisar duplicações de lifecycle e vetores U24.

Decisão: usar o JSON como crosswalk de auditoria para reconciliação. Não congelar matriz nem denominador até consolidar quatro lotes e referências V3.1/V3.2/A/H; não declarar progresso funcional adicional.


## Cobertura e granularidade das auditorias — controle de reconciliação

A reconciliação dos quatro JSONs-fonte encontrou 823 registros/IDs únicos. Os inventários Markdown atuais somam 829 IDs: 130 + 271 + 249 + 179, sendo seis candidatos locais G00:22–27 adicionados depois do JSON G00–G02. Ambas são contagens de inventário, não denominador funcional.

| Lote | IDs no JSON-fonte / IDs no draft Markdown atual | Evidência de auditoria disponível | Limite atual |
|---|---:|---|---|
| G00–G02/U01–U06 | 124 / 130 (+6 locais G00:22–27) | JSON individual para os 124 IDs-fonte; G00:01–21 também reconciliados por tabela de decisão | Recomendações de classificação apenas; conflitos G00:04/12/13/19/20/21 e decisões de elegibilidade ainda exigem reconciliação explícita |
| G03–G05/U07–U12 | 271 / 271 | Relatório independente detalhado expandido para 271 decisões por ID; JSON estruturalmente validado | 76 distintos, 24 restrições, 36 condicionais, 123 subchecks, 3 agregadores, 9 duplicatas; aprovação e evidência de implementação continuam ausentes |
| G06–G08/U13–U18 | 249 / 249 | JSON com 249 decisões e IDs únicos | Recomendações sujeitas a revisão cruzada; não aprovação |
| G09–G11/U19–U24 | 179 / 179 | JSON com 179 decisões e IDs únicos | Recomendações sujeitas a revisão cruzada; não aprovação |

Os quatro lotes têm recomendação-fonte por cada um dos 823 IDs do JSON; os drafts Markdown atuais incluem ainda seis candidatos G00:22–27, totalizando 829 IDs. As recomendações ainda exigem reconciliação cruzada. Antes do freeze, reconciliar cada decisão com Plano V3.1, GOAL V3.1 e V3.2, e cruzar relações com §10/A01–A09/H01–H18. ID único e decisão de auditor isolada não provam requisito distinto, aplicabilidade, critério suficiente ou aceitação.

### Reconciliação adversarial independente do lote G03–G05/U07–U12

Uma revisão adversarial separada apontou controles que precisam permanecer verificáveis individualmente mesmo quando ligados a uma obrigação comum. Aplicar estas regras ao crosswalk: U10:08–11 preserva quatro provas distintas para memória compartilhada, prompt, logs e artefato; U11:10–11 preserva reconciliação de efeito externo incerto e proibição de retry cego como verificações distintas; U12:15–16 pode compartilhar política, mas exige prova separada de stdout MCP limpo e logs em stderr/destino autorizado. G03:29, G04:25 e G05:42 continuam gates explícitos com estado/evidência próprios, sem se tornarem requisitos funcionais adicionais.

Condições de acesso não dispensam gates normativos: U07 precisa comprovar pelo menos dois provedores reais independentes e fallback quando o perfil aplicável exigir integração; indisponibilidade de credencial/acesso é `BLOCKED_BY_EXTERNAL_DEPENDENCY`, não remoção do aceite. U12 exige caminhos Windows e Linux; arquiteturas adicionais dependem do perfil. O suporte de primeira prioridade a Claude Code, Codex, Gemini CLI e Qwen CLI deve ter prova explícita ou bloqueio externo por par host/runtime. Restrições como restore autorizado, orçamento, fallback, conteúdo de tool não autoexecutável e fail-closed exigem critérios e testes ligados, não dispensa.

Decisão de reconciliação: preservar subchecks separados quando há resultados de teste independentes; não contar o mesmo resultado duas vezes como requisito funcional; manter condições externas como bloqueios de evidência; deixar o denominador congelado somente após mapear cada decisão aos textos normativos e ao crosswalk A/H/§10. As referências devem apontar a linhas do corpo normativo, e não apenas ao cabeçalho da seção. Nenhuma dessas recomendações, isoladamente, aprova implementação.


### JSON por candidato G03–G05/U07–U12 — revisão independente Carver

Relatório normalizado: C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12.json; SHA-256 dabd8d6df02ad27b00bcec4acdfe1b3e8fe95334fd6ecac59539bca93268662a. Fonte independente preservada: DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12_INDEPENDENTE_BRUTA.json; SHA-256 ddebe000a048a133d4a3c0d4e3c0828b63cea72eee0c0083b5eeece094b2302f.

Verificação: 271 candidatos e 271 IDs únicos do draft foram mapeados exatamente; todas as decisões agrupadas da resposta original foram expandidas sem alterar seu sentido. Disposições resultantes: 76 DISTINCT_REQUIREMENT, 24 CONSTRAINT, 36 CONDITIONAL, 123 SUBCHECK, 3 AGGREGATE_GATE e 9 MERGE_DUPLICATE. O relatório bruto lista lacunas normativas, critérios fracos, ligações e ambiguidades. Para todos os itens, evidência de implementação continua NOT_VERIFIED, implementação NOT_ASSESSED e denominator_effect NONE. Nenhum candidato foi aprovado.

Limite de origem: o documento V3.2 versionado no repositório foi usado. Por decisão do proprietário, essa cópia versionada é a fonte canônica incorporada ao GOAL; não se deve tratar a ausência de um anexo autônomo como bloqueio do requisito normativo.

### Reconciliação normativa por fonte — lote G00–G02/U01–U06 — 2026-12-12

Uma revisão independente por lote confrontou as 124 recomendações com as cláusulas primárias do Plano V3.1, GOAL V3.1 e crosswalks. A classificação foi usada como proposta de contagem, não como aprovação ou verificação de implementação.

| Classe mutuamente exclusiva após ajuste | Quantidade | Tratamento provisório |
|---|---:|---|
| Potencialmente contável como obrigação independente | 38 | Candidato a átomo, ainda sujeito a aceite e crosswalk global. |
| Subcheck | 32 | Evidência/parte verificável sob obrigação-pai; não somar automaticamente. |
| Gate agregado | 7 | Mantém estado/evidência como gate, sem virar função nova. |
| Restrição transversal | 28 | Obrigatória nos contextos aplicáveis; não duplica capacidades. |
| Alvo condicional | 12 | Preservar a condição original. |
| Cenário de teste apenas | 5 | Meio de verificação; não criar requisito funcional separado. |
| Duplicata semântica exata confirmada | 0 | Overlaps com gates/crosswalks continuam para resolução global. |
| Não resolvido pela fonte | 2 | Critério ausente; não inferir inclusão/exclusão final. |
| **Total** | **124** | **124 IDs únicos; sem mudança do denominador funcional.** |

Correção de contagem: os 37 itens que o JSON classificou como `SUBCHECK` incluem os cinco cenários de G01:10 e G02:09,11–13. O recálculo por ID os separa como teste, deixando 32 subchecks. A listagem textual da primeira revisão também colocava G00:04 em subcheck, embora o JSON o classifique como `CONSTRAINT`; esse erro foi corrigido no quadro acima. Os dois `NOT_VERIFIED` (U05:10, U06:06) indicam lacunas no critério-fonte, não status de implementação.

Referências: G00–G02 em Plano §3, linhas 17–19; U01–U06 em Plano §4, linhas 32, 35, 38, 41, 44 e 47. O §10 e os H/A são critérios/crosswalk de aceitação e subentrega; não são duplicatas automáticas. A aplicabilidade de clientes, perfis e ferramentas permanece condicionada ao que a fonte declara.

EVIDENCE: PowerShell `ConvertFrom-Json` no JSON do lote -> 124 registros, classes de origem 38/37/7/28/12/2; ids de teste identificados -> G01:10, G02:09,11–13, todos originalmente `SUBCHECK`; comparação por ID identificou G00:04 como `CONSTRAINT`; recalculado `38+32+7+28+12+5+2=124`, 124 IDs únicos. Fontes: JSON externo e hash em `G00_ATOMIZATION_REPORT_PROVENANCE.md`; draft `G00_ATOMS_G00_G02_U01_U06_DRAFT.md:9–132`; Plano citado acima.

Snapshot histórico (2026-12-12, superado): G00 ainda não podia congelar por overlaps inter-batch, aceites vagos/ausentes, aplicabilidade e falta de revisão do SHA exato da matriz integral; o roll-up então era 0/54 fechado, 22/54 parcial e 32 pendentes. Consulte a errata de 2026-12-13 abaixo para a contagem corrente.

### Reconciliação normativa por fonte — lote G03–G05/U07–U12 — 2026-12-12

Revisão independente comparou os 271 candidatos a Plano V3.1 §§3–4, GOAL V3.1 e adendo V3.2. Classificação mutuamente exclusiva recomendada: 76 potenciais obrigações funcionais distintas; 86 subchecks; 37 cenários de teste; 3 gates agregados (G03/G04/G05); 24 restrições; 36 alvos condicionais; 9 duplicatas/overlaps propostos. Total 271, IDs únicos. Os 123 `SUBCHECK` do JSON englobavam 37 linhas `TEST_CASE_NOT_REQUIREMENT` no draft; foram separados. Os 62 `potential_requirement_group_overlaps` são relações, não 62 IDs duplicados.

219 candidatos têm critério `CRITERION_REQUIRED`; mais aceites permanecem vagos ou condicionais (RPO/RTO, limites, concorrência, procedimentos de restore e critérios recovery/DLQ). Não inventar limiares: o Plano diz defini-los depois de baseline e antes do teste pertinente. U10:08–11 e U12:15–16 retêm provas separadas onde os resultados são independentes. Provedores/clientes condicionais não são dispensados; acesso indisponível pode bloquear verificação sem remover requisito. A04–A09/H07–H12 são rastreabilidade/subentrega/homologação, sem contagem automática nem remoção de G/U.

EVIDENCE: revisão read-only do JSON e draft -> 271 candidatos/271 IDs únicos; mutuamente exclusivo `76+86+37+3+24+36+9=271`; 219 critérios pendentes e 62 relações potenciais. Fontes: Plano §3 G03/G04/G05 nas linhas 20–22 e §4 U07–U12 linhas 49–65; `docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md:9–309`; hash externo em `G00_ATOMIZATION_REPORT_PROVENANCE.md`.

### Reconciliação normativa por fonte — lote G06–G08/U13–U18 — 2026-12-12

Revisão independente confirmou 249 candidatos e 249 IDs únicos. Classificação mutuamente exclusiva: 13 dimensões potencialmente independentes (rastreáveis dentro dos pais, ainda sem aprovação); 60 subchecks; 31 gates agregados; 43 restrições transversais; 21 alvos condicionais; 0 casos de teste como classe autônoma (cenários permanecem subordinados a subchecks/gates); 74 duplicatas/overlaps propostos; 7 não resolvidos. Soma: 249. `retain_distinct` do JSON não cria novos requisitos-pai; `merge_duplicate` preserva cross-reference e requer resolução do crosswalk.

Pontos de aceite pendentes incluem métricas/SLOs e amostra de U14/H16, aplicabilidade/plataformas/RPO/RTO em U13, retenção e redaction em U15, perfis/cliente/matriz real em U16, limites em U17 e aceite por perfil em U18. Não inventar threshold. Overlaps mais relevantes: G06↔U15/U18; G07↔U14/U24/H16; G08↔U09/U10/U21/H11; U13/U16/U18↔G09/G11/H13; U15↔U20; U17↔G00/G04/G05; U18↔G10/G11. Crosswalk A/H é analítico e não funde/remover obrigação.

EVIDENCE: revisão read-only de 249 linhas no draft e 249 decisões no JSON; categorias `13+60+31+43+21+0+74+7=249`; sources Plan §3 G06–G08 linhas 23–25 e §4 U13–U18 linhas 68–83; hash externo em `G00_ATOMIZATION_REPORT_PROVENANCE.md`. Nenhuma implementação foi testada e nenhum candidato foi aprovado.

G00 continua sem freeze: falta reconciliar as relações entre todos os lotes, o quarto lote, §10/A/H, aceites e aplicabilidade, e fazer revisão independente do SHA exato da matriz integral.

### Reconciliação normativa por fonte — lote G09–G11/U19–U24 — 2026-12-12

Revisão independente confirmou 179 IDs distintos e 179 decisões advisory correspondentes; isso prova cobertura de registros, não 179 obrigações independentes. O draft mantém cada linha como proposta não aceita e fora do denominador.

| Disposição de triagem | Quantidade | Observação |
|---|---:|---|
| Potencialmente independente (`retain_distinct`) | 40 | Parte é metodologia/gate, não função de produto; aceitar só após critério e crosswalk. |
| Alvo condicional | 31 | Condição de perfil/acesso permanece aplicável. |
| Restrição transversal | 16 | Não é capacidade autônoma. |
| Gate agregador | 5 | G09/G10/G11; critérios de perfil e resultado ainda precisam ser fixados. |
| Subcheck | 83 | Inclui vetores e cenários de validação; o JSON não tem classe test-only separada. |
| Overlap semântico candidato | 4 | Preservar IDs até resolver se objeto/aceite são equivalentes; não subtrair automaticamente. |
| Duplicata textual exata confirmada | 0 | Nenhuma confirmada na revisão. |
| **Registros** | **179** | **Todos seguem sem aceite/denominador; não declarar 179 requisitos únicos.** |

Lacunas principais: G09 carece de matriz aprovada de plataformas e resultado verificável para instalação/upgrade/desinstalação; o bloco remoto G09:03–15 é condicional e seus limites/cenários de aceite não estão definidos. G10 não fixa workloads, amostra, unidades nem limiares para métricas/benchmarks; G11 é gate de homologação, com cenários de UI apenas quando houver perfil aplicável. U19 precisa definir universo/schema/autoridade/rollback do registry; U20 precisa inventário de destinos/stores e semantics de retenção/revogação; U21 precisa fronteira de principal/processo e limites de recursão/fan-out; U22 separa CLI/MCP de UI condicional; U23 precisa matriz de versões e resultados de migração/depreciação/rollback; U24 carece de protocolo, unidades, thresholds e criticidade.

Crosswalk a resolver por IDs: G09:20–21↔U19:12–14/H01; G10:26–28↔G09/U19/U23; U21:06–07 (recursão/call-chain); U23:09↔U01; U24:14–20↔U24:13/G07/G11. §10 não é prova automática de deduplicação; A01–A09 são subentregas; H01–H18 são homologação/casos de evidência, sem duplicar obrigações salvo se o aceite diferir. Seis U seguem `NOT_MAPPED` a §10 conforme o draft; não preencher links por inferência.

EVIDENCE: revisão read-only das 179 linhas em `docs/G00_ATOMS_G09_G11_U19_U24_DRAFT.md`, JSON advisory e fontes normativas; categorias do JSON `40+31+16+5+83+4=179`, 179 IDs distintos; Plano §3 linhas 26–28 e §5 linhas 86–91. Hash externo em `G00_ATOMIZATION_REPORT_PROVENANCE.md`. Recomendações permanecem não aprovadas e implementação/evidência não verificadas.

Os quatro lotes foram conferidos contra as fontes e os JSONs, mas G00 permanece aberto: falta uma decisão cross-batch por proposição/overlap, critérios observáveis e aplicabilidade por perfil, matriz atômica canônica, estado/evidência por átomo e auditoria independente do SHA final. **Os JSONs externos contêm 823 registros-fonte únicos; os drafts Markdown atuais contêm 829 IDs únicos, incluindo seis candidatos locais G00:22–27. Nenhuma dessas contagens é denominador funcional aprovado.** O roll-up 54 (36 G/U + 18 H) permanece provisório.

### Lote G03–G05/U07–U12 — candidatos fora dos três crosswalks focais

O diff foi reproduzido por parse dos IDs: 271 candidatos no inventário; união de `G00_G03_U08_RECONCILIATION_DRAFT.md` (61), `G00_G04_U11_RECONCILIATION_DRAFT.md` (48) e `G00_G05_U07_RECONCILIATION_DRAFT.md` (76) cobre 185 IDs do lote; ficam 86, distribuídos em U09=32, U10=29, U12=25. O novo `G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md` preserva por ID origem, classe/recomendação, razão, links brutos e ambiguidade, registra fontes normativas §4 (linhas 56, 59, 65) e mantém aceites/aplicabilidade/duplicidade como `NOT_VERIFIED`. Não foi feita promoção, deduplicação ou alteração do denominador. A recomendação de auditor continua consultiva, e os campos de implementação/evidência permanecem `NOT_ASSESSED`/`NOT_VERIFIED`.

EVIDENCE: parse Python -> 271 IDs no inventário, 185 na união focal, 86 restantes únicos; contagens por pai U09=32/U10=29/U12=25; JSON audit externo -> 271 IDs correspondentes e `candidate_approval=NOT_GRANTED`; SHA-256 do JSON `DABD8D6DF02AD27B00BCEC4ACDFE1B3E8FE95334FD6ECAC59539BCA93268662A`; fonte literal no Plano master, linhas 56/59/65. CI do SHA anterior `e7ce479323e5c02df67a5ab7600ff50e389042ab`: run `49004255581` SUCCESS 13/13; não cobre estas novas alterações.

### Reconciliacao das lacunas V3.2 do segundo lote

As dez lacunas narradas no JSON foram confrontadas com o Plano V3.1 e o adendo versionado. A tabela localiza apenas candidatos temáticos em V3.1; isso não refuta ausência por átomo nem demonstra cobertura/equivalência do V3.2. O delta V3.2 continua integralmente no escopo. Em todos os casos, equivalência atomizada, aplicabilidade, aceite, implementação e evidência permanecem `NOT_VERIFIED`. A reconciliação detalhada está em `G00_V32_MISSING_CLAUSES_RECONCILIATION_DRAFT.md`; nenhuma obrigação foi rejeitada/rebaixada, e matriz canônica/denominador não foram alterados.

EVIDENCE: SHA-256 do Plano externo e `STATE/PLAN_MASTER_V3.1.txt` -> ambos `164A71476F9F1A1C89205BCDC89CF976A56698DF3FA235A729ACB22242905D66`; JSON audit `missing_normative_clauses` -> 10 entradas; crosswalk registra candidatos temáticos, sem prova de cobertura por átomo, aceite ou equivalência; estado `NOT_VERIFIED`.

### Conferência de todos os quatro lotes e revisão consultiva externa

O ledger [G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md](./G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md) agora expande as 87 recomendações por ID a partir dos JSONs locais: 9+74+4; lote 1 sem merge. Só U16:22 aponta a dois IDs canônicos, mas a equivalência segue NOT_VERIFIED porque os alvos são subchecks potencialmente separáveis. Nenhum merge foi aplicado.
A relação wildcard G07↔U14 recebeu triagem focal em [G00_G07_U14_CANDIDATE_RELATIONS_DRAFT.md](./G00_G07_U14_CANDIDATE_RELATIONS_DRAFT.md): cinco matches lexicais, quatro relações temáticas e quatro sem alvo específico entre 13 origens G07; todas NOT_VERIFIED.
G08↔U09/U10/U21 foi analisado em [G00_G08_U09_U10_U21_CANDIDATE_RELATIONS_DRAFT.md](./G00_G08_U09_U10_U21_CANDIDATE_RELATIONS_DRAFT.md): 17 origens, quatro sem alvo específico, um match lexical e doze relações temáticas, todas NOT_VERIFIED; nenhuma decisão de merge aplicada.

Os 428 IDs G06–G11/U13–U24 tiveram a recomendação independente integrada em campo separado (`independent_audit_recommendation`); a classe original e os estados foram preservados. Verificação consolidada dos quatro drafts e quatro JSONs: os 823 IDs-fonte dos JSONs (124/124, 271/271, 249/249 e 179/179) e respectivas recomendações correspondem; não há colisão entre esses lotes. O draft G00–G02 também contém seis adições locais G00:22–27, resultando em 829 IDs únicos nos inventários Markdown atuais. As 75 menções adicionais são quatro referências a subchecks U06:12 e 71 referências de ledger (62 overlap + 9 merge), não registros candidatos adicionais.

A revisão externa solicitou DeepSeek e Gemini com diversidade estrita, mas o resultado observado foi apenas Gemini 3.1 Flash-Lite (duas respostas) e uma falha DeepSeek Flash `response_invalid: No assistant content`; diversidade de provider/modelo não foi atingida. As respostas recomendaram não congelar G00 e resolver overlaps/testes V3.2. A afirmação de que 823 seria “denominador inflado” confunde contagem de registros com denominador: 823 é a contagem original dos JSONs-fonte, 829 é o inventário atual dos drafts Markdown, e o roll-up funcional 54 segue provisório. A classe original `CANDIDATE_NEEDS_REVIEW` nos lotes finais não mascara a recomendação, que está em coluna separada. Tais opiniões não foram adotadas como fato.

Auditoria direta das 87 disposições advisory `MERGE_DUPLICATE`: lotes 2/3/4 têm 9/74/4 registros. Um registro (U16:22) contém IDs candidatos explícitos U18:19/20; sete shorthand válidos do lote 2 foram normalizados para U10:07, U11:10 e U12:01; mais dois links G09:20/21→U19:05/12/13 foram expandidos por prefixo/intervalo e IDs presentes no draft. Dois links U12:15–16 citam U12:13/14, mas os alvos são semanticamente incompatíveis. Assim, dez origens têm endereço explícito/normalizado válido e 77 seguem sem alvo candidato válido sem interpretação. Isso normaliza o endereço, não prova identidade semântica. Restam 77 origens sem alvo candidato válido exato/normalizável sem interpretação (71 referências generalizadas, quatro sem links e dois alvos semanticamente incompatíveis). Nenhum merge foi executado; todas as 87 equivalências permanecem NOT_VERIFIED. U16:22 ainda relaciona um agregado a dois subchecks separáveis. O parecer Gemini alegando que 823 era denominador conflita com a definição de inventário e não foi adotado. Nenhuma revisão com diversidade efetiva de provider foi obtida.

EVIDENCE: comparação dos JSONs-fonte aos quatro drafts -> `124/124`, `271/271`, `249/249`, `179/179`; união JSON 823, sem colisão entre lotes; diff G00–G02 JSON↔draft -> seis adições locais G00:22–27; total atual nos drafts 829 IDs únicos. Estados dos 823 registros-fonte UNASSESSED/UNKNOWN/NOT_VERIFIED preservados; parse dos registros MERGE -> 87 (9/74/4), com 1 link V31:P explícito, nove alvos shorthand válidos normalizados e dois links U12:15–16 com alvos semanticamente incompatíveis; 77 alvos sem ID válido exato/normalizável. Telemetria da consensus -> requested/planned 2 providers/2 models, observed 1 provider/1 model, uma falha DeepSeek sem conteúdo.

Triagem semântica read-only das dez origens endereçáveis (1 U16:22, sete shorthand válidos do lote 2 e dois G09:20/21), mais duas origens U12:15–16 com alvos inválidos foi incorporada ao [ledger MERGE](./G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md). Nenhum link justifica reduzir contagem com evidência disponível; U10:08–11 são restrições distintas da proteção do storage, U11:11 não é automaticamente U11:10, U12:10–11 têm relação de UX e U12:15–16 apontam incorretamente para paths/plataformas; G09:20/21 são relações parciais com ciclo de update/remoção. Todos seguem `NOT_VERIFIED`; sem merge. A triagem não consultou novamente os quatro JSONs externos.

EVIDENCE: revisão read-only das dez origens endereçáveis e duas origens com alvos incompatíveis e comparação com inventários Markdown versionados -> relações classificadas, zero reduções de contagem justificadas; relatório da revisão registrado no ledger; sem nova verificação de implementação ou critérios/aceites.

### Reconciliação candidata G03/U08 — 2026-12-12

`G00_G03_U08_RECONCILIATION_DRAFT.md` percorre 29 IDs G03 e 32 U08. Propõe separar contrato/backend/recuperação no MemoryStore e filtros/limites/resiliência no roteamento; mantém RPO/RTO como `NOT_MEASURED`, distingue backup de restore e não aceita fixtures como prova operacional. Relaciona A04, H07/H10/H12 e §10.05/.06/.14 como cobertura analítica, sem deduplicar nem alterar o estado canônico.

EVIDENCE: inventário bruto `G00_ATOMS_G03_G05_U07_U12_DRAFT.md` -> 29 IDs G03 e 32 U08 referenciados; `src/budget.js` documenta mutex local e política de custo desconhecido; `test/memory-backup-scheduler.test.js` cobre snapshots/restore em diretório temporário; crosswalk §10.14 permanece PARTIAL. Nenhum requisito é promovido; o roll-up 0/54 fechado, 22 parcial e 32 pendente permanece provisório.


### V3.2 §03 — contratos e envelope de resultados

Criado [G00_V32_CLAUSE03_CONTRACT_CROSSWALK_DRAFT.md](./G00_V32_CLAUSE03_CONTRACT_CROSSWALK_DRAFT.md), que liga os 11 componentes nomeados e os campos/categorias do envelope V3.2 §03 a IDs V3.1 candidatos. Inclui aceites/testes propostos, gaps de binding e categorias de erro; todos permanecem propostas `NOT_VERIFIED`, sem aprovação de equivalência ou mudança de denominador. Validação local expandiu referências/ranges dos quatro inventários e confirmou 238 IDs candidatos distintos presentes.

EVIDENCE: Plano V3.1 §2/U01–U11 linhas 12–62; Adendo V3.2 §03 linha 12; parse Python do crosswalk + quatro drafts -> 238 IDs candidatos distintos referenciados, todos presentes. Nenhum teste de produto usado para declarar cobertura.


### V3.2 §04 — matriz de compatibilidade

Criado [G00_V32_CLAUSE04_COMPATIBILITY_CROSSWALK_DRAFT.md](./G00_V32_CLAUSE04_COMPATIBILITY_CROSSWALK_DRAFT.md), relacionando U02/U07 candidatos, eixos host/runtime/provider, capacidades e conflito dos enums V3.1/V3.2. Critério, mapeamento de estado e teste são propostas; compatibilidade real não foi verificada e permanece NOT_VERIFIED.

EVIDENCE: Plano V3.1 §4 U02/U07 e Adendo V3.2 §04 comparados diretamente; IDs U02:01–14 e U07:01–12 confirmados nos drafts.


### V3.2 §05 — UX e paridade funcional

Criado [G00_V32_CLAUSE05_UX_PARITY_CROSSWALK_DRAFT.md](./G00_V32_CLAUSE05_UX_PARITY_CROSSWALK_DRAFT.md), ligando os grupos de operações MCP/CLI, agente, review, rescue, transfer, status/result, cancel/pause/resume e budget/explain a candidatos U12/U03/U04/U05/U06/U08/U22 e G05/G07/G09/G11. Mantém slash names como propostas e não afirma compatibilidade por host. Todos os vínculos e testes seguem `NOT_VERIFIED`.

EVIDENCE: Adendo §05 linha 18 comparado com os candidatos listados nos drafts; nenhum runtime/cliente real foi acionado como parte desta análise.
## V3.2 §06 crosswalk candidate-reference audit — 2026-12-12

Created `G00_V32_CLAUSE06_EXECUTION_WORKSPACE_CROSSWALK_DRAFT.md` to map the five execution profiles and cross-cutting workspace/broker controls to V3.1 candidate atoms. The crosswalk distinguishes lexical/topic relationships from implementation evidence and preserves `NOT_VERIFIED` for every acceptance claim. A parser expanded all 34 reference expressions, including numeric ranges, against `G00_ATOMS_*.md`; no referenced candidate ID was absent. This is identifier validation, not semantic equivalence or proof of runtime enforcement. The reconciliation draft now links §06 beside the existing §05 crosswalk.

EVIDENCE: Python candidate-reference parser -> 34 expressions, zero missing IDs; GitHub Actions run `49011714395` -> SUCCESS 13/13 on parent SHA `6d15508d2a2999f89fc0de688eca4212f8238788`; the new draft itself is not part of that CI. Roll-up remains 0/54 closed, 23 partial (42.6%), 31 pending; denominator provisional; `NOT_RELEASE_READY`.

## V3.2 §07 multiagent-orchestration crosswalk — 2026-12-12

Added `G00_V32_CLAUSE07_MULTIAGENT_ORCHESTRATION_CROSSWALK_DRAFT.md` covering mission ownership/fencing, DAG and conflicts, inventory/roles, measured routing, independent audit, bounded debate, and recursion/shared budget. The draft preserves non-equivalence and non-implementation caveats. Candidate references were expanded against the four atom inventories: 28 expressions, zero missing IDs. Reconciliation now links the clause-specific draft.

EVIDENCE: Python candidate-reference parser -> 28 expressions, zero missing candidate IDs; source comparison uses V3.2 §07 line 23 and V3.1 lines 24, 47, 50, 53, 79, 88. Release/public gates and CI for this new §07 document remain `NOT_VERIFIED` at this entry. GOAL roll-up remains 0/54 closed; 23 partial (42.6%); 31 pending; provisional denominator; `NOT_RELEASE_READY`.

### Revisão independente do §07 e correção — 2026-12-12

A primeira revisão encontrou três achados médios/baixos: fontes não listavam U03/U04 embora usados; U08 era fraco como referência para scheduler; a proibição V3.2 de percentuais fixos de delegação não tinha linha própria. Draft atualizado: fontes ampliadas; U08 removido da linha de scheduler; restrição explícita adicionada sem atribuir candidato V3.1 inexistente. Segunda revisão independente do patch corretivo foi solicitada e está pendente; não promover antes do retorno.

EVIDENCE: resposta do agente `Avicenna` localizou Plano V3.1 U03/U04 em `STATE/PLAN_MASTER_V3.1.txt:38,41` e cláusula §07 linha 24; diff local retira U08 da associação ao scheduler e registra a obrigação sem candidato. CIs prévios: §06 SHA `12d6e21`, run `49012151552` SUCCESS 13/13; §07 primeira versão SHA `187b602`, run `49012524527` SUCCESS 13/13; status SHA `8d2acc1`, run `49012578681` SUCCESS 13/13. Esses CIs não abrangem a correção ainda não commitada.

Follow-up independente sobre a ressalva U08: achado P2 fechado após restringir a referência a U08:19–20 e declarar que custo autorizado não prova orçamento compartilhado entre subdelegações. O revisor não encontrou P2+ remanescente nesse escopo pontual.

EVIDENCE: resposta de follow-up do agente `Cicero` → confirmou ressalva estreita; parser local expandiu 27 expressões e encontrou zero IDs ausentes. GitHub runs `49013264488` e `49013320771` falharam em `check:release` com hash mismatch neste arquivo; `git ls-files --eol` confirmou `i/lf w/mixed`. Normalizei worktree para LF, regenerei `PUBLIC_FILES.json`; `npm run check:release`, `npm run check:public` e `git diff --check` -> PASS. Correção precisa de commit/CI ainda pendente.

## V3.2 §08 durable jobs/recovery crosswalk — 2026-12-12

Added `G00_V32_CLAUSE08_DURABLE_JOBS_RECOVERY_CROSSWALK_DRAFT.md` and linked it from the V3.2 reconciliation. Scope covers durable task/job/attempt state, transition and CAS boundaries, effect uncertainty, retries/DLQ, restart/orphan recovery, pause/cancel truth, logs/retention, authorized background daemon and crash matrix. All links remain candidates; no implementation or requirement closure is asserted. Independent review is in progress.

EVIDENCE: candidate parser -> 24 expressions, zero missing IDs; local `npm run check:release`/`check:public` after manifest regeneration -> PASS; §06 commit CI `49012151552` -> SUCCESS 13/13; normalization repair commit `f9df9e3e5a13ad828ae7d67009e11335d80ef892` CI `49013692339` -> SUCCESS 13/13. Roll-up stays provisional 0/54 closed, 23 partial, 31 pending; `NOT_RELEASE_READY`.

## V3.2 §09 sessions/handoff crosswalk — 2026-12-12

Added `G00_V32_CLAUSE09_SESSIONS_HANDOFF_CROSSWALK_DRAFT.md` and linked it in the V3.2 reconciliation. It separates canonical portable memory/checkpoints from opaque native sessions, covers consented official import/export, `HANDOFF_CONTEXT_ONLY`, cross-host evidence and untrusted transcript/agent context. Candidate IDs are structural links only; native session continuity remains explicitly without a direct V3.1 candidate.

EVIDENCE: parser -> 15 reference expressions, zero absent candidate IDs; comparison against V3.2 §09 line 29 and V3.1 U04/U05/U20/U21. Independent review pending; local gates/CI for this new draft pending.

Initial independent review of §09 found two P2 traceability omissions: the draft uses U15/U17 without listing their V3.1 source lines and containing inventory; the missing-clause reconciliation mentions privacy/consent and untrusted outputs but did not list U20/U21. Added U15 line 74, U17 line 79 and `G00_ATOMS_G06_G08_U13_U18_DRAFT.md` to the crosswalk sources; added U20/U21 source lines and an explicit thematic/non-equivalence caveat to the reconciliation. Follow-up review and CI remain pending.

EVIDENCE: reviewer `Arendt` checked 47 expanded IDs with zero missing and identified only these two source omissions; local diff applies the exact listed source changes. Initial draft CI `49014929780` queued; corrected diff has not yet run gates.

Follow-up reviewer confirmed both traceability fixes: U15/U17 source references and the U15-containing inventory are present, while U20/U21 are explicitly thematic and not presented as implemented consent/transcript import. No P2+ remained; 47 expanded IDs were present. Correction commit `5cf5a807f8f03424604d9cd89b13ba65a6646e10` pushed; CI `49015157081` queued.

Independent review of §08 found two medium weak-link findings: U15:09–15 could be read as support for task/job state transitions, and G06/U15/U20 did not directly establish pagination, size/volume limits or job-specific retention. Corrected the state row to scope U15 to audit/event metadata only, and labeled those logging/retention relations thematic with no direct V3.1 candidate. The G00 reconciliation now preserves that gap. A focused independent follow-up was requested.

EVIDENCE: reviewer `Erdos` compared §08/source lines and all ranges; no missing IDs and no test/acceptance stated as fact. Local candidate parser found 24 reference expressions, zero absent IDs. At that point follow-up and gates were pending; see follow-up entry below.

Follow-up review completed: both findings closed; 122 candidate references checked against the four inventories, zero missing; no P2+ reported for the corrections. `check:release` and `check:public` passed locally after regenerating `PUBLIC_FILES.json`. Commit and CI for corrected §08 remain pending.

## V3.2 §10 cost/routing crosswalk — 2026-12-12

Added `G00_V32_CLAUSE10_COST_ROUTING_CROSSWALK_DRAFT.md` and linked it from the missing-clauses reconciliation. It compares credential/account boundaries, subscription quota vs incremental spend/tokens/estimates/unknowns, paid-call authorization, atomic shared budget reservation/settlement, anti-evasion, fallback boundaries and provider egress. It explicitly records missing direct V3.1 candidates for opaque CredentialBroker behavior, shared budget dimensions, model-vs-executor fallback and complete class×destination policy. All links remain analytical; requirement status and denominator are unchanged.

EVIDENCE: range parser after correction expanded 85 unique candidate IDs against four atom inventories -> zero absent; `git diff --check` PASS; `npm run check:release` PASS/280 allowlisted; `npm run check:public` PASS/281 tracked, 280 listed. First independent review found three P2 gaps (U06 source inventory omitted, missing selection-priority acceptance, and insufficient per-dimension budget acceptance). Crosswalk/reconciliation were corrected; reviewer `Noether` follow-up confirmed all three closed and no other P2 in scope (123 ID occurrences expanded across referenced rows, zero absent). CI `49016332877` -> SUCCESS 13/13 on exact SHA `d6e01eee9ff21549b622c87ce515cd4743f7fd61`.

## V3.2 §11 security/privacy crosswalk — 2026-12-12

Added `G00_V32_CLAUSE11_SECURITY_PRIVACY_CROSSWALK_DRAFT.md` and linked it from the missing-clauses reconciliation. The draft separates source links from proof and identifies gaps for TLS/Origin/DNS rebinding/supply chain, remote protocol claims, encryption/key lifecycle, per-account isolation, and destination-scoped retention/audit. It proposes threat-to-boundary/control/test acceptance without marking any requirement verified.

EVIDENCE: first local candidate parser expanded §11 ranges to 114 unique IDs across four atom inventories -> zero absent; `git diff --check` PASS. Independent reviews found four P2 issues across source coverage, stdio trust boundary and stale evidence wording. V3.1 G09 requires Streamable HTTP per revision, TLS, and Origin validation for authorized remote mode. Crosswalk/reconciliation cite G09:26/G09:03–09 and U13:68/U13:17; state implementation/revision evidence is unverified; preserve stdio trust as a direct gap; narrow other source gaps to DNS rebinding, detailed supply-chain tests and cryptography/key lifecycle. Final EVIDENCE note lists all 13 source clauses and records the completed parse. Parser -> 167 reference occurrences, 124 unique IDs, zero absent; final follow-up found no P2+; `check:release` PASS/281; `check:public` PASS/282 tracked, 281 listed. CI `49017630895` -> SUCCESS 13/13 on exact SHA `ee23e251eeff7c60bf199faf6c747b347203fea2`. Functional roll-up remains provisional 0/54 closed, 23 partial, 31 pending, `NOT_RELEASE_READY`.

## V3.2 §12 observability/product crosswalk — 2026-12-12

Added `G00_V32_CLAUSE12_OBSERVABILITY_PRODUCT_CROSSWALK_DRAFT.md`. It maps status/progress/capabilities/cost to canonical state, separates metrics/health from acceptance evidence, and keeps panel RBAC/CSRF and UI applicability unresolved without inventing existing product surfaces. Proposed verification compares displayed state against durable job/ledger/event data.

EVIDENCE: first local range parser -> 108 unique IDs; review found five U06 IDs lacked their containing inventory in the source list and the quality metric had no acceptance. Added `G00_ATOMS_G00_G02_U01_U06_DRAFT.md`, linked quality evaluation candidates G07:07/U08:07 and explicit metric/source/unit/window/refresh/display acceptance. Follow-up found an RBAC acceptance gap (deny-only could pass); acceptance now requires reviewed role×action matrix and allowed plus denied cases per actual role including direct API. Parser after corrections -> 109 unique IDs across four listed inventories, zero absent. EVIDENCE note now records completed 128-reference expansion and clearly limits proof to addressability. Final independent review confirmed all four P2s across review rounds closed, no other P2+; `git diff --check` PASS. `check:release` PASS/282; `check:public` PASS/283 tracked, 282 listed; CI `49018521775` -> SUCCESS 13/13. Functional roll-up unchanged.

## V3.2 §13 incremental traceability crosswalk — 2026-12-12

Added `G00_V32_CLAUSE13_INCREMENTAL_TRACEABILITY_CROSSWALK_DRAFT.md` and a matching §13 row in the missing-clause reconciliation. It preserves A01–A09 as subdeliveries, not replacements for G/U; specifies a real vertical slice and auditable requirement→artifact/test/evidence/SHA links; addresses preserving concurrent work and escalation after three no-progress attempts.

EVIDENCE: first review found U02/U06 references abbreviated and unvalidated, and an acceptance that did not prove distinct real host A/runtime B endpoints. Corrected with fully qualified IDs `V31:P:U02:08–11`/`V31:P:U06:01–05`, inventory G00-G02 listed and an explicit end-to-end execution criterion; fixtures do not count. The EVIDENCE note was updated to reflect completed validation and restrict proof to addressability. Parser -> 59 occurrences, 48 unique IDs in four inventories, zero absent; A01–A09 9/9 present. Final follow-up confirmed all three P2 issues closed and no other P2+. `check:release` PASS/283; `check:public` PASS/284 tracked, 283 listed; CI `49019468737` -> SUCCESS 13/13. All links/acceptance remain proposals/`NOT_VERIFIED`.

## V3.2 §14 homologation crosswalk — 2026-12-12

Added `G00_V32_CLAUSE14_HOMOLOGATION_CROSSWALK_DRAFT.md`. It groups H01–H18 by homologation area, specifies evidence required on the announced profile and release candidate, and distinguishes declared script names from script execution and scenario proof. `package.json` declares `check`, `test`, `test:contract`, `test:gate`, `check:release`, `check:public`, `check:inspector` among other scripts.

EVIDENCE: `node -e` enumerated `package.json.scripts` -> listed commands exist; command enumeration does not execute them. Independent `Noether` follow-up closed both P2 with no P2+; H source states remain unchanged, none promoted. Local: `npm run check` PASS/166 JS, lint 0; `npm test` exit 0; contract PASS/46; coverage gate PASS (93.20% lines, 82.96% branches, 89.81% functions); Inspector PASS/7 via isolated npm cache; package PASS/188; release PASS/284; public PASS/285 tracked, 284 listed. CI `49020961715` failed manifest checks because local mixed line endings changed the content hash across checkout; LF normalization plus manifest correction in `6e00cbb0b39edea0ddaa28977990884af537052f` produced CI `49021483436` SUCCESS 13/13. H homologation itself remains NOT_VERIFIED.
## V3.2 §15 crosswalk — 2026-12-12

Criado docs/G00_V32_CLAUSE15_10_OF_10_DELIVERY_CROSSWALK_DRAFT.md. A primeira revisão independente encontrou 2 P2 (inventários atômicos incompletos; H02/H03 não explícitos) e 1 P3 (caminhos locais). Correções aplicadas: quatro inventários listados e cada pai encaminhado ao arquivo certo; fluxos reais e mínimos H02/H03 explícitos; fontes portáveis em STATE com hashes SHA-256 confirmados idênticos aos masters de outputs. Follow-up independente confirmou os três achados fechados e nenhum P1/P2/P3 remanescente nas correções. Os links continuam candidatos; nenhum status G/U/H nem denominador foi alterado.

EVIDENCE: reviewer Averroes (read-only) -> primeira revisão 2 P2 + 1 P3; follow-up -> três fechados, sem P1/P2/P3. Parser PowerShell -> U02, G03, U12, U14, U17, U18, G10 e G11 aparecem nos inventários declarados; H ledger 18/18; A crosswalk 9/9. `Get-FileHash SHA256` -> cópias `STATE/PLAN_MASTER_V3.1.txt` e `STATE/GOAL_MASTER_V3.1.txt` correspondem aos arquivos do owner. CI commit `12ab6b038697b4f9580624250623c92affc2fed5`, run `49029765184` -> SUCCESS 13/13.

## Errata de progresso — 2026-12-13

O GOAL MASTER V3.1 §9 define percentual oficial como `requisitos obrigatórios VERIFIED / total obrigatório`, incluindo bloqueados. Revisão read-only independente de G00 observou que a fonte não aprova 54 como denominador canônico: o roll-up soma 36 linhas de gate/requisito G/U a 18 cenários H, sem decisão congelada de independência, aplicabilidade e unidade de contagem. A correção para o painel é reportar **roll-up provisório das 54 linhas rastreadas: 0 fechadas, 23 parciais (42,6% das linhas), 31 pendentes; percentual oficial do projeto `NOT_VERIFIED` até G00 congelar o denominador**. Isso não afirma que 0% do trabalho foi feito. As entradas anteriores deste arquivo que reportam 22/54 parcial são registros históricos e foram superadas.

EVIDENCE: GOAL MASTER `STATE/GOAL_MASTER_V3.1.txt:21,37` -> exige campos de origem/perfil/critério/estado/evidência e calcula sobre o conjunto obrigatório; V3.2 traceability `docs/GOAL_V3.2_ADENDUM_TRACEABILITY.md:9` -> A01–A09 são subentregas e H01–H18 cenários de homologação, sem regra de contagem automática; revisão read-only Feynman -> identificou ausência de prova normativa para denominator 54; parser do tracker -> 36 G/U e 18 H, 0 linhas `VERIFIED`, 23 parciais e 31 pendentes. G00 continua aberto.

## Revisão cruzada G07/U14, G08 e cobertura U15/U17 / V3.2 — 2026-12-13

Revisores read-only independentes apontaram questões materiais de rastreabilidade em quatro drafts. Foram corrigidos: cabeçalho/triagem inversa em G07↔U14; contagem de 17 IDs G08 versus “links wildcard”, destino U19:16 para licenças e referência explícita ao crosswalk de §06; crosswalk U15/U17 ampliado com obrigações normativas U17 e referência por arquivo/linha; alegação de medição RTO sem artefato rastreável removida; reconciliação V3.2 agora separa dez lacunas originais (§§03–12) dos itens suplementares (§13–15 e retenção), inclui JobStore/BudgetLedger e não declara que os dez gaps foram refutados sem comparação atômica. Nenhum merge foi aprovado, nenhum requisito foi promovido e denominador/release não mudaram.

EVIDENCE: revisão read-only independente dos drafts citados -> achados registrados no histórico/linhas de cada crosswalk; Plan/GOAL Masters e Adendo V3.2 comparados; `rg` para medição RTO em `docs test src` -> nenhum registro de tempo de restore rastreável localizado; revisão cruzada preservou todos os estados `NOT_VERIFIED`.

## Revisão de follow-up da reconciliação V3.2 — 2026-12-13

Uma revisão read-only pós-correção confirmou o escopo §§03–12 e apontou três ajustes de precisão/renderização: tabela suplementar §14–15 interrompida por linha em branco; retenção de jobs descrita como sem candidato V3.1, apesar de referências G03/U11; e evidência histórica de testes §14 sem delimitação. Corrigi o markdown da tabela, deixei claro que retenção específica ainda requer reconciliação G03/U11 e que não há correspondência direta aceita neste cruzamento, e rotulei os números Noether como evidência histórica somente §14 (12/12), não evidência §15/atual. Follow-up read-only do revisor -> os três pontos corrigidos; nenhum outro problema nesses escopos. Estados de requisitos permanecem inalterados.

EVIDENCE: `G00_V32_MISSING_CLAUSES_RECONCILIATION_DRAFT.md` -> revisão encontrou os três pontos; correções aplicadas localmente; aguarda follow-up read-only.

## Crosswalks V3.2 §§03–04 — revisão independente — 2026-12-13

Revisores read-only encontraram: caminho inexistente para o Plano Master no crosswalk §03; falta de rastreio temático explícito para `MemoryStore`/`EvidenceStore`; falta de linha de compatibilidade versionada/migração; IDs U12 não verificados e coluna desalinhada nessa linha. No §04 apontaram diferença Grok/Groq não explicitada, predicado `BLOCKED_EXTERNAL` apresentado com força normativa indevida, relação imprecisa entre U02/P0/host-runtime, referências U07 incorretas/incompletas e rodapé de evidências desatualizado. Corrigidos os drafts `G00_V32_CLAUSE03_CONTRACT_CROSSWALK_DRAFT.md` e `G00_V32_CLAUSE04_COMPATIBILITY_CROSSWALK_DRAFT.md`. Follow-up independente final: ambos sem issues concretas restantes. Crosswalks continuam drafts e `NOT_VERIFIED`; nenhum requisito foi promovido.

EVIDENCE: revisões independentes/follow-up nos §§03–04 -> PASS sem issue concreta remanescente; `git diff --check`, `npm run check:release` -> PASS/293; `npm run check:public` -> PASS/294 tracked, 293 listed. CI do SHA corrente anterior `c602d60997d2b36d001b8fddad51e37f5697e57d`, run `49070093369` -> SUCCESS 13/13; os edits atuais ainda aguardam novo CI.

## Reconciliação de contagens e revisão do crosswalk U09/U10/U12 — 2026-12-13

Revisor independente apontou que “fora dos drafts focais” poderia ser lido como ausente da atomização: esclarecido que os 86 candidatos estão no inventário e ausentes apenas de três crosswalks focais específicos. O campo “Linha no draft” foi renomeado para “Linha no inventário de átomos”; U09:02–09 são explicitamente subchecks/campos de U09:01, não duplicatas. As recomendações-fonte `MERGE_DUPLICATE` para U12:15–16 foram preservadas como recomendações não aceitas, mas o link cru para U12:13–14 foi marcado inconsistente: os IDs de destino tratam de paths/plataformas, não de stdout/logs. Os dois controles seguem distintos e sem merge.

Reproduzi a diferença entre os JSONs externos e os drafts atuais: JSONs contêm 823 IDs-fonte (124+271+249+179); o draft G00–G02 inclui seis candidatos locais posteriores (`G00:22–27`), então os quatro inventários Markdown contêm 829 IDs únicos, sem colisões entre lotes. A contagem 86 para U09/U10/U12 também foi reproduzida: 271 IDs do lote menos 185 IDs nos três crosswalks focais = 86 (32/29/25). 823 e 829 são contagens de inventário, não denominador funcional. Roll-up segue 0/54 verificados, 23 parciais, 31 pendentes; denominador 54 provisório; `NOT_RELEASE_READY`.

EVIDENCE: PowerShell `ConvertFrom-Json` no JSON G00–G02 e comparação dos sets -> 124 IDs-fonte; diferença exata `V31:P:G00:22–27`; parser das quatro tabelas Markdown -> 130/271/249/179, total 829, zero colisões; parser do crosswalk restante versus inventário do lote -> 86 IDs, 32/29/25, nenhum faltante/extra. O revisor independente detectou que o link U12:15–16 aponta para IDs de plataforma/path; isso foi corrigido como link inconsistente, sem merge. Após sincronizar os campos fonte nas 86 linhas, comparação local por ID contra o JSON -> 0 divergências em linha, citação composta, recomendação, justificativa, links, overlap, fraqueza do critério e ambiguidade; valida fidelidade de campos, não aceite semântico. O follow-up independente mais recente não conseguiu acessar o draft atualizado; revisão final independente segue pendente. CI `49070764011` -> SUCCESS 13/13 no SHA `19587c9c4af8dc5bdb3175f9a8eecc21da8e1a0a`; edições atuais ainda aguardam CI próprio.

### Relações adicionais propostas por crosswalk — 2026-12-13

Triagem read-only das recomendações com links brutos sem alvo específico encontrou seis pares adicionais com candidatos de IDs atômicos já nomeados: G07:01→U14:01, G07:02→U14:02, G07:08→U14:17, G07:10→U14:15, G07:13→U14:04 e G08:26→U09:08. São cinco matches lexicais e um match de termo timeout; cada crosswalk registra diferença possível de critério, escopo, unidade ou camada. Esses destinos analíticos não mudam o total de dez origens endereçáveis da fonte nem reduzem as 77 sem alvo candidato válido. Todos permanecem `NOT_VERIFIED`; nenhum merge ou denominador alterado.

EVIDENCE: crosswalk G07↔U14 linhas 16–26 e G08↔U09/U10/U21 linha 29 -> seis pares com IDs candidatos e classificação lexical/temática; relatório read-only do agente independente; nenhuma equivalência provada.

## Follow-up de fidelidade do crosswalk U09/U10/U12 — 2026-12-13

Uma auditoria read-only posterior levantou possíveis links brutos omitidos e divergência de citação em 86 registros. Comparei novamente o checkout atual contra o JSON-fonte identificado pelo SHA registrado em `G00_ATOMIZATION_REPORT_PROVENANCE.md`. A alegação de links faltantes não se reproduziu: por exemplo, U09:01/17/32, U10:01 e U12:01/12 têm `duplicate_links=[]` no JSON, enquanto U10:03 e U12:15/16 preservam seus valores brutos no crosswalk. U12:15/16 também preservam a justificativa original exata; o destino bruto inconsistente U12:13–14 continua destacado como inconsistência e não foi corrigido por inferência.

A aparente divergência de citação decorre de duas colunas com funções diferentes: `Cláusula-fonte conferida` aponta para a linha do texto da obrigação (U09:56/U10:59/U12:65); `Citação composta original do JSON` reproduz a referência de cabeçalho (U09:55/U10:58/U12:64) e referências adicionais. Comparação UTF-8 por ID de 86 linhas contra o JSON: 0 divergências em `draft_line`, `source_clause`, `recommended_disposition`, `reason`, `duplicate_links`, `potential_overlap_with_requirement_groups`, `criterion_weakness` e `ambiguity`. O resultado confirma fidelidade desses campos, não validade semântica, aceite ou implementação.

Outros pontos de revisões anteriores já estão no estado atual: G00:09–11 tratam os comandos nomeados como obrigatórios e G00:12 mantém “se existente”; o crosswalk G00/U15/U17 inclui linhas específicas de U17. Os achados anteriores não justificam reabrir esses itens sem nova divergência reproduzível. Todos os candidatos permanecem nos estados previamente registrados; nenhuma promoção ou mudança de denominador.

## Revisão independente de G00:22–27 — 2026-12-13

Uma revisão read-only comparou as seis adições locais com o JSON-fonte (124 IDs; SHA-256 `e1c4dad556a8abcf94caa295f78f09b240a3acf3c7149d8ddce837c53d23d5ad`), Plano §3 e GOAL §§5/8/10. Nenhuma das seis pode ser contada como requisito distinto com a evidência atual: G00:22–24 são subchecks da matriz/campos/rastreabilidade de G00:18; G00:25–27 decompõem as três evidências do gate G00:19. As seis ficam fora do JSON-fonte e devem permanecer explicitamente marcadas como adições locais/subchecks até revisão do inventário completo.

G00:26 tem suporte normativo para registrar risco e para documentar causa/impacto/responsável/ação mínima de bloqueio. As citações atuais não exigem que todo risco tenha origem, dependência, mitigação e condição de retomada; esses campos são uma proposta operacional, não critério normativo confirmado. Ajustado o rascunho para distinguir os campos propostos dos exigidos. Teste/aceite específico de G00:22–27 segue `NOT_VERIFIED`; nenhuma promoção, aprovação de merge ou alteração do denominador.

EVIDENCE: revisor read-only independente citou `G00_ATOMS_G00_G02_U01_U06_DRAFT.md:32–37`, `GOAL_MASTER_V3.1.txt:22–24,34–35,41–42`, `PLAN_MASTER_V3.1.txt:17` e `G00_ATOMIZATION_AUDIT_DECISIONS.md:128–134`; verificação local dessas linhas -> as classificações atuais já indicam SUBCHECK e o aceite ampliado G00:26 era candidato; JSON SHA acima contém 124 IDs sem G00:22–27; sem promoção ou mudança do denominador.

EVIDENCE: parser UTF-8 sobre JSON SHA `DABD8D6DF02AD27B00BCEC4ACDFE1B3E8FE95334FD6ECAC59539BCA93268662A` e crosswalk SHA `6305AA4E6B627B5404E0B5AE45C8C16DFADA0C8576733D3CD005D400D5D07F70` -> 86 registros, 0 divergências nos oito campos listados; `STATE/PLAN_MASTER_V3.1.txt` linhas 55–65 confirma referências de cabeçalho versus corpo.

## Relações candidatas §10↔U — revisão independente — 2026-12-13

A lacuna de rastreabilidade apontada no crosswalk A/H foi examinada sem promover vínculos a relações normativas. Foram adicionados candidatos analíticos para U06→§10.03/08/09/10/15; U07→§10.07/08/10; U12→§10.01/03/14/18; U19→§10.01/03/14/16/18; U22→§10.03/06/18. Para U01, §10.02/03 são apenas contextuais e nenhum dos 18 critérios cobre diretamente o teste de separação/add-remove de adaptador; foi registrado `NO_DIRECT_MATCH`, mantendo U01 obrigatório. Todos seguem `NOT_VERIFIED`; não alteram o denominador nem demonstram equivalência.

Uma revisão read-only independente não encontrou IDs inexistentes nem contradições e sugeriu essas cinco ampliações (U01 contextual §10.03; U06 §10.10; U12/U19 §10.14; U22 §10.06). As ressalvas foram incorporadas: esses critérios cobrem apenas aspectos parciais e não satisfazem o requisito U inteiro.

EVIDENCE: comparação com `STATE/PLAN_MASTER_V3.1.txt` U01/U06/U07/U12/U19/U22 linhas 31,46,49,64,86,89 e critérios §10 linhas 1020,1023,1027,1031; revisão read-only do crosswalk candidato -> sem IDs inexistentes/contradições, ressalvas preservadas; nenhum estado ou denominador promovido.

### Revisão interna independente dos quatro lotes — 2026-12-13

- Laplace (G00–G02/U01–U06): zero recomendações `MERGE_DUPLICATE`; relações de agregação/subcheck examinadas permanecem distintas e `NOT_VERIFIED` quanto a aceite/contagem.
- Leibniz (G03–G05/U07–U12): não recomenda merges aprovados; alerta que U10:08–11 são locais distintos de exposição, U11:11 é subcheck relacionado condicionado à preservação de ambos controles, U12:10–11 são UX/documentação, e U12:15–16 apontam incorretamente para U12:13–14. A proveniência do snapshot original foi verificada pelo hash no commit Git `2a404507`; o draft atual é posterior. Corrigir destinos de referência com base na fonte normativa.
- Chandrasekhar (G06–G08/U13–U18): 74 recomendações consultivas não são aprovações; relações G↔U permanecem parciais/relacionadas. U15:21–27 descrevem cenários de runbook; a classe foi ajustada para `TEST_CASE_NOT_REQUIREMENT`, mantendo IDs, recomendações independentes, status e denominador inalterados.
- Pascal (G09–G11/U19–U24/H): quatro registros `MERGE_DUPLICATE` têm `duplicate_links` JSON ausente/null. Destinos em ledger/crosswalk são analíticos, não links brutos. H01–H18 são casos de homologação do perfil V3.2, sem recomendação de merge nos JSONs; ligações analíticas não as tornam duplicatas.
- Feynman: confirmou que 54 linhas rastreadas não estabelecem denominador canônico independente/aplicável; G00 precisa congelar unidade, aplicabilidade, aceite mensurável, sobreposição semântica e matriz versionada antes do percentual oficial.

EVIDENCE: `Get-FileHash` nos dois arquivos G03–G05 -> JSON declara `3F35…BC84D`, draft atual `5439…91646`; inspeção U15:21–27 -> texto-fonte descreve runbook de perda de provider, troca de harness, corrupção, fila parada, quota, rollback e incidente; inspeção dos quatro JSONs e ledger -> links brutos separados de destinos analíticos. Nenhum merge ou requisito foi promovido.

### Reconciliação de recomendações U10/U11/U12 — 2026-12-13

- **U12:15–16:** as recomendações brutas `MERGE_DUPLICATE` de U12:15 e U12:16 citam `U12:13–14`, mas a fonte desses IDs cobre paths/plataformas (Plano §4 U12, `STATE/PLAN_MASTER_V3.1.txt:65`); destino semântico inválido. A mesma frase normativa reúne “stdout MCP limpo” e “logs em stderr ou sink autorizado”, que formam um contrato relacionado de canal, com duas condições verificáveis. Registrar `RELATED` como relação possível e `SAME_CONTRACT` como hipótese analítica (taxonomia não canônica); classificação e efeito no denominador permanecem `NOT_VERIFIED`. Manter os dois checks explícitos e não executar merge.
- **U10:08–11:** privacidade em memória, prompt e logs são locais de divulgação diferentes e permanecem verificações separadas, embora possam partilhar controle de redaction.
- **U11:10–11:** U11:11 permanece subcheck relacionado de U11:10 somente enquanto ambos os controles exigidos continuarem explícitos no aceite.
- **U12:10–11 e U12:15–16:** separar trilha UX/documentação de ambiente de ferramentas MCP; corrigir crosswalks que atribuem os dois últimos a caminhos/plataformas.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:65` -> lista “paths Windows/Linux, x64/ARM64 conforme perfil, stdout MCP limpo, logs em stderr ou sink autorizado” na mesma cláusula; `docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md:297–300` -> IDs e recomendações; JSON externo `candidates` -> U12:15–16 `duplicate_links` cita `U12:13-14, requisitos de execução MCP/log`; U12:13–14 tratam dos paths/arquiteturas e U12:15–16 das condições stdout/log. Recomendação preservada como dado bruto; relação semântica e contagem continuam sem aprovação.

### Proveniência do snapshot auditado recuperada — 2026-12-13

O alerta anterior de hash foi resolvido ao pesquisar todas as versões Git do draft. `git rev-list --all -- docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md` encontrou três versões; SHA-256 dos blobs extraídos por `git show` encontrou correspondência exata com `source_draft_sha256=3F35A967…C4BC84D` no commit `2a404507de4521508898b3015497e23a7cbcac67`. Portanto, a identidade do snapshot revisado é verificada. O arquivo atual evoluiu depois desse commit; cada alegação atual ainda deve ser comparada com o conteúdo atual e com a fonte normativa. Isso resolve proveniência, não aprova os 9 merges nem os 271 candidatos.

EVIDENCE: Node `git rev-list --all` + `git show <sha>:docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md` + SHA-256 -> 3 versões examinadas e correspondência exata no commit `2a404507`; `git show -s --format=%H%cI` -> commit de 2026-12-12 00:32:35-03:00.

### Correção de referências de fonte nos crosswalks U10/U11/U12 — 2026-12-13

- As referências analíticas foram alinhadas ao corpo normativo, não ao cabeçalho: Plano U10 linha 59, U11 linha 62 e U12 linha 65; Adendo V3.2 §11 linha 36 e §08 linha 27.
- Os JSONs externos preservam suas `source_clause` originais como evidência bruta; o crosswalk/ledger versionado agora aponta para linhas verificadas e não altera texto normativo nem recomendação.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:58–65` -> U10 title 58/body59, U11 title61/body62, U12 title64/body65; `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:26–27,35–36` -> §08 body27 and §11 body36. `rg` after correction -> no U10 line58, U11 line61, or U12 line64 shorthand references remain in G00 crosswalks.


### Revisão G01/U02/U06: condicionalidade delimitada — 2026-12-13

Uma revisão independente read-only apontou três classificações `CONDITIONAL` excessivamente amplas no lote G00–G02/U01–U06. A conferência direta da fonte normativa confirma:

- G01:15 — Plano §3, linha 18, exige incluir na matriz os clientes efetivamente usados pelo DZ23; a condição de autorização/disponibilidade refere-se a Codex/Claude em G01:08, e o acesso ao terceiro cliente independente está em G01:09. A classificação candidata foi ajustada de `CONDITIONAL` para `CONSTRAINT`.
- U02:01 — Plano §4, linha 35, exige inventariar os clientes nomeados mesmo que suporte varie por operação e acesso. A classificação candidata foi ajustada de `CONDITIONAL` para `SUBCHECK`; as células de suporte continuam podendo ser `UNSUPPORTED`/`NOT_VERIFIED`.
- U06:08 — Plano §4, linha 47, condiciona explicitamente frontend/UX quando aplicável, não os demais papéis mínimos. A classificação candidata foi ajustada de `CONDITIONAL` para `SUBCHECK`, separando a lista obrigatória da aplicabilidade de frontend/UX.

As alterações refinam recomendações de atomização; não aceitam implementação, não mudam estado `NOT_VERIFIED`, não aprovam deduplicação e não congelam nem alteram o denominador. O JSON-fonte é preservado sem alterações.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:18,35,47` -> texto condicional limitado a Codex/Claude, terceiro cliente e frontend/UX; auditoria read-only independente -> os três achados acima; draft `G00_ATOMS_G00_G02_U01_U06_DRAFT.md` -> classes atualizadas, aceitação `NOT_VERIFIED`, `denominator_effect=NONE`.


#### Follow-up independente das três classificações

A segunda revisão read-only confirmou as classes `CONSTRAINT` (G01:15) e `SUBCHECK` (U02:01/U06:08), mas refinou os limites de aceite: G01:15 exige que clientes DZ23 já usados apareçam na matriz, sem exigir teste real de todos; smoke real vale para o conjunto prioritário do gate e demais alvos permanecem best-effort. U02:01 exige inventário de todos os alvos nomeados, sem estender o gate real a cada um. Para U06:08, a regra de aplicabilidade frontend/UX continua uma proposta pendente, não uma exigência aprovada pelo Plano. O draft foi ajustado; todos seguem `NOT_VERIFIED` e `denominator_effect=NONE`.

EVIDENCE: follow-up independente read-only contra `STATE/PLAN_MASTER_V3.1.txt:18,35,47` -> classes confirmadas e fronteiras de teste/aplicabilidade acima; draft rows G01:15/U02:01/U06:08 atualizadas, sem alteração de estado/denominador.


### U05:08–09 — cenários de handoff são subchecks explícitos — 2026-12-13

Uma revisão independente read-only avaliou a recomendação bruta `CONDITIONAL`. A conferência da fonte confirma que Plano §4 U05, linha 44, prescreve testar Claude Code → Codex → terceiro cliente, repetir no sentido inverso e após restart. As condições G01:08–09/U02:01–14 afetam autorização, escolha do terceiro host e disponibilidade de evidência; não tornam opcionais os cenários expressamente prescritos. A classificação candidata foi refinada para `SUBCHECK` em U05:08 e U05:09. O critério não considera cliente indisponível como aprovação; o resultado continua `NOT_VERIFIED` ou bloqueado conforme a razão. A taxonomia/counting final permanece aberta a G00, e `denominator_effect=NONE`. JSON-fonte bruto preservado.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:18,35,44` -> U05:08–09 nomeia handoff, direção inversa e restart; G01/U02 condicionam seleção/acesso do cliente; revisão independente read-only -> condição de acesso não dispensa teste; draft mantém aceitação `NOT_VERIFIED`.

### Revisão independente G02/U04 — limites de condição e formulação de lease

- G02:10 agrupava traversal, injection e SSRF sob `CONDITIONAL`, embora “quando aplicável” qualifique apenas SSRF na fonte. A classificação candidata foi ajustada para `SUBCHECK`; traversal/injection seguem exigidos e SSRF condicionado à aplicabilidade, ainda não definida.
- U04:03 dizia que leases limitam o paralelismo, relação não afirmada pelo Plano. A formulação candidata foi corrigida para “workers podem executar em paralelo, com leases por tarefa”.
- U04:10 permanece gate agregado; o crosswalk deve evitar dupla contagem e compartilhar evidência sem fundir as obrigações de G04/U04.
- Nenhum requisito foi promovido. Implementação, aceite e taxonomia final seguem `NOT_VERIFIED`; JSON-fonte intacto; efeito no denominador: `NONE`.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:19,41` -> ressalva SSRF restrita e paralelismo com leases por tarefa; revisões independentes read-only de G02:01–16 e U04:01–11 -> ajustes acima; draft -> ambas as linhas `NOT_VERIFIED`.

### Crosswalk candidato U04↔G04 e gate de segurança G02 — 2026-12-13

- G02:14 é o gate agregado “zero falha crítica/alta aberta”; G02:15 (“testes negativos comprovados”) deve permanecer subcheck/evidência do gate, não ser somado como um segundo gate independente sem aceite próprio. Preservar ambos os IDs e resultados rastreáveis; nenhum merge aprovado.
- O draft agora explicita G02:15 como `SUBCHECK de G02:14`, exigindo ligar testes negativos ao perfil e achados do gate. Isso evita dupla soma candidata sem afirmar que a regra de denominador está aprovada.
- Crosswalk U04↔G04 abaixo é analítico e parcial; um cenário pode compartilhar evidência, mas os critérios seguem distintos. U04:01→G04:03/05 parcial; U04:02→G04:05 e cenário G04:22 relacionado; U04:03→G04:05/22 parcial; U04:04→G04:03/12/18/24 relacionado; U04:05→G04:03/12/17/18 parcial; U04:06→G04:05 parcial; U04:07→G04:05/20 forte relação; U04:08→G04:22 somente como cenário de teste (G04 não exige controle otimista de versão); U04:09→G04:10/23 parcial (autorização/auditoria não cobertas); U04:10→G04:18–24 e propriedades G04:03/05–12/17, com G04:25 como gate separado; U04:11 sem candidato G04 direto identificado.
- A coluna `dependencies` no draft U04 lista G02/G04 conforme dependências do Plano; não é coluna de sobreposição e não deve ser usada como crosswalk. O mapa por ID fica nesta seção e em `G00_G04_U11_RECONCILIATION_DRAFT.md`.
- Todas as relações permanecem hipóteses de rastreabilidade `NOT_VERIFIED`; não mudam escopo, status ou denominador (`NONE`).

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:19,21,41,94` -> G02 agrega gate/negativos, G04 e U04 têm cláusulas distintas e dependências declaradas; auditorias independentes read-only G02:01–16 e U04:01–11; drafts G04/U11 e U04 inspecionados; nenhum critério ou implementação promovido.

### Verificação de fronteiras condicionais no lote G00–U06 — 2026-12-13

Conferência direta (não apresentada como revisão independente) confirmou que as condições do texto-fonte são localizadas e não devem ampliar ou dispensar obrigações vizinhas: G00:16 só dispara correção/regressão se a contaminação ambiental for identificada; G01:08 aplica autorização/disponibilidade a Codex/Claude e G01:09 condiciona o terceiro cliente ao acesso; U02:14 limita o inventário/teste real a outros clientes pertinentes; U05:12 aplica o serviço transacional autorizado quando houver hosts distintos; U06:09 condiciona a integração ao arsenal DZ23 autorizado, mantendo licença/origem/risco como verificações explícitas. Os candidatos permanecem `NOT_VERIFIED`; esta leitura do texto não define aplicabilidade factual nem fecha aceite.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:17–18,35,44,47` comparado aos candidatos G00:16/G01:08–09/U02:14/U05:12/U06:09 em `G00_ATOMS_G00_G02_U01_U06_DRAFT.md`; sem alteração de classe aprovada ou do denominador (`NONE`).

### Correção aritmética no ledger das 87 recomendações — 2026-12-13

O ledger anterior podia ser lido como `1 explícita + 9 shorthand + 2 alvos incompatíveis + 77 sem alvo = 89`, pois contava os dois destinos incompatíveis fora do grupo de 77. Corrigido: 1 origem explícita + 9 shorthand válidos = 10 endereçáveis; as 77 sem alvo candidato válido incluem 71 generalizados, 4 sem link e 2 referências incompatíveis U12:15–16. Total permanece 87; nenhum alvo foi validado semanticamente e nenhum merge foi aprovado.

EVIDENCE: `docs/G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md` seção “Método e resultado” e linhas da triagem U12:15–16; errata prévia nesta decisão log já indicava 10 endereçáveis +77 sem alvo válido; nova redação torna os grupos disjuntos.

### Reconciliação do resumo de inventário G00 — 2026-12-13

O resumo em `G00_CROSS_BATCH_INVENTORY_AUDIT.md` foi alinhado ao ledger: dos 11 links shorthand examinados (9 no lote 2, dois G09→U19), nove apontam a alvos candidatos endereçáveis (sete do lote 2 + os dois G09). U12:15–16 são incompatíveis. Com U16:22 explícita, total 10 endereçáveis e 77 sem alvo válido (71 generalizados, quatro sem link, duas referências incompatíveis). Os destinos G09→U19 continuam relações parciais, não equivalências. Os totais 823/829 são inventário, não denominador.

EVIDENCE: `G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md` normalização e errata de partição comparadas a `G00_CROSS_BATCH_INVENTORY_AUDIT.md`; texto do resumo corrigido para consistência, sem aprovar merges ou alterar denominador.

### Revisão de par do crosswalk G07↔U14 — 2026-12-13

- G07:04 tinha ficado sem candidato; registro de prompts/modelos/parâmetros relaciona-se parcialmente a U14:06 (usar o mesmo modelo quando possível). Incluída relação `RELATED_NOT_EQUIVALENT`, limitada à dimensão de modelo; U14:06 não cobre prompts/parâmetros nem prova o mesmo aceite.
- G07:06 continua sem alvo específico confirmado. U14:13 (“validade”) só poderá relacionar-se à correção factual se a definição de validade incluir factualidade/fontes; essa definição não está na fonte. A possibilidade fica anotada, sem relação estabelecida.
- Recontagem do crosswalk G07: 5 lexical matches + 5 relações temáticas + 3 sem alvo específico =13. As 13 recomendações raw apontam wildcard U14; IDs individuais são destinos analíticos.
- Nenhuma equivalência ou requisito foi aprovado; tudo `NOT_VERIFIED`, efeito no denominador `NONE`.

EVIDENCE: revisão read-only independente G07/U14; `STATE/PLAN_MASTER_V3.1.txt:24,71`; candidatos `G00_ATOMS_G06_G08_U13_U18_DRAFT.md:48,50,142`; crosswalk atualizado; sem promoção.

### Conferência local da estrutura do crosswalk G08 — 2026-12-13

A releitura local das 17 linhas G08 confirmou a partição estrutural do quadro: quatro sem alvo específico no conjunto focal U09/U10/U21 (inclui G08:03, que só aponta à relação externa U19:16), um match de termo (timeout) e 12 relações temáticas. Isso é checagem de consistência do próprio crosswalk, não revisão semântica independente; os alvos permanecem `NOT_VERIFIED`.

EVIDENCE: `Select-String '^\| V31:P:G08:' docs/G00_G08_U09_U10_U21_CANDIDATE_RELATIONS_DRAFT.md` -> 17 linhas; relação/escopo conferidos contra `STATE/PLAN_MASTER_V3.1.txt:25,56,59,88`; nenhum estado/denominador alterado.

### Complemento manual do crosswalk G08 para ameaças U10 — 2026-12-13

A releitura de U10 mostrou três relações temáticas ausentes no crosswalk focal: G08:08 (symlink)→U10:19, G08:24 (injection)→U10:14 (tool poisoning) e G08:25 (rede)→U10:18 (SSRF). Acrescentadas como `RELATED_NOT_EQUIVALENT`, pois U10 só nomeia ameaças; isso não prova prevenção, enforcement ou identidade dos aceites G08. A classificação interna e o denominador permanecem inalterados; nenhuma promoção independente foi obtida para G08.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:25,59` -> G08 exige symlink/injection/rede; U10 nomeia tool poisoning, SSRF e symlink no threat model; IDs `U10:14,18,19` em `G00_ATOMS_G03_G05_U07_U12_DRAFT.md`; crosswalk recebe relações limitadas, sem mudança de status.

### Revisão read-only independente do crosswalk G08↔U10 — 2026-12-13

O revisor Copernicus the 2nd comparou as 17 decisões G08 do JSON de origem, as cláusulas G08/U09/U10/U21 e o draft. Não encontrou divergência concreta nos vínculos G08:08→U10:19 (symlink), G08:24→U10:14 (tool poisoning) e G08:25→U10:18 (SSRF), nem omissões nesses três pares. Confirmou 17 origens: quatro sem alvo focal específico, uma lexical (timeout) e 12 temáticas. As relações seguem `RELATED_NOT_EQUIVALENT`; citação de ameaça no threat model não comprova prevenção, enforcement ou identidade do aceite. Nenhum requisito foi promovido, nenhuma equivalência foi aceita e o denominador não mudou.

EVIDENCE: revisor read-only Copernicus the 2nd -> JSON `DZ23_AUDITORIA_ATOMIZACAO_G06_G08_U13_U18.json:1091+`, `STATE/PLAN_MASTER_V3.1.txt:25,56,58–59,88`, draft `G00_G08_U09_U10_U21_CANDIDATE_RELATIONS_DRAFT.md:16–36`; contagem 4+1+12=17; revisão sem escrita.

## U10 — permissão de raízes workspace por principal/token — 2026-12-13

Inspeção read-only de `authorizeWorkspace` confirma que `workspace_roots` é testado por identidade do token contra a raiz física. O método não vincula a seleção da raiz a `project_id`; todos os projetos autorizados para um token compartilham as raízes do próprio token. O token primário gerado por `createAuthenticator` não tem `projectIds` nem `workspaceRoots`, então é um principal administrativo irrestrito em relação às raízes globais. Documentei em `TOOLS.md` e `OPERATIONS.md`: token dedicado por tenant/domínio e roots/project IDs limitados àquele tenant; guardar o token primário só com operador/admin. O teste HTTP de roots só prova separação entre credenciais/raízes, não isolamento de projetos múltiplos dentro de um token. Nenhum requisito promovido; U10 e perfil multi-tenant permanecem abertos até testes/aceite completos.

EVIDENCE: `src/mcp.js:133–144`, `src/auth.js` criação de principal primário e tokens scoped, `test/http-security.test.js:318–339`; docs atualizados. CI `49122315060` SUCCESS 13/13 SHA `50f674a56544ed95564c8f1d5703610c21c4dabb`.

### U10 — vínculo token workspace a projeto aplicado por validação — 2026-12-13

A configuração scoped agora falha fechada se uma credencial com `workspace:read` ou `git:read` lista mais de um `project_id`; os testes mantêm permitido token multi-projeto sem esses escopos. `httpSecurityProblem` repete a restrição para configuração direta, além da validação de `loadScopedTokens`, protegendo bind HTTP remoto. Isso vincula o conjunto de raízes por identidade a um único projeto sem alterar as chamadas dos tools. O token primário continua administrativo e pode acessar roots globais; isolá-lo é parte da gestão de credenciais. Testes focados aprovados; U10 permanece `IN_PROGRESS` devido a writer boundary, hardlink/proveniência, distribuição N-API e matriz/aceite de segurança ainda abertos.

EVIDENCE: `src/auth.js` valida multiplicidade de `project_ids` para scopes workspace/Git; `src/http.js:httpSecurityProblem` aplica o mesmo gate; `test/http-security.test.js` inclui caso negativo scoped multi-projeto + workspace, caso de memória multi-projeto aceito e configuração HTTP inválida. `node --test test/http-security.test.js` -> 17/17; `npm run check` -> 173 JS, lint 0. Percentual/denominador sem alteração.

### Crosswalk independente U08↔G05/U07 — 2026-12-13

Hume the 2nd apontou que `duplicate_links` em nível de pai não demonstravam correspondência átomo a átomo: faltavam relações U08:10–23 e critérios/assertions individuais para U08:24–32. O crosswalk proposto em `G00_G05_U07_RECONCILIATION_DRAFT.md` agora distingue elegibilidade, capacidade, acesso, privacidade, ranking, latência, custo, rate/concurrency, reserva, backoff, breaker/cooldown, reconciliação, explicação de rota e resultados sem candidato. Casos 429/5xx/timeout/quota/custo incerto têm links candidatos G05/H09/H10; 401/saída inválida/falha de stream preservados sem par G05 equivalente demonstrado.

Classificação e limite: análise de rastreabilidade (`RELATED_NOT_EQUIVALENT`/evidência possivelmente compartilhada), não autorização de merge. O texto-fonte de U08 e os requisitos G05/U07 permanecem distintos; evidência comum só serve se tiver assertions separadas. `NOT_VERIFIED`; não altera JSON-fonte, status, requisito, merge ou denominador.

EVIDENCE: revisão read-only Hume the 2nd contra `STATE/PLAN_MASTER_V3.1.txt:22,49–53`, átomos U08 `docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md:149–180` e ledger bruto `:402–435`; proposta escrita em `docs/G00_G05_U07_RECONCILIATION_DRAFT.md`, seção “Crosswalk independente U08↔G05/U07”.

### Follow-up independente do crosswalk U08↔G05/U07 — 2026-12-13

A revisão detectou quatro erros de escopo/link e o draft foi corrigido: U07:28 não serve de evidência para disponibilidade/quota; G05:09 é modelo/versionamento, então quota aponta tematicamente a G05:16; G05:34 é cenário de teste e saiu da lista de requisitos para concorrência/reserva; G05:27/33 são reserva/bloqueio financeiro e não sustentam a privacidade de U08:10. O mapa U08:10 agora está separado do invariante amplo U08:23; U08:22 também foi separado e mantido apenas como relação temática com routing_explain G05:25.

O revisor independente de follow-up confirmou que as três correções anteriores e a separação da privacidade ficaram corretas e não encontrou outro defeito material reproduzível na seção. Isso valida apenas o crosswalk proposto, não aceita qualquer merge ou requisito. Estados, JSON-fonte e denominador continuam inalterados; G00 segue aberto.

EVIDENCE: revisão read-only Hume the 2nd -> `docs/G00_G05_U07_RECONCILIATION_DRAFT.md:89,94–108`; comparação a `STATE/PLAN_MASTER_V3.1.txt:22,49–53` e átomos G05:09/16, U08:04/06/10/12/13/18/23. Follow-up final afirmou não restar os quatro problemas, sem novo defeito material.

### Follow-up independente do crosswalk U15/U17 — 2026-12-13

Pauli the 2nd encontrou cross-reference interno da linha de inventário apontando à linha 17 em vez da 18; obrigações combinadas em U17 (harness-neutral, descoberta/capabilities, autorização; replanejamento/orçamento versus checkpoint/retomada) e em GOAL §10/U15/U17; origem dos targets RPO/RTO sem referência direta ao trecho delegado; e relações §§14–15 descritas tematicamente sem dizer que são hipóteses. Corrigi a referência, desdobrei as linhas por aceite, citei `MEMORY_STORE_CONTRACT.md:199–211` para os alvos delegados e rotulei §§14–15 como hipóteses temáticas, mantendo os estados `NOT_VERIFIED`.

No follow-up, o auditor pediu evidência para a frase de que autorização já existiria em superfícies locais. Removi a afirmação sem suporte; o auditor confirmou que o draft agora declara apenas que não localiza prova direta de autorização por harness ligada ao dispatch. Não há claim de release, implementação ou aceite funcional.

EVIDENCE: auditoria independente Pauli the 2nd e follow-up -> `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:17–18,32–44,65–66`; fontes `STATE/PLAN_MASTER_V3.1.txt:73–80`, `STATE/GOAL_MASTER_V3.1.txt:22,34–35,40–42`, `docs/MEMORY_STORE_CONTRACT.md:199–233`. Revisão documental sem testes; nenhum requisito/merge/denominador promovido.

### Relações candidatas U15/U17 com §§03–06/10 do Adendo — 2026-12-13

Ramanujan the 2nd confirmou links candidatos para U15/U17 em §§03–06/10: eventos/envelope e capabilities/autorização; capabilities e proveniência de compatibilidade por host; instruções neutras/handoff com registros U15; execução autorizada/workspace com eventos de auditoria; e orçamento de engenharia/limites ligados a custo/roteamento sem substituir ledger/reserva/settlement. Os vínculos foram acrescentados ao índice U15/U17 como hipóteses de compartilhamento de evidência. Limites explícitos: logs não provam autorização ou isolamento, catálogo não prova compatibilidade real, interface não prova retomada, U15 não é critério de UX e orçamento de engenharia não é limite financeiro de produto.

O follow-up confirmou caminho dos cinco links, citações e escopo sem equivalência, implementação ou aceite. Estados permanecem `NOT_VERIFIED`; sem impacto no denominador. CI do SHA anterior `2d4ad737dc1acbb439108824f647d672580f7ea8` terminou `49137395618` SUCCESS 19/19.

EVIDENCE: auditoria independente Ramanujan the 2nd -> `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:54–57,61`; fontes V3.2 §§03/04/05/06/10 e Plano U15/U17; verificação local `Test-Path` -> cinco alvos Markdown existentes; follow-up sem achado material.

### Follow-up relações candidatas §§07/14/15 — 2026-12-13

Atualizei o índice U15/U17 para registrar candidatos documentais em §§07/14/15, com limites explícitos e `NOT_VERIFIED`: registro de autor/revisor não demonstra independência; provenance/handoff não prova execução, recuperação ou auditoria independente; checkpoint e registros de custo não provam entrega nem preço/quota. A revisão independente final ainda está pendente. O manifesto foi regenerado e os gates locais passaram. O CI `49138453176` cobre somente o SHA pai `c3a8d45`, não este diff local. Nenhum requisito, release ou denominador mudou.

EVIDENCE: `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:58,65–66`; `npm run check:release` PASS 295; `npm run check:public` PASS 296/295; `git diff --check` PASS; `gh run view 49138453176` -> SUCCESS para SHA pai.

Follow-up Goodall the 2nd confirmou os três ajustes de rastreabilidade e não reportou novo problema material. Revisão apenas documental; requisitos/denominador permanecem inalterados.

EVIDENCE: `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:58,65–66`; Plan Master U15/U17 e drafts V3.2 §§07/14/15 conferidos em follow-up independente.

### Follow-up documental §§08/09/11/12/13 — 2026-12-13

Godel the 2nd confirmou relações candidatas para U15/U17 e limites por cláusula. Incorporei ao índice a separação entre proveniência/logs, estado/job, checkpoint/sessão nativa, autorização/enforcement, métrica/apresentação e matriz/continuidade. As cinco relações ficam `NOT_VERIFIED`; revisão final do diff pendente.

EVIDENCE: auditoria read-only Godel the 2nd; `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:59–64`; fontes do Plan Master U15/U17 e drafts V3.2 §§08/09/11/12/13. Sem teste funcional.

Follow-up Godel confirmou as cinco relações candidatas e sugeriu precisão em §11; alterei a redação para “descreve limites e gates” para não implicar enforcement. Nenhum estado mudou.

EVIDENCE: `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:59–64`; auditoria independente Godel the 2nd; ajuste em `:62`.

### U09/U12 — correções derivadas de auditorias independentes — 2026-12-13

Confucius revisou U09:01–32: removi a repetição da ambiguidade de approval em itens alheios, especifiquei U09:24 e corrigi U09:31 de “cenário ausente” para “aceite/reconciliação incompletos”; acrescentei matriz proposta de critérios para U09:26–31 e relações por grupo §§03/04/05/06/11, todas `RELATED_NOT_EQUIVALENT` e `NOT_VERIFIED`. U09:10–16 continuam condicionais com inventário/autorização por perfil; a relação H11 não prova cada caso.

Averroes revisou U12:10–25: preservei `MERGE_DUPLICATE` e links inconsistentes apenas como dados brutos; as decisões efetivas mantêm U12:10–11 e :15–16 como verificações distintas candidatas; U12:13 paths Windows/Linux separada da condicionalidade de arquitetura em U12:14. Ambiguidades repetidas foram localizadas por linha. Nenhum merge, estado ou denominador foi alterado.

EVIDENCE: `docs/G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md` (U09:01–32; U12:01–25; seção adicional de cenários); reviewers Confucius the 2nd e Averroes the 2nd contra os JSONs, Plan Master e V3.2; resultados documentais somente, sem executar testes/security scenarios.

### H01–H18 e §15 — lacunas de evidência e cobertura de entrega — 2026-12-13

Fermat the 2nd confirmou que o ledger H não continha nenhum registro completo nos campos exigidos por §14 (comando, versão, SHA, ambiente, exit code, evidência redigida, esperado/observado), além de claims parciais sem caminho em H10/H14/H18. Acrescentei nota limitando essa afirmação aos documentos de rastreabilidade; citei testes específicos em H10/H18 e run+SHA em H14, com limites explícitos. H12 agora delimita os arquivos de backup/migração conhecidos. Status atuais não foram promovidos.

A inspeção de §15 apontou a necessidade de decompor os entregáveis. O crosswalk agora lista rastreabilidade de código/commits, artefato instalável, matriz de compatibilidade, documentação PT/EN e por host, evidências/relatório de segurança, benchmarks, migração/rollback e limitações/bloqueios. Todos permanecem `NOT_VERIFIED` até prova no artefato integrado.

EVIDENCE: auditoria read-only Fermat the 2nd; `docs/GOAL_V3.2_ADENDUM_TRACEABILITY.md` H10/H12/H14/H18 e nota §14; `docs/G00_V32_CLAUSE15_10_OF_10_DELIVERY_CROSSWALK_DRAFT.md` checklist; adendo §14 L45/§15 L48.

### Correções de follow-up — proporcionalidade U09:31 e classe U12:13 — 2026-12-13

Confucius observou que “sem retry até reconciliação autorizada” era mais restritivo que “sem retry cego”. Ajustei: não repetir/trocar runtime enquanto o efeito for incerto; permitir retry depois de reconciliação ou prova confiável de segurança/idempotência para o efeito sob a policy; acrescentei relação candidata §08. Averroes observou que a recomendação bruta `CONDITIONAL` em U12:13 divergia da obrigação literal; agora a interpretação especifica `DISTINCT_REQUIREMENT` apenas como disposition analítica candidata e preserva o rótulo raw no campo de recomendação. U12:14 segue condicionado a arquitetura/perfil. Sem aprovação de merge, status ou denominator.

EVIDENCE: follow-ups Confucius/Averroes; `docs/G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md:57,166,180` e U12:13; nenhum JSON-fonte alterado.

Fermat confirmou que a nota de evidência §14 é precisa e escopada aos documentos, H10/H12/H14/H18 têm evidências parciais com limites, e §15 tem checklist no seu crosswalk específico; nenhum H foi promovido. Por simetria, U12:14 explicita candidate class `CONDITIONAL` por perfil para x64/ARM64; U12:13 permanece candidate `DISTINCT_REQUIREMENT` para paths Windows/Linux. Ambas seguem `NOT_VERIFIED` e raw recommendations intactas.

EVIDENCE: follow-up Fermat/Averroes; docs citados acima; sem alteração de requisito/merge/denominador.

### Errata de colunas e paridade das recomendações dos lotes — 2026-12-13

Auditoria independente read-only apontou que esta página chamava as tabelas de “16 colunas”, embora os cabeçalhos correntes tenham 17: 16 campos-base e `independent_audit_recommendation`, consultivo. Corrigi esta descrição e a lista de pendências para separar o campo consultivo do schema-base.

Uma revalidação por schema confirmou os quatro JSONs de origem pelos SHA-256 registrados em `G00_ATOMIZATION_REPORT_PROVENANCE.md`. Foram conferidos 823 IDs-fonte contra as linhas primárias dos quatro drafts: nenhum ID ausente e zero divergências após normalizar os vocabulários conforme mapeamento documentado (`retain_distinct` → `DISTINCT_REQUIREMENT`; `aggregate` → `AGGREGATE_GATE`; rótulos equivalentes em caixa alta nos demais schemas). No primeiro lote, seis valores de `independent_audit_recommendation` não preservavam a recomendação original `CONDITIONAL`; corrigi G01:15, G02:10, U02:01, U05:08, U05:09 e U06:08. `record_class` continua distinto da recomendação, e os quatro inventários continuam drafts: esta paridade não aprova candidatos nem altera aplicabilidade, estado ou denominador.

EVIDENCE: revisões read-only Chandrasekhar e follow-ups -> erro 16/17 corrigido e script inspecionado sem achado material; `node scripts/verify-g00-atomization-parity.mjs <source-json-directory>` -> `G00_ATOMIZATION_PARITY=PASS source_ids=823 missing=0 unexpected=0 recommendation_mismatches=0 schemas=4`; caso negativo temporário substituiu G00:01 por G00:99 e foi rejeitado como origem ausente + ID inesperado. Limite: parser depende do formato de tabela Markdown atual, sem pipes literais dentro das células; o auditor não executou o script, portanto execução é evidência local. Roll-up inalterado: 0/54 aceitos, 23 parciais, 31 pendentes; denominador provisório; `NOT_RELEASE_READY`.

Paridade raw final do crosswalk restante U09/U10/U12: comparação Node do JSON e linhas Markdown confirmou 86 IDs únicos (32/29/25), todos presentes no JSON, tabela com 15 colunas e 0 divergências no campo fonte `recommended_disposition`. Resultado é preservação da auditoria, não aprovação de classes/merge.

EVIDENCE: Node inline parse+comparison -> `86 rows / 86 unique / all source IDs / raw recommendations preserved / errors=[]`; gates locais após update: release/public/diff-check PASS.

### Distribuição das recomendações raw dos quatro JSONs — 2026-12-15

Para tornar visível o que o 823-ID parity check realmente representa, contei os valores de disposition/recommendation originais em cada JSON fonte já verificado por SHA e conferido contra as linhas primárias dos quatro drafts:

| Lote | DISTINCT / retain_distinct | SUBCHECK | CONSTRAINT | CONDITIONAL | AGGREGATE | MERGE_DUPLICATE | NOT_VERIFIED | Total fonte |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| G00–G02/U01–U06 | 38 | 37 | 28 | 12 | 7 | 0 | 2 | 124 |
| G03–G05/U07–U12 | 76 | 123 | 24 | 36 | 3 | 9 | 0 | 271 |
| G06–G08/U13–U18 | 13 | 60 | 43 | 21 | 31 | 74 | 7 | 249 |
| G09–G11/U19–U24 | 40 | 83 | 16 | 31 | 5 | 4 | 0 | 179 |
| **Totais raw** | **167** | **303** | **111** | **100** | **46** | **87** | **9** | **823** |

Os seis acréscimos locais `V31:P:G00:22–27` não pertencem aos 823 registros JSON; nas linhas dos drafts são `record_class=SUBCHECK` e ficam registrados separadamente. A distribuição acima descreve apenas rótulos consultivos das auditorias fonte. Em particular, `DISTINCT_REQUIREMENT`/`retain_distinct` (167) **não significa** requisito aceito nem 167 como denominador; cada proposição ainda depende de texto-fonte, obrigatoriedade, aplicabilidade, aceite observável, overlap e evidência. `MERGE_DUPLICATE` (87) continua sem aprovação: nenhuma dessas recomendações foi aplicada como redução do denominador. `SUBCHECK`, `CONSTRAINT`, `CONDITIONAL`, `AGGREGATE_GATE` e `NOT_VERIFIED` igualmente não determinam inclusão/exclusão por rótulo. Sem mudança de status, requisito ou denominador.

EVIDENCE: JSONs `DZ23_AUDITORIA_ATOMIZACAO_{G00_G02_U01_U06,G03_G05_U07_U12,G06_G08_U13_U18,G09_G11_U19_U24}.json` sob `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs`; `node scripts/verify-g00-atomization-parity.mjs 'C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs'` -> `G00_ATOMIZATION_PARITY=PASS source_ids=823 missing=0 unexpected=0 recommendation_mismatches=0 schemas=4`; distribuição contada separadamente por campo raw de cada lote; totais conferidos aritmeticamente para 823. Execução documental somente, não freeze.

## Auditoria independente dos seis candidatos locais G00:22–27 — 2026-12-15

Uma revisão read-only independente sobre o SHA `bef9854ba881e3123d8bf75ad6665b07b92d1ad2` comparou os seis candidatos locais com `STATE/PLAN_MASTER_V3.1.txt`, `STATE/GOAL_MASTER_V3.1.txt` e `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`. Nenhum status/denominador foi promovido. A conferência local das fontes confirmou as correções abaixo:

- **G00:22:** a matriz é entrega nomeada do gate e já se sobrepõe a G00:18; cobertura/órfãos é método de reconciliação, não outro requisito funcional. O crosswalk agora cita também GOAL §§6/8 e V3.2 §13 para leitura dos requisitos por gate, estrutura `REQUIREMENTS` e matriz requisito→arquivo→teste→evidência→status. Referências §10/A/H são entradas de crosswalk, não novas fontes nem entradas automáticas do denominador.
- **G00:23:** origem/ID/estado/trilha de comando/SHA/data/artefato são campos normativos distribuídos por GOAL §§5/8 e V3.2 §13; a verificação bidirecional de órfãos é explicitamente apresentada como método do subcheck, relacionado a G00:18/22.
- **G00:24:** correção confirmada: critério não é enumerado na linha GOAL §5:22; sua inclusão na estrutura `REQUIREMENTS` é GOAL §8:35. A linha agora cita ambos e preserva a regra de `NOT_APPLICABLE` justificado/aprovado quando altera escopo.
- **G00:25:** GOAL §5:23–24 fundamenta limites numéricos, defaults, custo desconhecido, gasto sem autorização, tentativas e escalada. A linha foi reformulada como subcheck do gate G00, não requisito funcional independente.
- **G00:26:** a revisão independente alegou que GOAL §10:41–42 não cobria riscos/bloqueios; a inspeção direta discorda parcialmente: §10:41 pede riscos residuais no relatório final e §10:42 pede bloqueios externos com operação/responsável/ação mínima. As referências adicionais agora incluem GOAL §§5, 6 e 8 para risco por requisito, bloqueio apenas de dependentes afetados, continuidade do trabalho independente seguro e campos de `BLOCKERS`. Mitigação/retomada ampliada continua identificada como proposta, não obrigação textual demonstrada.
- **G00:27:** a revisão separa a auditoria do gate G00 da auditoria do SHA final/G11. A linha agora cita Plano G00, GOAL §§4/6/9 e V3.2 §7; identidade/runtime/modelo/evidência são rastreabilidade da revisão, não limiar de severidade inventado.

Conclusão do lote: G00:22–27 permanecem candidatos/subchecks `NOT_VERIFIED`, com sobreposições a resolver no crosswalk canônico; a matriz de origem não prova seis requisitos independentes. O denominador permanece provisório. A revisão avaliou apenas seis linhas/documentos e não substitui auditoria de todos os candidatos nem revisão independente do SHA final congelado.

EVIDENCE: relatório read-only do subagente Godel no SHA-base `bef9854ba881e3123d8bf75ad6665b07b92d1ad2`; conferência manual das referências em `STATE/PLAN_MASTER_V3.1.txt:17`, `STATE/GOAL_MASTER_V3.1.txt:18,22–24,28,35,38,41–42` e `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:24,42`; revisão pontual das cláusulas, sem alterações de estado. A revisão não executou testes de implementação.

## Follow-up independente do crosswalk de candidatos U09/U10/U12 — 2026-12-15

Auditoria read-only independente apontou que as citações compostas copiadas dos JSONs podem citar linhas de título: Plano U09/U10/U12 em 55/58/64 e V3.2 §§11/12 em 35/38. A coluna é proveniência bruta preservada; o texto normativo do Plano está em 56/59/65 e os corpos V3.2 relevantes estão em 18/21/24/30/36/39. Acrescentei uma nota explícita para impedir que linhas de título sejam usadas como evidência normativa e mantive o mapeamento por candidato aos corpos V3.2 `NOT_VERIFIED`.

A mesma revisão observou que A01→G00–G01 estava no crosswalk, mas não explícito na decomposição do pai. O pai G00 agora inclui inventário/comparação do baseline com o plugin de referência. A fonte não exige paridade npm/tag como critério de aceite; seus dados de baseline continuam coletados sem inventar esse critério. Para U09:02–09, a frase de “não contar por campo” foi retirada: os oito campos seguem candidatos, a independência do aceite precisa ser examinada e nenhum efeito sobre denominador/merge foi aplicado.

Essas alterações corrigem rastreabilidade e evitam exclusão antecipada; não constituem decisão final de atomização, aplicabilidade, implementação ou denominador. Todos os itens afetados seguem `NOT_VERIFIED` e G00 permanece aberto.

EVIDENCE: revisão read-only Avicenna (nenhuma edição/chamada externa); `STATE/PLAN_MASTER_V3.1.txt:56,59,65`; `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:18,21,24,30,36,39,42,51`; crosswalk atualizado `docs/G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md`; nenhum status funcional promovido.


### Follow-up adversarial — critérios U09 e reconciliação antes de retry — 2026-12-15

Tesla revisou U09:01–25 e Hypatia U09:26–32 em modo read-only. Completei critérios propostos para registry/campos, capabilities condicionais, portabilidade versus tradução, privilégios, allowlist/integridade/dependências/egress, approval vinculado à chamada e tratamento de saída de tool. U09:26–30 e U09:32 ficam claramente como cenários/limites obrigatórios nos perfis aplicáveis, sem contagem automática como funcionalidades independentes.

Corrigi U09:31: reconciliação do efeito ocorre antes de qualquer decisão de retry. Só uma reconciliação que prove não aplicação, junto com falha transitória e policy permissiva, torna retry elegível. Efeito aplicado ou ainda incerto impede retry e troca automática de runtime. Idempotência isolada não substitui reconciliação. U09:32 esclarece que Docker não é proibido em geral: o limite é não usar `--privileged` nem expor socket do daemon ao workload como sandbox.

EVIDENCE: parecer read-only Tesla e Hypatia; Plano `STATE/PLAN_MASTER_V3.1.txt:56`; Adendo `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:21,27,36`; diff em `docs/G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md`. Revisão documental apenas; nenhum cenário foi executado, nenhum requisito promovido, denominador/percentual permanecem inalterados.


### A01 baseline read-only — referência e fronteiras de paridade — 2026-12-15

Fixei a comparação no snapshot upstream `openai/codex-plugin-cc@db52e28f4d9ded852ab3942cea316258ae4ef346`. README descreve plugin Claude Code que usa Codex local. Mapeei review normal/adversarial, rescue, lifecycle de jobs, transfer, setup/gate e arquitetura contra os contratos MCP atuais do DZ23. Separei `delegate`/swarm de execução de CLI como agente e `handoff_export` de import nativo; registros atuais ainda dizem todos `agent_task_adapter=false`. Licença/manifesto e requisitos de runtime foram registrados sem inferir permissão de cópia ou julgamento de superioridade.

O baseline é análise estática de uma versão fixada; não é execução de ambos os produtos, teste comparativo nem decisão de feature parity. Benchmark fica A08/H16. Nenhum requisito ou status promovido.

EVIDENCE: `docs/GOAL_V3.2_A_H_CROSSWALK_DRAFT.md` subseção A01; fontes upstream README/package/commit no SHA fixado; fontes DZ23 `src/tools.js`, `src/cli-providers.js`, `src/cli.js`, `docs/GOAL_PROGRESS_STATUS.md`.
