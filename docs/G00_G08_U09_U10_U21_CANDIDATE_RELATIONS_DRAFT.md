# Relações candidatas G08↔U09/U10/U21 — rascunho de crosswalk

Status: **triagem read-only; nenhuma recomendação MERGE_DUPLICATE aprovada**. O relatório aponta genericamente G08 para U09/U10/U21 e V3.2 §06. A tabela propõe destinos candidatos somente para ajudar a comparação; link de grupo não prova identidade, e os IDs/obrigações originais devem permanecer.

## Regra de classificação

- `DIRECT_TERM`: mesmo termo/dimensão explícita; ainda requer comparar o objeto e o aceite.
- `RELATED_NOT_EQUIVALENT`: área relacionada, mas objetivos/escopo/condições podem divergir.
- `NO_TARGET_IDENTIFIED`: os alvos normativos nomeados não fornecem um átomo específico defensável.
- Todas as propostas permanecem `NOT_VERIFIED`; nenhum denominador muda.

## As 17 recomendações MERGE_DUPLICATE originadas em G08

| Origem | Proposta G08 | Alvo(s) U candidato(s) | Tipo de relação | Justificativa/risco | Próxima verificação |
|---|---|---|---|---|---|
| V31:P:G08:01 | inventariar arsenal DZ23 | V31:P:U09:01 | RELATED_NOT_EQUIVALENT | Inventário do arsenal pode ser evidência para registry, mas um inventário é mais amplo que a obrigação do registry de tools. | Comparar escopo de inventário, registro persistido e critério de cobertura. |
| V31:P:G08:02 | ferramentas existentes | V31:P:U09:01; V31:P:U09:10–16 | RELATED_NOT_EQUIVALENT | Ferramentas existentes podem alimentar registry/adapters; U09:10–16 são condicionais a disponibilidade/autorização/capacidade. | Definir inventário da base e perfil aplicável; provar quais adaptadores estão suportados. |
| V31:P:G08:03 | validar licença | nenhum U09/U10/U21 específico | NO_TARGET_IDENTIFIED | Licença não aparece como átomo próprio nos candidatos consultados; não equiparar automaticamente à revisão de dependências. | Confirmar texto integral e eventual subcheck de supply chain §10/G10. |
| V31:P:G08:04 | validar capacidade antes de incorporar | V31:P:U09:02–09 | RELATED_NOT_EQUIVALENT | Campos de registry descrevem schema/efeitos/permissões/risco/timeout/idempotência; validar capacidade de integração não é necessariamente o mesmo comportamento. | Comparar contrato de capability discovery e critério de integração real. |
| V31:P:G08:05 | patch/worktree isolados | V31:P:U21:04 | RELATED_NOT_EQUIVALENT | Isolamento de alteração no repo pode ser diferente de isolamento de processo de ferramenta. | Definir limites do workspace versus OS/processo e testar cada fronteira. |
| V31:P:G08:06 | diff | nenhum U09/U10/U21 específico | NO_TARGET_IDENTIFIED | A revisão de diff pode pertencer ao workflow de execução/revisão, sem átomo equivalente nomeado nos U alvos. | Conferir GOAL e §10; não contar simples menção a revisão como o mesmo aceite. |
| V31:P:G08:07 | paths permitidos | V31:P:U09:20; V31:P:U21:03 | RELATED_NOT_EQUIVALENT | Allowlist de registry e validação server-side podem cobrir caminhos, mas são controles com fronteiras distintas. | Comparar resolução canônica, enforcement no servidor e identidade usada. |
| V31:P:G08:08 | proteção de symlink | V31:P:U09:30; V31:P:U21:04 | RELATED_NOT_EQUIVALENT | Path traversal e isolamento de processo são relacionados a symlink, porém não afirmam prova de segurança de handles/links. | Definir adversário e plataforma; exigir teste de corrida/link por filesystem. |
| V31:P:G08:09 | proteção de submodule | V31:P:U09:21; V31:P:U21:04 | RELATED_NOT_EQUIVALENT | Integridade de dependências ou isolamento podem relacionar-se, mas não garantem submodule seguro. | Comparar política de origem/commit, checkout e limites do workspace. |
| V31:P:G08:10 | limites | V31:P:U09:08; V31:P:U21:06–07 | RELATED_NOT_EQUIVALENT | Timeout e limites de recursão/fan-out são dimensões específicas; “limites” de G08 inclui CPU/memória/processos/tempo. | Construir matriz limite×camada×unidade e manter cada obrigação distinta quando o resultado difere. |
| V31:P:G08:11 | rollback | nenhum U09/U10/U21 específico | NO_TARGET_IDENTIFIED | Rollback de patch/integração pode ter semântica diferente de operação de tool ou autorização. | Mapear contra G04/G09/U23 e §10 sem fundir por associação. |
| V31:P:G08:24 | injection | V31:P:U09:28; V31:P:U21:11 | RELATED_NOT_EQUIVALENT | Prompt injection no U09 e instruções em documentos no U21 podem ser vetores, mas não esgotam a injeção em workspace/tool. | Definir superfície, payload e controles por fronteira; traçar regressões separadas. |
| V31:P:G08:25 | rede | V31:P:U09:23 | RELATED_NOT_EQUIVALENT | Egress/allowlist de ferramenta pode relacionar-se a rede negada por padrão, mas perfis e destino da rede importam. | Inventariar direção, DNS, origem, perfil, enforcement e cenários de bloqueio. |
| V31:P:G08:26 | timeout | V31:P:U09:08 | DIRECT_TERM | Ambos nomeiam timeout, mas timeout de tool pode diferir de deadline do worker/processo. | Fixar unidade, camada, cancelamento, efeito incerto e teste de timeout por fronteira. |
| V31:P:G08:27 | ausência de efeito no original | V31:P:U21:04 | RELATED_NOT_EQUIVALENT | Isolamento de processo não prova ausência de alteração ao repositório original. | Teste diferencial do workspace original, incluindo falha e rollback. |
| V31:P:G08:28 | operações permitidas funcionam | nenhum U09/U10/U21 específico | NO_TARGET_IDENTIFIED | É critério do gate G08, não uma capability U isolada identificada. | Definir matriz de allow/deny e vínculo com cada ferramenta e perfil. |
| V31:P:G08:29 | proibidas falham fechadas | V31:P:U10:28; V31:P:U21:14; V31:P:U09:25 | RELATED_NOT_EQUIVALENT | Fail-closed sem enforcement, negar ação sem enforcement e não executar saída automaticamente são controles diferentes. | Mapear cada negação, enforcement e principal; testar cada caso separadamente. |

## Resultado desta triagem

- Dos 17 links wildcard G08, quatro não têm alvo candidato específico identificado; um tem match de termo timeout, e doze têm relações temáticas que não podem ser promovidas a equivalência com a evidência atual.
- A classificação é orientativa e pode ser refutada pelo confronto literal das cláusulas V3.1/V3.2 e dos critérios finais. IDs originais preservados; nenhum merge efetivado.
- Risco maior: tratar nomes parecidos como autorização para apagar barreiras distintas (ex.: sandbox/worktree, path traversal/symlink, timeout de tool/processo, restrições de rede/egress).

EVIDENCE: relatório JSON lote G06–G08 -> 17 decisões MERGE_DUPLICATE em G08 com links U09/U10/U21/§06; drafts candidatos contêm os IDs-alvo citados; classes de relação são análise semântica preliminar, portanto NOT_VERIFIED.
