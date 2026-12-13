# V3.2 §04 — matriz de compatibilidade e integração (rascunho G00)

Status: **crosswalk candidato, não matriz real de compatibilidade nem aceite de suporte**. O capítulo V3.2 §04 amplia e diferencia eixos/estados do U02 V3.1. Os IDs abaixo são referências para reconciliar a obrigação, não prova de integração. Cada combinação e capacidade segue `NOT_VERIFIED` até existir evidência do runtime/host/provider indicado.

## Fontes

- Adendo versionado: `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, §04, linha 15.
- Plano Master V3.1, §4 U02, linha 35; inventário candidato `docs/G00_ATOMS_G00_G02_U01_U06_DRAFT.md`.
- Inventário candidato de providers `docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md`, U07:01–12 e U07:26–30.

## Relação entre requisitos/candidatos

| Delta V3.2 §04 | ID(s) candidato(s) V3.1 | Relação observada | Lacuna específica | Critério de aceite candidato | Teste/evidência candidato | Estado |
|---|---|---|---|---|---|---|
| Hosts/runtime P0: Claude Code, Codex, Gemini CLI, Qwen Code | V31:P:U02:01,08,14 | Parcial | U02 lista alvos de harness/clientes; não separa host de runtime nem estabelece a prioridade P0 do §04. Qwen Code não é nomeado em U02:01; U02:08 exige um terceiro cliente, sem especificar que seja Qwen. | Registrar host e runtime em eixos separados; para cada perfil obrigatório, declarar instalação, autenticação e capacidades efetivamente testadas. Nenhuma listagem implica suporte. | Executar instalação/handshake/inferência/fluxos obrigatórios em cada combinação real; registrar versão, OS, transporte, comando, resultado e SHA. | NOT_VERIFIED |
| Targets P1: OpenCode, Cursor, Cline, Roo Code, Copilot, Hermes, OpenBot | V31:P:U02:01,14 | Parcial | Alguns estão nomeados em U02:01; Hermes/OpenBot e novos targets não aparecem individualmente. “Outros clientes MCP” não prova compatibilidade. | Registrar cada target individualmente com status por operação e justificar escopo anunciado; não herdar status de outro cliente. | Probe/smoke por cliente e operação quando disponível. Classificação como `BLOCKED_EXTERNAL` depende de uma definição aprovada; até lá, qualquer predicado adicional é proposta deste draft. | NOT_VERIFIED |
| Model providers, preservação dos existentes e endpoints compatíveis | V31:P:U07:01–12,26–30; V31:P:U02:02–04 | relacionada | U07 separa harness/provider/model/conta. A lista V3.1 inclui Grok e Qwen; a lista V3.2 inclui Groq e Alibaba/Qwen. A diferença textual Grok/Groq precisa ser resolvida como inventário/escopo, sem presumir equivalência; V3.2 também exige não remover providers atuais. U07:02–10 condiciona alvos a acesso; U07:11–12 trata APIs/protocolos; U07:26–28 especifica gates condicionais de integração real, fallback e servidor local; U07:29–30 mantém bloqueio quando há dependência externa e veda anunciar integração só pela existência de classe/configuração. | Inventário provider×modelo×conta, status e capacidades; explicitar a reconciliação Grok/Groq e preservar os providers existentes conforme decisão de escopo; marcar endpoint compatível só após contrato/inferência real. | Testar autenticação/inferência/streaming/cancelamento/erros/quota conforme perfil; registrar modelo e provider realmente invocados sem revelar credencial. | NOT_VERIFIED |
| Matriz por combinação host/runtime e capacidades | V31:P:U02:02–05,11 | relacionada | U02 já exige versão/OS/instalação/transporte/auth/tools/recursos/prompts/cancelamento; V3.2 explicita runtime e acrescenta read-only, patch, testes, streaming, background, resume, import/export, custo e plataforma, por combinação. | Uma linha independente para host×runtime×OS/transporte×operação/capability; sem herdar resultado de outra combinação; status e evidência por linha. | Tabela de conformance; cada status `VERIFIED_REAL` precisa execução real repetível, `FIXTURE_ONLY` fica restrito a fixture, e resultados não suportados/ausentes não viram sucesso. | NOT_VERIFIED |
| Vocabulário de compatibilidade | V31:P:U02:06 | Conflito semântico de enums | V3.1: `VERIFIED_NATIVE`, `VERIFIED_MCP`, `VERIFIED_ADAPTER`, `UNSUPPORTED`, `NOT_VERIFIED`; V3.2: `VERIFIED_REAL`, `FIXTURE_ONLY`, `UNSUPPORTED`, `BLOCKED_EXTERNAL`, `NOT_IMPLEMENTED`. Não são enums intercambiáveis. | Aprovar schema/versionamento e tabela formal de transição; não converter `NOT_VERIFIED` em `NOT_IMPLEMENTED` nem `VERIFIED_*` em `VERIFIED_REAL` sem critérios. | Schema validation e migration fixtures cobrindo cada valor, status antigo/desconhecido, export/import e impossibilidade de promover fixture a real. | NOT_VERIFIED |
| Evidência e alegações de suporte oficial | V31:P:U02:07,09 | sobreposição direta parcial | U02 pede comando, versão e evidência; V3.2 exige documentação oficial das flags e proíbe inferir parceria/suporte oficial. | Toda célula verificada aponta comando/docs oficiais, versão e evidência reproduzível; afirmação oficial só com fonte oficial explícita. | Auditoria de amostra de linhas e links de fabricante; detectar flags inventadas e claims sem fonte. | NOT_VERIFIED |
| Não automatizar login/contornar quota; interfaces autorizadas | V31:P:U02:13; V31:P:U07:23–25 | relacionada | U02 já proíbe automação de sessão autenticada sem autorização; U07:23–25 trata das restrições aplicáveis a integrações/cookies/quota. V3.2 exige interfaces não interativas/SDK/app-server suportadas e veda cookie extraction/quota bypass. | Adapters usam apenas interfaces documentadas/autorizadas; fluxo de autenticação não lê cookies ou segredos de sessão; quota é respeitada. | Inspeção de dependências/commands e testes negativos para sessão sem autorização, cookies e rate limits; nenhum teste pode usar credenciais reais em fixtures. | NOT_VERIFIED |

## Semântica recomendada dos estados (proposta; requer aprovação)

| Estado V3.2 | Significado mínimo proposto | Regra de evidência | Relação V3.1; migração |
|---|---|---|---|
| `VERIFIED_REAL` | operação executada no host/runtime/provider real indicado, no ambiente/versão da linha | comando, versões, plataforma, SHA, resultado/artefato redigido e data; fixtures não bastam | pode derivar de `VERIFIED_NATIVE/MCP/ADAPTER` apenas se satisfaz a evidência real e o mesmo escopo; de outro modo não promover |
| `FIXTURE_ONLY` | contrato/teste passou exclusivamente com mock, fixture ou simulador | identificar fixture e resultado; não implica capacidade disponível em runtime real | sem equivalente V3.1 explícito; estado novo necessário |
| `UNSUPPORTED` | decisão explícita de não suportar a combinação/operação | rationale de produto/perfil e limite documentado | compatível só com a intenção explícita de `UNSUPPORTED` V3.1, sujeito a mesmo escopo |
| `BLOCKED_EXTERNAL` | definição proposta: implementação/verificação depende de recurso externo indisponível (credencial autorizada, licença, hardware, serviço); predicado ainda requer aprovação normativa | regra proposta: evidência do bloqueio, dependência, responsável e ação mínima; ausência de tentativa não basta. Não classificar com este predicado até a definição ser aprovada | V3.1 `NOT_VERIFIED` não promove automaticamente; requer decisão de transição e evidência |
| `NOT_IMPLEMENTED` | capacidade ainda não existe no código/artefato avaliado | inventário/revisão de código e versão/escopo avaliados | diferente de `NOT_VERIFIED`, que expressa falta de evidência conclusiva |

Estas definições e predicados são recomendações do crosswalk, não decisão do dono nem enum integrado. Em particular, a condição para atribuir `BLOCKED_EXTERNAL` continua proposta e não deve ser apresentada como regra já aprovada.

## Gates que seguem abertos

1. Definir universo de hosts/runtimes/providers obrigatórios por perfil, incluindo se Qwen Code é P0, e a autoridade que aprova a matriz.
2. Resolver a incompatibilidade entre enums sem transformar ausência de evidência em suporte/não implementação.
3. Especificar operações, plataforma/transporte e evidência necessária em cada célula; diferenciar execução real de fixture.
4. Produzir resultados de integração real, comparáveis por versão e SHA; registrar `BLOCKED_EXTERNAL` com prova e owner quando for o caso.
5. Auditar claims, flags CLI e suporte oficial contra documentação primária do respectivo host/provider.

EVIDENCE: U02 candidate IDs V31:P:U02:01–14 e U07:01–12, U07:23–30 conferidos nos drafts; texto literal V3.1 §4 U02/U07 e V3.2 §04 comparados. Esta matriz é análise documental; não executou cliente/provider real e não prova compatibilidade.
