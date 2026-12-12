# V3.2 §06 — perfis de execução e workspace (rascunho G00)

Status: **crosswalk por obrigação; nenhum perfil, isolamento ou integração é declarado implementado por este documento**. O §06 V3.2 define cinco perfis, broker, manifest/SHA e limites de execução. G08/U09/U10/U11/U21 do V3.1 contêm temas relacionados; igualdade de vocabulário não prova o controle do runtime.

## Fontes

- `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, §06, linha 20.
- Plano Master V3.1, G08 §3 linha 25, U03/U09/U10/U11/U21 e matriz candidatos G00.
- Crosswalk relacionado: `G00_G08_U09_U10_U21_CANDIDATE_RELATIONS_DRAFT.md`.

## Perfis e poderes

| Perfil V3.2 | IDs candidatos relacionados | Operações/poderes que devem ficar explícitos | Aceite candidato | Testes/evidência | Estado |
|---|---|---|---|---|---|
| `ANALYSIS_ONLY` | V31:P:U03:01–05,10; V31:P:U21:01–03 | Inferência/análise sem tool write, shell ou efeito externo; o modelo não ganha shell automaticamente. | Registry/policy recusa toda operação fora de leitura/análise; perfil e principal são vinculados à chamada. | Solicitar patch/terminal/escrita/egress e verificar recusa server-side; provar que dados originais permanecem iguais. | NOT_VERIFIED |
| `READ_ONLY_REVIEW` | V31:P:U12:05,07; V31:P:U21:01–05; V31:P:G07:19 | Ler workspace permitido e devolver findings; sem mutação ou efeito externo, inclusive por plugin/tool delegada. | Snapshot/base SHA e allowlist de leitura definidos; nenhuma escrita durante revisão. | Hash antes/depois e auditoria de chamadas; tentativa de write/exec precisa falhar no broker e nenhuma mudança aparecer. | NOT_VERIFIED |
| `PATCH_PROPOSAL` | V31:P:U11:08–09; V31:P:G08:05–07,11; V31:P:U21:01–04 | Alterar somente worktree/cópia isolada e escopo declarado; não aplicar no checkout principal. | Manifest de arquivos + SHA base + write scope persistidos por tarefa; diff revisado e rejeição de arquivos fora do escopo. | Aplicar patch restrito, tentar path fora do escopo e conflito; verificar árvore original intacta e rollback sem apagar trabalho alheio. | NOT_VERIFIED |
| `ISOLATED_EXECUTION` | V31:P:G08:12–21,24–29; V31:P:U09:25,28,30,32; V31:P:U10:28–29; V31:P:U21:03–14 | Executar código não confiável só em isolamento de OS/container/VM comprovado; rede, segredo, host, filesystem, CPU/RAM/disco/processos/tempo são controlados. Worktree/allowlist/processo filho não bastam. | Prova de isolamento/limites por combinação de OS/runtime; indisponível implica negar execução não confiável. | Escape/traversal/symlink/TOCTOU, injection, egress/DNS, secret access, resource exhaustion, timeout, process-tree cancel e no-effect-on-origin; executar no runtime/plataforma anunciados. | NOT_VERIFIED |
| `APPROVED_INTEGRATION` | V31:P:U04:09–11; V31:P:U09:20–25; V31:P:U11:08–12 | Integrar em branch/base aprovada, depois de inspeção, conflitos, arquivos proibidos e testes; autorização é específica e nunca presumida do provider. | Aprovação binding a identidade, ação, parâmetros, escopo, base SHA e validade; resultado no SHA integrado e rollback rastreável. | Sem aprovação, nenhuma integração; aprovar parâmetros diferentes é recusado; simular conflito/erro/test failure e provar checkout/histórico preservado. | NOT_VERIFIED |

## Brokers, manifest e controles transversais

| Obrigação V3.2 §06 | Candidatos relacionados | Delta/limite no crosswalk | Aceite/teste proposto |
|---|---|---|---|
| ModelProvider sem shell automático; tools por broker | V31:P:U01:02–03; V31:P:U09:01–09,20–25; V31:P:U21:01–03 | V3.1 descreve dependência em adapters, tool registry/policy e server-side validation; não prova que provider e executor sejam isolados no caminho real de dispatch. | Tentar tool invocation pelo provider sem capability/broker e verificar recusa; provar que action permission vem do principal/policy. |
| Workspace por worktree/cópia isolada, SHA base, manifest e write scope | V31:P:U11:08–09; V31:P:U05:02,04; V31:P:G08:05–07,11 | Hash/context fields e isolated worktree são relacionados; manifest e enforcement antes/depois de cada escrita ainda requerem schema e teste. | Validar base SHA/manifest ao abrir, após execução e antes de integrar; arquivo não listado falha; detectar mudança concorrente sem sobrescrever. |
| Credenciais segregadas e recursos limitados | V31:P:U07:01,10–12; V31:P:U08:05–12,18–23; V31:P:U10:06–11; V31:P:U21:05 | Quotas/budget, credenciais e risco estão no V3.1; V3.2 exige limite por runtime/projeto e não montar credenciais indiscriminadamente. | Testes multi-principal sem vazar segredo; quotas CPU/RAM/disco/processos/tempo com valores de perfil aprovados; exceed é fail-closed e auditado. |
| Rede negada por padrão quando possível; sem Docker privilegiado/socket/home/SSH indiscriminado | V31:P:U09:23,32; V31:P:U10:28–29; V31:P:U21:04–05 | G08/U09 já proíbe socket privilegiado como sandbox; cada adapter/profile ainda precisa de evidência real de egress/host boundaries. | Isolar network policy por perfil, permitir somente destinos explicitamente autorizados e demonstrar bloqueio em runtime real; sem socket/home/SSH quando não exigidos. |
| Cancelar árvore de processos, reportar efeitos incertos | V31:P:U04:04–10; V31:P:U11:04–12; V31:P:U21:06–07 | U04/U11 cobrem cancelamento/lease/reconciliação; cancelamento de árvore OS e relação com efeito externo precisam de estado verificável. | Após cancel, nenhum descendente continua; operação com efeito incerto fica `unknown_effects` e não reexecuta sem reconciliação. |
| Diff/approval e integração serializada | V31:P:U04:06–09; V31:P:U09:21–24; V31:P:U11:08–09 | Approval action-bound e integração com tests são relacionados, sem comprovar workflow comum para todos os perfis. | Aprovação da diff exata por base SHA; mudança após approval invalida aprovação; integração exige sucesso dos gates definidos no perfil. |

## Matriz de testes derivada do §06 (proposta)

| Ameaça/falha | Cenário | Evidência exigida |
|---|---|---|
| Prompt/tool injection e instruções de documentos | entrada não confiável pede tool/escrita não permitida | broker recusa; policy e audit record sem segredo |
| Traversal, symlink/junction, TOCTOU, hooks/submodule | trocar alvo entre validação e uso ou tentar escapar workspace | path/handle continua dentro do limite; teste por OS/filesystem anunciado |
| Egress/DNS/host/secret | operação tenta rede não permitida, ler secret/SSH/home/socket | bloqueio observado no runtime; não basta configuração declarativa |
| Resource exhaustion | exceder CPU/RAM/disco/processos/tempo | processo/árvore encerrada; state e uso reconciliados; originais preservados |
| Falha durante patch/cancel/integrate | crash, timeout, conflito, cancelamento depois de iniciar | checkpoint/diff recuperável, status de efeito correto, sem duplicação/perda |
| Execução permitida vs negada | matrix por perfil/tool/action | allow funciona e deny falha no enforcement correto; nenhum bypass entre modos |

## Decisões pendentes e limites

- Definir quais perfis pertencem ao release completo e qual boundary de OS é aceitável por plataforma. Não declarar `ISOLATED_EXECUTION` quando somente worktree/processo filho/allowlist estiver disponível.
- Aprovar tabelas perfil×tool×write×network×credential×resource limit com critérios e dono. Valores não foram inventados neste rascunho.
- Definir approval binding e invalidation para diff/base/params; não inferir que uma aprovação de provider cubra execução ou integração.
- Os links acima são candidatos, não equivalências; não alteram `record_class`, `assessment_status`, denominator ou release. Código/runtime e testes reais não foram executados nesta análise.

EVIDENCE: Adendo §06 linha 20 comparado ao Plano §3 G08, §4 U03/U09/U10/U11 e §5 U21; candidate IDs conferidos nos drafts. Esta análise não prova enforcement ou isolamento real e mantém todas as linhas `NOT_VERIFIED`.
