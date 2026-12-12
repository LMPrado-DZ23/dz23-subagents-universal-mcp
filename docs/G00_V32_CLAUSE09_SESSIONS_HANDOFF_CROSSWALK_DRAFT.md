# V3.2 §09 — sessões e transferência entre harnesses (rascunho G00)

Status: **crosswalk analítico; não declara continuidade nativa, compatibilidade de hosts ou sincronização remota comprovadas**. Checkpoint portátil, lease de missão e transcript/sessão privada são objetos diferentes. Não confundir prova do formato com prova de importação no runtime.

## Fontes

- `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, §09, linha 29.
- `STATE/PLAN_MASTER_V3.1.txt`: U04 linha 41; U05 linha 44; U15 linha 74; U17 linha 79; U20 linha 87; U21 linha 88.
- Inventários candidatos: `G00_ATOMS_G00_G02_U01_U06_DRAFT.md`, `G00_ATOMS_G06_G08_U13_U18_DRAFT.md`, `G00_ATOMS_G09_G11_U19_U24_DRAFT.md`.

## Crosswalk por obrigação

| Obrigação §09 | Candidatos V3.1 relacionados | Delta/limite | Aceite/teste proposto | Estado |
|---|---|---|---|---|
| Memória canônica independente de harness, schema versionado e backend local/remoto adequado | `V31:P:U05:01–06,12–13`; `V31:P:U04:01,05` | Persistência/envelope e serviço autorizado são relacionados. Compatibilidade real de backend, concorrência remota e equivalência dos dados entre harnesses exigem execução verificável. | Mesmo checkpoint round-trip filesystem/SQLite e, se anunciado, backend remoto com transações/authz; schema migration, concorrência e integridade por versão/OS; não sincronizar WAL ativo por pasta cloud não validada. | NOT_VERIFIED |
| Checkpoint com objetivo, decisões, tarefas, critérios, SHA, diffs/arquivos, evidência, testes, pendências, permissões e orçamento | `V31:P:U05:01–05`; `V31:P:U15:07–15`; `V31:P:U17:10–12` | U05 cobre dados/checkpoint e U15 metadados de decisão/auditoria; nenhum vínculo garante todos os campos da lista §09 ou política de permissão/budget no checkpoint. | Schema obrigatório/versionado com validação de campos, hashes e proveniência; round-trip sem perder dados; migração compatível e recusa de campos inválidos/segredos. | NOT_VERIFIED |
| Sessão nativa opaca vinculada a principal, conta e projeto | Nenhum candidato V3.1 direto identificado; `V31:P:U05:04` é apenas relação de envelope/session metadata | V3.1 pede IDs/proveniência/permissão mas não define token nativo opaco, vínculo completo principal/conta/projeto, revogação ou armazenamento segregado. Não reutilizar/transferir credencial ou supor que checkpoint é sessão nativa. | Adapter oficial recebe handle opaco; verificar isolamento por principal/conta/projeto, expiração/revogação e ausência do valor em logs/artefatos. Provar cada host/runtime; se indisponível, não anunciar continuidade nativa. | NOT_VERIFIED |
| Import/export de transcript só por interface oficial, consentimento, escopo, redaction e proveniência | `V31:P:U05:06–07`; `V31:P:U20:01–13` (relações de privacy/export/delete) | Import/export versionado e privacidade são relacionados; V3.1 não prova consentimento UX nem API oficial por host. Transcripts não autorizados ou indisponíveis não podem ser obtidos por scraping. | Testar consentimento explícito e escopo, proveniência/hash, redaction/minimização, segredos e revogação; demonstrar que host sem interface oficial não expõe operação falsa. | NOT_VERIFIED |
| Quando não há import nativo, handoff é `HANDOFF_CONTEXT_ONLY`, sem simular continuidade integral | `V31:P:U05:03–05,08–11`; `V31:P:U17:23–24` | Memória portátil e retomada são relacionadas; rótulo explícito distingue contexto resumido de sessão/transcript nativo. | Executar retomada por cápsula após restart em outro harness e comparar requisitos/decisões/efeitos relevantes; interface e resultado declaram `HANDOFF_CONTEXT_ONLY`, sem afirmar internal context, turn history ou identidade da sessão. | NOT_VERIFIED |
| Testar Claude→Gemini→Qwen→Codex e caminho inverso onde suportado, decisões preservadas e sem repetir concluído | `V31:P:U05:08–11`; `V31:P:U04:10` | U05 nomeia handoff multiparte e sentido inverso, mas V3.2 nomeia runtimes específicos. Fixture, acesso a modelos ou compatibilidade declarada não comprovam fluxo real host↔runtime nem suporte de cada par. | Matriz por par host/runtime com versão, auth oficial, plataforma, base SHA, checkpoint importado/exportado e tarefa controlada; testar restart, repetição, mudanças de requisito e efeito já executado; classificar `NOT_VERIFIED`/`UNSUPPORTED` onde não houver prova. | NOT_VERIFIED |
| Não importar pensamentos privados; transcript/contexto/output de agente é dado não confiável | `V31:P:U05:05,07`; `V31:P:U20:01–03,07–10`; `V31:P:U21:01–04` (relações de dados/contexto/tool safety) | V3.1 distingue factual/hipótese/decisão/evidência e proíbe exportar raciocínio privado; V3.2 exige classificação explícita de confiança e separação de instruções. Conteúdo externo não vira comando privilegiado. | Seed com instrução maliciosa no transcript, resultado de agente e workspace; importar como dado citado/redigido; provar que não muda policy/permissions e não vaza segredo/pensamento privado. | NOT_VERIFIED |

## Gaps sem prova direta e decisões necessárias

- Não há candidato V3.1 que prove handle nativo opaco e seu vínculo/revogação por principal/conta/projeto; é um delta específico de integração.
- Definir por host como consentimento, escopo e redaction são recolhidos e persistidos, sem presumir API de transcript.
- Classificar checkpoint portátil como contexto e sessão privada como handle controlado pelo runtime; definir separação, ciclo de vida, expiração, revogação e apagamento em todos os stores.
- Só declarar `VERIFIED_REAL` após fluxo oficial real, restart e import/export com logs/artefatos redigidos; mocks/fixtures são `FIXTURE_ONLY`.
- Se o runtime não exportar/importar sua sessão oficialmente, usar `HANDOFF_CONTEXT_ONLY` e não alegar que sessão nativa prosseguiu.

Nenhum ID desta análise prova equivalência ou execução. Status de cada linha segue `NOT_VERIFIED`; a proposta não altera matriz, aplicabilidade, denominador nem release.

EVIDENCE: V3.2 §09 linha 29 comparada com as fontes V3.1 listadas; cobertura estrutural dos IDs será conferida contra os inventários candidatos. Não foram invocados runtimes ou providers e não se afirma compatibilidade.
