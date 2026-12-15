# V3.2 §07 — orquestração multiagente e especialistas (rascunho G00)

Status: **crosswalk analítico; nenhum vínculo fecha requisito ou prova integração em runtime**. Os candidatos V3.1 abaixo foram conferidos como IDs existentes nos inventários atomizados. Relação temática não é equivalência, e papel configurado não prova agente disponível ou independente.

## Fontes

- `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, §07, linhas 23–24.
- `STATE/PLAN_MASTER_V3.1.txt`: U03 linha 38; U04 linha 41; G07 linha 24; U06 linha 47; U07 linha 50; U08 linha 53; U17 linha 79; U21 linha 88.
- Inventários candidatos G00: `G00_ATOMS_G00_G02_U01_U06_DRAFT.md`, `G00_ATOMS_G03_G05_U07_U12_DRAFT.md`, `G00_ATOMS_G06_G08_U13_U18_DRAFT.md`, `G00_ATOMS_G09_G11_U19_U24_DRAFT.md`.

## Crosswalk por obrigação

| Obrigação §07 | Candidatos V3.1 relacionados | Delta/limite | Aceite e prova propostos | Estado |
|---|---|---|---|---|
| Um proprietário de missão com lease/fencing; harness ou DZ23 pode coordenar | `V31:P:U04:01–08`; `V31:P:U03:01–05`; `V31:P:U17:01–06` | Papéis possíveis de host/motor e autoridade da missão são relacionados; não provam uma única autoridade em execução distribuída nem fencing de todas as mutações. | Executar dois controladores concorrentes e takeover; provar um proprietário ativo, epoch monotônico e rejeição de toda escrita obsoleta em stores e dispatch. | NOT_VERIFIED |
| DAG, dependências, recursos, prioridade, concorrência, conflitos, limites por runtime e cancelamento propagado | `V31:P:U17:07–15`; `V31:P:U21:06–14`; `V31:P:U06:12.d` (somente teste de limite de profundidade) | U06:12.d prova só o cenário de limite de profundidade; não declara scheduler/DAG, dependências, recursos, concorrência, conflitos ou cancelamento. U17/U21 são relações candidatas, não evidência de implementação nem cobertura completa. | Testar grafo com dependências, recursos incompatíveis e conflito de escrita; conferir concorrência máxima, política de prioridade/fairness definida, parada de descendentes e ausência de execução de nós bloqueados. | NOT_VERIFIED |
| Papéis especialistas e arsenal DZ23 autorizado com capacidades inventariadas | `V31:P:U06:01–06,08–11,13`; `V31:P:G07:01–05`; `V31:P:U07:01–08` | U06:12 é a lista de casos negativos e não acrescenta aceite de inventário/papéis. Manifesto de agente, capacidades e routing relacionam-se; o catálogo existente precisa ser descoberto, deduplicado com evidência e validado quanto a licença/origem. Não fabricar agentes para cumprir papéis. | Inventariar agentes instalados com identidade/runtime/modelo/versão/licença/capabilities observados; teste de descoberta e falha; só anunciar papel quando houver executor disponível e adequado. | NOT_VERIFIED |
| Identidade real, competência, qualidade observada, contexto, disponibilidade, custo e risco no roteamento | `V31:P:G07:06–16`; `V31:P:U07:09–18`; `V31:P:U08:01–12`; `V31:P:U17:16–21` | Roteamento por modelos/provedores não implica roteamento de agentes/runtime por desempenho observado; evitar alias, qualidade presumida e vazamento de contexto. | Reproduzir seleção com capabilities e limites; demonstrar exclusão por política/privacidade/custo/quota e registrar `routing_explain` sanitizado, origem dos dados e fallback permitido. | NOT_VERIFIED |
| Paralelizar só tarefas independentes; serializar integração sob conflito | `V31:P:G07:17–20`; `V31:P:U17:22–25`; `V31:P:U21:08–11` | U06:12 testa indisponibilidade/schema/autoridade/profundidade e não declara paralelismo ou integração serial. Os demais IDs são candidatos; workers concorrentes não provam isolamento de arquivos, detecção de conflito nem integração serial segura. | Rodar tarefas independentes em paralelo; criar conflito concorrente no mesmo arquivo e provar detecção/revisão, integração serial e preservação de mudanças válidas. | NOT_VERIFIED |
| Auditor distinto do executor; limitação declarada se independência não for possível; consenso não substitui testes | `V31:P:G07:08–16,21–22`; `V31:P:U21:01–04` | U06:12 é uma lista de testes negativos, não requisito de auditor independente. Papel “auditor” configurado ou modelo diferente não prova principal/revisão independente. Métricas de consenso não demonstram correção. | Injetar defeito conhecido; verificar que executor não pode aprovar a própria alteração, registrar identidades, evidência e base SHA, e que testes/gates seguem necessários. Se não houver independência, resultado deve declarar essa limitação. | NOT_VERIFIED |
| Debate limitado por rodada e convergência baseada em evidência | `V31:P:G07:10–16`; `V31:P:U17:19–21` | U06 não especifica debate nem convergência; revisão multiagente não define sozinha limite, critério de parada nem qualidade de evidência. | Fixar limite de rodadas e orçamento antes de iniciar; executar desacordo/saída inválida/agente indisponível; parar no limite com decisão e divergências rastreáveis, sem consenso forçado. | NOT_VERIFIED |
| Prevenir delegação recursiva/ciclos e impor ancestry, depth, fan-out e orçamento compartilhado | `V31:P:U06:12.d` (somente teste de limite de profundidade); `V31:P:U08:19–20`; `V31:P:U17:10–18`; `V31:P:U21:09–14` | U06:12.d cobre só a condição de profundidade testada; não há nele aceite de ancestry, fan-out, orçamento compartilhado ou prevenção de ciclos. U08:19–20 relaciona custo autorizado, mas não prova orçamento compartilhado; demais relações continuam candidatas e NOT_VERIFIED. | Simular ciclo host→DZ23→mesmo host, depth/fan-out máximo e duas delegações concorrentes; provar bloqueio server-side, orçamento compartilhado sem reset e trilha ancestry persistida. | NOT_VERIFIED |
| Percentuais fixos de delegação não devem substituir roteamento por evidência/capacidade | Nenhum candidato V3.1 específico identificado | A cláusula V3.2 §07 linha 24 proíbe percentuais fixos artificiais. Os candidatos de routing existentes descrevem capacidades/políticas/orçamento, mas não identificam explicitamente essa restrição. Não inferir equivalência nem criar átomo V3.1 sem fonte. | Inspecionar configuração e código de decisão; variar capacidade, elegibilidade e disponibilidade; provar que a delegação não força quotas percentuais sem fundamento e que a justificativa é explicável. | NOT_VERIFIED |

## Matriz de verificação proposta

| Cenário | Evidência necessária |
|---|---|
| Executor e auditor iguais ou identidade ausente | Rejeição ou declaração explícita de revisão não independente; nunca contar como auditoria independente. |
| DAG com dependência, disputa de recurso e conflito de arquivo | Ordem/concurrency observadas, bloqueios corretos, cancelamento propagado e nenhum merge silencioso. |
| Agente ausente, indisponível ou resposta inválida | Erro tipado/alternativa permitida; sem fingir execução, sem ignorar gate e sem escalar fora de orçamento. |
| Ciclo, ancestry repetida, depth/fan-out excedidos | Dispatch negado no broker/orquestrador; orçamento restante e causa apresentados. |
| Roteamento para candidato inelegível | Bloqueio por política, privacidade, capacidade, disponibilidade, custo/quota ou risco; sem envio de contexto ao destino. |
| Debate sem convergência | Parada no limite previamente definido e registro do desacordo/evidência; não usar consenso como teste. |

## Decisões pendentes

- Definir identidade verificável de agente/principal e condição operacional de independência entre executor, auditor e integrador.
- Inventariar o arsenal realmente disponível, licenças, capacidades e limites; nenhum nome ou papel neste documento declara disponibilidade.
- Harmonizar o DAG V3.2 com estados, leases e reconciliação durável V3.1 sem duplicar autoridade nem prometer exactly-once externo.
- Definir política de scheduler para prioridade/fairness, conflitos e cancelamento por runtime, e medir limites antes de anunciá-los.
- Resolver ciclo cross-harness e orçamento compartilhado com testes de falha/concor­rência, inclusive chamadas encadeadas.

Os IDs deste crosswalk são apenas candidatos presentes nos drafts. Nenhuma linha altera matriz, estado, denominador, compatibilidade ou release. Implementação e evidência de runtime permanecem `NOT_VERIFIED`.

EVIDENCE: V3.2 §07 linhas 23–24 comparadas às linhas indicadas do Plano V3.1; IDs candidatos conferidos nos quatro inventários G00. Esta análise não executa provider nem fecha requisito.
