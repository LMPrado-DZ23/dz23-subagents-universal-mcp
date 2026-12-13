# Relações candidatas G08↔U09/U10/U21 — rascunho de crosswalk

Status: **triagem read-only; nenhuma recomendação MERGE_DUPLICATE aprovada**. O relatório aponta genericamente G08 para U09/U10/U21 e V3.2 §06. A tabela propõe destinos candidatos somente para ajudar a comparação; link de grupo não prova identidade, e os IDs/obrigações originais devem permanecer.

## Regra de classificação

- `DIRECT_TERM`: mesmo termo/dimensão explícita; ainda requer comparar o objeto e o aceite.
- `RELATED_NOT_EQUIVALENT`: área relacionada, mas objetivos/escopo/condições podem divergir.
- `NO_TARGET_IDENTIFIED`: os alvos normativos nomeados não fornecem um átomo específico defensável.
- Todas as propostas permanecem `NOT_VERIFIED`; nenhum denominador muda.

## 17 candidatos G08 com recomendação MERGE_DUPLICATE

| Origem | Proposta G08 | Alvo(s) U candidato(s) | Tipo de relação | Justificativa/risco | Próxima verificação |
|---|---|---|---|---|---|
| V31:P:G08:01 | inventariar arsenal DZ23 | V31:P:U09:01 | RELATED_NOT_EQUIVALENT | Inventário do arsenal pode ser evidência para registry, mas um inventário é mais amplo que a obrigação do registry de tools. | Comparar escopo de inventário, registro persistido e critério de cobertura. |
| V31:P:G08:02 | ferramentas existentes | V31:P:U09:01; V31:P:U09:10–16 | RELATED_NOT_EQUIVALENT | Ferramentas existentes podem alimentar registry/adapters; U09:10–16 são condicionais a disponibilidade/autorização/capacidade. | Definir inventário da base e perfil aplicável; provar quais adaptadores estão suportados. |
| V31:P:G08:03 | validar licença | V31:P:U19:16 (fora do escopo de destinos U09/U10/U21) | RELATED_NOT_EQUIVALENT | U19:16 exige inventariar licenças do arsenal DZ23; relaciona-se à validação, mas inventário de licenças e gate de validação/compatibilidade não são automaticamente a mesma obrigação. | Comparar política de validação, lista de componentes/arsenal, aceite e supply-chain G10/§10; preservar ambos até provar identidade. |
| V31:P:G08:04 | validar capacidade antes de incorporar | V31:P:U09:02–09 | RELATED_NOT_EQUIVALENT | Campos de registry descrevem schema/efeitos/permissões/risco/timeout/idempotência; validar capacidade de integração não é necessariamente o mesmo comportamento. | Comparar contrato de capability discovery e critério de integração real. |
| V31:P:G08:05 | patch/worktree isolados | V31:P:U21:04 | RELATED_NOT_EQUIVALENT | Isolamento de alteração no repo pode ser diferente de isolamento de processo de ferramenta. | Definir limites do workspace versus OS/processo e testar cada fronteira. |
| V31:P:G08:06 | diff | nenhum U09/U10/U21 específico | NO_TARGET_IDENTIFIED | A revisão de diff pode pertencer ao workflow de execução/revisão, sem átomo equivalente nomeado nos U alvos. | Conferir GOAL e §10; não contar simples menção a revisão como o mesmo aceite. |
| V31:P:G08:07 | paths permitidos | V31:P:U09:20; V31:P:U21:03 | RELATED_NOT_EQUIVALENT | Allowlist de registry e validação server-side podem cobrir caminhos, mas são controles com fronteiras distintas. | Comparar resolução canônica, enforcement no servidor e identidade usada. |
| V31:P:G08:08 | proteção de symlink | V31:P:U09:30; V31:P:U10:19; V31:P:U21:04 | RELATED_NOT_EQUIVALENT | U10:19 cita symlink no threat model, mas nomear a ameaça não prova prevenção; path traversal e isolamento de processo também são controles relacionados, sem prova de segurança de handles/links. | Definir adversário e plataforma; exigir teste de corrida/link por filesystem e separar threat model de enforcement. |
| V31:P:G08:09 | proteção de submodule | V31:P:U09:21; V31:P:U21:04 | RELATED_NOT_EQUIVALENT | Integridade de dependências ou isolamento podem relacionar-se, mas não garantem submodule seguro. | Comparar política de origem/commit, checkout e limites do workspace. |
| V31:P:G08:10 | limites | V31:P:U09:08; V31:P:U21:06–07 | RELATED_NOT_EQUIVALENT | Timeout e limites de recursão/fan-out são dimensões específicas; “limites” de G08 inclui CPU/memória/processos/tempo. | Construir matriz limite×camada×unidade e manter cada obrigação distinta quando o resultado difere. |
| V31:P:G08:11 | rollback | nenhum U09/U10/U21 específico | NO_TARGET_IDENTIFIED | Rollback de patch/integração pode ter semântica diferente de operação de tool ou autorização. | Mapear contra G04/G09/U23 e §10 sem fundir por associação. |
| V31:P:G08:24 | injection | V31:P:U09:28; V31:P:U10:14; V31:P:U21:11 | RELATED_NOT_EQUIVALENT | Prompt injection no U09, tool poisoning no threat model U10 e instruções em documentos no U21 são superfícies relacionadas, não cobertura integral de injeção em workspace/tool. | Definir superfície, payload e controles por fronteira; traçar regressões separadas. |
| V31:P:G08:25 | rede | V31:P:U09:23; V31:P:U10:18 | RELATED_NOT_EQUIVALENT | Egress/allowlist de ferramenta e SSRF no threat model relacionam-se a rede negada por padrão, mas são controles/cenários distintos; perfis e destino da rede importam. | Inventariar direção, DNS, origem, perfil, enforcement e cenários de bloqueio/SSRF. |
| V31:P:G08:26 | timeout | V31:P:U09:08 | DIRECT_TERM | Ambos nomeiam timeout, mas timeout de tool pode diferir de deadline do worker/processo. | Fixar unidade, camada, cancelamento, efeito incerto e teste de timeout por fronteira. |
| V31:P:G08:27 | ausência de efeito no original | V31:P:U21:04 | RELATED_NOT_EQUIVALENT | Isolamento de processo não prova ausência de alteração ao repositório original. | Teste diferencial do workspace original, incluindo falha e rollback. |
| V31:P:G08:28 | operações permitidas funcionam | nenhum U09/U10/U21 específico | NO_TARGET_IDENTIFIED | É critério do gate G08, não uma capability U isolada identificada. | Definir matriz de allow/deny e vínculo com cada ferramenta e perfil. |
| V31:P:G08:29 | proibidas falham fechadas | V31:P:U10:28; V31:P:U21:14; V31:P:U09:25 | RELATED_NOT_EQUIVALENT | Fail-closed sem enforcement, negar ação sem enforcement e não executar saída automaticamente são controles diferentes. | Mapear cada negação, enforcement e principal; testar cada caso separadamente. |

## Resultado desta triagem

- O relatório marca 17 IDs G08 como `MERGE_DUPLICATE`; esta tabela apresenta os 17 itens individualmente, não 17 links wildcard. Quatro não têm alvo candidato específico em U09/U10/U21, um tem match de termo timeout, e doze têm relações temáticas que não podem ser promovidas a equivalência com a evidência atual. G08:03 também se relaciona a U19:16, fora do conjunto de destinos focal deste quadro.
- O V3.2 §06 aparece como dimensão de rastreabilidade suplementar, não como coluna inferida da recomendação do auditor. Seu crosswalk por obrigação e IDs candidatos está em `G00_V32_CLAUSE06_EXECUTION_WORKSPACE_CROSSWALK_DRAFT.md`: perfis e write scope em G08:05–07/11; execução isolada, controles de rede/host/recursos e efeitos em G08:12–21/24–29. Esses destinos são temáticos e todos permanecem `NOT_VERIFIED`; o vínculo não prova equivalência nem implementação.
- A classificação é orientativa e pode ser refutada pelo confronto literal das cláusulas V3.1/V3.2 e dos critérios finais. IDs originais preservados; nenhum merge efetivado.
- Risco maior: tratar nomes parecidos como autorização para apagar barreiras distintas (ex.: sandbox/worktree, path traversal/symlink, timeout de tool/processo, restrições de rede/egress).

## Revisão read-only independente — 2026-12-13

A revisão apontou (a) confusão entre 17 IDs individuais e links wildcard, corrigida no título e no resumo; (b) falta do destino U19:16 para a obrigação de licenças em G08:03, agora registrado como relação temática fora do conjunto U09/U10/U21; e (c) ausência de destinos V3.2 §06 na tabela temática, corrigida por referência explícita aos IDs e perfis em `G00_V32_CLAUSE06_EXECUTION_WORKSPACE_CROSSWALK_DRAFT.md`. Nenhum vínculo foi promovido a equivalência ou implementação; permanece `NOT_VERIFIED`.

EVIDENCE: `docs/G00_ATOMIZATION_REPORT_PROVENANCE.md` -> relatório externo `DZ23_AUDITORIA_ATOMIZACAO_G06_G08_U13_U18.json`, SHA-256 `356f82159aca989c92d188875c98d92b9e237ab3a1c83fb58406f195bd77d8c7`, 17 IDs G08 `MERGE_DUPLICATE`; `G00_ATOMS_G09_G11_U19_U24_DRAFT.md` -> U19:16 (licenças do arsenal); `G00_V32_CLAUSE06_EXECUTION_WORKSPACE_CROSSWALK_DRAFT.md` -> destinos candidatos por perfil/obrigação; Plan Master §3 G08 (linha 25), §4 U09/U10, §5 U19/U21 e V3.2 §06. Não se assume equivalência nem promoção; tudo permanece `NOT_VERIFIED`.
