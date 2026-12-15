## G08 — revalidação ACP e bloqueio de prova de árvore Windows — 2026-12-14

- Revalidei o branch `codex/goal-v3.1-g03`, SHA-base `ab076ac41ea1732885a64974166c0e9584174efa`; estava limpo antes desta anotação. A suíte focal ACP nesse SHA passou: `node --test --test-concurrency=1 test/acp-process.test.js test/acp-session.test.js test/acp-jsonl-peer.test.js test/acp-readonly-filesystem.test.js` -> 41 PASS, 0 FAIL, 2 SKIP. Um skip é a prova POSIX de matar descendentes após a saída da raiz; o outro é leitura usando addon nativo não configurado. Portanto, os testes fixture ACP não homologam runtime isolado.
- `cargo check --offline --locked --manifest-path native/workspace-napi/Cargo.toml --target x86_64-unknown-linux-gnu` -> PASS, exit 0 nesta máquina Windows. É checagem de compilação cruzada; não executa nem carrega o addon Linux. `cargo build --offline --locked --manifest-path native/workspace-napi/Cargo.toml` no toolchain ativo `stable-x86_64-pc-windows-gnu` -> FAIL, exit 1, símbolos Node-API não resolvidos no link. O alvo local MSVC não está selecionado e `link.exe`/`cl.exe` não foram encontrados; nenhuma dependência foi baixada. Isso não contradiz o job Windows/MSVC da CI nem prova falha no alvo suportado por ela.
- Duas revisões read-only independentes (Huygens e Gibbs) confirmaram que associar PID depois de `child_process.spawn()` deixa uma janela para o agente criar descendentes. Gibbs refinou o desenho: `CREATE_SUSPENDED` seguido de `AssignProcessToJobObject` ainda permite que o host caia antes da atribuição, deixando um filho suspenso fora do Job; preferir `PROC_THREAD_ATTRIBUTE_JOB_LIST` na criação (`CreateProcessW`, Windows 10+/Server 2016+) e falhar fechado se o host/job não aceitar essa política. Manter handles do Job não herdáveis e vivos até uma consulta `QueryInformationJobObject(JobObjectBasicAccountingInformation)` comprovar `ActiveProcesses == 0`; completion-port notifications podem ajudar a acordar a espera, mas sua entrega não é garantida. Evitar flags de breakaway; job aninhado/restrições incompatíveis significam `UNSUPPORTED`. `taskkill /T` não prova a limpeza após a saída da raiz. O addon atual expõe somente operações de workspace e não é distribuído pelo pacote npm. Fontes: [PROC_THREAD_ATTRIBUTE_JOB_LIST e HANDLE_LIST](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute), [Job Objects, breakaway e accounting](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects), [QueryInformationJobObject](https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-queryinformationjobobject), [limites de completion-port notifications](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_associate_completion_port). A revisão Gibbs é análise de desenho; não é implementação nem teste de runtime.
- Nenhuma alteração de produto ou de configuração Cargo foi mantida nesta fatia; uma tentativa local de `dyn-symbols` foi revertida após falhar no Windows GNU por ausência de `libnode.dll`. Os adaptadores `agent_task_adapter` permanecem `false`; nenhuma CLI de provedor foi iniciada. CLI-01..05, G08 e aceitação integral permanecem `NOT_VERIFIED`.
- Próximo corte técnico: projetar e implementar launcher Windows nativo com associação atômica ao Job, stdio sem herança ampla de handles, espera assíncrona sem bloquear o event loop, cancelamento idempotente e confirmação de Job vazio; acrescentar smoke Windows real no job nativo existente e resolver artefato/distribuição antes de ligar o launcher a uma ferramenta MCP. Atribuição de Job após spawn, mocks e fixtures não são critérios de aceite.

EVIDENCE: suíte focal ACP -> 41/43 executados PASS, 2 SKIP, exit 0; `cargo check --offline --locked ... --target x86_64-unknown-linux-gnu` -> exit 0; build local Windows GNU -> exit 1, linker N-API symbols unresolved; CI existente compila/carrega o addon no Windows/MSVC, mas ainda não testa Job Objects; revisão independente read-only Huygens -> corrida pós-spawn e lacunas de handle/distribuição acima. SHA analisado `ab076ac41ea1732885a64974166c0e9584174efa`.

Tracker provisório permanece **0/54 requisitos-pai aceitos, 23 parciais, 31 pendentes**; denominador e progresso oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## Gemini — três opções de conexão e follow-up da auditoria — 2026-12-14

- A configuração oferece três rotas explicitamente selecionáveis: `gemini_vertex` (Google Cloud ADC/OAuth com Vertex AI), `gemini` (Gemini Developer API com `GEMINI_API_KEY`) e `gemini-cli` (CLI oficial usando `GEMINI_API_KEY` em perfil temporário isolado). A escolha não troca de modo de autenticação silenciosamente.
- Login OAuth pessoal/assinatura do Gemini CLI permanece bloqueado no adaptador por restrição oficial do Google para acesso de terceiros. O caminho OAuth aceito nesta arquitetura é Vertex AI via ADC; CLI e API usam a chave da Gemini Developer API. O CLI está habilitado como rota de texto, não homologado como agente que edita workspace.
- Auditoria estática independente encontrou P2: chave não vazia era reportada como login/autenticação confirmada. Corrigi o contrato de status para `credential_configured=true`, `credential_verified=false`, `logged_in=false`, método `gemini_api_key_configured_unverified`; `doctor` agora alerta que a credencial foi configurada, mas não verificada. `callCli` aceita a chave configurada para permitir que a chamada real valide no provedor. Auditoria não encontrou encaminhamento de token Vertex ao endpoint Developer API; não executou testes nem validou binário Gemini real ou política upstream.
- Revisão estática independente de follow-up confirmou o P2 fechado no escopo do diff: sem chave a rota continua bloqueada antes do subprocesso; com chave a credencial é rotulada não verificada; `doctor` continua em warn e redige o segredo; campos do schema são opcionais para compatibilidade. Nenhum novo defeito estático foi confirmado. Essa revisão não rodou testes nem chamada real.
- O primeiro CI do SHA `428c4e2ff8b0ed74dd4fecfabb13c7781b767969`, run `49434782529`, falhou em cinco matrizes macOS no mesmo teste Gemini: o teste comparava caminhos textuais `/var/...` e `/private/var/...`, aliases do mesmo diretório. As matrizes Windows/Linux, Inspector, cobertura, contrato e auditoria pública passaram. Corrigi apenas a asserção para comparar caminhos canônicos, inclusive mantendo o sufixo que pode já ter sido removido quando o CLI fixture termina. `node --test test/account-providers-430.test.js` -> PASS 12/12 no Windows. CI corretivo run `49436203754`, SHA exato `1bb88d6bdd2fe51a73627494c0116fbcbda73da2` -> SUCCESS 19/19 jobs, incluindo as seis matrizes macOS arm64/Intel, Windows e Linux × Node 22/24/26, coverage, MCP Inspector, contratos e provas nativas.
- `node --test --test-concurrency=1 test/account-providers-430.test.js test/cli-diagnostics.test.js test/schema.test.js` -> PASS 34/34, inclui regressão do `doctor` e schema account_status. `npm run check` -> PASS (190 JS/0 lint); `npm run test:contract` -> PASS 49/49; `npm run check:release` -> PASS (315 arquivos/sem padrões de segredo); `npm run check:public` -> PASS (316 rastreados/315 listados); `npm run check:package` -> PASS (instalação limpa, CLI `help`). `git diff --check` -> exit 0; Git apenas avisou sobre normalização CRLF/LF do status.
- O teste de handoff passou 1/1 nesta execução (14,3 s) após falha por timeout em execução anterior. A causa/intermitência não está determinada. Suíte completa local permanece sem aprovação: rodadas anteriores tiveram 718/726 aprovados com falhas temporais; uma execução focada anterior do handoff também falhou.
- `npm test` na árvore funcional do commit `428c4e2ff8b0ed74dd4fecfabb13c7781b767969` -> PASS, 727 testes: 725 pass, 0 fail, 0 cancelled, 2 skip; duração 625.965 s, exit 0. Os skips são POSIX process-group no Windows sem Job Object e leitor ACP condicionado ao addon nativo não configurado. O commit seguinte alterou a asserção de portabilidade do teste; o novo commit passou o CI multiplataforma completo (run `49436203754`, 19/19), mas `npm test` local agregado não foi repetido nele.
- Gemini Developer API e CLI não foram exercitados com credencial/requisição real; Vertex OAuth/token e inferência também não foram testados nesta rodada. Sem prova de conectividade, as três integrações continuam `NOT_VERIFIED` em serviço real.
- Roll-up do GOAL pai não muda: 0/54 requisitos aceitos, 23 parciais, 31 pendentes (denominador ainda provisório); percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: revisão estática independente Linnaeus e follow-up Huygens -> P2 corrigido, sem outro defeito estático; run `49434782529` no SHA `428c4e2...` -> FAIL em cinco matrizes macOS por alias de caminho num teste; run `49436203754` no SHA exato `1bb88d6...` -> SUCCESS 19/19, zero falhas. Teste Gemini portável local -> PASS 12/12. `node --test --test-concurrency=1 test/account-providers-430.test.js test/cli-diagnostics.test.js test/schema.test.js` -> PASS 34/34 antes da correção de teste portável; `npm test` -> PASS 725/727, 2 skips, exit 0, 625.965 s no commit `428c4e2...`; `npm run test:contract` -> PASS 49/49; package smoke -> PASS; `npm run check` -> PASS 190 JS/0 lint; `npm run check:release` -> PASS 315; `npm run check:public` -> PASS 316/315; handoff focado -> PASS 1/1, 14,3 s. Ver rotas em `docs/PROVIDER_ARCHITECTURE.md` e `.env.example`.
## Identidade do host na recuperação de locks — follow-up de revisão — 2026-12-14

- A segunda revisão independente identificou que hostname igual não prova que um lock pertence ao mesmo host, e que a validação após park/liberação precisava comparar as identidades novas. Corrigido: locks novos guardam `host_identity` como hash de identificador persistente do sistema (machine-id Linux, MachineGuid Windows, UUID de plataforma macOS ou hostuuid FreeBSD) e um `owner_token` aleatório. `inspectLock` só usa PID, boot anterior ou start identity para recuperação quando o hash do host coincide; diferença, ausência ou impossibilidade de consulta mantém o lock. `removeStaleLock` revalida token e identidades após estacionar; `ownsLock` só libera o lock se token, PID, instante de criação e identidades coincidirem. A recuperação por remoção agora recusa registros legados sem token.
- Locks legados sem `host_identity` agora ficam `owner_host_identity_unknown` e exigem inspeção/ação operacional manual. Isso pode preservar locks após upgrade, mas evita remover lock vivo de outra máquina com hostname coincidente. Sistemas sem identificador persistente disponível também falham de forma conservadora.
- Revisões independentes de follow-up confirmaram o HIGH original fechado para hostnames iguais e o MEDIUM tokenless fechado; ambas foram estáticas, sem declarar execução de teste. Testes focados `node --test --test-concurrency=1 --test-name-pattern="a process releases only its own lock|same hostname with a different or unknown host identity|stale-lock removal revalidates|stale-lock removal refuses owner records|stale lock removal never deletes" test/audit-round2.test.js test/audit-fixes.test.js` -> PASS 5/5. `npm run check` -> PASS, syntax 187 JS, lint 0; `npm run check:release` -> PASS 312 arquivos; `npm run check:public` -> PASS, 313 rastreados/312 listados. CI anterior `49363837702` contém o commit anterior sem este follow-up e não valida estas alterações.
- CI exato do SHA `078acf7f5541f7f99eea0504b2117b5883432b9e`, run `49367778024`, encontrou asserções em fixtures antigos sem identidade/token: três falhas repetidas na matriz e `coverage report` falhou porque a suíte ficou vermelha. Ubuntu Node 26 reportou 697 PASS/3 FAIL/1 SKIP; cobertura agregada 95,93% linhas, 86,67% branches e 91,35% funções. Corrigi os fixtures de `test/memory-v2.test.js` e `test/audit-round5.test.js` para usar identidade/token quando disponíveis e verificar o bloqueio conservador quando a identidade do host falta. Suíte focal combinada `node --test --test-concurrency=1 test/audit-round5.test.js test/memory-v2.test.js test/audit-round2.test.js test/audit-fixes.test.js test/acp-process.test.js` -> PASS 53, FAIL 0, SKIP 1 (129,5 s). CI do novo SHA ainda está pendente.
- CI `49370785117` do SHA `d173776daf3629811e26812098137db7c6d1df21` passou em Linux/macOS, cobertura, contratos MCP e audits; os três jobs Windows falharam com `owner_host_identity_unknown` seguido de `lock_timeout`, pois o Windows host ID não era obtido pelo comando PowerShell no runner. Alterei Windows para ler `MachineGuid` via executável absoluto `%SystemRoot%\System32\reg.exe`; recuperação agora verifica primeiro se PID já está morto para evitar uma consulta extra de identidade. `hostIdentity()` local com `reg.exe` retornou hash; `node --test --test-concurrency=1 test/audit-round2.test.js test/audit-round5.test.js test/memory-v2.test.js` -> PASS 28/28; `npm run check` -> PASS, 187 JS, lint 0. CI do commit novo ainda pendente.
- A identidade do host baseada em valores de máquina clonados pode coincidir entre imagens clonadas; filesystem de rede continua fora da garantia do projeto. Identificadores reais ainda não foram exercitados em todas as plataformas. A suíte completa continua sem aprovação local por timeouts Docker descritos acima. Roll-up pai não muda: 0/54 aceitos, 23 parciais, 31 pendentes; percentual `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: revisão independente estática reportou HIGH para hostnames duplicados/PID coincidente e corrida de revalidação; patch implementado e coberto por testes locais focados. `npm run check` -> PASS exit 0. CI do SHA `add3c4101eaf432cd2344e1843dcc97eb17e6861` foi observado em execução, mas não contém este patch; o próximo commit requer execução exata própria.

## Verificação de encerramento e identidade de PID — atualização local — 2026-12-14

- Adicionado `src/process-identity.js`: Linux usa boot ID + start ticks; Windows consulta `StartTime` por PowerShell absoluto com PID via ambiente e timeout; macOS/BSD usa `ps lstart` com precisão de um segundo. Falha de consulta mantém recuperação conservadora do lock. A precisão macOS/BSD pode preservar um lock antigo após reutilização do mesmo PID dentro do mesmo segundo; isso é limitação de disponibilidade, não autorização para remover lock ambíguo. Portabilidade fora deste Windows continua `NOT_VERIFIED`.
- Revisão independente estática apontou risco de sucesso falso no Windows quando a raiz já saiu. `killProcessTree` agora retorna `false` nesse cenário porque `taskkill /T` não comprova descendentes sem a raiz; a chamada ACP falha fechada. Job Objects continuam necessários para comprovar cleanup após saída da raiz no Windows.
- Testes focados `node --test --test-concurrency=1 test/acp-process.test.js test/audit-round2.test.js` -> PASS 14, FAIL 0, SKIP 1; teste de integração de grupo POSIX pulado neste host Windows. O teste isolado da regressão Windows passou 1/1. `npm run check` -> sintaxe 186 arquivos, lint 0; `npm run check:release` -> PASS, 311 arquivos. `check:public` foi tentado antes de adicionar o novo arquivo ao Git e corretamente apontou `src/process-identity.js` como não rastreado; deve ser repetido depois do stage.
- A suíte completa `npm test -- --test-concurrency=4` ficou sem progresso por mais de 14 min e foi interrompida sem sumário: `INCOMPLETE`, não PASS. `test/dashboard-sandbox-420.test.js` terminou 20 PASS/2 FAIL após 509.7 s; dois testes de staging/cleanup Docker falharam por timeout/cleanup sob ambiente lento (`122.1 s` e `223.4 s`). Causa raiz não verificada; não atribuir ao patch nem chamar de flaky sem nova evidência. Uma rodada focada concorrente anterior falhou por pressão temporal e não é usada como evidência; a rodada serial subsequente de ACP/locks passou.
- Limites do protótipo ACP, falta de Job Object, sandbox/broker e ausência de executor habilitado permanecem. Catálogo de 43 CLI ainda é apenas descoberta; `agent_task_adapter` continua false em todos. Roll-up pai permanece provisório 0/54 aceitos, 23 parciais, 31 pendentes; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: revisão read-only independente de `src/process-identity.js`, `src/locks.js`, `src/process-tree.js`, `src/acp-process.js` e testes encontrou os pontos acima; `node --test --test-concurrency=1 test/acp-process.test.js test/audit-round2.test.js` -> exit 0, 14/14 aprovados e 1 skip; `npm run check` -> exit 0. Suíte completa interrompida sem sumário: `INCOMPLETE`. Changes permanecem locais e sem CI no SHA atual.

## ACP stdio child-process prototype — local verification — 2026-12-14

- Added `src/acp-process.js` to bind the ACP JSONL peer/session to a local child with absolute command path, argv (`shell: false`), explicit environment, separate stdin/stdout/stderr, cumulative output ceilings, and bounded tree termination. It remains an internal prototype, not an enabled CLI task executor.
- Controlled Node fixtures completed a real child-process ACP initialize/session/prompt, a session update, distinct stderr, cumulative stdout overflow termination, input validation, real spawn failure, and the close path after root exit. No third-party CLI, provider credentials, or network were used.
- Focused suite `node --test test/acp-process.test.js test/acp-session.test.js test/acp-jsonl-peer.test.js` -> PASS 26, FAIL 0, SKIP 1 (POSIX descendant test skipped on local Windows host). The independent reviewer found P2 descendant cleanup after root exit; follow-up confirms the POSIX process-group fix by inspection, but the test has not run on POSIX. Windows still cannot prove this case without a Job Object launcher; kill failure returns `acp_process_tree_kill_unconfirmed`.
- The 43-entry discovery catalog remains separate from task execution; every `agent_task_adapter` remains false. No ACP distribution or supported CLI agent has been verified, no OS sandbox or capability broker is implemented by this slice, and no parent requirement is promoted. Roll-up remains provisional 0/54 accepted, 23 partial, 31 pending; official percentage `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: focused ACP suite -> PASS 26, FAIL 0, SKIP 1; `npm run check` -> syntax checked 185 JS files, lint 0; release check currently reports stale hashes because docs/code have changed; public allowlist check passed for previously tracked files, but new source/test files still need to be staged and added. Independent reviewer follow-up confirms the POSIX root-exit defect is closed by code path but the POSIX integration test awaits CI; a P2 platform limitation remains on Windows until Job Object launch is implemented. Branch `codex/goal-v3.1-g03`, work currently uncommitted. Next: resolve/contain Windows limitation, run release and full test gates, update manifest, then push and wait for exact-SHA CI. Keep the overall GOAL active.
# DZ23 GOAL progress snapshot

## Gemini: API key, OAuth ADC e CLI — fatia local — 2026-12-14

- Separados os alvos `gemini` (Gemini Developer API com `GEMINI_API_KEY`) e `gemini_vertex` (Vertex AI OpenAI-compatible com Google Cloud ADC/OAuth, escopo `cloud-platform`, projeto/local/modelo explícitos). O OAuth do Google Cloud não é enviado ao endpoint Gemini Developer API. A biblioteca oficial `google-auth-library` foi fixada em `11.4.0`; nenhum login, token armazenado, chamada real à Google ou custo foi acionado.
- A configuração Vertex e o header Bearer foram verificados com transporte HTTP simulado. A documentação oficial consultada não estabelece `/models` no endpoint OpenAI-compatible; por isso `discover_models` devolve `catalog_unavailable` e requer modelo explícito, sem adivinhar endpoint. Isso não verifica ADC real, IAM, faturamento, quota, entitlement ou inferência. O inventário mantém `credential_present=false` até que uma verificação real confirme ADC; `configured=true` só descreve a rota/modelo configurados.
- A terceira rota CLI foi implementada separadamente: `gemini-cli` só fica elegível com `GEMINI_API_KEY`, recebe autenticação explicitamente forçada para Gemini Developer API, usa HOME/configuração do Gemini temporários vazios e não herda o OAuth pessoal cacheado. OAuth Google Cloud/Vertex e Gemini Developer API continuam como alvos separados. A rota Gemini CLI com OAuth pessoal segue bloqueada conforme a política oficial; esta mudança não captura nem reutiliza tokens. O adapter continua texto-only e não comprova execução de agente com ferramentas ou workspace.
- A tela do screenshot pertence a outra aplicação e não está neste repositório; esta mudança não altera seus conectores OAuth/API nem corrige a interface externa. As rotas implementadas aqui são configurações internas do servidor DZ23.
- Evidência local desta fatia: `node --test test/account-providers-430.test.js` -> PASS 12/12; fake CLI confirmou chave API fornecida, variáveis que selecionariam conta/Vertex neutralizadas, `HOME`/`USERPROFILE`/`GEMINI_CLI_HOME` temporários e arquivo de system settings vazio. Primeiro ensaio teve duas falhas de fixture/guarda e foi corrigido; execução final passou. `npm run check` -> PASS, 190 JS/0 lint; `npm run test:contract` -> PASS 49/49; `npm run check:package` -> PASS, instalação limpa do tarball e CLI instalada `help`; `npm run check:release` -> PASS 315 arquivos, nenhum padrão de segredo; `npm run check:public` -> PASS 316 rastreados/315 listados. Nenhuma revisão independente desta alteração: limite de threads atingido; o estimador do gateway indicou custo máximo desconhecido para a chamada Gemini/DeepSeek e nenhum revisor externo foi chamado. `npm test` anterior foi interrompido sem sumário com uma falha observada em lease race, segue `INCOMPLETE`; suíte integral desta alteração ainda não executada. OAuth ADC real, cobrança, quotas, IAM e inferência real não foram exercitados. Revisão multimodel anterior executou somente Gemini; DeepSeek falhou duas vezes, portanto não foi revisão multimodel aprovada.
- Nenhum requisito pai foi promovido por esta fatia. Roll-up vigente continua provisório 0/54 aceitos, 23 parciais, 31 pendentes; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## ACP universal CLI delegation — transport slice A prototype — 2026-12-14

- Added `src/acp-jsonl-peer.js`, a JSONL/JSON-RPC v1 transport primitive over supplied streams, plus eleven in-memory tests. It validates correlation, notifications, message/pending/deadline bounds, malformed frames and UTF-8, denies unavailable client capabilities, handles fragmented frames and normal request bursts, closes safely under output backpressure (including stream close before drain), and supports local cancellation without tombstone growth.
- This does not launch or authenticate any CLI, does not send ACP `session/cancel`, does not provide filesystem/terminal access, does not prove process isolation or crash recovery, and does not enable task execution. Every catalog `agent_task_adapter` remains false; CLI execution via this transport is NOT_VERIFIED.
- CI run `49328203300` on preceding SHA `d28b0590f12d83c8e8d5184b1ecf871d493add6d` failed because the `docs/ACP_AGENT_RUNTIME_ADR.md` integrity hash in the manifest was stale. Recompute the manifest and obtain a green exact-SHA CI run before marking this slice integrated.
- Independent transport review found six P2 issues over four passes; the final pass confirmed all closed and no additional P1/P2 in scope. Focused tests pass 11/11. `npm run check` -> syntax checked 181 JS files; lint 0 problems. Local `npm test` is `FAIL/INCOMPLETE`: a swarm concurrency test exceeded 60.55 s and a transition-history test failed after 232.14 s under host load; two isolated mission cases passed after increasing only their test deadlines to 60 s. The local full suite was stopped after additional slow failures. Exact-SHA GitHub CI run `49337018470` on `ad8a07e27a3ac630f0d001f03c4e7906d4e871fc` -> SUCCESS 19/19, including test matrix, coverage, contracts, Windows native proof and release/public checks. Overall provisional roll-up remains 0/54 accepted, 23 partial, 31 pending; official percent `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## ACP session lifecycle prototype — local verification — 2026-12-14

- Added `src/acp-session.js` for initialize, `session/new`, text `session/prompt`, update events, cooperative cancel and explicit auth-required failure. It refuses unsupported protocol versions and file/terminal/MCP-server grants. It marks ambiguous prompt and session creation as `uncertain`, including timeout/close around `session/new`, and blocks retry on the same instance.
- Independent review reported four P2 observations across three passes (close-state overwrite, unsafe retry after ambiguous prompt error, and unknown/orphan session on timeout/close including close-triggered abort); all have code fixes and focused regression tests. Final review confirmed the close/session/new case is closed with no other P1/P2 reported.
- Focused tests `node --test test/acp-session.test.js test/acp-jsonl-peer.test.js` -> PASS 21/21. Latest `npm run check` before the final P2 fix syntax-checked 183 JavaScript files and linted 0 problems; rerun after the final edit. The project remains stream-fixture-only here: no real child process, stderr, CLI interoperability, authentication, workspace/file/terminal broker, OS sandbox, remote cancellation confirmation or orphan-session reconciliation.
- This prototype does not set any catalog `agent_task_adapter` true. Provisional roll-up remains 0/54 accepted, 23 partial, 31 pending; official percent `NOT_VERIFIED`; `NOT_RELEASE_READY`. No exact-SHA CI has run for this session slice.

## G03 — recuperação depois da persistência do manifesto transacional — 2026-12-14

- Acrescentei um hook exclusivamente de teste após a gravação durável do manifesto e antes da primeira projeção; o subprocesso encerra com código 86 nesse ponto. A matriz do teste agora cobre cinco pontos: manifesto, missão, log de uso, projeto e agregado diário.
- Cada caso verifica manifesto/intenção persistente, limiar stale do owner, recuperação coerente de missão/projeto/diário/log e replay idempotente, sem dupla contagem. O caso pré-projeção comprova que a transação preparada é aplicada inteira na retomada.
- O teste focal das cinco fronteiras passou. A suíte completa do módulo e CI ainda precisam validar esta edição; nenhum requisito pai G03 foi promovido.

EVIDENCE: `node --test --test-name-pattern="filesystem usage transaction recovers process death after every durable projection" test/usage-transactions.test.js` -> PASS 1/1, 40.7 s, zero failures/skips, subprocessos terminados em código 86 nos cinco pontos; HEAD remoto-base `039e28bb714ebedd443acef7f8713b20715e1814`, nova edição local subsequente. Provisional roll-up unchanged 0/54 accepted, 23 partial, 31 pending; official percentage `NOT_VERIFIED`.

## G03 — observar perda de dados no modelo de RPO após retry — 2026-12-14

- Estendi o cenário determinístico do scheduler: depois de um backup verificado em T0, export falho em T+12h e retry bem-sucedido em T+13h, o teste avança a T+24h, grava nova alteração e restaura o último backup. O snapshot de T+13h preserva a escrita anterior e não contém a escrita pós-ponto; sua idade observada é 11h, dentro do alvo delegado de 24h para esse cenário modelado.
- Isso deixa de verificar apenas o gauge: confirma conteúdo restaurado e a janela de perda sob uma falha/retry específico. Usa relógio injetado e erro sintético; não é execução de 24 horas reais, não cobre falhas repetidas/produção e não prova o RPO operacional, que depende de backup configurado e monitorado.
- Suíte integral do scheduler passou. Nenhum requisito pai G03 foi promovido; roll-up permanece 0/54 aceitos, 23 parciais, 31 pendentes, denominador oficial `NOT_VERIFIED`.

EVIDENCE: `node --test test/memory-backup-scheduler.test.js` -> PASS 11/11, zero failures/skips, 22.97 s; teste `scheduled backup metrics quantify recovery-point age across a missed cadence and recovery` passou isoladamente 1/1; `docs/MEMORY_STORE_CONTRACT.md` e G03 matrix atualizados para diferenciar observação RPO modelada de garantia operacional. CI `49290954283` -> SUCCESS 19/19 no SHA `bfdb7b757e9679ba1a566d243ca1338c63417a98`; CI RPO commit `49292748859` -> SUCCESS 19/19 no SHA exato `039e28bb714ebedd443acef7f8713b20715e1814`. Ambos antecedem a nova fronteira do manifesto desta entrada.

## G03 — crash recovery após todas as projeções de uso — 2026-12-14

- Ampliei o worker subprocess de teste para aceitar uma projeção-alvo e encerrar com código 86 após a publicação real. A matriz posterior cobre crash após manifesto, missão, `usage.jsonl`, projeto e agregado diário.
- Em cada fronteira, a recuperação espera o owner realmente ultrapassar o stale configurado, aplica o restante do manifesto, confirma missão/projeto/diário/log com uma única chamada e verifica replay idempotente. A matriz usa stale 5 s/timeout 10 s para manter duração razoável; o teste separado continua exercitando defaults de 30 s/35 s com idade real do heartbeat.
- Suite focal integral: 10/10, zero falhas/skips. Ainda não cobre cada fronteira de promoção/remoção do manifesto, crashes em hardware/energia, sistemas de arquivos remotos, nem todas as plataformas; não fecha G03 nem altera roll-up.

EVIDENCE: `node --test test/usage-transactions.test.js` -> 10/10 PASS, zero failures/skips, 108.6 s; novo teste `filesystem usage transaction recovers process death after every durable projection` -> quatro fronteiras, cada uma encerra subprocesso em código 86 e recupera/replay sem duplicar; timeout de teste 120 s para margem sobre execução local observada de 57.2 s. `npm run check` -> 178 JavaScript files, lint 0; `check:release` PASS/301; `check:public` PASS/302 tracked/301 listed; `git diff --check` PASS. CI `49289664260` -> SUCCESS 19/19 no SHA exato `dc3a85c257b09e941a0b1cc856531d3afacdcc68`. Roll-up permanece provisório 0/54 aceitos, 23 parciais, 31 pendentes; percentual oficial `NOT_VERIFIED`.

## G03 — corrigir evidência obsoleta e reexecutar recuperação com defaults — 2026-12-14

- A matriz ainda dizia que o teste de transação usava `lockStaleMs=5s`/`lockTimeoutMs=15s` e descrevia defaults antigos de 20s/30s. A fonte executável atual usa defaults de 30s stale e 35s timeout; corrigi a descrição, preservando a limitação de que o teste não cobre todos os pontos de crash, plataformas ou filesystems.
- Reexecutei o teste focal no worktree/HEAD `c1bd605480d4d0a68173410966394b092cb0b12f`: subprocesso morre após primeira projeção; restart espera o heartbeat real ultrapassar o limiar stale, recupera projeções restantes e confirma replay idempotente.
- Este resultado é evidência de um cenário de recuperação; não fecha o requisito pai G03 nem aumenta o roll-up, pois paridade comportamental dos stores, outras fronteiras de crash, matriz de migração/restore/erasure e homologações permanecem abertas.

EVIDENCE: `node --test --test-name-pattern="filesystem usage transaction recovers after process death between durable projections" test/usage-transactions.test.js` -> PASS 1/1, zero failures/skips, 41.1 s; linha atualizada em `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md`; SHA de execução `c1bd605480d4d0a68173410966394b092cb0b12f` antes do commit documental desta correção. Tracker continua provisório 0/54 aceitos, 23 parciais, 31 pendentes; oficial `NOT_VERIFIED`.

## CI — crosswalk de obrigações V3.1 §10 / V3.2 §15 — 2026-12-14

- O CI exato do commit `c1bd605480d4d0a68173410966394b092cb0b12f` concluiu `SUCCESS`, 19/19 jobs, run `49286427246`. Isso valida o commit dos crosswalks e da reconciliação dos entregáveis §10/§15.
- O follow-up G03 `488c4f51c62a03620db71084f2d86a9a165bb038` também passou no run `49287131044`, e o checkpoint documental `5684dd997af1ff2dba1bd51502bd6448d4700865` passou no run `49287621366`; ambos 19/19. O resultado de um SHA não é transferido para outro.
- CI valida gates automatizados do repositório, não fecha G00 ou G03, não substitui revisão independente da matriz e não altera o roll-up.

EVIDENCE: GitHub Actions run `49286427246` -> `completed/success`, 19/19, SHA `c1bd605480d4d0a68173410966394b092cb0b12f`; run `49287131044` -> `completed/success`, 19/19, SHA `488c4f51c62a03620db71084f2d86a9a165bb038`; run `49287621366` -> `completed/success`, 19/19, SHA `5684dd997af1ff2dba1bd51502bd6448d4700865`; run `49289664260` -> `completed/success`, 19/19, SHA `dc3a85c257b09e941a0b1cc856531d3afacdcc68`.

## G00 — lacunas do GOAL §10 e adendo V3.2 §15 — 2026-12-14

- CI do checkpoint anterior terminou SUCCESS no SHA `9b12d1d85998d12b8a05bff97f5a6d7bc893f646` (run `49284381082`). Isso verifica o commit anterior, não estas alterações documentais.
- Revisão independente apontou que `GOAL_V3.1_18_CRITERIA_CROSSWALK.md` cobria os 18 critérios do Plano §10, mas não os entregáveis próprios do GOAL §10; acrescentei checklist separado de entregáveis/campos do relatório/checkpoint, todo `NOT_VERIFIED`. Também apontou falta de reconciliação §15 no crosswalk A/H. A inspeção local encontrou que `G00_V32_CLAUSE15_10_OF_10_DELIVERY_CROSSWALK_DRAFT.md` já mapeia as condições/entregáveis de §15 e o índice G00 já o referenciava; corrigi A/H para apontar diretamente ao documento dedicado e removi a tabela duplicada, evitando duas fontes paralelas.
- Os vínculos são rastreabilidade, não aprovação, não equivalência e não novas unidades já aprovadas para o denominador. Sem promoção de requisitos ou alteração de percentuais; G00 continua sem freeze e `NOT_RELEASE_READY`.
- Follow-up independente pós-correção permanece indisponível devido ao limite de threads de agentes. Correção documental foi verificada contra fonte, crosswalk dedicado e índice G00 localmente; isso não é revisão independente e não fecha G00.

EVIDENCE: workflow run `49284381082` -> `completed/success` no SHA exato anterior `9b12d1d85998d12b8a05bff97f5a6d7bc893f646`; revisão independente read-only dos crosswalks e das fontes GOAL §10 / Adendo §§13–15; edits locais em `docs/GOAL_V3.1_18_CRITERIA_CROSSWALK.md`, `docs/GOAL_V3.2_A_H_CROSSWALK_DRAFT.md` e neste status. G00 progress count remains provisional 0/54 accepted, 23 partial, 31 pending; official percentage `NOT_VERIFIED`.

## G03 — remover snapshots automáticos parciais órfãos — 2026-12-14

- Identifiquei que a morte do processo depois de gravar bytes em `.memory-<timestamp>-<uuid>.partial` pode deixar um snapshot não publicado com conteúdo de memória. A reescrita de backups autorizada pela exclusão cobre arquivos `.json`; um parcial órfão não coberto podia manter os dados selecionados no diretório configurado.
- A recuperação automática agora, sob o lock compartilhado do diretório, conclui primeiro intents duráveis de erasure e depois remove somente arquivos regulares cujo nome corresponda exatamente ao padrão de parciais gerado pelo scheduler. Entrada correspondente que não seja arquivo regular falha fechada. O recovery é usado tanto no início do scheduler quanto antes de reescrever backups durante a exclusão confirmada.
- Acrescentei cobertura de crash real: subprocesso grava o payload do snapshot por meio do writer do scheduler e encerra com código 86; após liberar lock abandonado no fixture e reiniciar o scheduler, o parcial desaparece e o snapshot publicado restaura a missão. Outra regressão confirma que a exclusão automática também remove um parcial contendo o snapshot do alvo. Não há medição de hardware/FS sob falha física.
- EVIDENCE local: `node --test --test-name-pattern="scheduler restart removes an automatic snapshot partial left by process death" test/memory-backup-scheduler.test.js` -> 1/1 PASS; `node --test --test-name-pattern="configured automatic snapshots are atomically rewritten and retained after targeted erasure" test/memory-erasure-backups.test.js` -> 1/1 PASS; `npm run check` -> 178 arquivos JavaScript, lint 0. Aquinas revisou o diff read-only e confirmou o fechamento da lacuna, sem novos achados; não executou testes. CI `49271466895` passou no SHA anterior `8062c0b2ece869412bc6076ec78c4ea5c83113d2`; não cobre esta alteração. CI novo pendente.
- Nenhum requisito pai foi promovido. Tracker provisório permanece **0/54 aceitos, 23/54 parciais (42,6%), 31 pendentes**; progresso oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — comprovação do limite real de recuperação do lock após crash — 2026-12-14

- Atualizei o teste de crash no meio da projeção de `recordUsage`: após o subprocesso sair com código 86, a recuperação agora espera `lockStaleMs + 100` em tempo de parede e confirma que o `owner.updated_at` real passou o limite, sem editar o arquivo do lock. Defaults observados: stale 30 s, timeout 35 s. Isso demonstra a recuperação após expiração real do lock em um host local no cenário exercitado.
- Aumentei o timeout do teste de 60 s para 90 s após revisão independente apontar margem insuficiente; o revisor confirmou o fechamento e não encontrou outro problema concreto.
- EVIDENCE: `node --test --test-name-pattern="recovers after process death between durable projections" test/usage-transactions.test.js` -> 1/1 PASS, 31.5 s após ajuste do timeout; `node --test test/usage-transactions.test.js` -> 9/9 PASS antes do ajuste apenas do timeout; `npm run check` -> syntax check de 178 arquivos, lint 0 antes do ajuste do timeout; `npm run check:release`, `npm run check:public`, `git diff --check` -> PASS após regenerar o manifesto. CI `49270153294` -> `SUCCESS` no SHA anterior `2e57625f5a88a363df291a9c72fdcc07f9c7538c`; não valida esta atualização de teste. Revisão read-only Dirac confirmou path/branch/SHA base, classificou o antigo timeout 60 s como margem apertada, e no follow-up confirmou timeout 90 s suficiente, sem outros achados; não executou testes.
- Limites: um ponto de crash/projeção em filesystem local e um host; não cobre todos os pontos de falha, sistemas de arquivos, SOs ou todos os estados de concorrência. Nenhum requisito pai foi promovido.

Tracker provisório permanece **0/54 aceitos, 23/54 parciais (42,6%), 31 pendentes**; progresso oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — recuperação de transação de uso após crash do processo — 2026-12-14

- Acrescentei worker subprocess que executa `recordUsage` e encerra com código 86 imediatamente após o rename real do primeiro arquivo de projeção da missão. Antes de reiniciar o store, o teste verifica o manifesto durável, missão já atualizada, agregado do projeto antigo e agregado diário ainda ausente. A primeira leitura após restart recupera o restante do journal transacional; missão, projeto, receipt e diário ficam coerentes uma vez; replay do mesmo ID permanece idempotente.
- O cenário demonstra uma fronteira de crash filesystem, sem cobrir as demais projeções/pontos de falha, todos os filesystems ou a matriz de SOs. O fixture reduz `lockStaleMs` a 5 s e define `lockTimeoutMs` a 15 s para exercitar a recuperação sem espera prolongada. Assim, não prova recuperação imediata sob os defaults (stale 30 s, timeout 20 s); o timeout padrão pode anteceder o stale threshold de um lock recém-abandonado. Nenhum requisito pai foi promovido.

EVIDENCE local: `node --test --test-name-pattern="recovers after process death between durable projections" test/usage-transactions.test.js` -> 1/1 PASS; `node --test test/usage-transactions.test.js` -> 9/9 PASS, zero skips; `node --check test/usage-transactions.test.js` -> exit 0; `npm run check:release` -> PASS, 301 arquivos sem padrões de segredo; `npm run check:public` -> PASS, 302 rastreados/301 listados; manifesto atualizado e `git diff --check` -> PASS. CI `49248447178` passou no SHA anterior `a6a4621925c463e0e54af22bb7334d5862451188`, mas não cobre este teste novo; o commit atual ainda aguarda CI próprio.

Tracker provisório permanece **0/54 aceitos, 23/54 parciais (42,6%), 31 pendentes**; progresso oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — concorrência multiprocesso no MemoryStore filesystem — 2026-12-14

- Acrescentei workers Node separados, sincronizados por arquivo-gate, que escrevem recibos únicos concorrentemente na mesma missão e raiz filesystem compartilhada. O teste reabre/consulta depois dos workers e verifica 24 IDs de recibo esperados, atribuições corretas, 24 chamadas em missão/projeto/agregado diário, tokens/custo e ausência de atualização perdida.
- A cobertura prova este interleaving localmente e em CI em Windows, Linux e macOS, Node 22/24/26. Não prova todos os padrões de concorrência, falhas de processo ou filesystems remotos. Nenhum requisito pai foi promovido.
- O teardown do teste termina os workers e espera seus eventos de saída antes de a fixture temporária ser removida. A tentativa de revisão por subagente deste bloco examinou outro checkout e não foi contabilizada como revisão independente deste diff.

EVIDENCE local: teste focado `node --test --test-name-pattern="filesystem usage accounting does not lose writes from concurrent processes" test/memory-io.test.js` -> 1/1 PASS; suíte `node --test test/memory-io.test.js` -> 4/4 PASS, zero skips; `node --check test/memory-io.test.js`, `check:release`, `check:public` e `git diff --check` -> PASS. GitHub Actions `49247152433` -> `SUCCESS`, 19/19, zero falhas, SHA exato `077e37e5b42551be34d58c22a7725b52c4f95939`; matriz inclui Windows/Linux/macOS e Node 22/24/26. Revisão independente não foi contabilizada: o subagente examinou outro checkout, não este diff. Nenhum requisito pai foi promovido.

Tracker provisório permanece **0/54 aceitos, 23/54 parciais (42,6%), 31 pendentes**; progresso oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — preservação de uso sistêmico durante exclusão entre adaptadores — 2026-12-14

- Acrescentei regressões comparativas filesystem/SQLite para apagar um projeto e apagar uma missão, preservando uso sistêmico e registros não relacionados. A revisão independente do commit `e3a4ace` encontrou P2: valores uniformes e saldos agregados não detectavam uma atribuição diária removida do projeto/missão errados.
- Corrigi a fraqueza com valores distintos por projeto/missão; os testes agora comparam `usage_removed`, mapas persistidos `_usage_attribution` e `_usage_receipt_attribution`, receipts diários e totais públicos. Para filesystem, o teste lê o JSON diário persistido pelo caminho exposto no próprio MemoryStore; para SQLite, usa `dailyUsageStored()`. Também confirma o receipt sistêmico sem atribuição de projeto. Timestamps de fixture continuam fora da comparação por variarem entre execuções.
- A API pública `usageRecords()` omite `usage_id`, confirmado no primeiro ensaio; as asserções sobre recibos usam os campos públicos, enquanto a propriedade dos receipts é conferida pelo metadata persistido.
- Nenhum requisito pai foi promovido. G03 permanece `IN_PROGRESS`.

EVIDENCE local após corrigir o P2: comparações focais projeto/missão `2/2 PASS`; suíte `node --test test/memory-erasure-snapshot.test.js` -> 7/7 PASS, zero skips; `node --check test/memory-erasure-snapshot.test.js` -> exit 0; `npm run check:release` -> PASS, 301 arquivos, sem padrões de segredo correspondentes; `npm run check:public` -> PASS, 302 rastreados/301 listados; `git diff --check` -> exit 0. Carver revisou independentemente o follow-up read-only e confirmou o P2 fechado, sem novos achados concretos; o revisor não executou testes. CI `49244696104` concluiu `SUCCESS`, 19/19 jobs, zero falhas, no SHA exato `41c86e6f119a5998728cfbfbdf5abc8b43a9f690`; jobs incluem testes Windows/Linux/macOS em Node 22/24/26, coverage, fixtures MCP, Inspector, audit de arquivos públicos e runtimes nativos. Esse CI valida as asserções corrigidas. CI anterior `49242396637` também concluiu `SUCCESS` no SHA `e3a4ace34ce07418b4678fae40ce4c50cde0ae30`, que antecede o fechamento do P2. `npm run check` local permanece `NOT_VERIFIED`: duas tentativas ficaram sem saída por mais de 90/120 s e foram interrompidas, causa não determinada; o pipeline atual do projeto passou os seus gates de teste e release.

Tracker provisório: **0/54 aceitos, 23/54 parciais (42,6%), 31 pendentes**; progresso oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G00 — reconciliação de cobertura nominal dos pais — 2026-12-13

- Recontagem das linhas de atomização encontrou 904 menções e 829 IDs únicos nos quatro drafts: 823 IDs dos JSON-fonte e seis adições locais G00:22–27. Os 36 pais normativos G00–G11/U01–U24 aparecem em ao menos uma linha candidata; nenhum pai está sem representação nominal.
- Isso não prova cobertura cláusula por cláusula, independência, aplicabilidade, aceite, rastreabilidade com §10/A/H ou equivalência dos 87 `MERGE_DUPLICATE`. G00 permanece aberto e o denominator ainda não pode ser congelado.
- Tracker provisório: 0/54 linhas totalmente aceitas, 23 parciais (42,6%), 31 pendentes. **Isso não significa 0% de trabalho funcional concluído.** Existem fatias de implementação e testes documentadas abaixo, mas ainda não podem ser convertidas em percentual oficial porque G00 não congelou o conjunto atômico obrigatório. Percentual e denominator oficiais: `NOT_VERIFIED`; release: `NOT_RELEASE_READY`.

EVIDENCE: parser PowerShell comparou headings Plan §3–§5 e linhas `V31:P:<pai>:<n>` dos quatro drafts -> 36/36 pais, 904 menções, 829 IDs únicos, nenhum pai ausente; JSON/draft provenance -> 823 IDs-fonte + 6 adições G00:22–27. Cobertura nominal não é aprovação de requisitos.

## G00 — auditoria independente do denominador e correção da métrica — 2026-12-13

- Auditoria read-only independente comparou Plano V3.1, Goal V3.1, adendo V3.2, tracker de 54 linhas e inventário de 829 candidatos. Não há regra normativa para escolher 54, 829 ou outro número: a fonte fornece a fórmula VERIFIED/total obrigatório e exige freeze da matriz após G00, mas deixa sem resolução a unidade atômica, aplicabilidade, sobreposição G/U/§10/A/H e tratamento de cenários H.
- O tracker 54 resume 36 linhas-pai G/U + 18 cenários H; A01–A09 são subentregáveis mapeados. As 829 entradas são candidatos e permanecem fora do denominator até decisão individual. Nenhum desses números pode ser promovido a denominator oficial por inferência.
- Corrigi a descrição vigente para separar “linhas totalmente aceitas no tracker” de “progresso funcional do projeto”. **0/54 não quer dizer que nenhum trabalho foi feito**; significa somente que nenhuma linha do tracker provisório passou todos os critérios de aceite no nível do pai/cenário. Fatias de código/testes podem estar concluídas sem fechar requisito completo.
- Próxima saída G00: fixar regra de contagem por cláusula atômica, esclarecer se H fornece evidência ou também é unidade de requisito, definir o papel de A, decidir candidatos/duplicações/aplicabilidade por perfil, publicar matriz com SHA e obter auditoria independente desse mesmo SHA. Até lá, percentual oficial continua `NOT_VERIFIED`.

EVIDENCE: auditoria read-only Volta the 2nd no SHA `af302fbdd0ecbc511b91eebae7531bcc5d8263f9`; `STATE/PLAN_MASTER_V3.1.txt:96-98` define fórmula e freeze; `docs/GOAL_V3.2_ADENDUM_TRACEABILITY.md:9,18-38` classifica G/U, A e H e diz que links não deduplicam; `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md:148` identifica 54 como roll-up provisório; quatro drafts -> 829 candidatos, não aprovados como denominator.

## G00 — auditoria dos candidatos de baseline 01–27 — 2026-12-13

- Auditoria read-only independente Avicenna the 2nd revisou os 27 candidatos contra o crosswalk e fontes: nenhum candidato pode ser marcado `VERIFIED` nesse exame. Evidência de subcheck/CI é limitada ao SHA e ao escopo testado; critérios `UNKNOWN`, decisão de source final, reconciliação global e aceitação do átomo continuam em aberto.
- Corrigi evidências G00:09–13 para ligar execução/inventário ao SHA `fd0779b`; em G00:20 explicitei impacto e ação mínima do `main` sem lockfile, divergência tag/versão e E404 ambíguo; em G00:27 substituí nota obsoleta de limite de threads pelo escopo da auditoria real.
- O crosswalk continua draft, sem status canônico ou promoção. G00 permanece aberto e o denominador oficial continua `NOT_VERIFIED`.

EVIDENCE: `npm run` -> inventário atual de scripts na branch `fd0779be4c5cb6cfdc4807fdf68ec4c67b3e00fa`; `npm run check` -> 173 JavaScript/0 lint; `npm run check:release` -> PASS/296; `npm run check:public` -> PASS/297 tracked/296 listed; CI `49166821095` -> SUCCESS 19/19 no SHA exato; auditor Avicenna the 2nd -> nenhum átomo G00:01–27 `VERIFIED`; diff documental segue pendente de seu próprio CI.

## U17/G00:25 — default de concorrência alinhado ao GOAL — 2026-12-13

- GOAL V3.1 §5/U17 fixa 2 workers concorrentes como default reversível. A configuração do produto estava em 7 (`DZ23_MAX_CONCURRENCY`) e `.env.example`/`OPERATIONS.md` também ensinavam 7.
- Alterei o fallback para 2 e atualizei os dois documentos. Overrides configurados continuam limitados a 1–8. Acrescentei regressão que confirma default 2 e override 5.
- A suíte focal `test/cli-diagnostics.test.js` passou 8/8; `npm run check` passou com 173 JS/0 lint. O runtime grava e aplica deadline por job; o ledger tem limites opcionais por missão para tokens, chamadas e custo; DAG limita tentativas a 3. Ainda não há enforcement de profundidade de delegação nem escalada automática por nível/complexidade; os limites cumulativos por missão ficam desativados se não forem configurados, e a parada por similaridade não prova avanço material por tarefa. U17/G00:25 seguem abertos; nenhum status foi promovido.

EVIDENCE: `STATE/GOAL_MASTER_V3.1.txt:24`; `src/config.js`; `.env.example`; `docs/OPERATIONS.md`; `node --test test/cli-diagnostics.test.js` -> 8/8; `npm run check` -> 173 JavaScript/0 lint; diff ainda local após SHA `893e89d`.

## G00 — mapa de evidências dos 27 candidatos de baseline — 2026-12-13

- Criado `G00_BASELINE_ATOMIC_EVIDENCE_CROSSWALK_DRAFT.md`, relacionando G00:01–27 à prova existente e à lacuna remanescente, incluindo SHA/ZIP/tag/registry, checkout/lockfile, scripts/testes, contaminação, matriz, rastreabilidade, limites, riscos e auditoria.
- A análise mantém G00 aberto: `main` continua sem lockfile no SHA de baseline; registry E404 permanece ambíguo; a matriz ainda não é canonical clause-level; campos obrigatórios estão `UNKNOWN` em muitas linhas; auditoria independente no SHA final da matriz não ocorreu. Nenhum candidato foi promovido.
- Roll-up permanece 0/54 verificados, 23 parciais, 31 pendentes; denominator oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: `G00_BASELINE_EVIDENCE.md`, `G00_ATOMS_G00_G02_U01_U06_DRAFT.md` G00:01–27 e `G00_BASELINE_ATOMIC_EVIDENCE_CROSSWALK_DRAFT.md` -> lacunas per-ID registradas; `git diff --name-status origin/main...HEAD -- test` -> sem deleções; tracker sem promoção.

## G00 — disposição das 87 recomendações MERGE_DUPLICATE — 2026-12-13

- Auditoria independente read-only Goodall the 2nd comparou os 87 registros do ledger, crosswalks e fontes Plan/GOAL/V3.2. Decisão integradora: rejeitar as propostas como merges redutores; manter os IDs e assertions de aceite separados. Evidência compartilhada é permitida quando comprova cada assertion individual.
- Parse dos quatro JSONs confirmou 87 IDs únicos, distribuídos 0/9/74/4. Nenhum campo raw, estado de implementação ou denominator foi alterado; a decisão não aprova os candidatos como requisitos independentes.
- G00 ainda precisa classificar cada candidato e concluir aplicabilidade/aceite/crosswalks, freeze e revisão independente da matriz final. Roll-up permanece 0/54 VERIFIED, 23 parciais, 31 pendentes; oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: parse schema-aware dos quatro JSONs -> 87/87 IDs únicos; Goodall the 2nd read-only audit -> rejeitar merges redutores, preservar checks separados; ledger registra IDs e ressalvas; tracker sem promoção.

## U10 — concorrência no caminho nativo de leitura do workspace — 2026-12-13

- Revisão read-only Locke the 2nd confirmou que o backend JS padrão usa operações por caminho e não rejeita hardlink, enquanto o backend N-API é opt-in; portanto U10 permanece aberto para writer não confiável. O teste nativo anterior exercitava concorrência apenas diretamente no addon, sem chamar as APIs `readWorkspace` usadas pelo produto.
- Estendi `native/workspace-napi/runtime-smoke.mjs`: durante as trocas concorrentes de diretório/symlink/junction, o worker exercita `readWorkspace` para arquivo/listagem e `searchWorkspace` para buscar marcador externo, exige execuções durante a janela de corrida e ausência de conteúdo/nome externo. Também confirma leitura/listagem autorizadas antes de iniciar a corrida. Isto melhora a evidência do backend nativo, mas não fecha a limitação do fallback JS nem a proveniência de hardlink sob corrida.
- O fallback JS agora recusa a leitura de arquivo cujo `nlink` aberto seja diferente de 1. O teste cria um hardlink real para um arquivo fora da raiz e confirma negação; isto cobre hardlink estático, não TOCTOU em que a origem muda durante a autorização/leitura.
- A revisão executou `node --test test/workspace.test.js test/http-security.test.js` e observou 23/24, com falha no sentinel do processo encerrado por timeout. Essa falha não foi reproduzida: a mesma suíte passou 24/24 no executor; o caso isolado `Git stdout and stderr share one output cap` passou 3/3 execuções adicionais. A causa do resultado divergente permanece `NOT_VERIFIED`; não classificar como flake.
- CI de documentação `49144145141` passou 19/19 no SHA `d0cb7bb75e07c9a6cebab4601bc5a83033b04ba9`. O CI `49145260013` do smoke nativo passou 19/19 no SHA `44f059cf750e3e71de421288817d95a7fa41ffa4`; os logs registram 20 swaps e zero leaks, com 22 execuções por API no Windows e 21 no Linux. O addon Windows não compila localmente neste host pois `link.exe` não está instalado; a CI valida build e runtime. O commit local posterior adiciona negação de hardlinks no fallback JS e ainda aguarda sua própria CI. Nenhum requisito ou status foi promovido.
- Métrica real permanece **0/54 verificadas (0% do tracker provisório); 23 parciais (42,6%); 31 pendentes**; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: agente Locke the 2nd -> review read-only no SHA `d0cb7bb75e07c9a6cebab4601bc5a83033b04ba9`; `node --test test/workspace.test.js test/http-security.test.js` -> 24/24; `node --test test/workspace.test.js` após teste de hardlink -> 8/8; caso `Git stdout and stderr share one output cap` -> 1/1 em três execuções sequenciais; build local do addon Windows -> erro `link.exe not found`; `npm test` após a proteção JS -> 616/616 em 183,5 s. CI `49144145141` -> SUCCESS, 19/19, SHA `d0cb7bb75e07c9a6cebab4601bc5a83033b04ba9`. CI `49145260013` -> SUCCESS, 19/19, SHA `44f059cf750e3e71de421288817d95a7fa41ffa4`; logs nativos: Windows 20 swaps/zero leaks/22 calls por API, Linux 20 swaps/zero leaks/21 calls por API. O commit `fe41a1154b1e6ddb3ae7ceeac7394d015ef7b36b` contém a proteção JS e os ajustes de teste; CI exato `49150059043` terminou SUCCESS 19/19, incluindo macOS, Windows/Linux, cobertura, Inspector, contrato, pacote e auditoria pública.

## G00 — revisão do crosswalk §10, checkpoints V3.2 e H16 — 2026-12-13

- Revisão independente de todos os 18 critérios confirmou a transcrição literal de §10, mas identificou links apenas a requisitos-pai, sem rastreabilidade atômica/evidência por dimensão; corrigida a semântica dos IDs para escopo candidato, incluída regra explícita de evidência e removida a alegação sem fonte de que todos os limites de escalada já estão definidos.
- Revisão A/H identificou e corrigiu checkpoint chamado de atual que era histórico; esclareceu que benchmark não é aceite A01 sem cláusula-fonte, perfil parcial não atende a condição §15 de 10/10 do perfil completo e orçamento deve constar como dimensão desconhecida de H16. Sem promoção de status, vínculo, requisito ou denominador.
- CI run `49143133760` no SHA `628ea31603dcfe60cf47a0852133e28a3e0d87d7` terminou com 19/19 jobs `success`; após as alterações desta atualização, CI run `49143727786` também terminou com 19/19 jobs `success` no SHA exato `f44945c78eba8686344177210c6ed95ce1b32708`.
- Roll-up real do tracker provisório: **0/54 verificadas (0% das 54 linhas atuais); 23 parciais (42,6% das linhas); 31 pendentes**. O percentual oficial continua `NOT_VERIFIED` até o freeze G00; estado `NOT_RELEASE_READY`.

EVIDENCE: auditoria read-only Darwin the 2nd -> `docs/GOAL_V3.1_18_CRITERIA_CROSSWALK.md` versus `STATE/PLAN_MASTER_V3.1.txt:1018–1035`; auditoria read-only Bacon the 2nd -> achados A01/A09/H16 e checkpoint histórico; `gh run view 49143133760` -> completed/success, SHA exato, 19 jobs sem falha; edição documental local -> ainda sem CI próprio.

## G00 — crosswalk G03↔G04/U11 e DLQ — 2026-12-13

- Auditoria independente read-only encontrou duas lacunas em `G00_G04_U11_RECONCILIATION_DRAFT.md`: cenários de storage G03:17–21 sem crosswalk explícito; cenário genérico de crash ligado a DLQ sem exigir esgotamento de tentativas elegíveis.
- Acrescentei tabela de cenários G03↔G04/U11 com possível evidência compartilhada e assertions separadas para storage e job. Corrupção sintética/migração interrompida permanecem sem alvo direto comprovado; links são condicionais quando o mesmo armazenamento/arquivo estiver envolvido.
- Corrigi a tabela de testes: DLQ G04:09/U11:14 só entra quando um cenário separado comprova esgotamento das tentativas elegíveis e terminalização durável; um crash isolado não basta. `U11:18` disco cheio agora liga a `G03:20` apenas como cenário compartilhado, com aceites distintos.
- Auditoria independente Hume the 2nd validou os limites dos vínculos G03, a distinção A04 e a separação de crash/DLQ. Apontou uma lacuna material no redrive; acrescentei reconciliação atual, revalidação de autorização no ponto de execução, CAS de versão/geração com chave de uso único e fencing/idempotência. O follow-up considerou a lacuna fechada como critério proposto e recomendou manter os nomes de resultado explicitamente semânticos, não enums canônicos; isso foi incorporado. Nada foi promovido a critério canônico, estado, merge ou denominador. Progresso permanece 0/54 fechados, 23 parciais, 31 pendentes; denominador provisório, percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.
- CI `49135272515` no SHA `e0eb85aa9df307129124c7e3e78e20183604944c` terminou com 18/19 jobs `success`; Windows/Node 26 falhou no teste de deadline porque media tempo de setup até retorno, em vez de validar dispatch contra `next_attempt_at`. Corrigi a asserção para observar o instante de dispatch; `node --test test/roadmap-420.test.js` passou 38/38 e `npm test` passou 615/615 localmente. CI `49136087704` no SHA `b690e6d4c11c9b62dc78679274ca44351156e7c9` terminou `SUCCESS`, 19/19, incluindo Windows/Node 26.

EVIDENCE: auditoria Hume the 2nd contra `docs/G00_G04_U11_RECONCILIATION_DRAFT.md:51,59,61,65,75–81`; CI `49135272515` -> 18/19 success, falha temporal `test/roadmap-420.test.js:397` no job Windows/Node 26; correção mede dispatch vs prazo persistido; `node --test test/roadmap-420.test.js` -> 38/38; `npm test` -> 615/615; CI `49136087704` -> `completed/success`, 19/19 no SHA `b690e6d4c11c9b62dc78679274ca44351156e7c9`.

## G00 — crosswalk atômico candidato U08↔G05/U07 — 2026-12-13

- Auditoria independente read-only mostrou que o ledger de overlaps remetia U08:01–09 em blocos a G05/U07 e deixava U08:10–23 sem relações atômicas; U08:24–32 era ligado em bloco a casos G05:34–41, sem correlação individual.
- Acrescentei ao draft G05/U07 um crosswalk por propriedade, separando relação temática, possível evidência compartilhada e obrigações sem correspondente direto demonstrado. U08:25 (401), :29 (saída inválida) e :30 (falha de stream) continuam sem teste G05 equivalente demonstrado; :14 (backoff) permanece obrigação própria até prova em contrário.
- A auditoria de follow-up detectou e corrigi quatro vínculos imprecisos: U07:28 era usado indevidamente para disponibilidade/quota; G05:09 (modelo/versionamento) para quota observada/estimada foi substituído por G05:16 (quotas); G05:34 (teste de concorrência) saiu da lista de obrigações normativas de U08:12/13 e ficou apenas no crosswalk de testes; G05:27/33 (reserva/bloqueio financeiro) foram removidos como alvos de U08:10 (privacidade do fallback), separada de U08:23 (invariante geral de política). A revisão read-only final confirmou as três correções do primeiro passe e a separação do alvo de privacidade; sem novo defeito material nesta seção.
- O texto é analítico e não canônico: não aprova merge, não altera a fonte JSON, status de requisitos, aplicabilidade ou denominador. Critérios quantitativos, perfil, implementação e aceites seguem `NOT_VERIFIED`.
- Roll-up mantém 0/54 linhas fechadas, 23 parciais, 31 pendentes; denominador provisório, percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: auditorias read-only Hume the 2nd compararam átomos U08 `docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md:149–180,402–435`, crosswalk `docs/G00_G05_U07_RECONCILIATION_DRAFT.md:86–112`, `STATE/PLAN_MASTER_V3.1.txt:22,49–53` e Adendo V3.2 §§13–14; a primeira rodada identificou e o executor corrigiu quatro relações sem suporte/escopo impreciso; follow-up final -> as quatro correções estão presentes, nenhum outro defeito material reproduzível na seção. Sem alteração de contagens/classes/estados ou JSON-fonte.

## U23 — teste de compatibilidade macOS — 2026-12-13

- A matriz Node 22/24/26 executou em `macos-15` ARM64 e `macos-15-intel` x64. O CI do commit `2349902244ad8cadb582ccbdbd1e24e15da913a7` terminou `SUCCESS`, 19/19 jobs; os seis pares macOS passaram.
- A primeira execução no commit `5c093892c22259452c524347547164e109ad9baf` expôs duas expectativas de teste dependentes do alias `/var` versus caminho canônico `/private/var`; os testes agora comparam com `realpath`. A mesma execução também apontou hash desatualizado do workflow em `PUBLIC_FILES.json`, regenerado antes da segunda execução.
- Evidência parcial de runtime JS/pacote MCP em macOS ARM64 e x64 para Node 22/24/26. Não valida addon N-API macOS, política N/N-1 de contratos/clientes, upgrade/rollback limpo nem compatibilidade geral; U23 permanece `IN_PROGRESS` e nenhum requisito foi fechado.
- Roll-up inalterado: 0/54 linhas fechadas, 23 parciais, 31 pendentes; denominador provisório, percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: `node --test test/installation.test.js test/cli-diagnostics.test.js` -> 10/10; `npm test` -> 615/615; `npm run check` -> 173 JavaScript, lint 0; `npm run check:release` -> PASS/295; `npm run check:public` -> PASS, 296 tracked/295 allowlisted; GitHub Actions `49132447939` -> `completed/success`, 19/19 jobs no SHA exato `2349902244ad8cadb582ccbdbd1e24e15da913a7`, incluindo os seis jobs macOS ARM64/x64 Node 22/24/26.

## G00 — revisão read-only do lote G03–G05/U07–U12 — 2026-12-13

- Auditoria documental por subagente interno não encontrou erro material reproduzível nos IDs sequenciais e nas citações das cláusulas do Plano. A revisão não inspecionou implementação nem comprovou aceites funcionais.
- Permanecem impedimentos ao freeze: critérios `CRITERION_REQUIRED`/`UNKNOWN` e campos incompletos em vários candidatos; sobreposições G05/U07/U08, G03/G04/U11 e U09/U10 sem decisão átomo a átomo; e relações com V3.2 ainda parciais/`NOT_VERIFIED`.
- `record_class` e `independent_audit_recommendation` continuam propostas consultivas. Nenhuma classe foi aceita como requisito/critério canônico, nenhuma duplicata foi removida e nenhum item/status/denominador foi promovido.
- Roll-up não muda: 0/54 linhas fechadas, 23 parciais, 31 pendentes; unidade/denominador oficiais `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: revisor read-only conferiu `docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md:3–5,315,320,324–339,343–349,365` contra `STATE/PLAN_MASTER_V3.1.txt` e `STATE/GOAL_MASTER_V3.1.txt:22`; não reportou erro reproduzível em IDs/citações, mas enumerou as lacunas acima. A revisão foi documental e não alterou arquivos.

## G00 — revisão read-only do lote G09–G11/U19–U24 — 2026-12-13

- Auditoria documental por subagente interno não encontrou erro reproduzível nos 179 IDs nem nas referências às cláusulas G09–G11/U19–U24 do Plano. Não inspecionou implementação nem confirmou critérios funcionais.
- Bloqueios ao freeze: critérios/limiares e evidências `UNKNOWN` (incluindo replay/resistência, qualidade/recuperação, recursão e benchmark U24); aplicabilidade de perfil remoto, UI existente e macOS ainda sem decisão justificada; classes candidatas de subcheck/merge/constraint/gate não são decisões aprovadas de contagem; crosswalk V3.2 segue analítico e sem reconciliação por átomo.
- As classificações do revisor são informativas, não mudam as obrigações normativas. Nenhum merge, aceite, aplicabilidade ou status foi decidido; denominador não mudou.

EVIDENCE: revisão read-only de `docs/G00_ATOMS_G09_G11_U19_U24_DRAFT.md:3,9,11–27,31–34,43–48,134–137,153–160,167,176–190` contra `STATE/PLAN_MASTER_V3.1.txt:26–28,86–91,97–98`, `STATE/GOAL_MASTER_V3.1.txt:22` e `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:6,20–24,45,47–48`; 179 IDs/citações sem erro reproduzível reportado; estado dos critérios e aplicabilidade continua aberto.

## G01 — inspeção não generativa do Codex CLI — 2026-12-13

- Codex CLI `0.172.0` leu uma configuração MCP em `CODEX_HOME` temporário, com `DZ23_STATE_DIR` separado. `codex mcp list --json` saiu com código 0 e listou o servidor stdio como habilitado e sua configuração.
- A saída não apresentou estado de conexão nem catálogo de ferramentas; o diretório temporário de estado DZ23 permaneceu vazio. Portanto, esta checagem comprova somente leitura da configuração pelo CLI. Não comprova inicialização do servidor, handshake MCP, `tools/list` ou `tools/call`. Nenhuma solicitação generativa foi feita.
- A matriz G01 foi atualizada para distinguir esta observação de um smoke real. G01/U02 continuam `IN_PROGRESS`/`NOT_VERIFIED`; dependem de chamadas reais e matriz com três clientes prioritários.
- Cliente independente adicional: `npm run check:inspector` com cache npm isolado concluiu `INSPECTOR_CHECK=PASS 7/7`; o Inspector oficial fez `tools/list`, `tools/call memory_checkpoint`, `resources/list/read` e `prompts/list/get`. A primeira tentativa no cache npm global falhou porque o diretório npx existente não tinha `package.json`; repetir em cache novo passou. Isso prova o contrato MCP por um terceiro cliente real, sem inferência de modelo, mas não substitui homologação de três harnesses nem cobre stdout, cancelamento e negociação/degradação de capabilities.
- Progresso funcional oficial continua `NOT_VERIFIED`. Roll-up descritivo permanece 0/54 linhas fechadas, 23 parciais e 31 pendentes; `NOT_RELEASE_READY`. A contagem corrigida do inventário de links de merge também foi sincronizada no registro G00; não há aceites ou merges novos.

EVIDENCE: `codex --version` -> `codex-cli 0.172.0`; `codex mcp list --json` sob `CODEX_HOME` temporário -> código 0, configuração stdio habilitada, sem conexão/catálogo na saída; diretório `DZ23_STATE_DIR` temporário -> 0 arquivos; `gh run view 49110794145` -> SUCCESS 13/13 no SHA anterior `70cd6de0a91cd1525eb1367f80775af680a5a14c`; tracker G00 permanece provisório.
EVIDENCE: `npm_config_cache=C:\Users\lmpra\AppData\Local\Temp\dz23-inspector-npm-cache-20261213 npm run check:inspector` -> `INSPECTOR_CHECK=PASS 7/7`, incluindo chamada MCP real `memory_checkpoint`; execução em servidor/estado temporários e sem credenciais de provedor.


## G00 — revisão de atomização e citações G01/U01–U06 — 2026-12-13

- Revisões independentes e comparação direta com o Plano refinaram cinco recomendações: G01:15 `CONDITIONAL`→`CONSTRAINT`; U02:01/U06:08 `CONDITIONAL`→`SUBCHECK`; U05:08–09 `CONDITIONAL`→`SUBCHECK` por serem cenários explícitos de handoff/restart. O acesso condiciona prova/seleção, não dispensa cenários; todos seguem `NOT_VERIFIED`, sem contagem. Clientes extras DZ23 são inventariados/best-effort e aplicabilidade frontend/UX fica proposta `NOT_VERIFIED`.
- Revalidação reproduzível: SHA-256 do Plano externo e de `STATE/PLAN_MASTER_V3.1.txt` coincide; 124/124 IDs únicos do JSON-fonte aparecem no draft; texto exato da cláusula encontra uma linha única para 124/124. No JSON original, 53 referências já apontavam ao corpo e 71 à linha de cabeçalho anterior; o draft versionado aponta ao corpo normativo em 124/124 casos. O draft tem 130 IDs únicos (124 fonte + seis adições G00:22–27) e 134 linhas porque U06:12 inclui quatro subchecks suplementares.
- Tentativa de revisão externa DeepSeek/Gemini não executada: estimativa para dois revisores retornou `max_total_cost_usd=null`/preço desconhecido; AI Bridge reportou `execution_enabled=false` e zero agentes executáveis. Não há base para garantir o teto autorizado de US$0,10.
- Percentual funcional oficial segue `NOT_VERIFIED`; roll-up provisório 0/54 linhas verificadas, 23 parciais, 31 pendentes; `NOT_RELEASE_READY`.

EVIDENCE: `node -e` comparando SHA, IDs e linhas de cláusula do JSON/draft/Plano -> 124/124 alinhados ao corpo no draft, 0 erro; `mcp__dz23_subagents__cost_estimate(consensus, models=2)` -> custo máximo desconhecido; `mcp__ai_bridge__bridge_health` e `bridge_list_agents` -> execução desabilitada, 0 executáveis; revisão independente read-only -> três recomendações com condicionalidade ampliada.

## G01 — Claude Code read-only connection smoke — 2026-12-13

- Com o código do servidor no SHA `20db1a72b6fe61af678849b96e56e2f984e35d59`, Claude Code `2.1.332` foi configurado via `claude mcp add-json --scope local` dentro de diretório temporário, com `DZ23_STATE_DIR` isolado. `claude mcp list` saiu com código 0 e exibiu `dz23-smoke` como `Connected`: evidência de conexão/health-check MCP real do Claude Code com este servidor. Não houve `tools/call`, pedido generativo nem validação de todo o catálogo/capabilities.
- O comando também enumerou e health-checkou servidores já configurados globalmente; o teste não foi totalmente isolado. Removi o servidor local com `claude mcp remove --scope local`, removi o registro temporário vazio de projeto da configuração do Claude e apaguei o diretório/estado temporário. O worktree permaneceu limpo.
- CI do commit de documentação anterior `20db1a7` terminou `SUCCESS` 13/13 no SHA exato (`49113980279`). Esta CI valida aquele checkpoint; a observação de Claude é um smoke manual local.
- G01 permanece `IN_PROGRESS`: falta chamada real de ferramenta e completar matriz mínima de três clientes. Progresso funcional oficial permanece `NOT_VERIFIED`; roll-up provisório 0/54 linhas verificadas, 23 parciais, 31 pendentes; `NOT_RELEASE_READY`.

EVIDENCE: `claude --version` -> `2.1.332`; `claude mcp list` -> `dz23-smoke ... Connected`, exit 0; `claude mcp remove --scope local dz23-smoke` -> servidor removido; verificação de configuração temporária -> sem referência de servidor e projeto temporário vazio removido; CI `49113980279` -> SUCCESS 13/13, SHA `20db1a72b6fe61af678849b96e56e2f984e35d59`.

## Atualização do checkpoint G08 — 2026-12-13

- O commit `fd5785ba5dca52c9ccff328b6f7f5736b478645a` passou GitHub Actions run `49105672377`: `SUCCESS`, 13/13 jobs. A matriz Windows/Linux, cobertura, Inspector, contratos, auditoria pública e runtimes nativos passaram.
- CI do commit `06b6d9b42671f05a13fb5a7d10e7020ca714bac2` concluiu `SUCCESS`, 13/13 jobs; passaram cobertura, testes Windows/Linux em Node 22/24/26, MCP Inspector, auditoria pública e runtime nativo.
- Removida uma asserção local excessivamente estrita do teste de timeout de Git: `termination_failed` pode variar sob corrida de encerramento no Windows. O teste continua exigindo timeout, comando incompleto e ausência do arquivo sentinela após aguardar; portanto verifica o efeito funcional sem assumir o resultado interno do `taskkill`.
- A primeira execução `npm test` após o ajuste terminou 609/611. Falharam por tempo: o teste Docker de timeout (não observou produtor/consumidor ativos antes do prazo) e um teste de recuperação de missão que excedeu 30 s. Ambos passaram isolados. Depois, sem outros processos locais `node --test` concorrentes, a suíte completa passou 611/611 em 157,5 s; a causa dos dois atrasos anteriores permanece não comprovada.
- Nenhum requisito promovido. Roll-up permanece **0/54 fechados (0%); 23 parciais; 31 pendentes**, denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49105672377 --json status,conclusion,headSha,jobs` -> `completed/success`, SHA exato `fd5785ba5dca52c9ccff328b6f7f5736b478645a`, 13/13; `gh run view 49104749940` -> success no SHA `06b6d9b42671f05a13fb5a7d10e7020ca714bac2`; `npm test` inicial -> 609/611 e rerun após ausência de outros test runners Node -> 611/611 em 157,5 s; os dois testes temporais previamente falhos passaram no rerun integrado; causa dos atrasos anteriores não comprovada.

## G00 — follow-up de rastreabilidade U15/U17 — 2026-12-13

- Revisão read-only independente identificou citação incorreta do GOAL §6, falta de referências explícitas V3.2, obrigações de runbook agrupadas, claims U17 sem caminhos e uma afirmação desatualizada sobre restore medido. Correções foram aplicadas em `G00_GOAL_U15_U17_CROSSWALK_DRAFT.md`; revisão independente de follow-up do diff ainda pendente.
- Novo follow-up independente em `G00_GOAL_U15_U17_CROSSWALK_DRAFT.md` encontrou um cross-reference interno incorreto, agrupamento de obrigações U17/GOAL §10 e origem dos alvos RPO/RTO pouco explícita. Corrigi a linha apontada, separei harness-neutral/discovery/autorização, replanejamento/orçamento, checkpoint/retomada e relatório/U15, citei `MEMORY_STORE_CONTRACT.md:199–211` como origem delegada dos targets e rotulei §§14–15 como hipóteses temáticas. Uma frase sem citação sobre autorização local também foi removida; o revisor confirmou o follow-up sem regressões materiais.
- Revisão independente adicional propôs relações candidatas específicas entre §§03–06/10 do Adendo e U15/U17. Acrescentei ao índice as conexões e limites de campo/capability, compatibilidade, UX/handoff, autorização/workspace e custo/ledger; o follow-up confirmou linhas 54–57/61 e destinos Markdown, sem equivalência, implementação ou aceite. CI `49137395618` no SHA `2d4ad737dc1acbb439108824f647d672580f7ea8` terminou `SUCCESS`, 19/19 jobs.
- O crosswalk agora separa sete cenários de runbook e documenta quais procedimentos existem para provider/quota, corrupção, fila, backup e restore, versus gaps para troca de harness, rollback integrado e incidente. O índice V3.2 aponta os crosswalks §§03–15 e marca que §§03–06 e §10 ainda não mapeiam U15/U17 diretamente; todos seguem `NOT_VERIFIED`.
- Reconciliei quatro runs de restore sem misturá-los: `MEMORY_STORE_RECOVERY_RTO_SAMPLES.json` registra três runs anteriores e `MEMORY_STORE_RECOVERY_RTO.json` um run posterior de source SHA diferente, com RTO observado de 4,512.108 ms. `MEMORY_STORE_CONTRACT.md` agora descreve ambos os artefatos e remove valores antigos sem suporte nos registros atuais. Isso não mede RPO, não simula perda real e não generaliza para outros perfis. Corrigi a conclusão anterior de ausência de medida, cuja busca não cobria o JSON.
- Recontagem direta: 36 linhas G/U (15 `IN_PROGRESS`, 19 `NOT_VERIFIED`, 2 `NOT_STARTED`) + 18 H (8 `PARTIAL`, 8 `NOT_VERIFIED`, 2 `NOT_STARTED`) = 54. Resultado funcional: **0/54 fechados (0%); 23 parciais; 31 pendentes**. Denominador provisório porque G00 continua aberto; nenhum requisito, merge ou aceite foi promovido.
- Checks documentais locais: `npm run check:public` PASS (296 tracked/295 listed); `npm run check:release` PASS (295 arquivos); `git diff --check` PASS. O SHA `cf9c8b657007d590d6a9ff2bc69456b1b3b57a3f` passou CI run `49101227781`, SUCCESS, 13/13 jobs, incluindo matriz Node, MCP Inspector, coverage, auditoria pública e provas nativas Windows/Linux.

EVIDENCE: revisões read-only Laplace e Chandrasekhar -> achados/correções registrados abaixo; `STATE/GOAL_MASTER_V3.1.txt:28–29` -> regra de tarefas independentes está em L28; `docs/MEMORY_STORE_CONTRACT.md:197–218` e artifacts RTO -> runs sintéticos separados, RPO ainda não medido; `docs/OPERATIONS.md:177–197,383,385,457–463` -> reparo/quota/fila documentados parcialmente; parser PowerShell -> G/U 36, H 18 e estados acima; checks locais -> exit 0; `gh run view 49101227781 --json status,conclusion,headSha,jobs` -> completed/success, 13/13 jobs, SHA `cf9c8b657007d590d6a9ff2bc69456b1b3b57a3f`. Nenhum requisito promovido.

EVIDENCE: auditoria documental read-only Pauli the 2nd -> `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:17–18,32–44,65–66`; compare `STATE/PLAN_MASTER_V3.1.txt:73–80`, `STATE/GOAL_MASTER_V3.1.txt:22,34–35,40–42`, `docs/MEMORY_STORE_CONTRACT.md:199–233`. Follow-up confirmou correção da referência, atomização, RPO/RTO como metas delegadas e ausência de claim de release; última ressalva sobre autorização sem evidência foi removida e confirmada. Revisão documental, sem teste de runtime. Nenhum estado, requisito ou denominador alterado.

EVIDENCE: auditoria read-only Ramanujan the 2nd -> índice `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:54–57,61`; Adendo V3.2 linhas 12,15,18,21,33 e U15/U17 em `STATE/PLAN_MASTER_V3.1.txt:74,80`; cinco links relativos conferidos como existentes; follow-up sem achado material. GitHub Actions `49137395618` -> 19/19 jobs success no SHA `2d4ad737dc1acbb439108824f647d672580f7ea8`; revisor não alegou testes de implementação.

## G08/U10 — limitar saída e falha da inspeção Git local — 2026-12-13

- `runGit` limita conjuntamente stdout e stderr usando o teto configurado (com decoder UTF-8), espera o resultado de encerramento da árvore em timeout/excesso de saída e reporta sinais explícitos. `safeRepository`, `gitReadonly` e os consumidores em `sandbox.js` recusam saída incompleta/timeout/encerramento não confirmado. O corte preserva pares substitutos Unicode; configs parciais recebem um limite fallback explícito.
- Testes cobrem configuração local acima do teto, burst combinado stdout+stderr, rejeição de `git status` incompleto, saída Unicode truncada sem substituto isolado, fallback quando falta `workspaceMaxOutputChars` e timeout que impede processo-filho de gravar sentinel depois do retorno.
- Duas revisões independentes read-only: Poincare identificou três P2 e um P3; correções integradas. Follow-up Hegel não encontrou P0–P2 remanescentes e confirmou os dois ajustes finais. A revisão foi estática; execução de testes foi feita localmente pelo executor.
- Isto melhora contenção de memória e integridade da inspeção Git. **Não** estabelece quotas de CPU/RAM/processos do Git host, não fecha G08/U10 e não promove linhas-pai. Gemini/DeepSeek não foram usados: o estimate atual não informa limite máximo de custo para Gemini e, assim, não comprova respeito ao teto de US$0,10 autorizado.
- Métrica funcional inalterada: **0/54 fechados (0%); 23 parciais; 31 pendentes**; denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: `node --test test/workspace.test.js` -> 7/7 no Windows; `npm test` -> 608/608; `npm run test:contract` -> 46/46; `npm run test:gate` exit 0 -> 93.23% linhas, 82.80% branches, 89.70% funções (thresholds 90/75/80); `npm run check` -> 173 JS, 0 lint; `git diff --check` -> PASS. Revisão read-only de Poincare -> 3 P2/1 P3 identificados; follow-up Hegel -> sem P0–P2 remanescentes após correções. `npm run check:release` -> PASS/295; `npm run check:public` -> PASS/296 tracked, 295 listed; `gh run view 49098559538` -> SUCCESS 13/13 no SHA exato `248cd4965fe9b2f767ad90d70e8c4ae0a5dc8019`. CI valida o checkpoint e os gates configurados; G08/U10 não está fechado e nenhum requisito foi promovido.

Snapshot date: 2026-12-13. Normative sources: [GOAL_V3.1_REQUIREMENTS_MATRIX.md](./GOAL_V3.1_REQUIREMENTS_MATRIX.md) and [GOAL_V3.2_ADENDUM_TRACEABILITY.md](./GOAL_V3.2_ADENDUM_TRACEABILITY.md). This report distinguishes closed requirement rows from partial implementation evidence.

## Roll-up provisório das linhas rastreadas

O GOAL MASTER define o percentual oficial como requisitos obrigatórios `VERIFIED` dividido pelo total obrigatório, incluindo bloqueados. **Esse percentual oficial ainda é `NOT_VERIFIED` e não pode ser calculado**, pois G00 não congelou a unidade de contagem, a independência/aplicabilidade dos itens nem o denominador obrigatório. O painel atualmente rastreia 54 linhas provisórias: **0 fechadas, 23 parciais (42,6% das linhas) e 31 pendentes; estado `NOT_RELEASE_READY`**. Esse roll-up descreve apenas as linhas atualmente registradas; não significa que 0% do trabalho do projeto foi feito nem equivale a percentual final de conclusão.

EVIDENCE: `STATE/GOAL_MASTER_V3.1.txt:21,37` -> exige origem/perfil/critério/estado/evidência por requisito e define percentual pelos requisitos obrigatórios verificados; `docs/GOAL_V3.2_ADENDUM_TRACEABILITY.md:9` -> A01–A09 são subentregas e H01–H18 casos de homologação, sem regra que torne cada linha um item independente do denominador; parser das linhas rastreadas -> G/U 36 (15 `IN_PROGRESS`, 19 `NOT_VERIFIED`, 2 `NOT_STARTED`), H 18 (8 `PARTIAL`, 8 `NOT_VERIFIED`, 2 `NOT_STARTED`), roll-up provisório 0 fechadas, 23 parciais e 31 pendentes. A unidade e o denominador seguem `NOT_VERIFIED` até G00 congelar a matriz.

## G00 — reconciliação independente do crosswalk U10

- Auditoria read-only independente conferiu os 29 candidatos U10. As citações compostas brutas do JSON foram mantidas; a revisão verificou o corpo de V3.2 §11 L36 e §09 L30 para U10:06. H11 foi registrado como relação analítica para U10:12–27; a ressalva de perfil remoto ficou limitada a U10:04–05.
- U10:08–11 continuam quatro provas distintas de não divulgação. O link bruto para U10:07 não prova equivalência e nenhum merge foi aplicado. As 29 decisões permanecem `NOT_VERIFIED`; critérios de aceite e implementação continuam sem aprovação.
- Isso melhora a qualidade do inventário G00, sem fechar requisito nem alterar a métrica funcional provisória.

EVIDENCE: auditoria independente read-only U10:01–29 -> achados P2/P3 citando linhas do Plano/Adendo/crosswalk; `docs/G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md` -> citações corrigidas, H11 analítico, ressalva remota localizada e sem merge; roll-up continua 0/54 fechado, 23 parcial, 31 pendente.

- O checkpoint documental foi enviado no commit `e03e085d30b948f947b461eb446ceddf533ffaa8`. GitHub Actions `49092886008` concluiu `SUCCESS`, 13/13 jobs, no SHA exato. Isso valida os gates configurados para esse commit; não altera a conclusão de segurança/aceite do U10 nem fecha requisitos.

EVIDENCE: `gh run view 49092886008 --json headSha,status,conclusion,jobs` -> head SHA `e03e085d30b948f947b461eb446ceddf533ffaa8`, `completed/success`, 13/13 jobs.

## G00 — conferência direta dos candidatos U09

- A fonte U09 foi reconferida contra o Plano Master. A citação composta original do JSON foi preservada, e a revisão checou o corpo de V3.2 §11 L36 (a linha 35 citada é o título). A decisão G00 prévia de que U09:02–09 são campos do registry foi preservada.
- A disponibilidade condicional de adaptadores e a natureza de U09:26–31 como cenários de teste foram explicitadas; H11 aparece só como relação analítica em U09:26–30. Os 32 candidatos permanecem `NOT_VERIFIED`.
- Isso é reconciliação do inventário; não comprova implementação/aceite nem altera a métrica funcional.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:56`; `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:36`; `docs/G00_ATOMIZATION_AUDIT_DECISIONS.md:415`; `docs/GOAL_V3.2_A_H_CROSSWALK_DRAFT.md:41`; candidatos U09:01–32 no crosswalk atualizado -> estado NOT_VERIFIED preservado.

## G00 — correção de interpretações U12

- U12:10–11 permanecem ligadas como recomendação-fonte de UX, sem aceitar equivalência/merge. U12:15–16 ficam descritas como provas independentes; o link-fonte para U12:13–14 é inconsistente porque trata de paths/plataformas.
- Os estados de aceitação continuam `NOT_VERIFIED`; a correção só remove uma contradição na justificativa do crosswalk.

EVIDENCE: `docs/G00_ATOMIZATION_AUDIT_DECISIONS.md:278,415,429`; `docs/G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md` triagem U12:15–16; candidatos U12 atuais em `docs/G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md`.

## Fidelidade das citações e CI do crosswalk G00

- Comparação atual por ID das citações compostas originais no JSON externo versus crosswalk U09/U10: 61/61 iguais após manter separados os comentários analíticos de auditoria; os dados-fonte não foram reescritos.
- No commit `72560d1`, a primeira tentativa CI teve uma falha Ubuntu/Node 22 no teste Docker de timeout/limpeza; o erro reportado foi `Docker sandbox container cleanup did not complete reliably` onde o teste esperava `repository staging timed out`. O rerun da tentativa 2 passou. O SHA subsequente `548e68a`, sem mudança de código entre ambos, passou CI 13/13. Registra-se como falha intermitente observada, sem alegar correção de runtime; G08/U10 continuam abertos.

EVIDENCE: PowerShell comparou JSON `DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12.json` aos campos brutos do crosswalk -> 61 linhas U09/U10, 0 diferenças em `source_clause`; `gh api .../actions/runs/49093557023` -> attempt 2 `success` no SHA `72560d1`; `gh run view 49093704646` -> `success`, 13 jobs, SHA `548e68ae0fe7efb09d082da8d46133a3f2fa913e`.

## G08 — diagnóstico da falha intermitente de cleanup

- Após uma falha isolada no CI de Ubuntu/Node 22 durante limpeza Docker, registrei classes de erro limitadas (`docker_cleanup_rm_exit_nonzero`, `docker_container_removal_in_progress`, `docker_child_process_close_timeout`) e incluí a causa classificada em `ToolError.details`; o caminho continua falhando fechado quando remoção ou fechamento de subprocessos não é confirmado.
- O teste de integração agora verifica ausência de containers vazados antes de exigir que a mensagem identifique o timeout de staging. A falha não foi reproduzida localmente: suíte focada anterior 18/18; após a nova classificação, o teste específico do controle de cleanup passou 1/1. A suíte completa 605/605 passou antes dessa última asserção adicional. CI do código atual ainda pendente.
- Esse diagnóstico não prova isolamento nem estabilidade em todos os engines; G08/U10 continuam `NOT_VERIFIED`, sem promoção.

EVIDENCE: primeira tentativa CI `49093557023`/Ubuntu Node 22 -> `patch_validate timeout terminates...` falhou porque cleanup reportou falha; rerun attempt 2 -> SUCCESS. Mudanças atuais: `src/cleanup-queue.js`, `src/sandbox.js`, `test/dashboard-sandbox-420.test.js`; `npm run check` -> 173 JS/0 lint; cleanup-control case -> 1/1; `npm test` no diff funcional -> 605/605; release/public -> PASS (295; 296 tracked/295 listed).

## G08 — tratar corrida de remoção `--rm` confirmando ausência

- CI exato `2bd9565` reproduziu `docker_container_removal_in_progress` durante um staging normal (Ubuntu/Node 24). Corrigi `removeDockerContainer`: quando `docker rm -f` relata que a remoção automática está em curso, consulta `docker inspect` com prazo limitado e só considera a limpeza concluída quando o daemon confirma ausência. Se o container continua visível, a verificação falha ou o prazo termina, segue fail-closed.
- Adicionei teste determinístico para a sequência rm em andamento → container visível → container ausente, mais timeout bounded. Local, cleanup tests 4/4; antes da última alteração bounded, integração Docker de staging e timeout passou em 6/6; `npm run check` 173/0; release/public PASS.
- A suíte total e o CI do novo SHA ainda precisam passar. G08/U10 seguem `NOT_VERIFIED`; não promovo requisito.

EVIDENCE: `gh run view 49095411121 --job 151021170752 --log-failed` -> falha `docker_container_removal_in_progress` na fase de staging (cleanup `timed_out:false`); `node --test --test-name-pattern="Docker cleanup" test/dashboard-sandbox-420.test.js` -> 4/4; `npm run check` -> 173 JS/0 lint; release/public -> PASS (295; 296 tracked/295 listed).

## G08 cleanup failure reporting and bounded process termination — code CI passed

- `src/cleanup-queue.js` now reports cleanup callback failures and continues to process subsequently requested containers. Docker control commands reject spawn errors, failed exit codes and timeouts; a missing container response is accepted only as already removed. `src/process-tree.js` awaits Windows `taskkill` with a bounded timeout and reports whether tree termination was confirmed. Docker cleanup records a failure when child processes do not close within the bound or `docker rm` fails; `patch_validate` returns `sandbox_setup_failed` when cleanup is unreliable.
- Verification on the current diff: `npm run check` -> 173 JavaScript files / 0 lint; focused Docker suite -> 18/18; `npm test` -> 605/605; `npm run test:contract` -> 46/46; `npm run test:gate` -> PASS, 93.32% lines / 82.89% branches / 89.68% functions; `npm run check:package` -> PASS, 198 files, offline clean install.
- Independent read-only review of this final process termination diff found no P1/P2 remaining. `npm run check:release` and `npm run check:public` need a final pass after manifest regeneration; exact-SHA CI `49091381088` passed SUCCESS 13/13 on code SHA `e0693bb94e2b0717c3a28159052910a1c169c42c`.
- This remains partial G08/U10 evidence. It verifies cleanup control paths and bounded child-process handling, not the complete approved workspace trust model, all platforms/filesystems/engines, shared resource budgets, remaining threat-model tests, or whole-goal acceptance. No requirement is promoted.
- Functional roll-up remains **0/54 closed; 23 partial; 31 pending**, denominator provisional; `NOT_RELEASE_READY`.

EVIDENCE: test:focus 18/18; full suite 605/605; contract 46/46; check 173 JS/0 lint; test:gate 93.32% / 82.89% / 89.68%; package smoke 198 files; reviewer static audit -> no P1/P2 in latest cleanup scope. Current exact-SHA CI `49091381088` -> SUCCESS 13/13 on `e0693bb94e2b0717c3a28159052910a1c169c42c`.
## G08 cleanup queue race regression — current local diff (CI pending)

- Extracted the asynchronous cleanup-name queue into `src/cleanup-queue.js`; a later cleanup request can add the consumer while producer-only cleanup is already awaiting, and the active drain processes it before settling. Added deterministic regression `Docker cleanup queue retains consumer added after producer EPIPE cleanup began`.
- `npm run check` passed: 172 JavaScript files, 0 lint. `node --test test/dashboard-sandbox-420.test.js` passed 15/15. `npm test` passed 602/602. `npm run test:contract` passed 46/46. `npm run test:gate` passed at 93.31% lines / 82.83% branches / 89.69% functions. `npm run check:package` passed with 197 files and offline clean install.
- Release/public checks must be rerun after adding the new source file and regenerating `PUBLIC_FILES.json`; exact-SHA CI for this current diff is pending. Independent review confirmed the previous implementation's race logic; the helper extraction and deterministic regression are a new diff and still need review at the integrated SHA.
- This is partial G08/U10 evidence only. The test verifies queue behavior, not full Docker EPIPE/container integration. Host metadata preflight quotas, shared producer-consumer budget, platform/profile acceptance and full security review remain open; no requirement promotion.
- Functional roll-up remains **0/54 closed; 23 partial; 31 pending**, denominator provisional; `NOT_RELEASE_READY`.

EVIDENCE: `npm run check` -> 172 JavaScript files/0 lint; focused Docker suite -> 15/15; `npm test` -> 602/602; contract -> 46/46; gate -> 93.31% / 82.83% / 89.69%; package smoke -> 197 files. Exact SHA CI for this diff: pending.
## G08 continuation — Docker resource-limited Git producer (local checks pass; CI pending)

- Docker-mode `patch_validate` now runs `git rev-list` and `git pack-objects` in a separate resource-limited producer container. The producer receives Git metadata through read-only bind mounts (common Git directory for linked worktrees; common and per-worktree directories separately where required), runs with network disabled, read-only rootfs, dropped capabilities, `no-new-privileges`, CPU/memory/PID limits and a bounded `/tmp`, then streams the pack to the existing resource-limited consumer. The consumer still does not mount the original workspace or producer metadata. Remote/unclassifiable Docker endpoints continue to fail closed.
- Local Windows host + Docker Desktop Linux engine evidence: the producer→consumer pack probe succeeded; focused integration suite `node --test test/dashboard-sandbox-420.test.js` passed 14/14, including normal staging, linked worktree, `--separate-git-dir`, recursive workspace/Git metadata snapshots, timeout with both producer and consumer active, and container cleanup. `npm run check` passed 171 JavaScript files/0 lint; `npm test` passed 601/601; `npm run test:contract` passed 46/46; `npm run test:gate` passed at 93.28% lines / 82.69% branches / 89.67% functions; `npm run check:package` passed (196 files, offline clean install). `npm run check:release` passed for 293 files; `npm run check:public` passed (294 tracked/293 listed); `git diff --check` passed. Exact-SHA CI `49086746456` completed SUCCESS, 13/13 jobs, on code SHA `1c447914c8ffb2c521e41edffcfccd712427c1ca`; the CI confirms this code diff but does not close G08/U10.
- Independent review found and prompted correction of false classification of exit code 137; it is now `terminated` unless timeout/cleanup was requested, and the caller handles a staging timeout first. Independent review confirmed the shell-wrapper argument behavior and verified the queued EPIPE-to-timeout cleanup fix; no P1/P2 remains for that race. Docker-on-Windows CI has not yet verified these local changes.
- This is partial G08/U10 evidence only. Host-side preflight/metadata inspection still executes Git and directory scans outside Docker hard quotas; separate producer/consumer caps are not one shared job budget; trusted-writer/TOCTOU provenance, other engines/filesystems/platforms, failure/EPIPE matrix, full security review, rollback and profile acceptance remain open. Do not mark G08/U10 verified.
- G00 local audit: six G00:22–27 candidates are subchecks, not proven distinct requirements; G00:26 now separates source-backed risk/bloqueio fields from proposed operational fields. No requirement/merge promoted.
- Current functional roll-up remains **0/54 closed; 23 partial; 31 pending**, denominator provisional; `NOT_RELEASE_READY`.

EVIDENCE: `node --test test/dashboard-sandbox-420.test.js` -> PASS 14/14 on local Windows host with Docker Desktop Linux engine; live-timeout test observed producer and consumer names, timeout response and zero newly surviving containers; `npm run check` -> 171 JavaScript files/0 lint; `npm test` -> 601/601; `npm run test:gate` -> 93.28% lines / 82.69% branches / 89.67% functions; `npm run check:package` -> PASS, 196 files; `npm run check:release` -> PASS, 293 files; `npm run check:public` -> PASS, 294 tracked / 293 listed; `git diff --check` -> PASS; CI run `49086746456` -> SUCCESS 13/13 on exact code SHA `1c447914c8ffb2c521e41edffcfccd712427c1ca`; no requirement promotion.

## G08 continuation — refuse remote Docker endpoints before workspace streaming (local checks pass; code and documentation CI passed)

- `patch_validate` now checks one captured Docker CLI environment's active context endpoint before starting `rev-list`/`pack-objects`, and reuses that same environment for `docker run`. It allows local Unix sockets, Windows local named pipes and numeric IPv4/IPv6 loopback; explicit remote, credential-bearing, path/query-extended or unclassifiable endpoints fail closed without echoing the endpoint. This classifies the configured endpoint; it does not authenticate the daemon or detect a local socket proxy. Git pack generation disables delta search and uses one compression thread to reduce host overhead; the timeout remains operational, not a kernel CPU/memory quota.
- Current local evidence: `node --test test/dashboard-sandbox-420.test.js` PASS 8/8; `npm test` PASS 594/594; `npm run test:gate` PASS, 93.25% lines / 82.84% branches / 89.36% functions; contract PASS 46/46; check PASS, 171 JS / 0 lint; package smoke PASS, 195 files; release PASS/292; public audit PASS, 293 tracked / 292 listed; `git diff --check` PASS. CI run `49064760537` on pushed SHA `464d868e97dbb9ba8db3487f2a4a01b371aae4b4` failed the release/public manifest checks because `PUBLIC_FILES.json` still had the old `src/sandbox.js` hash. The manifest was regenerated and pushed in commit `e471723c796d00c591d7faa82e49d94d807cc991`; GitHub Actions run `49065684929` completed SUCCESS 13/13 on that exact SHA. The documentation follow-up SHA `ad1667847425a332cab65774be1058d0c7ca767f` also passed CI run `49066010284`, SUCCESS 13/13.
- GitHub Actions run `49064504575` SUCCESS 13/13 on exact code SHA `7b56cb058915b744ad3692983b5b0da6f115a5b3`, including the endpoint guard. Paid DeepSeek/Gemini consensus was not called: current estimate returned unknown maximum cost, which fails closed under the US$0.10 cap. A new internal reviewer was unavailable because agent capacity was exhausted and the Chat On Steroids tunnel returned `tunnel_client_not_seen`; independent review of the follow-up remains pending.
- G08 remains `NOT_VERIFIED`: the host Git processes still have no kernel-enforced CPU/memory quota; trusted-writer policy, full workspace provenance and cross-platform threat boundary remain open. Roll-up unchanged: **0/54 closed, 23/54 partial (42.6%), 31 pending**; denominator provisional; `NOT_RELEASE_READY`.

## G08 continuation — bounded Docker repository staging (local, not release verified)

- The Docker path now streams Git objects from the host into the container, initializes/checks out the requested HEAD and applies the patch inside `/work`; the original workspace is not bind-mounted. `/work` has a Docker tmpfs byte limit from `DZ23_SANDBOX_MAX_STAGING_BYTES`. The patch is a separate read-only bind mount and `/tmp` is a separate 256 MiB tmpfs, so the `/work` limit is not an aggregate quota for all temporary data.
- Added a pinned Node 22 slim based sandbox image with Git and `npm run sandbox:build-image`. The package smoke check includes the build script and Dockerfile.
- Local evidence: `node --test test/dashboard-sandbox-420.test.js` PASS 6/6, including a 64 MiB `/work` capacity/ENOSPC integration check; `npm test` PASS 592/592; `npm run test:gate` PASS (coverage 93.27% lines, 82.74% branches, 89.41% functions); `npm run test:contract` PASS 46/46; `npm run check` PASS; `npm run check:release` PASS; `npm run check:public` PASS; `npm run check:package` PASS; `npm run sandbox:build-image` PASS.
- Independent read-only review identified and prompted fixes for producer child-process error handling/close ordering and clarified the scope of the tmpfs limit. Commit `83f4e6e9063f25f49e999d010789638ae2a271ff` was pushed to `codex/goal-v3.1-g03`; GitHub Actions run `49062546767` completed SUCCESS, 13/13 jobs on this exact SHA, including coverage, MCP contract/Inspector on Linux and Windows, Linux/Windows Node 22/24/26, native Linux and Windows checks, and public-file audit. G08 remains `NOT_VERIFIED`; the local integration and configured CI do not verify every supported Docker host, hostile workspace writer isolation, full external threat boundary, or all G08/U10 acceptance criteria.
- Roll-up unchanged: **0/54 closed, 23/54 partial (42.6%), 31 pending**; denominator provisional; `NOT_RELEASE_READY`.

## Latest CI update — bound host staging admission

- GitHub Actions run `49058526801` completed SUCCESS, 13/13 jobs, zero failures, on exact SHA `b5662c6324d3e0c7aa51115e8fbd22d7ea11ecc9`; this includes the Windows Node 26 regression job that was still running in the previous checkpoint.
- This confirms only configured CI checks on that SHA. The host staging cap remains a preflight estimate, not an OS-enforced disk quota; G08 remains `NOT_VERIFIED` and the functional roll-up does not change.
- Roll-up remains **0/54 closed, 23/54 partial (42.6%), 31 pending**; denominator provisional; `NOT_RELEASE_READY`.

## Latest CI update — Docker scratch-copy correction

- Commit `a13f7af85da7ce42a18bbe895eaaa0429d1ee067` replaces `cp -a` with `cp -R` to avoid requesting ownership changes inside the capability-dropped container. GitHub Actions run `49051251346` completed SUCCESS, 13/13 jobs on this exact SHA, including coverage, Linux and Windows Node 22/24/26, native workspace Linux/Windows and MCP Inspector. The previous run `49050628134` failure is resolved for this revision.
- The CI result verifies this commit's configured gates; it does not prove all G08/U10 requirements or hostile workspace isolation. Docker kernel sharing and the absence of an OS-enforced host staging quota remain limitations. No requirement row changed status.
- Roll-up remains **0/54 closed, 23/54 partial (42.6%), 31 pending**; denominator provisional; `NOT_RELEASE_READY`.

## Current reconciled roll-up — 2026-12-12

- **0/54 rows fully closed (0%)**; this is acceptance closure, not total work completed.
- **23/54 rows have partial work recorded (42.6%)**: 15 G/U rows marked `IN_PROGRESS` in the requirements matrix plus 8 H scenarios marked `PARTIAL` in the V3.2 traceability ledger.
- **31/54 rows remain pending**: 27 `NOT_VERIFIED` plus 4 `NOT_STARTED` across those same two sources.
- These are row counts on the historical 54-row roll-up (36 G/U + 18 H), not a final atomic denominator. G00 has not frozen the matrix. No single weighted “functional progress” percentage is supported by the current acceptance model.
- This reconciliation supersedes the older 22/54 partial (40.7%) roll-up repeated in historical checkpoint notes below. Preserve those entries as historical evidence; use this section for the current provisional count.

## Latest G08 implementation — isolate host-side Git filters

- Review of the Docker staging path found that host-side `git checkout` inherited the operator's global Git configuration. A workspace `.gitattributes` filter plus a matching global `filter.*.smudge` could execute that configured program during host-side clone/checkout, before the Docker boundary.
- `patch_validate` now writes an empty per-invocation global Git config under its temporary home and passes it to every Git operation in this flow through `GIT_CONFIG_GLOBAL`. System config remains disabled and the child environment stays allowlisted. Repository-local risky config remains refused by `safeRepository`.
- The regression fixture first proves that an unisolated clone/checkout runs a harmless marker filter from global Git config; then it proves `patch_validate` completes without the marker. It covers `HOME/.gitconfig`, the default HOME XDG path, and explicit `XDG_CONFIG_HOME`; its reproduction subprocess uses an explicit minimal environment. Focused sandbox file: 6/6, including Docker; full `npm test`: 592/592, 0 skips; contract: 46/46; check: 170 JS, 0 lint; coverage gate: PASS at 93.27% lines / 83.18% branches / 89.97% functions; release/public/package gates PASS.
- Independent read-only review found no P0–P2 in this diff. One P3 concerning inherited Git environment in the test was corrected; follow-up confirmed it closed. This is scoped review, not a full G08 audit. Exact-SHA CI `49053303040` -> SUCCESS 13/13 on `b2a0b21b25e48e3530638ceba747edb0a2794adf`.
- This closes only the host Git global-filter execution path in `patch_validate`. G08 remains `NOT_VERIFIED`: preflight staging admission is now implemented, but is not an OS-enforced quota; Docker shares the host kernel, workspace provenance policy/enforcement is incomplete, and native distribution, broader boundary tests, approvals/rollback, and full independent security review remain open. Roll-up unchanged: **0/54 closed, 23/54 partial (42.6%), 31 pending**; `NOT_RELEASE_READY`.

## Latest G08 audit finding — native Linux FIFO open

- A read-only subagent audit identified a P2 in the experimental Linux N-API reader: it opened a path with `O_RDONLY` and only then checked `S_IFREG`; reading a FIFO could block the synchronous Node thread indefinitely. The audit also noted that `openat2`/kernel support is limited to configured CI runners and is not a universal Linux guarantee.
- Worktree correction pins the directory entry with `O_PATH`, rejects non-regular files before opening for I/O, reopens the pinned inode via `/proc/self/fd/<fd>` using `O_NONBLOCK`, and verifies device/inode identity. Missing procfs fails closed. A bounded Linux child-process smoke creates a FIFO and checks direct addon read, `workspace_read`, and `workspace_search`; the parent kills/fails the probe after 5 seconds if it blocks.
- Local evidence before exact-SHA CI: `cargo fmt --check` PASS; `cargo check --locked` for `x86_64-unknown-linux-gnu` and `x86_64-pc-windows-msvc` PASS; `node --check native/workspace-napi/runtime-smoke.mjs` PASS. See the exact retry outcome and independent scoped review in the next bullet.
- Exact-SHA CI `49054752127` on `544a90d4be1583c01e48021a840fc053fc4744dc` failed only in `Native workspace N-API runtime (Linux)` (12/13 jobs succeeded): the test searched the whole root and encountered an unrelated intentional hardlink after direct FIFO denial and `workspace_read` denial had passed. The smoke fixture now confines search to a dedicated `fifo-dir`; no production code changed in this correction. Retry CI `49055333224` on `dda52f10a8807f6a6bb4b617a1c7e2faae649ba3` -> SUCCESS 13/13, including Linux N-API FIFO runtime and Windows native proof. Independent read-only review found no P0–P2 in scope; concurrent hardlink-count change remains a known limitation. G08 stays NOT_VERIFIED and no row status changes.
- Documentation now states the Linux backend requires kernel 5.6+ with `openat2` enabled, `/proc/self/fd`, and that seccomp may block the syscall; it fails closed when unavailable and refuses special files. The supported kernel/filesystem matrix remains unverified. G08 remains `NOT_VERIFIED`; roll-up is still **0/54 closed, 23/54 partial (42.6%), 31 pending**, `NOT_RELEASE_READY`.

## G08 continuation — bound host staging admission

- `patch_validate` now estimates staging before clone using Git metadata directories/object storage, `HEAD` blob sizes, and patch bytes. File allocations are rounded to the detected temp-filesystem block size; preflight fails closed if `statfs` cannot provide it. Checkout also reserves directory blocks and up to 2x blob size for CRLF expansion. It adds 25% plus 16 MiB for residual metadata and rejects with `sandbox_limit` above `DZ23_SANDBOX_MAX_STAGING_BYTES` (default 768 MiB; accepted config range 64–768 MiB). Git alternates, symlinked object/metadata directories, and `.gitattributes` `ident`/`working-tree-encoding` conversions fail closed; Git tree scanning is bounded to 200,000 entries and the configured byte limit.
- This is a preflight admission bound, not a hard filesystem quota. It assumes the documented trusted-writer contract during the operation; concurrent mutation and broader filesystem allocation behavior are not proven. Docker `/work` remains separately capped at 1 GiB.
- Focused suite -> 6/6, including cap rejection, CRLF checkout, unsupported conversion rejection, global-filter isolation and Docker; `node --test test/audit-fixes.test.js` also passed the new REST mappings. Full `npm test` -> 592/592, 0 failures, 0 skips; `npm run test:gate` -> PASS at 93.29% lines / 82.82% branches / 89.80% functions; contract 46/46; check 170 JS/0 lint; release/public/package and manifest audits PASS. Independent review initially found P1 block allocation, P2 checkout conversion and P2 HTTP mapping gaps; these were corrected with block rounding, CRLF allowance plus fail-closed unsupported attributes, and explicit HTTP statuses. Final scoped review confirmed the HTTP P2 closed and no other P0–P2. Exact-SHA CI for this diff remains pending. The estimate remains an admission bound, not an OS quota; filesystem-specific allocation and concurrent writers are limitations. No requirement row changes yet.

## Latest implementation checkpoint — U01 adapter seam

The `Router` core imports a neutral provider port and parser; CLI/server composition injects the built-in adapter. The U01 acceptance follow-up uses two separately coded ProviderAdapter v1 implementations, each with its own registry, discovery/capabilities methods and `call` assertions; both receive the same provider/model/request with isolated stores, and each returns its own response. A subprocess proof copies the server source and `package.json` into a temporary package without `node_modules`, starts stdio MCP with an allowlisted environment, fresh home/state, empty `PATH` and no provider credential variables, completes `initialize` and lists `provider_inventory` and `list_models`. A recursive import scan from `core.js` follows relative literal imports, rejects transitive dependencies on `providers.js`/`provider-adapter.js`, external packages, and computed dynamic imports. Focused tests pass 2/2; the full suite passes 590/590; contracts 46/46; lint 170 JS/0; release/public/package gates all pass. Source-copy startup commit `408d9338c16eb97e667133307366cf96f4afd267` passed CI `49044267890` 13/13; docs commit `4c7618ab0dde776cd0c629312dc8f3095b5ea784` passed `49044651066` 13/13; first import-graph commit `068b6f20fba0eb3bbedb1bb15dbb3c08e54380e0` passed `49045243368` 13/13; stricter rejection of external/computed imports is in `4c5bf0742753b201a827293a1fb5bffbabbec575` and passed exact-SHA CI `49045745324` 13/13. The preceding startup proof commit `e06786a05d44865562d41fef9ef8610fb3aa6438` passed CI `49043705047` 13/13. Two independent read-only reviewers found no P0–P2 remaining for Router-level substitution; one flow does not establish every domain invariant, and standalone startup does not establish cross-harness interoperability. CI run `49040229652` failed on Windows Node 24 at `resume_plan preserves failed tasks...`; CI `49041501624` completed SUCCESS on exact SHA `a66f18b6ea56aa2d6a8ca964a4990921d7da02e1`. A separate local run found a stale mission ID in the capacity test's wait helper; corrected to observe `task-history-cap`. Review then found the initial `resume_plan` wait still checked only transient job status; it now asserts admission and waits for durable queue/fence settlement before reusing the mission. The two focused regressions pass 2/2; exact-SHA CI results for commits `32b8479` (`49042200613`) and `ea51913` (`49042416165`) are each SUCCESS 13/13. U01 remains `IN_PROGRESS`; this is partial evidence, not full U01 completion. No G/U/H row was promoted. Real harness/runtime interoperability, all other ports, broad platform acceptance, and full architecture acceptance remain open. The roll-up remains **0/54 closed, 23/54 partial (42.6%), 31 pending**, provisional, `NOT_RELEASE_READY`.

## Latest update — G08 trusted-workspace contract and CI

- `docs/OPERATIONS.md` and `docs/TOOLS.md` now explicitly state that `DZ23_WORKSPACE_ROOTS` is not a sandbox: the legacy JS pathname backend has reproduced rename/junction races, so roots must not be writable by untrusted concurrent processes/tenants. The experimental native handle reader reduces path traversal but is not packaged/default, disables Git/patch, does not provide an immutable snapshot, and cannot prove provenance of the remaining in-root hardlinked content.
- `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md` records the trust contract as an operator precondition, not OS-enforced isolation. G08/U10 remain open; hostile-writer isolation, native distribution and platform matrix, sandbox egress/secrets/resource controls, approvals and rollback are unverified.
- Local checks on this documentation slice: `node scripts/update-manifest.mjs` -> 290 allowlisted files; `npm run check:release` -> PASS; `npm run check:public` -> PASS (291 tracked / 290 listed); `git diff --check` -> PASS. Runtime tests were not rerun locally because no runtime code changed. CI `49047079652` -> SUCCESS, 13/13 jobs on exact SHA `ba011eee707f1e5973dda99e93b19b129b8d8f3f`, including Windows/Linux native workspace runtime jobs and Node 22/24/26 test matrix.
- Functional row roll-up is unchanged: **0/54 closed, 23/54 partial (42.6%), 31 pending**; provisional denominator; `NOT_RELEASE_READY`.

## Latest implementation update — G08 Docker sandbox hardening and CI

- `src/sandbox.js` configures Docker patch execution with `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, `--read-only`, `--network none`, existing CPU/memory/process limits, `/tmp` tmpfs capped at 256 MiB, and `/work` tmpfs capped at 1 GiB. The host-prepared clone is mounted only at `/source:ro`, copied into tmpfs, and uses `git clone --no-hardlinks` so it has no shared object alternates.
- The real local Docker integration test checks no network, `CapEff=0`, `NoNewPrivs=1`, rootfs/source write refusal (`EROFS`), `/work` tmpfs, writable `/work` and `/tmp`, and absence of `.git/objects/info/alternates`. Initial checks found an inline command over MCP's 500-character input limit and Git absent from the default image; checks moved into a fixture file and no longer assume the image contains Git. Final local results: focused suite 5/5; `npm test` 591/591 with 0 skips; `npm run test:gate` PASS at 93.21% lines / 82.94% branches / 89.97% functions; contract 46/46; `npm run check` 170 JS/0 lint; release/public/package gates PASS; `git diff --check` PASS after manifest refresh.
- The first CI run for this tmpfs revision, `49050628134`, failed in four jobs. The Linux Docker test exposed that `cp -a` tries to preserve the host clone's ownership, requiring `CAP_CHOWN`, which the sandbox correctly drops. The coverage report itself was 95.92% lines / 86.45% branches / 92.36% functions, above thresholds; the coverage job failed because the same integration test failed. Replaced `cp -a` with recursive `cp -R`, which copies content without a chown request. Focused Docker suite -> 5/5 and `npm test` -> 591/591 after correction; exact-SHA corrective CI `49051251346` -> SUCCESS 13/13 on `a13f7af85da7ce42a18bbe895eaaa0429d1ee067`.
- Limitations: Docker shares host kernel; host-side staging clone has no independent disk quota and can consume space proportional to repository size. Linux capability enforcement was observed locally, not across all advertised hosts. Two local subagent review attempts were refused at thread capacity; the DZ23 consensus cost estimate had unknown prices for Gemini and DeepSeek, so no paid call was made under the US$0.10 cap. This does not verify hostile-workspace-writer isolation or close G08.
- CI `49048428533` -> SUCCESS, 13/13 jobs on exact SHA `be1219546b6bc0a7c996333d9335fb554cc865e9`, including Windows/Linux and Node 22/24/26 test matrices plus both native workspace jobs. No requirement row changed status. Roll-up remains **0/54 closed, 23/54 partial (42.6%), 31 pending**, denominator provisional; `NOT_RELEASE_READY`.

## Latest update — V3.2 §06 crosswalk and CI

- Validated `docs/G00_V32_CLAUSE06_EXECUTION_WORKSPACE_CROSSWALK_DRAFT.md` against the candidate atom inventories: 34 reference expressions expanded with zero missing candidate IDs. This verifies link existence only; semantic equivalence, enforcement and implementation remain `NOT_VERIFIED`.
- Linked §06 crosswalk from the V3.2 missing-clauses reconciliation. Draft covers five execution profiles, broker authority, workspace manifest/SHA/write scope, credential/resource boundaries, network, process-tree cancellation and integration approval.
- CI run `49012151552` completed SUCCESS, 13/13 jobs on exact SHA `12d6e21820942169091a10d06799280b9042e98d`.
- §07 crosswalk: `docs/G00_V32_CLAUSE07_MULTIAGENT_ORCHESTRATION_CROSSWALK_DRAFT.md` maps 28 reference expressions to existing candidate IDs (zero absent); equivalence and runtime evidence remain `NOT_VERIFIED`. CI run `49012524527` completed SUCCESS 13/13 on first-pass SHA `187b60217bd836e0f2165e21c7596dae145cbdf3`; checkpoint run `49012578681` completed SUCCESS 13/13 on exact SHA `8d2acc1af2abaad85dc1d2763a5fde1c994e0ab0`.
- Independent read-only review of §07 found missing U03/U04 source citations, a weak U08→scheduler link, an overbroad U08 range on recursive delegation, and an omitted “no fixed delegation percentages” clause. Corrections were made; a follow-up review confirmed the U08 budget link is narrowly scoped and no P2+ remains in the reviewed draft.
- CI runs `49013264488` (SHA `624f6ea`) and `49013320771` (SHA `86c8489`) failed the release integrity check because `docs/G00_ATOMIZATION_AUDIT_DECISIONS.md` had mixed CRLF/LF bytes on Windows while Git normalized the committed file to LF. Linux test jobs recorded 578 pass, 0 fail, 1 skipped before failing at the release check. The worktree file is now LF-normalized, the public manifest regenerated, and local release/public checks pass; the corrective push/CI is still pending.
- The normalization and manifest repair were pushed in commit `f9df9e3e5a13ad828ae7d67009e11335d80ef892`; CI run `49013692339` completed SUCCESS 13/13. §08 draft `G00_V32_CLAUSE08_DURABLE_JOBS_RECOVERY_CROSSWALK_DRAFT.md` maps durable states/transitions, CAS/leases/fencing, uncertain effects/retry, pause/cancel/orphans, logs/retention, daemon boundaries and crash matrix. Its parser found 24 reference expressions and zero absent IDs. Independent review found two medium weak-link findings; corrections scope U15 to audit metadata and declare pagination/limits/job-specific retention as lacking direct V3.1 candidates. Follow-up review confirmed both findings closed and no missing references. Local release/public gates passed at the first corrected draft; the remote CI status is recorded below. No requirement status changed.
- Corrected §08 crosswalk was pushed in `0e6d61eb78a059cb2e0772720b721470795e36b3`; CI `49014459064` completed SUCCESS 13/13. The independent follow-up confirmed 122 candidate references with zero missing IDs and closed both weak-link findings.
- §09 crosswalk `G00_V32_CLAUSE09_SESSIONS_HANDOFF_CROSSWALK_DRAFT.md` maps portable checkpoint vs native session, consent/import-export, `HANDOFF_CONTEXT_ONLY`, cross-host verification and untrusted context. Candidate parser: 15 expressions, zero missing IDs. Initial independent review found two source-traceability omissions; corrected sources are now listed, and the follow-up confirmed no P2+ remains (47 expanded IDs, zero missing). First draft CI `49014929780` and correction CI `49015157081` completed SUCCESS 13/13 on their exact SHAs; checkpoint CI `49015219701` completed SUCCESS on exact SHA `14afcdb97fc9dbaa0278abc6c62ebb8186ffe7dd`. The corrected draft had local release/public gates PASS; functional statuses did not change.
- §10 crosswalk `G00_V32_CLAUSE10_COST_ROUTING_CROSSWALK_DRAFT.md` maps credentials/auth, cost and subscription quota semantics, paid-spend authorization, shared reservations/settlement, rate-limit evasion, candidate priority, model-vs-executor fallback, and data egress. After first review correction, local parser expanded 85 unique candidate IDs across four inventories with zero missing; reviewer `Noether` counted 123 ID occurrences across the referenced rows, zero absent. Link existence is structural only. Direct candidates for CredentialBroker behavior, shared multi-dimension budget contract, model-vs-executor fallback and class×destination egress are explicitly left open. Initial independent review's three P2 findings were corrected; follow-up found them closed and no other P2 in scope. `check:release` PASS/280 and `check:public` PASS/281 tracked, 280 listed. CI `49016332877` completed SUCCESS 13/13 on exact SHA `d6e01eee9ff21549b622c87ce515cd4743f7fd61`. No functional requirement status changed.
- §11 crosswalk `G00_V32_CLAUSE11_SECURITY_PRIVACY_CROSSWALK_DRAFT.md` maps threat model boundaries, server-side authorization/isolation, transport/protocol claims, named attack classes, untrusted inputs, approvals and data lifecycle. After review corrections, parser expands 167 reference occurrences into 124 unique candidate IDs across four inventories, zero missing; semantic links remain candidates only. G09/U13 cover TLS and Origin as requirements, with implementation still unverified; DNS rebinding, detailed supply-chain testing and encryption/key lifecycle need criteria. Review found four P2 issues across source coverage, stdio trust boundary and stale evidence wording; corrections now cite all 13 source clauses and mark link existence as structural only. Final follow-up found no P2+; `check:release` PASS/281; `check:public` PASS/282 tracked, 281 listed. CI `49017630895` completed SUCCESS 13/13 on exact SHA `ee23e251eeff7c60bf199faf6c747b347203fea2`. No requirement status changed.
- §12 crosswalk `G00_V32_CLAUSE12_OBSERVABILITY_PRODUCT_CROSSWALK_DRAFT.md` maps CLI/panel state, progress, capabilities, cost/quota, logs/metrics/health/quality, RBAC/CSRF and conditional UI acceptance. After corrections, candidate parser expands 128 occurrences into 109 unique IDs across four cited inventories, zero missing; links remain structural. Requires cross-checking displayed values against canonical job/ledger/event state and leaves unknown/stale semantics explicit. Review found four P2 issues across U06 inventory, quality metric acceptance, RBAC allow/deny matrix, and stale evidence wording; final follow-up found them closed with no other P2+. Local release/public gates PASS (282 allowlisted; 283 tracked/282 listed); CI `49018521775` SUCCESS 13/13 on exact SHA `4b9274a7313d4422d62e767f05a314e5a5803eb5`. No requirement status changed.
- §13 crosswalk `G00_V32_CLAUSE13_INCREMENTAL_TRACEABILITY_CROSSWALK_DRAFT.md` maps A01–A09 to canonical G/U/H without replacing them, and requires a real, distinct host-A→DZ23→runtime-B vertical slice, auditable traceability and three-attempt strategy review. After review corrections, parser expands 59 occurrences into 48 unique V31 IDs across four inventories, zero missing; A01–A09 all exist in V3.2 traceability. Review found three P2 issues across unqualified U02/U06 IDs, insufficient end-to-end vertical-slice proof and stale evidence wording; final follow-up found all closed with no other P2+. `check:release` PASS/283; `check:public` PASS/284 tracked, 283 listed; CI `49019468737` SUCCESS 13/13 on exact SHA `9067dc2f81f43ac25f32d503c196cb709d23c498`. No functional status changed.
- §14 homologation crosswalk `G00_V32_CLAUSE14_HOMOLOGATION_CROSSWALK_DRAFT.md` maps H01–H18 to required evidence per announced profile and separates script existence/CI from scenario execution and installed-artifact audit. `package.json` exposes the GOAL-listed scripts, including `test:gate` and `check:inspector`; this confirms names only. Independent review found and corrected two P2 issues: explicit H02 real pairs plus distinct host/runtime counts; removed unsupported “patch minimum”. Follow-up `Noether` closed both, no P2+; H source statuses preserved, none promoted. Local gates: `npm run check` PASS (166 JS, lint 0); `npm test` exit 0; `npm run test:contract` PASS/46; `npm run test:gate` PASS (93.20% lines, 82.96% branches, 89.81% functions); `npm run check:inspector` PASS/7 with isolated npm cache after reproducible global-cache failure; `npm run check:package` PASS/188; `check:release` PASS/284; `check:public` PASS/285 tracked, 284 listed. Initial CI `49020961715` failed only at manifest hash checks due mixed local line endings; corrected manifest normalization commit `6e00cbb0b39edea0ddaa28977990884af537052f`; CI `49021483436` SUCCESS 13/13 on exact SHA. No functional status changed.
- Progress stays **0/54 fully closed; 23/54 partial (42.6%); 31/54 pending**. This is a provisional row-based roll-up, not a functional completion percentage. The §06 document does not close a functional requirement; G00 remains open and release is `NOT_RELEASE_READY`.

EVIDENCE: candidate-reference parsers -> §06 34 expressions and §07 28 expressions, zero absent candidate IDs; GitHub run `49012151552` -> completed/success on exact §06 commit; run `49012524527` -> queued on exact §07 commit; status matrices parsed above for the 54-row roll-up.

EVIDENCE: PowerShell parsed `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md` rows `Gxx/Uxx` -> 36 rows: 15 `IN_PROGRESS`, 19 `NOT_VERIFIED`, 2 `NOT_STARTED`; parsed `docs/GOAL_V3.2_ADENDUM_TRACEABILITY.md` H01–H18 ledger -> 18 rows: 8 `PARTIAL`, 8 `NOT_VERIFIED`, 2 `NOT_STARTED`; totals -> 54 rows, 0 closed, 23 partial, 31 pending. Matrix status definitions say `IN_PROGRESS` means acceptance is not yet proven; denominator remains provisional because G00 atomization is open.

## Current progress

- **CI do crosswalk G07↔U14 no commit `77931dd78767a43b09bf816a8ce164b9a090dfa5`:** GitHub Actions run `49008933569` terminou **SUCCESS 13/13 jobs**. O workflow validou a integridade documental, contrato e gates automatizados do repositório; não prova equivalência semântica de nenhum par. A branch segue sem merge/release.
- **CI do commit integrado `a19989afddf2d87dd24712d3ae2839b2ee292989`:** GitHub Actions run `49007129831` terminou **SUCCESS 13/13 jobs**, incluindo matriz Windows/Linux Node 22/24/26, build/provas nativas, MCP Inspector, cobertura, contratos e auditoria de arquivos públicos. Isso valida os gates automatizados definidos no workflow para esse SHA; não fecha por si só requisitos G/U/H nem substitui revisão independente. O commit contém mudanças de documentação e recomendações consultivas; a matriz canônica permanece aberta.
- **G00 — ledger das 87 recomendações de merge:** [G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md](./G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md) lista 87/87 IDs com justificativa, fonte, link bruto e teste indicado, extraídos dos quatro JSONs originais disponíveis em outputs locais. Contagem reconciliada: 0/9/74/4 por lote; U16:22 indica IDs explícitos U18:19/20 e nove links shorthand aparentavam ter alvos normalizados; após remover os dois destinos semanticamente incompatíveis U12:15–16, nove alvos shorthand válidos e um link explícito U16:22 permanecem endereçáveis; 77 não têm alvo válido. Nenhuma equivalência está provada; todos permanecem `NOT_VERIFIED`; nenhum merge ou denominador foi alterado. O wildcard G07↔U14 recebeu triagem focal em [G00_G07_U14_CANDIDATE_RELATIONS_DRAFT.md](./G00_G07_U14_CANDIDATE_RELATIONS_DRAFT.md), sem aprovação de equivalência. Checks de conteúdo confirmaram 87 IDs únicos. O crosswalk focal G07↔U14 foi complementado por triagem G08↔U09/U10/U21: os 17 links wildcard G08 foram categorizados como quatro sem alvo específico, um match lexical e doze relações temáticas; todos `NOT_VERIFIED`.

- **G00 — segundo lote G03–G05/U07–U12 reconciliado em rascunho (2026-12-12):** 271/271 recomendações independentes aparecem em coluna separada, sem divergência, preservando `UNASSESSED`/`UNKNOWN`/`NOT_VERIFIED`. O anexo registra 10 lacunas normativas V3.2 fora do lote, cinco alertas de crosswalk, 62 links de sobreposição em nível de pai e nove merges recomendados ainda não aplicados porque links não são IDs canônicos. Revisão independente marcou critérios de aceite e crosswalk exato como `NOT_VERIFIED`; as relações específicas G03/U08, G04/U11 e G05/U07 cobrem 185 IDs de candidato. Crosswalk preliminar dos 86 restantes foi criado em [G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md](./G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md): 32 U09, 29 U10 e 25 U12; os vínculos a G são rastreabilidade por grupo-pai, sem aprovar equivalência por átomo. Nenhum candidato foi aprovado; roll-up 0/54 fechado, 23/54 parcial, 31 pendente permanece provisório; G00 continua aberto.
- **CI do commit `e7ce479323e5c02df67a5ab7600ff50e389042ab`:** GitHub Actions run `49004255581` terminou **SUCCESS 13/13 jobs**. Esse resultado verifica o SHA anterior à inclusão do crosswalk preliminar e atualização desta documentação; não é evidência de CI para estas novas mudanças.
- **Reconciliação das dez lacunas do relatório V3.2:** [G00_V32_MISSING_CLAUSES_RECONCILIATION_DRAFT.md](./G00_V32_MISSING_CLAUSES_RECONCILIATION_DRAFT.md) compara §3–§12 e a lacuna de retenção com o texto normativo do Plano. Em todas as dez há ao menos assunto relacionado no V3.1; a formulação de “totalmente ausente” é ampla demais. O delta §03 tem crosswalk candidato detalhado em [G00_V32_CLAUSE03_CONTRACT_CROSSWALK_DRAFT.md](./G00_V32_CLAUSE03_CONTRACT_CROSSWALK_DRAFT.md): 11 componentes nomeados e campos do envelope relacionados a IDs V3.1; aceite/implementação/equivalência continuam `NOT_VERIFIED`. O §04 tem crosswalk candidato em [G00_V32_CLAUSE04_COMPATIBILITY_CROSSWALK_DRAFT.md](./G00_V32_CLAUSE04_COMPATIBILITY_CROSSWALK_DRAFT.md), incluindo resolução proposta dos enums incompatíveis sem promover compatibilidade real. Para §03 e §04, aceites/implementação continuam NOT_VERIFIED; §05 UX/paridade tem crosswalk candidato em [G00_V32_CLAUSE05_UX_PARITY_CROSSWALK_DRAFT.md](./G00_V32_CLAUSE05_UX_PARITY_CROSSWALK_DRAFT.md); nomes slash permanecem propostas e integração real não verificada. As cláusulas §03–§05 têm apenas drafts de mapeamento, sem aceite/implementação confirmados; as outras sete cláusulas ainda precisam de crosswalk por candidato e critérios/aceites atômicos. Isso não rejeita o adendo, não reduz seu escopo e não fecha G00.
- **Conferência cruzada dos quatro lotes:** [G00_CROSS_BATCH_INVENTORY_AUDIT.md](./G00_CROSS_BATCH_INVENTORY_AUDIT.md) registra 124+271+249+179 = 823 IDs únicos com paridade de recomendações por ID contra os quatro JSONs, sem colisões entre lotes. Há 75 menções em subchecks/ledgers de apoio, não novos IDs. As 428 recomendações dos últimos dois lotes foram integradas em campo separado, mantendo classe e estados anteriores. As 87 recomendações `MERGE_DUPLICATE` ainda não foram aplicadas; só um registro aponta para IDs candidatos exatos, outros 86 não têm alvo canônico. Tudo isso é inventário/advisory e não altera o denominador nem o estado canônico.
- **Auditoria consultiva externa:** duas respostas chegaram do mesmo provider/modelo Gemini; a chamada DeepSeek falhou sem conteúdo, então a diversidade entre providers solicitada não foi alcançada. Mantém-se como parecer, não auditoria independente aprovada. G00 permanece aberto.
- **G00 — primeiro lote de atomização reconciliado em rascunho (2026-12-12):** os 124 candidatos G00–G02/U01–U06 agora expõem, em campo separado, as classes recomendadas pelo relatório independente (38 distintos, 37 subchecks, 28 restrições, 12 condicionais, 7 agregadores, 2 `NOT_VERIFIED`); a classe original foi preservada. U06:12 tem quatro cenários rastreáveis e existe mapa candidato V3.2 §07. Revisão independente confirmou quatro lacunas de rastreio; um relato sobre links G00:17 não se reproduziu contra o JSON cujo SHA confere com a proveniência. Validação do draft -> 124/124 IDs únicos e alinhados, 0 mismatch, estados UNASSESSED/UNKNOWN/NOT_VERIFIED preservados. Isto não aprova requisitos nem fecha G00; atomização integral, critérios, §10/A/H e crosswalk global seguem NOT_VERIFIED; roll-up e release permanecem inalterados.
- **G04 — idempotência durável da submissão de missão (2026-12-12):** `mission_start` agora aceita `idempotency_key` opcional, exige `mission_id` estável quando usada, persiste somente hashes no JobState/histórico e retorna o mesmo `job_id` sem novo dispatch. Chave repetida com payload alterado falha fechada. A verificação de replay ocorre antes do gate de lease, mas dentro da serialização de início/guarda de apagamento. Regressões em filesystem e SQLite reabrem a memória em processo filho e confirmam replay, conflito e ausência de dispatch duplicado. Teste focado -> 2/2; `npm run check` -> 164 arquivos JS, 0 lint; `npm run test:contract` -> 46/46; `npm run test:gate` -> PASS, 93,08% linhas / 83,11% branches / 89,56% funções; pacote, auditoria pública, release check e `git diff --check` -> PASS. Commit `e2e0ac3fc71b9f8afcd108e915966629370f52cc` -> CI `48982010856` SUCCESS 13/13 no SHA exato. G04 continua parcial; contagem geral não muda: 0/54 fechados, 22/54 parciais (40,7%), 32 pendentes; denominador provisório; `NOT_RELEASE_READY`.
- **G04 redrive follow-up — remotely verified (2026-12-12):** CI `48976631936` exposed a Windows timeout in the SQLite changed-plan test; its wait now uses an actual 30-second deadline. The full suite also exposed filesystem snapshot rejection of derived `providers/routing-stats.json`; portable snapshot export omits that exact disposable telemetry file. Local: `npm test` -> 565 passed, 0 failed, 1 skipped; `npm run test:gate` -> PASS (93.06% lines / 83.30% branches / 89.50% functions); `npm run check` -> 163 JS / 0 lint; contract -> 46/46; release -> PASS/260; public audit -> PASS/261 tracked, 260 listed; package smoke -> PASS/165, clean offline install; focused redrive -> 2/2; `git diff --check` -> PASS. Commit `50a43ff4097f483fed5f63639e628d1dba6c7088` pushed to the authorized branch; CI `48977769842` -> SUCCESS 13/13 on that exact SHA (Linux/Windows Node 22/24/26, coverage, MCP Inspector, native workspace and contracts). This slice does not close G04/U11 or a matrix row. Roll-up remains 0/54 closed, 22/54 partial (40.7%), 32 pending; denominator provisional; `NOT_RELEASE_READY`.
- **Follow-up to documentary CI `48978090552` and CI `48978774153`:** Windows Node 22 exposed two races: SQLite changed-plan admission can synchronously return `mission_reconciliation_required` without a job ID; and an in-memory terminal status may precede durable JobState/queue/fence release. Tests now cover synchronous refusal and wait for persisted terminal records plus released fence. An unrelated retry lifecycle test's 30 ms deadline was raised to 1 second so draining is deterministically persisted under CI load. Focused cases -> 5/5; full `npm test` -> 564 passed, 0 failed, 1 skipped; coverage gate -> PASS, 93.07% lines / 83.31% branches / 89.50% functions; check -> 163 JS / 0 lint; contract -> 46/46; release/public/package PASS. Commit `8cee8c3d81eecf895a7b30a90e1724f98b4e3e74` -> CI `48979446044` SUCCESS 13/13 on exact SHA across Linux/Windows Node 22/24/26, Inspector, coverage, native workspace and contracts. Test-only evidence does not close a goal requirement; G04 and roll-up are unchanged: 0/54 closed, 22/54 partial, 32 pending; denominator provisional; `NOT_RELEASE_READY`.
- Latest G04 slice in progress: task reconciliation now correlates the full 64-character SHA-256 supplied by the API/provider ledger with the legacy 16-character checkpoint key, and cross-checks `task_state`, `dag_state`, and task-attempt checkpoint hashes. A real uncertain DAG run is covered on filesystem and SQLite. Independent review prompted negative regressions for mismatched `task_state` and a provider digest with a colliding 16-character prefix across preview, opening, and terminal decision. The reviewer confirmed the P2 coverage gap was resolved with no remaining P0–P2 findings. Focused evidence: `node --test test/mission-task-reconciliation.test.js` -> 38 passed, 0 failed; full coverage-gate suite -> 560 passed, 0 failed, 1 skipped; coverage -> 93.15% lines / 83.46% branches / 89.41% functions. These local checks do not close a requirement or change the roll-up; commit, push, and exact-SHA CI remain pending. `NOT_RELEASE_READY`.
- **Closed roll-up rows: 0/54 (0%)** — provisional count only. The denominator is 36 canonical G00–G11/U01–U24 rows plus 18 additional H homologation scenarios. A01–A09 are mapped subdeliveries and are not counted again. The G00 atomic matrix is not frozen, so 54 is not yet a final denominator.
- **Rows with recorded partial work: 22/54 (40.7%)** — 14 G/U rows are `IN_PROGRESS` and 8 H scenarios are `PARTIAL`. This measures rows with some implementation/evidence, not complete acceptance or release readiness.
- New G04 reconciliation prerequisite: ambiguous provider calls retain their durable reservation and create no estimated usage record until a terminal decision. Filesystem/SQLite cancellation and reservation regressions pass in a 64/64 focused set. `npm test` -> 523 passed, 0 failed, 1 skipped; `npm run test:gate` -> exit 0, 93.11% lines / 83.24% branches / 89.00% functions. `npm run check` -> 160 JavaScript files, 0 lint; contract -> 46/46; release/public checks pass after manifest regeneration. An independent reviewer found a P1 on cancellation after dispatch; the reservation-retention fix was reviewed again with no remaining P0/P1/P2 in this slice. CI run `48958166721` -> SUCCESS 13/13 on exact SHA `9c73e9a513b170f500364f58c1b1203595e22edb`. This makes the reservation available for the pending task-level terminal reconciliation API; it does not change the roll-up or permit redrive.
- G04 task reconciliation now has a restricted terminal `confirmed_not_applied` operation: distinct approval scope/actor, opening and call-set digest CAS, exactly one unknown call, matching submitted reservation, and atomic mission audit plus reservation release in filesystem and SQLite. It leaves the task uncertain and does not unblock dependents or dispatch. Snapshot import preserves it; integrity rejects a reactivated reservation and a tampered call list. Evidence authenticity, distinct-human approval, crash-injection recovery, `confirmed_applied`, result verification and explicit redrive are not verified. Local evidence: focused reconciliation tests 17/17; `npm test` 533 passed / 0 failed / 1 skipped; `npm run test:gate` PASS (93.09% lines / 83.12% branches / 89.37% functions); `npm run check` 162 JS/0 lint; `npm run test:contract` 46/46; release/public/package checks PASS. Independent review found three P2 issues during successive passes; fixes and regressions were added, and final follow-up found no P0/P1/P2. Commit `7bff6ee34d7dbc38b0aa742a9d0ddee06188645f` pushed to the authorized branch; CI `48961274010` completed SUCCESS, 13/13 jobs on the exact SHA. This is partial G04 work; roll-up remains 0/54 closed, 22/54 partial, 32 pending; denominator provisional; `NOT_RELEASE_READY`.
- A04 terminal reconciliation behavior is implemented on the authorized branch for both `confirmed_not_applied` and `confirmed_applied`: filesystem journal and SQLite transaction atomically persist terminal audit state, settle or release the reservation, and add observed usage only for confirmed application. Dedicated approval scope/actor checks, evidence-bound usage receipts, integrity inspection, snapshots/import and crash recovery are covered. The extracted filesystem integrity/listing module keeps runtime files within the 500-line lint limit. Local evidence: focused MCP/HTTP/system-attempt/SQLite/store suite 70/70; `npm run test:gate` 481/481 at 93.00% lines / 83.30% branches / 88.71% functions; `npm run check` 155 JS/0 lint; contract 46/46; public audit, release check and offline package smoke pass. An independent read-only subagent review found no concrete P1/P2 issues in this terminal flow. CI run `48915533021` -> SUCCESS 13/13 on exact SHA `66228acb68fa1f084f65b3f2faf7bd594514624a`, including Linux/Windows, Node 22/24/26, coverage, Inspector, contract and native-runtime jobs. Limits remain: the supplied evidence digest does not establish source authenticity, and distinct token identities do not prove distinct human reviewers. A04/G05 and overall roll-up remain open: 0/54 complete, 22/54 partial; `NOT_RELEASE_READY`.
- G00 baseline evidence was expanded in [G00_BASELINE_EVIDENCE.md](./G00_BASELINE_EVIDENCE.md), with the Plan §10 crosswalk in [GOAL_V3.1_18_CRITERIA_CROSSWALK.md](./GOAL_V3.1_18_CRITERIA_CROSSWALK.md). A clean worktree at `main` SHA `57233db` confirmed the user ZIP matches 150/150 Git blobs. The baseline has no lockfile, so `npm ci` fails; after installing without a lock and removing inherited `TOGETHER_API_KEY` only in the test process, `npm test` passes 293/293, `check` passes 101 JS/0 lint, contract 38/38, release audit 149 files and public audit 150 tracked/149 listed. The initial unsanitized baseline run reproduced one environment-contaminated alias test; the working branch now isolates both alias environment names. The npm registry still returns ambiguous E404; tag remains `v4.4.0` while package version is 4.4.1. G00 remains open because the complete G/U/H atomic denominator and deduplicated crosswalk, lockfile reproducibility for the main SHA, and whole-scope independent review are not closed. The §10 crosswalk and script inventory are now recorded but not frozen. The 0/54 and 22/54 roll-up remains provisional and unchanged.
- The G00 parent decomposition draft ([G00_PARENT_DECOMPOSITION_DRAFT.md](./G00_PARENT_DECOMPOSITION_DRAFT.md)) identifies separate obligation dimensions for all 36 G/U parents; it is not clause-level atomization and does not freeze a denominator. The A01–A09/H01–H18 crosswalk draft ([GOAL_V3.2_A_H_CROSSWALK_DRAFT.md](./GOAL_V3.2_A_H_CROSSWALK_DRAFT.md)) preserves source-declared A→G/U links, marks H→G/U/§10 links as analytical, and records unknown applicability/thresholds. U01, U06, U07, U12, U19 and U22 remain unmapped to Plan §10. No parent or atom count is closed by this draft; 0/54 complete and 22/54 partial are unchanged and provisional.
- The 104 total and 46 verified values are not present in the current canonical matrices and are not adopted as project counts.
- Do not report `0%` alone as total functional work. The 0/54 figure is strict complete-row closure; it does not mean no work has been done.
- A04/G05 discovery sub-slice now exposes the latest matching system-attempt event digest beside active system reservations; local evidence is 11/11 focused tests, 45/45 contracts, and 153 JS files with 0 lint problems. This is partial work in an already-open row and does not change the roll-up count. The mutating reconciliation workflow and its safety/migration/integrity acceptance remain open.

## Delivered and verified evidence

- Authorized branch: `codex/goal-v3.1-g03`. Latest A04 discovery checkpoint SHA `bc43407a3214787b8b17f2eff119cc9e1265bc0c`; GitHub Actions run `48900666151` completed SUCCESS 13/13 jobs. The prior attempt SHA `abad798` failed only public-manifest integrity because the source bytes were CRLF before Git normalized them to LF; `bc43407` normalized the file and regenerated the hash manifest. Prior system-attempt integrity code SHA `d167a3f2e768b93835e88f30652676436b89c729` passed run `48897619135` 13/13, and docs follow-up `fcbcd34e1ef5113fc486b70948428f6d79fac3ce` passed run `48898177669` 13/13.
- The branch contains 147 first-parent commits dated since 2026-12-09. Commit count is activity evidence, not requirement completion.
- System-attempt integrity is committed and remotely verified at `d167a3f`: private terminal receipt markers are matched bidirectionally with attempt events and active reservations in filesystem and SQLite; normal mission usage preserves those markers. Two independent read-only review rounds found three P2 findings in total; all were corrected. The final static re-review found no remaining findings.
- A04 discovery change committed and pushed: active system reservation inventory now includes matching latest attempt state and an event SHA-256 digest for a future CAS request. Local evidence: focused system-attempt/MCP suites 11/11; `npm test` 473/473; `npm run test:gate` 473/473 with 93.06% lines / 82.90% branches / 88.17% functions; `npm run test:contract` 45/45; `npm run check` 153 JS files, lint 0; release check PASS for 228 files; public audit PASS for 229 tracked/228 listed; package smoke PASS with 141 files and clean offline install. GitHub Actions `48900666151` on exact SHA `bc43407` completed SUCCESS 13/13.
- 2026-12-12 A04 unresolved-review mutation remains partial on authorized branch. Code/test commit `0e36b1784d1f01549c8488d63eea9c9b387625e8` includes subprocess process-death recovery; CI run `48908010946` -> SUCCESS 13/13 on exact SHA. Implementation provides authenticated `budget:reconcile`, append-only `unresolved` with digest CAS/idempotency, reservation retention and filesystem/SQLite v7 snapshot/backup/import/integrity parity. Independent review P2 on valid long dotted action IDs was fixed. Local evidence: focused suite 9/9 with crash/reopen recovery; `npm run test:gate` 476/476, 93.08% lines / 83.16% branches / 88.41% functions; contract 46/46; check 154 JS/0 lint; release/public/package PASS. Confirmed terminal decisions, authoritative settlement, G05 acceptance remain open.
- Code SHA `d167a3f2e768b93835e88f30652676436b89c729` passed GitHub Actions run `48897619135`, 13/13 jobs, including Windows/Node 26. This verifies this code checkpoint; the G05/A04 row remains open because operator reconciliation and broader acceptance are still missing.

## Major work still open

- Freeze G00's atomic requirements and reconcile the final denominator.
- Finish operator reconciliation for uncertain provider effects, with authorization, compare-and-set/idempotency, evidence, atomic audit/usage/reservation updates, and both storage adapters.
- Complete G00–G11, U01–U24, A01–A09 and H01–H18 acceptance, including host/runtime interoperability and security/recovery evidence.
- Complete independent review of the integrated final SHA and installed artifact.
- Preserve the owner’s boundary: work on the authorized branch only; no merge, tag, release, publication or deployment.

## Release state

`NOT_RELEASE_READY`. Code checkpoint `d167a3f` is committed, pushed and CI-green; documentation is being updated for that result. Overall GOAL remains active.

## Status after the four-batch audit inventory — 2026-12-12

Revalidated matrix roll-up: 0 VERIFIED; 14 G/U rows IN_PROGRESS; 8 H scenarios PARTIAL; 28 NOT_VERIFIED; 4 NOT_STARTED. Thus 0/54 rows are fully closed and 22/54 have partial work (40.7%); the other 32 are pending. The 54-row denominator remains provisional until G00 atomization and crosswalk freeze. Plan §10 is a linked acceptance crosswalk and is not counted as 18 additional rows. The current 823 candidate records are inventory only.

Machine-readable reports enumerate 699 candidate IDs; G00:01–21 have individual decisions in the decision table; 103 G01/G02/U01–U06 records have only thematic review evidence. The G03–G05/U07–U12 JSON now preserves all 271 source-review classifications by ID. All implementation/evidence statuses remain NOT_ASSESSED/NOT_VERIFIED; no report approves requirements or freezes the denominator. Latest audit documentation SHA e34a940e92da6181eca99113372fd0365418ee4e passed CI 48932360318 (13/13); later documentation edits require their own CI.

## Status after per-candidate audits — 2026-12-12

Revalidated matrix roll-up: 0 VERIFIED; 14 G/U rows IN_PROGRESS; 8 H scenarios PARTIAL; 28 NOT_VERIFIED; 4 NOT_STARTED. Thus 0/54 rows are fully closed and 22/54 have partial work (40.7%); the other 32 are pending. The 54-row denominator remains provisional until G00 atomization and crosswalk freeze. Plan §10 is a linked acceptance crosswalk and is not counted as 18 additional rows. The 823 candidate records are inventory only.

Machine-readable reports enumerate 699 IDs and contain source-classification recommendations; G00:01–21 have individual decisions in the audit table. The remaining 103 G01/G02/U01–U06 records still have only thematic review evidence. No report approves implementation or freezes the denominator. The 271-ID detailed review raw/normalized report hashes are recorded in G00_ATOMIZATION_AUDIT_DECISIONS.md.

## Correção de estado do inventário de auditoria — 2026-12-12

As notas anteriores nesta página que dizem haver somente 699 decisões automatizadas e 103 IDs sem decisão individual estão superadas. A revisão independente por ID do lote G00–G02/U01–U06 foi recuperada e validada: 124 IDs, SHA-256 `e1c4dad556a8abcf94caa295f78f09b240a3acf3c7149d8ddce837c53d23d5ad`. Somados aos relatórios dos demais lotes (271, 249, 179), existem decisões de classificação de auditor para 823/823 candidatos. Isso não significa aprovação nem verificação de implementação; todos seguem como inventário até reconciliação normativa.

O checkpoint funcional continua: 0/54 linhas fechadas; 22/54 parciais (40,7%); 32 pendentes; denominador provisório. O número é derivado da matriz atual e mede linhas integralmente aceitas/parciais, não esforço global. CI `48933783460` passou 13/13 no SHA exato `44e5f4f1a99e7edb4616a625ff9d40263e4aaf24`.

### G04 durable retry recovery + bounded DLQ — 2026-12-12

The authorized branch now recovers persisted, proven-safe DAG `retry_wait` jobs after restart with provider-call/DAG task correlation, CAS/fencing and deadline handling; a follow-up adds terminal `dead_letter` only for retryable failures with all-provider `failed_before_effect` proof after the configured attempt limit. Budget denial or missing proof remains failed; uncertain effects are never automatically retried. DLQ redrive, operator reconciliation, global/project backpressure and cross-process admission remain open. Independent review of the recovery diff found no P0–P2; the DLQ review found no P0–P2 after negative tests were added.

Local evidence on the DLQ candidate: `npm test` 512 pass / 0 fail / 1 skipped; `npm run test:gate` PASS at 93.10% lines / 83.45% branches / 88.94% functions; `npm run check` 156 JS / 0 lint; contract 46/46; release check 246 files PASS; public audit 247 tracked / 246 listed PASS. The safe-exhaustion test checks two actual provider attempts then terminal persistence; negative max-attempt tests reject DLQ for budget denial and missing effect proof. CI `48946418660` -> SUCCESS 13/13 on exact SHA `8b906d1e9b93ed56cc0e64f70ee1c9b09e67ff2d`. This does not close G04/U11 or change the roll-up: 0/54 closed, 22/54 partial (40.7%), 32 pending; denominator provisional; `NOT_RELEASE_READY`.

### G00 candidate report provenance and four source reconciliations — 2026-12-12

Verified four external source JSON reports: 823 records and 823 globally unique candidate IDs, with hashes recorded in `G00_ATOMIZATION_REPORT_PROVENANCE.md`. All four lots now have independent source-level triage summaries in `G00_ATOMIZATION_AUDIT_DECISIONS.md` (124 G00–G02/U01–U06; 271 G03–G05/U07–U12; 249 G06–G08/U13–U18; 179 G09–G11/U19–U24). These are candidate-classification recommendations, not accepted requirements. Cross-batch G/U/§10/A/H overlap resolution, acceptance criteria, applicability and exact-matrix review remain open. For the final lot, 40 `retain_distinct` candidates are not proven independent requirements; metrics, test-only scenarios, conditional targets and 4 semantic-overlap pairs still require crosswalk resolution. Therefore no denominator freeze; 54 remains only the current provisional roll-up.

## G04 partial implementation checkpoint — 2026-12-12

Task DAG retry safety now persists `retry_wait` and absolute `next_attempt_at`. Retry admission requires a nonempty `all_providers_failed` attempt set with every attempt both retryable and explicitly `failed_before_effect`, and rejects budget-denial mixes. The provider attempt ledger carries that trusted marker into the task-attempt event. The DAG waits until the persisted deadline, then checkpoints readiness before dispatch; invalid retry config, invalid persisted evidence, exhausted attempts, nonretryable failures, budget/policy denials and uncertain provider effects fail closed. Cancellation during the wait prevents the next dispatch and persists task cancellation. Filesystem and SQLite retry-path tests are included. Final local evidence on this diff: `npm test` -> 489 passed, 0 failed, 1 skipped; `npm run test:gate` passed with 92.96% lines / 83.18% branches / 88.67% functions; `npm run check` -> 155 JS, 0 lint; `npm run test:contract` -> 46/46; `npm run check:release` and `npm run check:public` passed. Independent static review found no P0–P2 in the diff; it did not execute tests.

CI `48938078626` completed SUCCESS 13/13 on exact code SHA `dc67f5674bd755e32b7ed439f412b44a1c6308c2`, covering Linux/Windows, Node 22/24/26, coverage, MCP contracts/Inspector and native workspace jobs. This does not yet recover a retry-wait mission job automatically after process restart; the existing startup worker recovers only pre-dispatch queued jobs. Multi-worker retry admission, deadline during wait, DLQ/backpressure and provider reconciliation remain open. G04 stays open, G00 denominator remains provisional, and the project remains NOT_RELEASE_READY.

### G04 cross-process admission checkpoint — 2026-12-12

Persisted mission admission coordinates processes sharing the same state root/directory. The MemoryStore API v2 makes the lock capability explicit; global and per-project counts include nonterminal persisted jobs, so queued, paused and uncertain work continues to occupy capacity after a process exits. Different process limits fail closed. Portable snapshots now preserve the validated admission policy while recreating the operational lock directory on restore. Tests cover last-slot races across independent processes for both adapters, retained occupancy after process death, configuration mismatch, global/project limits, rejected admissions without partial state, and filesystem/SQLite snapshot round trips.

EVIDENCE: focused snapshot/admission suites -> 57/57; `npm test` -> 513 passed, 0 failed, 1 skipped; `npm run test:gate` -> exit 0, 93.07% lines / 83.26% branches / 88.93% functions; `npm run check` -> 158 JS, 0 lint; `npm run test:contract` -> 46/46; release check -> PASS/250 files; public audit -> PASS/251 tracked/250 listed; package smoke -> PASS/160 files, offline clean install. Independent DZ23 consensus returned one Gemini review; DeepSeek returned `response_invalid` with no assistant content, so two-model independent review is NOT_VERIFIED. Gemini's reported race was contradicted by code inspection: policy read/validation/write is inside `withMissionAdmissionLock`; snapshot schema validation is also performed by the shared decoder. CI run `48951758524` -> SUCCESS 13/13 on exact SHA `361625b550d0ba32d3bc68ac0f1f842d6dc2febb`, including Linux/Windows, Node 22/24/26, coverage, MCP Inspector/contracts, native runtime and public audit. The immediately preceding SHA `fa32b10` failed only because the manifest hash was stale after a final fixture whitespace edit; `361625b` regenerates it. This slice does not close G04/U11: admission scans the mission catalog; dashboard/oldest-age/fairness metrics, network-host coordination and broader crash/erasure acceptance remain open. Progress remains 0/54 closed, 22/54 partial (40.7%), 32 pending; denominator provisional; `NOT_RELEASE_READY`.

### G04 mission task unresolved-review opening — 2026-12-12

Added authenticated project-scoped `mission_task_reconciliation_preview` and `mission_task_reconciliation_open`. The preview binds the current uncertain task attempt, generation, plan hash, mission sequence, owning job and all correlated provider-call lifecycle records. The open operation rechecks the sequence and call-set digest atomically through `mutateMission`, appends bounded metadata-only `unresolved` review history, rejects secret-like reason values, and supports identical action replay. It does not change task state, settle/release reservations, unblock dependents, or dispatch. Both filesystem and SQLite integrity inspectors validate the ledger; portable snapshot import/export keeps the mission field. A read-only subagent review found and prompted a fix for provider events not matching the task attempt's `job_id`; a regression now rejects cross-job call-set mixing.

EVIDENCE: `node --test test/mission-task-reconciliation.test.js` -> 7/7 across filesystem and SQLite, including concurrent CAS winner, auth/project boundary, stale digest/sequence, idempotent opening, snapshot/import, integrity, secret rejection and job mismatch; `npm test` -> 520 passed, 0 failed, 1 skipped; `npm run test:gate` -> PASS, 93.13% lines / 83.47% branches / 88.95% functions; `npm run check` -> 160 JavaScript files, 0 lint; `npm run test:contract` -> 46/46; release/public audits PASS. CI run `48955146074` attempt 1 failed only at the existing `resume_plan preserves failed tasks...` test in Windows/Node 26 (519 passed, 1 failed, 1 skipped, timeout waiting for a terminal job status); the same SHA's attempt 2 passed 13/13, including that Windows/Node 26 test. The test also passed in the isolated local Node 26 DAG suite (32/32). The cause of the first timeout remains unverified; do not call it a proven flake. The terminal decision protocol, reservation settlement for confirmed non-application, confirmed-applied usage proof, result verification, explicit DLQ redrive/new generation, crash injection and full multi-process recovery remain open. Evidence digests do not authenticate evidence; separate token identities do not prove distinct human reviewers. Progress remains 0/54 closed, 22/54 partial (40.7%), 32 pending; denominator provisional; `NOT_RELEASE_READY`.

### G04 terminal reconciliation crash-recovery checkpoint — 2026-12-12

Crash recovery for the restricted `confirmed_not_applied` terminal decision is now exercised at each durable filesystem boundary: termination after pending-manifest creation and after each of three projected writes; then a second termination after each of the two remaining recovery writes. Tests inspect the partial on-disk state before recovery and verify idempotent completion/invariants after restart. SQLite process termination inside the transaction rolls back and a retry succeeds. Scope is this terminal decision and reservation release only; it is not full mission crash recovery or release acceptance.

EVIDENCE: focused `node --test test/mission-task-reconciliation.test.js` -> 24/24; `npm test` -> 540 passed, 0 failed, 1 skipped; `npm run test:gate` -> PASS, 93.15% lines / 83.41% branches / 89.40% functions; `npm run check` -> 162 JS / 0 lint; `npm run test:contract` -> 46/46. Release/public/package checks are being rerun after manifest regeneration. Roll-up remains 0/54 closed; 22/54 partial (40.7%); 32 pending; denominator provisional; `NOT_RELEASE_READY`.

### G04 changed-plan uncertainty barrier — 2026-12-12

An adversarial review reproduced a P1: after a provider call left an uncertain DAG task, starting the same mission with a changed plan hash could discard the old checkpoint and dispatch the task again. The existing provider ledger did not prevent that path across the plan/job identity change. A transactional guard now checks the current mission state inside the DAG checkpoint mutation and returns `mission_reconciliation_required` before writing or dispatching when a plan hash change would replace a running/uncertain task or unresolved correlated provider attempt. Regression tests cover both `resume_plan` values on filesystem/SQLite, and the ledger-only case where DAG checkpoints are absent.

EVIDENCE: initial regression failed on both stores with 2 provider calls (expected 1); after fix, changed-plan tests -> 6/6, including checkpoint-free unresolved-ledger cases; `node --test test/roadmap-420.test.js test/provider-attempt-ledger.test.js test/mission-task-reconciliation.test.js` -> 86/86; `npm test` -> 546 passed, 0 failed, 1 skipped; `npm run test:gate` -> PASS, 93.10% lines / 83.26% branches / 89.41% functions; `npm run check` -> 162 JS / 0 lint; `npm run test:contract` -> 46/46; release/public/package -> PASS; staged-manifest SHA comparison -> 258/258. Independent reviewer confirmed the P1 reproduction, then found no P0/P1/P2 after the guard and six regressions; review was read-only. CI run `48965072410` -> SUCCESS 13/13 on exact SHA `439cb80d6f815922fc47279fff7503ef2a4a3c42`, covering Linux/Windows Node 22/24/26, coverage, Inspector/contracts, public audit and native runtimes. This prevents checkpoint replacement through changed plans but does not implement authorized redrive or `confirmed_applied`; those remain open. Roll-up remains 0/54 closed; 22/54 partial (40.7%); 32 pending; denominator provisional; `NOT_RELEASE_READY`.

### G04 redrive crash recovery and integrity validation — 2026-12-12

Added fail-closed recovery for an authorized redrive that persisted a running checkpoint but crashed before provider dispatch. Recovery validates the complete authorization/spec binding, running job and queue, valid expired/released previous fence, unique start-only task attempts, latest task attempt, and absence of provider-call events; it acquires a fresh fence before relaunch and starts a new attempt UUID. Only the redrive target is dispatched until it succeeds, so unrelated DAG siblings cannot run ahead. A CAS-protected failure transition will mark recovery blocked only while the queue/job snapshot remains current and the acquired fence epoch is still the same and released. Integrity and snapshot validation reject a missing or modified `spec.redrive` while that redrive queue is active, while allowing terminal queue records whose execution spec has been cleared. Redrive does not accept external lease tokens because external-fence mode disables durable queue recovery; any live external lease must be released before admission.

EVIDENCE: `node --test test/mission-task-reconciliation.test.js test/schema.test.js` -> 53/53 across filesystem/SQLite and tool schemas; changed-plan regressions -> 4/4; `npm test` -> 564 passed, 0 failed, 1 skipped; `npm run check` -> 163 JavaScript files, 0 lint; `npm run test:contract` -> 46/46; `npm run test:gate` -> PASS, latest 93.04% lines / 83.17% branches / 89.50% functions; `npm run check:release` -> PASS, 260 files; `npm run check:public` -> PASS, 261 tracked / 260 listed; `npm run check:package` -> PASS, offline clean install, 165 packaged files; `git diff --check` -> PASS. Independent static review of the full redrive diff confirmed fence-shape validation, no external-lease redrive path, and no P0–P2; reviewer did not execute tests. CI `48974739507` on `3c94110` initially failed Windows Node 24/26 when the existing SQLite changed-plan test exceeded its default 6-second wait. Follow-up `ea935770897377ba860b9cddb6f7493cb22c5b85` raises that wait to 30 seconds; CI `48975559006` -> SUCCESS 13/13 on the exact SHA. Documentation commit CI `48975911106` exposed a test race: in-process `failed` status preceded durable SQLite terminal/fence release, so an immediate reconciliation preview saw a stale sequence. The test now waits for persisted terminal JobState/queue and released fence. `npm test` and `npm run test:gate` pass locally after this change; this latest test-only follow-up awaits commit/CI. The roll-up is unchanged: 0/54 requirements closed; 22/54 partial (40.7%); 32 pending; denominator provisional; `NOT_RELEASE_READY`.

### G04 explicit DLQ redrive admission — 2026-12-12

Added authenticated preview and explicit redrive tools for a task in terminal `dead_letter`. Admission is bound to the complete plan hash, current mission sequence, source task digest, provider-call-set digest, generation transition, stable action ID, actor/reason and evidence metadata. It requires complete ordered task-attempt history and correlated provider lifecycle records that end exclusively in `failed_before_effect`, rejects competing active/uncertain work and still-active matching budget reservations, and rechecks the source state inside durable mission admission. Schema-4 authorization records provider call and attempt IDs; identical action replay returns the existing job while changed arguments conflict. Filesystem and SQLite integration tests exercise real retry exhaustion and authorized redrive. A full coverage gate passed locally; independent review of the staged diff remains pending, so review status and remote CI are NOT_VERIFIED.

EVIDENCE: `npm run test:gate` -> exit 0, 93.13% lines / 82.97% branches / 89.68% functions; the suite includes redrive proof validation, unknown effects, reservations, stale sequence, idempotency, pre-dispatch recovery, filesystem and SQLite. `npm run check` -> 166 JavaScript files, 0 lint; `npm run test:contract` -> 46/46; `npm run check:release` -> PASS, 263 files; `npm run check:public` -> PASS, 264 tracked / 263 listed; `npm run check:package` -> PASS, 167 files and clean offline install; `git diff --cached --check` -> PASS. This local candidate does not close G04/U11 or any matrix row; roll-up remains 0/54 closed, 22/54 partial (40.7%), 32 pending; denominator provisional; `NOT_RELEASE_READY`. The staged candidate is not committed and has no remote CI result.

### Revisão adversarial do redrive DLQ — correções pós-auditoria — 2026-12-12

A revisão independente inicial encontrou um P1 e três P2. Correções aplicadas: o ledger grava `prepared` antes da reserva de budget; recovery recusa reservas ativas ou inventário indisponível; integridade cruza IDs schema 4 com todos os eventos do provider ligados às tentativas fonte, exigindo conjunto exato; e admissão usa a chave durável de `mission_start` derivada de `action_id`, com concorrência simultânea exercitada em FS/SQLite. A segunda leitura encontrou mais dois P2: crash seguro entre `prepared` e reserva bloqueava recuperação, e eventos adicionais omitidos do schema 4 não eram detectados. Recovery agora admite somente lifecycle pré-efeito, bloqueia se houver reserva ativa, fecha `prepared` como `failed_before_effect` sob nova fence antes de retomar; a validação enumera também os eventos omitidos. A revisão final do diff após essas alterações está pendente.

EVIDENCE: `node --test test/mission-dlq-redrive.test.js` -> focused path covers actual `recoverQueuedMissions` on filesystem and SQLite, closes the prepared marker, and confirms recovery launch; pending rerun after last edits. Previous focused `node --test test/mission-dlq-redrive.test.js test/provider-attempt-ledger.test.js` -> 31/31 before adding the two runtime recovery cases. Full `npm test` and `npm run test:gate` must be rerun after the final edits. Roll-up unchanged: 0/54 closed, 22 partial (40.7%), 32 pending; denominator provisional; `NOT_RELEASE_READY`.

### Verificação local final do candidato DLQ redrive — 2026-12-12

Revisão independente somente leitura do diff final: nenhum P0/P1/P2 identificado; o revisor não executou testes. EVIDENCE: `npm test` -> 575 pass, 0 fail, 1 skipped; `npm run test:gate` -> exit 0, cobertura 93.17% linhas / 82.96% branches / 89.76% funções; `npm run check` -> 166 JavaScript, 0 lint; `npm run test:contract` -> 46/46; `npm run check:release` -> PASS, 263 files; `npm run check:public` -> PASS, 264 tracked / 263 listed; `npm run check:package` -> PASS, 167 packaged files, clean offline install; `git diff --cached --check` -> PASS. Os testes de recovery e DLQ correm contra MemoryStore filesystem e SQLite WAL; a regressão concorrente usa duas chamadas MCP simultâneas e exige o mesmo `job_id`. O candidato ainda não está commitado; CI remoto permanece pendente. Roll-up: 0/54 requisitos fechados (0%), 22/54 parciais (40,7%), 32/54 pendentes; denominador provisório; `NOT_RELEASE_READY`.

### Correção de checkpoint G04/U11 — CI remoto exato — 2026-12-12

A redação anterior nesta página descrevia o candidato DLQ redrive como não commitado e sem revisão/CI. Essa situação ficou desatualizada. O redrive, a proteção de ledger/reserva, a recuperação pré-dispatch e a recuperação de `prepared` sob nova fence estão no SHA `c244d5418824c4d59920112122c3bbfa835c7c49`; a revisão estática independente do diff final não encontrou P0/P1/P2 e não executou testes; Actions `48989494738` concluiu SUCCESS, 13/13 jobs, no SHA exato. A linha U11 da matriz foi reconciliada. Isso atualiza evidência parcial, sem fechar G04/U11: a atomização/aplicabilidade permanece provisória, e homologação integral de efeitos, crash matrix, operação e perfil de release segue aberta.

EVIDENCE: `gh run view 48989494738 --repo LMPrado-DZ23/dz23-subagents-universal-mcp --json status,conclusion,headSha` -> completed/success, SHA `c244d5418824c4d59920112122c3bbfa835c7c49`; `git status --short --branch` antes da atualização -> worktree limpa e branch sincronizada. Roll-up não muda: 0/54 fechados (0%), 22/54 parciais (40,7%), 32 pendentes; denominador provisório; `NOT_RELEASE_READY`.

### G00 — reconciliação candidata G04/U11 (rascunho, 2026-12-12)

Criado `G00_G04_U11_RECONCILIATION_DRAFT.md` para mapear relações de contagem entre os 48 IDs candidatos G04:01–25/U11:01–23, separar casos de teste de obrigações e ligar A04/H07/H09 sem duplicação automática. Os critérios são propostas; nenhuma linha foi promovida a estado GOAL, e o denominador global não foi congelado. Revisão read-only encontrou referências ao Plano apontando para caminho inexistente, uma afirmação fora do recorte A04/H07/H09 e uma formulação H09 que misturava fonte com evidência proposta. Corrigi: fonte agora aponta para `STATE/PLAN_MASTER_V3.1.txt`, H05/H06 foram removidos deste recorte, limites A04 foram explícitos e H09 separa requisito de sugestão de teste. **A correção ainda não passou por uma segunda revisão independente.**

EVIDENCE: comparação direta de `STATE/PLAN_MASTER_V3.1.txt` linhas 21 e 61–62 com o adendo `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt` linhas 42 e 45; verificação de cobertura de IDs -> `source_ids=48`, `unique=48`, `missing=0`; checagem de referências -> 15/15 paths presentes; `npm run check:release` -> PASS/264; `npm run check:public` -> PASS, 265 tracked/264 listados; `git diff --check` -> PASS. Esta fatia é somente documental: nenhuma suite foi executada. A segunda revisão externa permanece `NOT_VERIFIED`: o estimador DeepSeek/Gemini retornou custo máximo desconhecido, então as chamadas não foram feitas sob o teto autorizado de US$0,10. Roll-up permanece provisório: 0/54 fechado (0%), 22/54 parcial (40,7%), 32 pendentes; `NOT_RELEASE_READY`.

### G00 — reconciliação candidata G05/U07 (rascunho, 2026-12-12)

Criado `G00_G05_U07_RECONCILIATION_DRAFT.md` para organizar 76 candidatos G05:01–46/U07:01–30. O rascunho distingue alvos condicionais de providers, campos de capabilities, constraints, integrações/fallbacks reais, ledger e casos de teste, com crosswalk A05/H09/H10 e §10.07/.08/.10. Classificações e critérios são propostas e não alteram status nem denominador. Nenhuma inferência de acesso, custo zero, compatibilidade ou execução real é feita a partir da existência de adapter/configuração.

EVIDENCE: comparação de `STATE/PLAN_MASTER_V3.1.txt` linhas 22 e 49–50 com adendo V3.2 linha 42 (A05), linha 45 (H09/H10) e crosswalk §10; script de cobertura -> 76 IDs fonte, 76 únicos, 0 ausentes; referência -> 16/16 paths presentes. Nenhuma suite/invocação de provider foi executada nesta fatia documental. Revisão independente adicional não ocorreu (limite de threads); DeepSeek/Gemini permanecem `NOT_VERIFIED` por custo máximo não limitado ao teto autorizado. Roll-up permanece provisório: 0/54 fechado, 22/54 parcial, 32 pendente; `NOT_RELEASE_READY`.

### G00 — reconciliação candidata G03/U08 (rascunho, 2026-12-12)

Criado `G00_G03_U08_RECONCILIATION_DRAFT.md` cobrindo 29 IDs G03 e 32 U08 com decisões candidatas para sobreposição, subchecks, cenários, gates, backup/restore, privacidade e ledger. A decisão de não expurgar memória por idade foi respeitada; isso não implica retenção ilimitada para toda categoria/destino nem substitui exclusão autorizada. O benchmark sintético mediu RTO 4512.108 ms em uma execução local Windows x64/Node 26.13.1 para SQLite de 266174464 bytes; meta proposta pelo Codex sob delegação explícita: 1 hora. RPO alvo proposto: 24 horas, ainda NOT_MEASURED; requer validar cadência de backup e perda após falha. Uma amostra sintética não é SLO nem garantia. Testes focados 59/59 PASS; nenhum status canônico foi alterado.

EVIDENCE: regressão prévia reproduzida localmente: `allow_unknown_cost`, preço ausente e nenhum limite permitiam dispatch; após correção, suites focadas -> 45/45 PASS. Auditor independente encontrou três casos-limite (tier efetivo `mixed` via local `:cloud`; taxa positiva arredondada a zero; taxa positiva explícita em tier `local`/`account` sem teto), todos corrigidos e cobertos; revisão pós-correção confirmou fechamento sem novos achados no escopo. Gate integral com cobertura -> 578 pass, 0 fail, 1 skip; 93,20% linhas / 82,86% branches / 89,76% funções. Sintaxe/lint, contrato 46/46, release, auditoria pública e pacote PASS. CI `48999239382` -> 13/13 jobs SUCCESS no SHA `55c65f34c7383369d5383d19233bad6b9f172358`. Aceite canônico ainda pendente. Roll-up permanece 0/54 fechados (0%), 22 parciais (40,7%), 32 pendentes; denominador provisório; `NOT_RELEASE_READY`.
## Atualização de G00 — crosswalk V3.2 §15 (2026-12-12)

- Criado docs/G00_V32_CLAUSE15_10_OF_10_DELIVERY_CROSSWALK_DRAFT.md para decompor as obrigações de 10/10/entrega e mapear candidatos U18/G11/G10/U14/U17, H01–H18 e A01–A09 sem aprovar equivalências nem mudar o escopo.
- O draft especifica evidência de aceite para gates no SHA integrado e artefato final; benchmark com protocolo prévio; notas separadas de plano/implementação/release; bloqueios externos; perfil parcial sem substituir o completo; pacote PT/EN, proveniência, rollback e relatório; limites de publicação/custo; handoff retomável.
- Pesos de rubrica, perfil/plataformas anunciadas e metas quantitativas de benchmark exigem reconciliação antes do freeze G00. O crosswalk não inventa thresholds nem altera o denominador.
- Primeira revisão independente encontrou dois P2 de rastreabilidade/precisão H02-H03 e um P3 por caminhos locais. Corrigidos no draft: quatro inventários listados por ID, pares/contagens reais de H02/H03 explícitos e fontes MASTER apontando para cópias versionadas com SHA-256 comparado byte a byte aos arquivos do owner. Follow-up independente confirmou os três achados fechados e nenhum P1/P2/P3 remanescente nas correções. Nenhum estado G/U/H foi promovido. NOT_RELEASE_READY permanece.

EVIDENCE: parser PowerShell -> oito pais (U02, G03, U12, U14, U17, U18, G10, G11) aparecem nos inventários declarados; H ledger 18/18 e A crosswalk 9/9; hashes de STATE/Plan e Goal correspondem às cópias de outputs. Reviewer Averroes -> primeira revisão 2 P2 + 1 P3, follow-up fechou os três, sem P1/P2/P3. `npm run check:release` -> PASS/289; `npm run check:public` -> PASS/290 tracked, 289 listed; `git diff --cached --check` -> PASS. Commit `12ab6b038697b4f9580624250623c92affc2fed5` -> GitHub Actions run `49029765184` completed SUCCESS, 13/13 jobs.

### G00 — auditoria de interfaces oficiais, licenças e limites de termos (2026-12-12)

Criado `G00_OFFICIAL_RUNTIME_INTERFACE_AND_LICENSE_AUDIT.md` para comparar fontes oficiais Gemini CLI, Qwen Code, Codex/app-server, Claude Code e `openai/codex-plugin-cc` com `src/cli-providers.js` e o seam `ProviderAdapter`. Separados licença do software, termos de uso dos serviços, método de autenticação e compatibilidade DZ23. A documentação Gemini alerta que acesso aos serviços por ferramentas/serviços de terceiros via OAuth pode violar termos; a aplicabilidade ao modo de invocação DZ23 continua NOT_VERIFIED e impede promovê-lo como suportado sem validação. Claude Code exige verificação de termos comerciais e autenticação do usuário se pré-instalado/executado como parte de produto/serviço. Nenhum parecer jurídico foi emitido.

O código existente tem comandos headless por fornecedor, detecção heurística de login e parsing local, mas a auditoria não executou CLI nem tarefa real. Compatibilidade continua NOT_VERIFIED; H02/H03 continuam abertos e H16 segue NOT_STARTED. Revisão independente read-only solicitada; conclusão ainda pendente. Próxima fatia: incorporar achados do auditor, validar o crosswalk §16 e construir harness de compatibilidade determinístico sem chamadas reais; tarefas reais dependem de política/termos, autenticação e limite de custo verificados. Nenhuma linha G/U/H promovida; roll-up continua provisório 0/54 fechados, 23 parciais (42,6%), 31 pendentes; `NOT_RELEASE_READY`.

EVIDENCE: leitura local de `src/cli-providers.js`, `src/provider-port.js`, `src/provider-adapter.js`; revisão web datada de fontes oficiais listadas no novo audit; `node scripts/update-manifest.mjs` -> 290 arquivos allowlisted; `npm run check:release` -> PASS/290; `npm run check:public` -> PASS, 291 tracked/290 listed; `git diff --cached --check` -> PASS após normalizar cabeçalho Markdown; auditor independente está pendente. Sem chamadas de providers ou testes de produto nesta fatia documental.

### Correção após revisão independente — controles de ferramenta Gemini/Qwen (2026-12-12)

A continuação desta auditoria corrigiu a descrição ampla do comentário global de CLI e acrescentou controles específicos: Gemini recebe arquivo de system settings por invocação com `tools.core: []` e `--approval-mode plan`; Qwen recebe `--safe-mode --max-tool-calls 0`. Revisão independente identificou 2 P1 e 2 P2: controles de Gemini/Qwen ausentes (parcialmente corrigido, efetividade runtime NOT_VERIFIED), política Gemini OAuth ainda não imposta em runtime (P1 aberto), links de licença indiretos e redação excessiva sobre licença binária Claude (corrigidos). Auditoria atualizada com fontes diretas e fronteira de evidência. Os controles foram testados com CLIs simulados, não com geração real.

EVIDENCE: `node --test test/account-providers-430.test.js` -> 11/11; `npm run check` -> 170 JavaScript, lint 0; versões locais `gemini 0.71.1`, `qwen 0.29.1`; `check:release`, `check:public`, matriz completa e CI ainda devem ser repetidos para o estado final deste patch. Nenhum status G/U/H foi promovido. Roll-up provisório: 0/54 fechados, 23/54 parciais, 31 pendentes; `NOT_RELEASE_READY`.

### G00 — fechamento da fatia de descoberta de CLIs (2026-12-12)

Gemini: o perfil agora fornece system settings exclusivos por chamada com `tools.core: []`, `mcp.allowed: []`, extensões/MCP/skills administrativos desativados, `GEMINI_CLI_SYSTEM_SETTINGS_PATH` apontando para esse arquivo e `--approval-mode plan`. Qwen: `--safe-mode --max-tool-calls 0`; os flags foram confirmados pelo `--help` local. Isso reduz exposição por configuração herdada, mas só testes reais do inventário de ferramentas podem confirmar a efetividade. Gemini OAuth continua permitido se a credencial estiver presente, sem gate para a incerteza de termos; Copilot, OpenCode e Cursor seguem sem política de ferramentas auditada. O adaptador conserva esses bloqueios como trabalho aberto, não compatibilidade aprovada.

Verificação local concluída: `npm test` 587/587; `npm run test:contract` 46/46; `npm run test:gate` PASS, cobertura 93,24% linhas / 82,99% branches / 90,20% funções; `npm run check` 170 JS/0 lint; `npm run check:package` PASS; `check:release` PASS/290; `check:public` PASS/291 tracked, 290 listed; diff staged check PASS. Um gate anterior falhou uma vez em um teste com timeout sob carga; isolado passou 1/1 e a suíte/gate isolados seguintes passaram integralmente.

Continua faltando revisão independente final desta última expansão settings, homologação real sem inferência billable, decisão aplicável dos termos Gemini OAuth, política de ferramentas nos demais CLIs, freeze do inventário e aceites restantes. Nenhum requisito G/U/H foi promovido; progresso segue 0/54 fechados, 23 parciais, 31 pendentes, provisório, `NOT_RELEASE_READY`.

### G00 — política oficial de ferramentas para Copilot, OpenCode e Cursor (2026-12-12)

Consulta das fontes oficiais refinou as lacunas: Copilot CLI documenta `--available-tools` e `--deny-tool`, mas não foi verificado que conjunto vazio seja aceito e efetivo; OpenCode documenta regras ordenadas cobrindo ferramentas built-in/MCP e configurações para plugins, skills e agents; Cursor documenta Ask/Plan/headless, porém Ask ainda pode chamar MCP/subagentes e portanto não comprova perfil sem ferramentas. O adaptador atual não passa controles específicos para esses três CLIs. Nenhum provider foi invocado. As três políticas continuam NOT_VERIFIED e os modos não devem ser anunciados como isolados.

Decisão de implementação para a próxima fatia: exigir prova de negação efetiva para shell, edição, MCP, plugin, skill, hooks/subagentes antes de habilitar esses perfis de texto; não tratar `--pure`, Ask, ou argumentos registrados por fake CLI como prova suficiente. Termos de OAuth Gemini continuam pendentes de avaliação aplicável e não são resolvidos por controles de ferramenta.

Help local refinou a decisão: Copilot aceita lista opcional em `--available-tools` mas efeito de lista vazia não foi validado; OpenCode 1.19.6 `--pure` só declara ausência de plugins externos; Cursor Agent 2026.11.22-e9042b2 declara que print mode tem todas as ferramentas (incluindo shell/escrita). Sem chamadas de provider, sem promoção de requisitos. Fontes e limites estão no audit G00.

### Correção runtime — bloquear Gemini CLI OAuth até resolver termos aplicáveis (2026-12-12)

O Gemini CLI agora tem `policyBlocked: true`; a entrada não fica enabled/configured no registry mesmo se o binário for selecionado. `cliAccountStatus` reporta `policy_blocked=true` e motivo `third_party_oauth_policy_unresolved`; `callCli` falha como `configuration_error` antes de iniciar o processo. O doctor e a ferramenta `account_status` expõem o bloqueio. A proteção aplica-se apenas ao caminho Gemini CLI account/OAuth; provedores Gemini via APIs diretas estão fora desta alteração. O bloqueio é conservador e não constitui parecer legal.

EVIDENCE: `node --test test/account-providers-430.test.js` -> 11/11 após o estado final; inclui seleção do Gemini CLI com executable fake, status bloqueado, erro de política e zero invocações registradas; `npm test` -> 588/588 e `npm run test:contract` -> 46/46 antes da limpeza de código inalcançável; `npm run check` -> 170 JS, lint 0; `check:release` PASS/290, `check:public` PASS/291 tracked/290 listados. `npm run test:gate` emitiu cobertura 93,24% linhas / 82,97% branches / 90,11% funções, mas código de saída local não ficou registrado. GitHub Actions run `49037060717` no SHA `3a57b34318e27979e2bbbad8f99d4a026323809b` -> SUCCESS 13/13, incluindo matriz Windows/Linux, cobertura, MCP Inspector e release gates. H02/H03 permanecem `NOT_VERIFIED`; nenhum requisito promovido. Roll-up 0/54 fechados, 23 parcial, 31 pendentes; `NOT_RELEASE_READY`.

EVIDENCE: fontes oficiais Copilot (allowing tools/CLI reference), OpenCode (permissions/config), Cursor (CLI/Ask announcement), links em `G00_OFFICIAL_RUNTIME_INTERFACE_AND_LICENSE_AUDIT.md`; inspeção de `src/cli-providers.js` linhas do `CLI_SPECS` confirmou ausencia de deny policy para Copilot/OpenCode/Cursor. Sem chamadas de provider ou testes reais; sem promoção de requisitos. Roll-up 0/54 fechados, 23 parciais, 31 pendentes; `NOT_RELEASE_READY`.

### Correção runtime — bloquear CLIs account sem isolamento de ferramentas verificado (2026-12-12)

Copilot CLI, OpenCode e Cursor Agent agora seguem o mesmo fail-closed de Gemini OAuth: `policyBlocked: true`, indisponíveis no registry mesmo quando instalados, status sem executar comandos do CLI e rejeição de chamada antes de qualquer subprocesso. Razões expostas: `tool_isolation_unverified`; Gemini mantém `third_party_oauth_policy_unresolved`. Isso impede que a rota `auto` trate esses CLIs como delegadores apenas de texto enquanto isolamento de shell, edição, MCP, plugins, skills, hooks e subagentes não estiver comprovado. Não afeta integrações por API direta. Os CLIs permanecem indisponíveis até evidência/versionamento e teste adequados; nenhum H02/H03 foi promovido.

EVIDENCE: `node --test test/account-providers-430.test.js` -> 12/12; `npm test` -> 589/589; `npm run test:contract` -> 46/46; `npm run test:gate` -> PASS, cobertura 93,21% linhas / 83,00% branches / 89,96% funções; `npm run check` -> 170 JS, lint 0; `check:package` PASS/193 arquivos; `check:release` PASS/290; `check:public` PASS/291 rastreados, 290 listados; `git diff --check` PASS. O teste inclui registro desabilitado, status e zero chamadas a executáveis falsos para Copilot/OpenCode/Cursor. GitHub Actions run `49038649664`, SHA `dcf1722adfba7c2c73ae6e48db2c5983774083a9` -> SUCCESS 13/13, incluindo matrizes Windows/Linux, coverage, MCP Inspector e provas nativas. Roll-up provisório: 0/54 fechados, 23 parciais, 31 pendentes; `NOT_RELEASE_READY`.

### Continuação G08 — reconciliação do CI de Docker endpoint (2026-12-13)

O CI `49064760537` terminou com falha em sete verificações de manifesto/release, todas relacionadas ao hash de `src/sandbox.js` divergente em `PUBLIC_FILES.json`. Os testes de regressão do workflow e os jobs não relacionados ao manifesto passaram; não se conclui daí que todos os gates do SHA passaram. O manifesto foi regenerado no worktree atual (`node scripts/update-manifest.mjs`), e as verificações locais de release e arquivos públicos passam. A falha do CI é evidência de que o SHA publicado não passou; a correção local ainda precisa de suíte, revisão do diff, commit/push autorizado e novo CI exato. Nenhum requisito foi promovido, pois a fatia G08/U10 continua parcial e sem revisão independente.

EVIDENCE: `gh run view 49064760537 --job 150924359288 --log-failed` -> `Integrity mismatch: src/sandbox.js`; `gh run view 49064760537 --json jobs` -> 7 jobs de release/public falharam pelo manifesto; `node scripts/update-manifest.mjs` -> 292 arquivos; `npm run check:release` -> PASS/292; `npm run check:public` -> PASS, 293 tracked/292 listed. Roll-up provisório: 0/54 fechados, 23/54 parciais (42,6%), 31 pendentes; `NOT_RELEASE_READY`.

## CI do checkpoint documental G00 — 2026-12-13

- Commit `0da47dd9663427636e9108c7a25134ff06a97bef` (`docs: reconcile G00 progress and V3.2 crosswalks`) foi validado pela GitHub Actions run `49067787376`: **SUCCESS, 13/13 jobs** no SHA exato.
- Cobertura desse commit: auditoria do manifesto público, runtime nativo Linux/Windows, contratos MCP, Inspector oficial Linux/Windows, suíte e coverage em Linux/Windows com Node 22/24/26 conforme a matriz do workflow.
- Resultado de CI comprova apenas os gates configurados nesse SHA; não homologa host real externo, requisitos G00, cruzamentos V3.2 ou release final.
- Roll-up inalterado: **0/54 verificados (0% fechados), 23/54 parciais (42,6% das linhas), 31 pendentes; denominador provisório; `NOT_RELEASE_READY`**.
EVIDENCE: `gh run view 49067787376 --json status,conclusion,headSha,jobs` -> `success`, 13 jobs concluídos, SHA `0da47dd9663427636e9108c7a25134ff06a97bef` (`docs/GOAL_PROGRESS_STATUS.md`).

## CI do registro documental — 2026-12-13

- Commit `8e66ade0c954d02dc7868f7b396c8c7ed4657d3b` passou GitHub Actions run `49068076106`: **SUCCESS, 13/13 jobs** no SHA exato.
- A alteração registra a execução `49067787376`; o novo CI valida manifesto público, suites, coverage, runtime nativo e integrações previstas pelo workflow para o SHA documental.
- Roll-up funcional inalterado: **0/54 verificados (0% fechados), 23/54 parciais (42,6% das linhas), 31 pendentes; denominador provisório; `NOT_RELEASE_READY`**.
EVIDENCE: `gh run view 49068076106 --json status,conclusion,headSha,jobs` -> `success`, 13 jobs concluídos, SHA `8e66ade0c954d02dc7868f7b396c8c7ed4657d3b` (`docs/GOAL_PROGRESS_STATUS.md`).

## CI e reconciliação independente de crosswalks — 2026-12-13

- CI `49068358973` concluiu SUCCESS 13/13 no SHA `f46f59ce0102cfdeb089349bf87a2c144bd38c6e`.
- CI `49068716961` concluiu SUCCESS 13/13 no SHA `05a82169ebab2608e010f0cdf6fe47b407ddf025`.
- No commit `05a8216`, revisões read-only independentes corrigiram os crosswalks G07/U14 e G08/U09/U10/U21 (§06/U19). Nenhuma equivalência foi aceita; todos os links permanecem temáticos/`NOT_VERIFIED`.
- Novos achados U15/U17 e V3.2 corrigidos localmente: U17 agora decomposto; RTO não rastreável deixou de ser alegado; dez lacunas (§§03–12) separadas dos suplementos (§13–15/retention); síntese §03 passou a incluir `JobStore` e `BudgetLedger`. Esses edits seguem sem aceitação funcional.
- Roll-up funcional continua **0/54 verificados (0% fechados), 23/54 parciais (42,6% das linhas), 31 pendentes; denominador provisório; `NOT_RELEASE_READY`**.
EVIDENCE: `gh run view 49068358973` -> SUCCESS, 13 jobs, SHA `f46f59ce0102cfdeb089349bf87a2c144bd38c6e`; `gh run view 49068716961` -> SUCCESS, 13 jobs, SHA `05a82169ebab2608e010f0cdf6fe47b407ddf025`; `git diff --check`, `npm run check:release`, `npm run check:public` -> PASS para alterações documentais subsequentes antes de commit.

## Follow-up CI/precisão V3.2 — 2026-12-13

- GitHub Actions run `49069719535` -> SUCCESS 13/13 no SHA `46e682bc9bece0b34d7b26564b2936b2d7c03bbd`.
- Auditoria follow-up do reconciliação encontrou três pontos de clareza/renderização: linha vazia na tabela §14–15, formulação ampla sobre retenção de jobs e escopo temporal/por cláusula de números antigos de testes. Corrigidos localmente: tabela contínua, retenção referenciada a G03/U11 sem afirmar inexistência ampla, e evidência marcada como histórica de §14/12-12, sem provar §15 nem estado atual. Revisor read-only fez follow-up PASS nos três pontos.
- Esses ajustes não mudam obrigações, matriz canônica, percentual ou estado de release. Próximo commit aguardará CI própria.
- Roll-up funcional segue **0/54 verificados (0% fechados), 23/54 parciais (42,6% das linhas), 31 pendentes; denominador provisório; `NOT_RELEASE_READY`**.
EVIDENCE: `gh run view 49069719535` -> SUCCESS, 13 jobs, SHA `46e682bc9bece0b34d7b26564b2936b2d7c03bbd`; `git diff --check`, `npm run check:release`, `npm run check:public` -> PASS antes do commit.

## CI e revisão independente dos crosswalks V3.2 §§03–04 — 2026-12-13

- CI `49070093369` concluiu SUCCESS 13/13 no SHA exato `c602d60997d2b36d001b8fddad51e37f5697e57d`.
- Revisões independentes localizaram falhas de caminho, rastreabilidade de stores e compatibilidade/migração no §03; e precisão de provider, estados, prioridade host/runtime e IDs U07 no §04. Correções foram aplicadas aos dois drafts; os follow-ups finais não encontraram issues concretas restantes.
- `git diff --check`, `npm run check:release` (293 arquivos) e `npm run check:public` (294 tracked/293 listed) passaram para as correções locais. Esse SHA ainda não tem CI; o próximo CI será do commit que registrar esses edits.
- Nenhum requisito foi promovido e nenhum critério V3.2 foi marcado como aceite. Os crosswalks seguem analíticos e `NOT_VERIFIED`.
- Roll-up funcional permanece **0/54 verificados (0% fechados), 23/54 parciais (42,6% das linhas), 31 pendentes; denominador provisório; `NOT_RELEASE_READY`**.

## Triagem anterior de 12 recomendações de merge (10 endereçáveis; 2 alvos incompatíveis) — 2026-12-13

- Revisão read-only examinou dez origens endereçáveis e dois links U12 semanticamente incompatíveis. Nenhum justifica diminuir a contagem com a evidência disponível: quatro controles de credencial U10 distintos do storage, U11:11 distinto da reconciliação U11:10, relações de UX U12:10–11, link inconsistente U12:15–16 e relações parciais G09:20–21. U16:22 é agregado em relação aos subchecks U18:19/20.
- A tabela foi acrescentada ao `G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md`; todos continuam `NOT_VERIFIED`. A triagem não consultou novamente os quatro JSONs externos nem verificou implementação. Nenhum merge aprovado.
- O commit `b9429f9` / CI `49072537186` passou SUCCESS 13/13; as alterações dessa triagem ainda precisam de checks, commit/push autorizado já concedido e CI no SHA correspondente.
- Roll-up funcional permanece **0/54 verificados, 23 parciais, 31 pendentes; denominador provisório; `NOT_RELEASE_READY`**.

## Relações adicionais dos crosswalks G07/G08 — 2026-12-13

- Revisão independente identificou seis pares de IDs em crosswalks focais: cinco G07↔U14 lexicais e G08:26↔U09:08 para timeout. São relações candidatas com critérios/escopo/camada potencialmente diferentes; nenhum merge é justificado.
- Registro histórico: à época, a triagem contabilizou 12 links explícitos/normalizáveis e 75 sem alvo; **superado** pela revalidação semântica posterior, que exclui U12:15–16 dos alvos válidos (ver errata “G00 — errata da contagem de alvos de merge”).
- A triagem não muda progresso funcional: **0/54 verificados, 23 parciais, 31 pendentes; denominador provisório; `NOT_RELEASE_READY`**.
EVIDENCE: `gh run view 49070093369` -> SUCCESS, 13 jobs, SHA `c602d60997d2b36d001b8fddad51e37f5697e57d`; revisões read-only §§03–04 -> sem issue concreta no follow-up; checks locais listados -> PASS.

## Revisão do inventário G00 e crosswalk restante U09/U10/U12 — 2026-12-13

- CI `49070764011` concluiu SUCCESS 13/13 no SHA exato `19587c9c4af8dc5bdb3175f9a8eecc21da8e1a0a`.
- Revalidação das fontes esclareceu duas contagens distintas: os quatro JSONs externos contêm 823 IDs-fonte; drafts Markdown atuais contêm 829 IDs únicos, pois incluem seis candidatos locais `G00:22–27`. Não há colisões entre lotes. Nenhuma dessas contagens é o denominador funcional.
- Revisão independente confirmou 86 IDs U09/U10/U12 ausentes apenas dos três crosswalks focais (32/29/25), todos presentes no inventário de átomos. Os campos de U09 são subchecks; recomendações `MERGE_DUPLICATE` U12:15–16 permanecem não aceitas/`NOT_VERIFIED`.
- Correções documentais feitas em `G00_ATOMIZATION_AUDIT_DECISIONS.md`, `G00_ATOMIZATION_REPORT_PROVENANCE.md` e `G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md`. Revisão independente encontrou o link inconsistente de U12:15–16. Depois da correção, um follow-up independente não conseguiu abrir o draft exato neste checkout; por isso não atribuo PASS independente à revisão final. Comparação local campo-a-campo do JSON contra as 86 linhas encontrou 0 divergências nos campos de fonte sincronizados; isso verifica fidelidade estrutural, não a decisão semântica/aceite das recomendações.
- `git diff --check`, `npm run check:release` (293 arquivos) e `npm run check:public` (294 tracked/293 listed) passaram após as correções.
- Roll-up funcional permanece **0/54 verificados (0% fechados), 23/54 parciais (42,6% das linhas), 31 pendentes; denominador provisório; `NOT_RELEASE_READY`**.

## G00 documentary reconciliation — 2026-12-13

- Independent read-only review of source links U14/U15/U17/U21 found no canonical atom IDs in those raw references; group/section references remain unresolved. Analytical crosswalk pairs remain hypotheses, not source links or accepted merges.
- Snapshot histórico deste registro: o ledger então informava 12 origens explicit/normalizable e 75 sem alvo. **Superado** pela recontagem documentada em “G00 — errata da contagem de alvos de merge”: 10 origens endereçáveis e 77 sem alvo candidato válido. Nenhum merge foi aprovado.
- Commit `99eba80dfee5705c127a0b94048027d8012be243` passed CI run `49074199437`, SUCCESS 13/13 jobs.
- Functional metric unchanged: **0/54 verified (0% closed), 23 partial (42.6% of provisional rows), 31 pending; provisional denominator; `NOT_RELEASE_READY`**.

EVIDENCE: `gh run view 49074199437 --json status,conclusion,headSha,jobs` -> success, 13/13, exact SHA; independent source-link triage and updated G00 ledger -> no merge/promotion.

## G00 refinement — G09 lifecycle and U21 limits — 2026-12-13

- Independent source review clarified that G09:20's U19:05/12/13 links cover component removal, incompatible update and rollback only partially; they do not establish upgrade compatibility/data preservation.
- G09:21 has an analytical relationship to U12:20's preserve-data-by-default uninstall policy, but that single behavior does not duplicate all of G09. U21:06 recursion and U21:07 chained-call limits remain distinct because a chain need not form a cycle; both raw links resolve only to groups/sections.
- Updated ledger entries retain all candidates as `NOT_VERIFIED`; no merge or count reduction. Functional metric remains **0/54 verified, 23 partial, 31 pending; denominator provisional; `NOT_RELEASE_READY`**.

EVIDENCE: `DZ23_AUDITORIA_ATOMIZACAO_G09_G11_U19_U24.json` lines 405–434 and 2196–2229 compared with `STATE/PLAN_MASTER_V3.1.txt` lines 21, 26, 65, 86, 88 and V3.2 §§07/10; updated `G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md` -> distinctions recorded; no merge.

## G00 field-fidelity follow-up — 2026-12-13

- Rechecked an independent review's claimed source-link/citation mismatches against the current 86-row U09/U10/U12 crosswalk and its source JSON. The claimed 29 missing links did not reproduce; raw empty links remain empty and nonempty links, including the inconsistent U12:15/16 destination, are preserved. The crosswalk separates body-line references from the original composite citation.
- Reproducible UTF-8 comparison: 86 rows, zero mismatches across `draft_line`, `source_clause`, disposition, reason, duplicate links, overlap groups, criterion weakness, and ambiguity. This is field fidelity only; semantic acceptance and implementation remain `NOT_VERIFIED`.
- Earlier G00:09–12 and U17 coverage findings are already corrected in the current source drafts; no further change to their state.
- Latest matrix-row documentation SHA `f651cca1682164f405d7cd48b0fe545f7b34fb3f` passed CI `49074901953`, 13/13 jobs. Progress remains **0/54 verified, 23 partial, 31 pending; denominator provisional; `NOT_RELEASE_READY`**.

EVIDENCE: Python UTF-8 comparison against JSON SHA `DABD8D6DF02AD27B00BCEC4ACDFE1B3E8FE95334FD6ECAC59539BCA93268662A` and crosswalk SHA `6305AA4E6B627B5404E0B5AE45C8C16DFADA0C8576733D3CD005D400D5D07F70` -> 86 rows/0 mismatches; `gh run view 49074901953` -> SUCCESS 13/13, exact SHA `f651cca1682164f405d7cd48b0fe545f7b34fb3f`.

## Candidate links from Plan §10 to U requirements — 2026-12-13

- Added an analytical-only supplement for U01/U06/U07/U12/U19/U22. U06/U07/U12/U19/U22 now show partial candidate criteria; U01 remains `NO_DIRECT_MATCH`, with §10.02/03 only contextual. The table explicitly states no candidate is source-declared or accepted as equivalent.
- Independent review found no nonexistent IDs or contradictions and suggested five missing partial relationships; incorporated §10.03 for U01 context, §10.10 for U06, §10.14 for U12/U19, and §10.06 for U22. Each row retains the uncovered acceptance scope.
- This closes a traceability gap only; it does not close a requirement or change the denominator. Functional progress remains **0/54 verified, 23 partial, 31 pending; provisional denominator; `NOT_RELEASE_READY`**.

EVIDENCE: `GOAL_V3.1_18_CRITERIA_CROSSWALK.md` supplement compared to Plan U01/U06/U07/U12/U19/U22 and §10.01–18; independent read-only review -> no invalid IDs or contradictions; no state promotion.


## U01 adapter removal proof — 2026-12-13

- Added an isolated subprocess proof: the temporary package omits built-in `providers.js` and `provider-adapter.js`, imports the domain Router, injects a fake adapter, discovers a model, and completes one delegated request. The test grants no provider credentials and runs with an empty executable PATH.
- Focused verification passed `node --test test/provider-adapter.test.js` -> 8/8. U01 remains `IN_PROGRESS`: this proves one domain/adapter path, not all required ports, server packaging profiles, real harnesses, or full invariants. Functional roll-up remains 0/54 verified; 23 partial; 31 pending.

EVIDENCE: `node --test test/provider-adapter.test.js` -> 8/8; new test physically excludes the two built-in provider composition files before importing/running Router; GOAL matrix U01 updated with limits.

## CI da correção de timeout e errata G00 — 2026-12-13

- A revisão independente do subprocesso U01 encontrou uma condição de limpeza em timeout. `test/provider-adapter.test.js` agora aguarda o evento `close` antes de remover os arquivos temporários e força encerramento após um segundo adicional. A suíte focada segue 8/8.
- Run GitHub Actions `49077287791` no commit `7e9c264c…` terminou `SUCCESS`, 13/13 jobs. A execução verifica o teste de arquitetura sem os módulos provider embutidos em Linux/Windows e nos runtimes configurados.
- A errata de G00 em `G00_CROSS_BATCH_INVENTORY_AUDIT.md` registra as quatro faixas inconsistentes do relatório JSON G06–G08/U13–U18, corrige a contagem para 74 linhas de merge e não adota os 45 candidatos independentes não reproduzidos.
- CI do commit documental `1c717a7da8f7df30912c964f1a83da04fa38c0eb` também concluiu `SUCCESS`, 13/13 jobs. Nenhum requisito ou merge foi promovido; denominator e progresso funcional não mudaram.

EVIDENCE: GitHub Actions run `49077287791` -> 13/13 `success`, SHA `7e9c264`; `gh api repos/LMPrado-DZ23/dz23-subagents-universal-mcp/commits/1c717a7/check-runs` -> 13/13 `success`, SHA `1c717a7`; `G00_CROSS_BATCH_INVENTORY_AUDIT.md` registra a triagem independente e mantém candidatos `NOT_VERIFIED`.

## G00 — harmonização provisória das classes — 2026-12-13

- Regra comum proposta: obrigação normativa/aplicável, resultado pass/fail próprio, não mero subcheck/evidência de pai e sem equivalência duplicada comprovada; restrições podem ser independentes quando a violação for observável, caso contrário permanecem como critério do pai.
- JSONs-fonte: 823 registros; 167 `DISTINCT_REQUIREMENT`/`retain_distinct` e 111 `CONSTRAINT`, além de condicionais, subchecks, agregadores, critérios incompletos e relações de merge. Nenhuma dessas contagens é denominador aprovado.
- A proposta anterior de 240 candidatos independentes não foi reproduzida por lista completa de IDs. A faixa 167–351 foi rejeitada como limite matemático porque a disjunção dos grupos não foi provada. `docs/G00_CROSS_BATCH_INVENTORY_AUDIT.md` mantém as contagens como inventário consultivo e registra as pendências por ID.
- Nenhuma exigência foi promovida. Progresso funcional continua **0/54 verificados, 23 parciais, 31 pendentes**, denominator provisório; `NOT_RELEASE_READY`.

EVIDENCE: soma reproduzida por classe nos quatro JSONs identificados em `G00_ATOMIZATION_REPORT_PROVENANCE.md`; revisão read-only de harmonização + follow-up aritmético -> 167/111 são classes-fonte, 240 não reproduzido por ID, 167–351 não é limite demonstrado.

## U01 — fechamento de cleanup do subprocesso de teste — 2026-12-13

- O teste isolado agora aguarda `close` antes de propagar um erro de spawn, preservando a oportunidade de encerramento e impedindo que a limpeza temporária anteceda o fechamento do processo. O hash canônico correspondente foi atualizado em `PUBLIC_FILES.json`.
- `node --test test/provider-adapter.test.js` passou 8/8; `npm run check` passou com 171 arquivos JS e zero problemas de lint; `npm run check:release` passou com 293 arquivos e `npm run check:public` passou (294 rastreados/293 listados).
- CI remoto anterior `49078156733`, SHA `6a0c30cdadfe8d3d1e46550cfada3beab39af9dc`, concluiu `SUCCESS` (13/13). Isso não valida a correção local ainda não enviada.
- U01 continua `IN_PROGRESS`; esta alteração corrige robustez do harness de teste e não fecha requisito. Roll-up permanece **0/54 fechados, 23 parciais, 31 pendentes**, denominador provisório, `NOT_RELEASE_READY`.

EVIDENCE: `node --test test/provider-adapter.test.js` -> 8/8; `npm run check` -> 171 JS/0 lint; `npm run check:release` -> PASS 293; `npm run check:public` -> PASS 294/293; `gh run list --branch codex/goal-v3.1-g03 --limit 5 --json databaseId,headSha,status,conclusion,workflowName` -> run `49078156733` SUCCESS no SHA listado; `test/provider-adapter.test.js` e `PUBLIC_FILES.json` modificados.

## CI U01 timeout-cleanup correction — manifest follow-up — 2026-12-13

- Exato-SHA CI `49078644015` falhou em dois jobs Windows (Node 24 e 26) somente no `check:release`: ambos reportaram `Integrity mismatch: docs/GOAL_PROGRESS_STATUS.md`. Os passos de regressão passaram nos jobs.
- A causa foi o hash de release desatualizado após o acréscimo desta documentação; o hash canônico de `docs/GOAL_PROGRESS_STATUS.md` foi recalculado em `PUBLIC_FILES.json`. `npm run check:release` local passou depois da atualização.
- A correção será validada por CI em novo SHA. Progresso funcional não muda: 0/54 fechados, 23 parciais, 31 pendentes; denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49078644015 --job 150968390802 --log-failed` e `--job 150968390999` -> os dois logs Windows falham em `docs/GOAL_PROGRESS_STATUS.md`; `npm run check:release` após atualizar `PUBLIC_FILES.json` -> PASS, 293 arquivos.

## G00 — refinamento independente dos vínculos A/H com §10 — 2026-12-13

- Revisor read-only comparou o adendo A03/A04/A08 e H12/H14/H18 com os crosswalks. Acrescentei candidatos analíticos parciais: A03→§10.12; A04→§10.06/§10.07; A08→§10.15/§10.16. Todos permanecem `NOT_VERIFIED`, não declarados pela fonte e sem efeito no denominador.
- Removi H12→§10.16 porque H12 cobre backup/restore/migração/rollback e §10.16 cobre SBOM/licença/proveniência; o texto não sustenta relação direta. H12→§10.14 permanece. H14 e H18 seguem sem destino §10 demonstrado.
- Nenhum requisito foi promovido. Roll-up permanece 0/54 fechado, 23 parcial e 31 pendente; denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: revisão read-only independente comparada a `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt` §13 A03/A04/A08 e §14 H12/H14/H18; `docs/GOAL_V3.1_18_CRITERIA_CROSSWALK.md` §§10.06/.07/.12/.14/.15/.16; `docs/GOAL_V3.2_A_H_CROSSWALK_DRAFT.md` A03/A04/A08,H12,H14,H18; alterações apenas de rastreabilidade analítica, sem status promotion.

CI do checkpoint G00: o commit `b7745c9738b786ecfc1739be0db3e4f6d3f9ef84` passou GitHub Actions run `49079191206`, **SUCCESS, 13/13 jobs**. A execução valida o SHA e gates configurados; não prova aceites analíticos nem fecha G00.

## G00 — conferência independente de dois lotes normativos — 2026-12-13

- Lote G03–G05/U07–U12: uma auditoria independente read-only comparou o rascunho com o Plan/Goal Master, V3.2 e o JSON-fonte `DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12.json` (SHA-256 `DABD8D6DF02AD27B00BCEC4ACDFE1B3E8FE95334FD6ECAC59539BCA93268662A`). Verificação local reproduzível confirmou 271 candidatos/linhas únicos, 0 IDs ausentes/extras, 0 divergências entre `draft_line`, recomendação, estado/implementação/evidência e os campos correspondentes do JSON. O agente não editou o lote: 219 critérios seguem apontados como incompletos; 62 relações de overlap não provam merge; aplicabilidade e destinos ambíguos permanecem pendentes.
- Lote G09–G11/U19–U24: auditor independente não encontrou correção justificada; conferência local com JSON `DZ23_AUDITORIA_ATOMIZACAO_G09_G11_U19_U24.json` (SHA-256 `6464BBCC63609CF179925CBABAC923B1B3835DE0EF21916B7FA08E46B2B13DD1`) confirmou 179 IDs no JSON e no rascunho, 179 únicos, 0 faltantes/extras e 0 divergências em `proposal_original` versus a coluna `origin` do inventário. Os critérios/tabelas de aplicabilidade destacados no JSON seguem pendentes.
- Ambas conferências provam apenas fidelidade estrutural/fonte nas dimensões comparadas, não correção das classificações, independência normativa, implementação ou aceite. Nenhum requisito foi promovido. Roll-up: **0/54 fechados; 23 parciais; 31 pendentes**, denominador provisório, `NOT_RELEASE_READY`.

EVIDENCE: script local Node `JSON.candidates`↔primeira tabela de `G00_ATOMS_G03_G05_U07_U12_DRAFT.md` -> 271/271 IDs, 0 ausentes/extras, 0 divergências nos campos comparados; script local Node `JSON.decisions`↔`G00_ATOMS_G09_G11_U19_U24_DRAFT.md` -> 179/179 IDs, 0 ausentes/extras, 0 divergências de texto de origem; revisão read-only independente de ambos os lotes -> sem mudanças e sem promoção. GitHub Actions `49079428806` -> SUCCESS 13/13 no SHA `c952d5cc9425b2de8b0d100615a9c3ca7af615d7`.

Checkpoint documental subsequente: commit `4d45579fd2ef3f712b75598b16f10ed8e1d34ab0` passou GitHub Actions run `49079879121`, **SUCCESS, 13/13 jobs** no SHA exato. O CI não resolve pendências semânticas do inventário nem altera o roll-up funcional.

## G00 — revisão do inventário G00–G02/U01–U06 e correção dos vínculos §07 — 2026-12-13

- Revisor independente read-only conferiu Plan/Goal Master, adendo V3.2, JSON-fonte e draft. A fonte contém 124 IDs; o draft tem esses 124 mais seis candidatos locais G00:22–27. A correção G00:18 `AGGREGATE_GATE`→`DISTINCT_REQUIREMENT` segue a recomendação do JSON e a fonte §3 G00, que identifica “matriz de requisitos” como artefato próprio; critérios de completude e relações permanecem em `NOT_VERIFIED`.
- Validação local: JSON de SHA-256 `e1c4dad556a8abcf94caa295f78f09b240a3acf3c7149d8ddce837c53d23d5ad` e primeira tabela do draft -> 124 IDs/124 classes recomendadas, 0 faltantes, 0 divergências de classe; seis IDs extras G00:22–27 são adições locais identificadas como tal.
- Corrigi vínculos analíticos do adendo §07 que atribuíam a U06:12 (quatro testes negativos) coberturas semânticas de DAG, paralelização, auditoria independente, debate/convergência e ancestry/fan-out/orçamento. U06:12.d agora fica explicitamente limitado ao cenário de teste de profundidade; obrigações sem candidato direto permanecem abertas/`NOT_VERIFIED` nos crosswalks. Nenhum requisito ou merge foi promovido.
- Pendências explícitas: critérios esperados para cada negativo U06:12.a–d; decisão/classificação de G00:22–27 fora do JSON-fonte; crosswalk de §07 por cláusula e alvo continua incompleto; aplicabilidade condicional permanece sem freeze.
- Roll-up inalterado: **0/54 fechados; 23 parciais; 31 pendentes**, denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: revisor independente read-only -> recomendou mudar G00:18 conforme fonte/JSON e identificou sobre-extensão dos links U06:12; Node `JSON.decisions`↔primeira tabela de `G00_ATOMS_G00_G02_U01_U06_DRAFT.md` -> 124/124 IDs/classes recomendadas, seis adicionais locais, zero mismatch; `git diff --check` -> PASS; sem testes de runtime, promoção ou mudança do denominador.

CI do commit documental anterior `4c59a2ee090221c71e9dd36df95e01179118aff1`: GitHub Actions `49080182320` concluiu `SUCCESS`, 13/13 jobs. Isso não valida o diff atual ainda não integrado.

## CI G00 — revisão de inventário e crosswalk V3.2 — 2026-12-13

- Commit `bf3eea6da4e044c5d64ed727bc9c833e4a34cd3d` terminou GitHub Actions run `49080831330` com `SUCCESS`, 13/13 jobs, zero falhas. O escopo é validação do SHA documental e gates configurados; não fecha requisitos funcionais nem resolve pendências semânticas de G00.
- Roll-up funcional permanece **0/54 fechados; 23 parciais; 31 pendentes**, denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49080831330 --json headSha,status,conclusion,jobs` -> `completed/success`, SHA exato `bf3eea6da4e044c5d64ed727bc9c833e4a34cd3d`, 13 jobs concluídos com sucesso, 0 falhas.

## CI do checkpoint de progresso G00 — 2026-12-13

- O commit `19e56361df34323be2161c9900bea8a8efb2cd4b`, que registra o resultado anterior, passou GitHub Actions run `49081179410`: `SUCCESS`, 13/13 jobs, zero falhas, SHA exato.
- Nenhum requisito foi promovido. Roll-up permanece **0/54 fechados; 23 parciais; 31 pendentes**, denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49081179410 --json headSha,status,conclusion,jobs` -> `completed/success`, SHA `19e56361df34323be2161c9900bea8a8efb2cd4b`, 13/13 jobs.

## CI do checkpoint e prova técnica para G08/U10 — 2026-12-13

- Commit `fe860d5768996ace10377420fcd406630c3e3200` passou GitHub Actions run `49081575435`: `SUCCESS`, 13/13 jobs, zero falhas, SHA exato.
- Prova isolada de viabilidade local no Docker Desktop Linux: um container com CPU/memória/PID limit e bind read-only do Git dir gerou o pack; um segundo container limitado recebeu e validou com `git index-pack --stdin`. Produtor e consumidor retornaram exit 0. O teste foi uma prova de conceito, não alteração do produto; não cobre todos os SOs, worktrees, concorrência nem rollback.
- A prova sugere que o pack pesado pode ser produzido dentro de container sob cotas; montagem de Git metadata/config, proteção contra condições de corrida, paths multiplataforma e teste de regressão ainda precisam de desenho e validação. Nenhum requisito promovido.
- Roll-up permanece **0/54 fechados; 23 parciais; 31 pendentes**, denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49081575435 --json headSha,status,conclusion,jobs` -> `completed/success`, SHA `fe860d5768996ace10377420fcd406630c3e3200`, 13/13; probe Node spawn Docker produtor→consumidor -> exit 0/0, `index-pack --stdin` aceitou o pack; sem teste da integração de produção.

## Auditoria independente das adições locais G00:22–27 — 2026-12-13

- Auditor read-only comparou os IDs às fontes: 124 candidatos no JSON; G00:22–27 são seis adições locais e não aparecem na fonte. Nenhuma pode ser contada como requisito distinto: 22–24 são subchecks de matriz/campos/rastreabilidade; 25–27 são subchecks das três evidências do gate G00:19. Aceites e testes próprios permanecem `NOT_VERIFIED`.
- G00:26 foi refinado: fonte exige registrar riscos e GOAL exige campos por requisito e detalhes de bloqueio; origem/dependência/mitigação/condição de retomada por risco são campos operacionais propostos, não requisitos demonstrados pelas citações atuais.
- Atualizei `G00_ATOMS_G00_G02_U01_U06_DRAFT.md` e `G00_ATOMIZATION_AUDIT_DECISIONS.md` com a distinção e evidência. Nenhuma linha promovida e denominador inalterado.
- CI do checkpoint anterior: run `49081971908`, SHA `2a661726fcec83584bb45fd85d80e299de371beb`, `SUCCESS` 13/13. A POC Docker permanece apenas prova de viabilidade e não fecha G08/U10.
- Roll-up: **0/54 fechados; 23 parciais; 31 pendentes**, denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: auditoria read-only; conferência JSON SHA-256 `e1c4dad556a8abcf94caa295f78f09b240a3acf3c7149d8ddce837c53d23d5ad` -> 124 IDs, nenhum G00:22–27; Plan §3 linha 17 e GOAL §5/§8/§10 comparados às linhas G00:22–27; `gh run view 49081971908 --json headSha,status,conclusion,jobs` -> SUCCESS 13/13 no SHA exato.

## CI documental — reconciliacao do checkpoint (2026-12-13)

- O commit documental `9d83a0a376afebf4f040000bc5f07afd128e5863` concluiu GitHub Actions em `SUCCESS`, 13/13 jobs. Os gates configurados passaram, incluindo matriz Node, MCP Inspector, cobertura, auditoria de arquivos publicos e prova nativa Windows.
- Esta execucao valida o snapshot documental e o codigo contido naquele SHA; nao transforma o CI em contagem de requisitos funcionais nem promove requisito.
- Progresso funcional permanece **0/54 fechados (0%); 23 parciais; 31 pendentes**. Denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49098908347 --json status,conclusion,headSha,jobs` -> `completed/success`, 13/13 jobs, head SHA `9d83a0a376afebf4f040000bc5f07afd128e5863`.

## G08 — enumeração em fluxo no preflight de metadados Git — 2026-12-13

- O scanner `directoryBytes` deixou de usar `readdir()` (que criava um array com todos os nomes antes da checagem) e passou a iterar `fs.opendir()` de forma assíncrona. O limite global existente de 200.000 entradas e as verificações de symlink, tipo de entrada e tamanho permanecem.
- Adicionado teste determinístico com iterator simulado: verifica recusa na entrada 200.001. A suíte de sandbox executada durante a repetição passou incluindo integração Docker; o teste de workspace não relacionado falhou duas vezes em `npm test` (608/609), mas passou isoladamente. Causa da divergência não verificada; não declarar a suíte completa verde.
- `npm run check` passou (173 arquivos JS, lint 0); `npm run check:release` passou após regenerar manifesto (295 arquivos); `npm run check:public` passou (296 tracked/295 listed); `git diff --check` passou.
- Limitação: a fila `pending` ainda pode acumular caminhos de diretórios até o limite global; esta mudança remove a materialização integral de uma única listagem `readdir`, mas não demonstra teto exato de memória no host nem quotas de CPU/RAM/processos para produtores Git. G08/U10 segue aberto; nenhum requisito promovido.
- Estado deste slice: implementação local e critérios específicos self-verified; gate da suíte completa não passou de forma limpa; revisão independente automatizada foi recusada por motivo sem relação com o código e descartada. Não atribuir aprovação independente.
- Roll-up: **0/54 fechados; 23 parciais; 31 pendentes**, denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: `node --test --test-name-pattern="Git metadata size scan" test/dashboard-sandbox-420.test.js` -> PASS; `node --test --test-name-pattern="Git stdout and stderr share one output cap" test/workspace.test.js` -> PASS isolado; duas execuções `npm test` -> 608/609 com a mesma falha em `test/workspace.test.js:68`, causa não verificada; `npm run check` -> 173 JS/0 lint; `npm run check:release` -> PASS/295; `npm run check:public` -> PASS 296/295; `git diff --check` -> PASS. `src/sandbox.js:54-72`, `test/dashboard-sandbox-420.test.js:15-27`.

### CI do scanner G08 — 2026-12-13

- Código `4691d2d25515144ca677fda0bb258618a6c3097d` passou GitHub Actions run `49102824391`: `SUCCESS`, 13/13 jobs. Passaram matrizes Ubuntu/Windows com Node 22/24/26, cobertura, auditorias de manifesto, Inspector, contratos e testes de runtime nativo.
- O CI confirma o snapshot e os gates definidos, inclusive a nova regressão; não resolve a falha local isolada observada duas vezes em `test/workspace.test.js:68`, cuja causa permanece não verificada, nem fecha G08/U10 como um todo.
- Nenhum requisito promovido. Roll-up funcional permanece **0/54 fechados (0%); 23 parciais; 31 pendentes**, denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49102824391 --json status,conclusion,headSha,jobs` -> `completed/success`, SHA exato `4691d2d25515144ca677fda0bb258618a6c3097d`, 13/13 jobs.

## G08 — orçamento da fila de paths no preflight — 2026-12-13

- Uma revisão read-only encontrou que o orçamento de bytes UTF-8 dos paths não cobria a quantidade de referências/overhead da fila. Corrigido com dois limites independentes: máximo de 8 MiB somados para paths pendentes e máximo de 4.096 diretórios pendentes. Ambos recusam excedente com `sandbox_limit`; entram em uso ainda o limite total de 200.000 entradas e o limite de staging em bytes.
- Três testes determinísticos cobrem valor exato e excedente dos limites de 200.000 entradas, bytes agregados de caminhos e 4.096 diretórios. O contador de bytes cobre apenas texto codificado, não o heap total do V8; o limite independente de quantidade torna overhead das referências finito, mas isto não é quota OS de RAM nem prova de consumo máximo preciso.
- Revisão independente de acompanhamento confirmou o achado médio resolvido e não identificou P0–P2 no diff atual. `npm run check` passou (173 JavaScript, 0 lint); `npm run test:contract` 46/46; testes focados dos três limites 3/3.
- A execução local completa `npm test` terminou 610/611; apenas `test/workspace.test.js:68` falhou. O mesmo teste passou isoladamente; causa da diferença em execução paralela continua não determinada. No commit anterior, CI completo passou 13/13. Nenhum requisito promovido; G08/U10 permanece aberto.
- Roll-up atual: **0/54 fechados; 23 parciais; 31 pendentes**, denominador provisório; `NOT_RELEASE_READY`.

EVIDENCE: `node --test --test-name-pattern="Git metadata size scan" test/dashboard-sandbox-420.test.js` -> 3/3, inclusive exatos 200.000, 4.096 bytes, 4.096 diretórios e rejeição do item seguinte; `npm run check` -> 173 JS/0 lint; `npm run test:contract` -> 46/46; `npm test` -> 610 pass/1 fail na asserção `test/workspace.test.js:68`; `node --test --test-name-pattern="Git stdout and stderr share one output cap" test/workspace.test.js` -> PASS 1/1; revisor independente -> achado médio resolvido, sem P0–P2.

## G00 — reconciliação de revisões independentes — 2026-12-13

- Revisões internas read-only dos quatro lotes foram integradas em `G00_ATOMIZATION_AUDIT_DECISIONS.md`; recomendações não são aprovações e não alteram contagem.
- A divergência entre o snapshot auditado (`3F35…BC84D`) e o draft atual (`5439…91646`) foi resolvida via histórico Git: snapshot exato recuperado no commit `2a404507`; identidade/proveniência verificada.
- U15:21–27 foram reclassificados como cenários de teste de runbook; IDs/status/recomendações preservados, sem efeito no denominador.
- **Percentual oficial do projeto: `NOT_VERIFIED`** até G00 congelar unidade de contagem, independência, aplicabilidade, critérios de aceite e matriz canônica. Roll-up descritivo provisório: **0/54 linhas fechadas; 23 parciais; 31 pendentes**. Isso não significa 0% de trabalho realizado.
- `NOT_RELEASE_READY`; não houve promoção de requisito, merge, release ou deploy nesta fatia.

## G00 — reparo de destino no crosswalk U12 — 2026-12-13

- A auditoria da recomendação U12:16 encontrou destino `U12:13–14` semanticamente errado: esses IDs cobrem paths/plataformas; U12:15–16 cobrem stdout e destino de logs.
- A fonte normativa apresenta stdout limpo e logs autorizados na mesma cláusula. `RELATED` é uma relação possível; `SAME_CONTRACT` é hipótese analítica (não taxonomia canônica). Ambos U12:15–16 têm recomendação bruta MERGE_DUPLICATE, mas classificação e contagem permanecem `NOT_VERIFIED`; sem merge.
- U10:08–11 mantêm superfícies distintas de divulgação; U11:11 é subcheck relacionado condicionado a manter ambos os controles no aceite.
- Percentual oficial permanece `NOT_VERIFIED`; roll-up descritivo provisório 0/54 fechados, 23 parciais, 31 pendentes.

### G00 — revisão independente das classificações G02/U04 — 2026-12-13

- G02:10 foi refinado: traversal e injection continuam subchecks exigidos; somente SSRF permanece condicionado à aplicabilidade.
- U04:03 foi corrigido para não afirmar que leases limitam o paralelismo: workers podem operar em paralelo, com leases por tarefa.
- U04:10 segue como gate agregado; relação com G04 deve ser rastreada por crosswalk e evidência compartilhada, sem duplicar contagem nem colapsar requisitos.
- Pareceres read-only independentes foram conferidos contra o Plano. Nenhum requisito promovido; aceite e taxonomia seguem `NOT_VERIFIED`; denominator_effect `NONE`.
- Progresso descritivo: **0/54 fechados (0%); 23 parciais (42,6%); 31 pendentes (57,4%)**. Denominador provisório; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:19,41` -> ressalva SSRF restrita e paralelismo/leases sem relação limitadora; draft G02:10/U04:03 corrigidos; revisões independentes -> sem outra correção concreta; CI prévio `49115325055` -> SUCCESS 13/13 no SHA `398f2bb47796ab4310a04dac9d622813fbb7121f` (não cobre estas alterações documentais).

## G00 — snapshot-fonte do relatório G03–G05 recuperado — 2026-12-13

- A busca pelo histórico do arquivo encontrou o snapshot exato declarado pelo JSON de auditoria: commit `2a404507de4521508898b3015497e23a7cbcac67`, SHA-256 `3F35A967…C4BC84D`.
- O draft atual (`5439143C…BDF91646`) é evolução posterior; proveniência original verificada, sem validação automática das recomendações do auditor.
- Assim, o alerta anterior `NOT_VERIFIED` sobre identidade do snapshot fica resolvido. Os nove merges continuam não aprovados; percentual oficial permanece `NOT_VERIFIED` por denominador G00 aberto.

EVIDENCE: Node child_process -> 3 blobs no `git rev-list --all`; SHA-256 do blob via `git show` encontra correspondência exata no commit `2a404507`.

## G00 — errata da contagem de alvos de merge — 2026-12-13

- O ledger contava indevidamente U12:15–16 entre os links normalizados, embora seus links brutos apontem a U12:13–14 (paths/plataformas), alvos semanticamente incompatíveis.
- Contagem corrigida: 9 alvos shorthand válidos + 1 origem com IDs explícitos (U16:22) = 10 origens endereçáveis; 77/87 sem alvo candidato válido (71 generalizados, 4 sem links, 2 semanticamente incompatíveis). Zero equivalências aprovadas.
- Progresso oficial segue `NOT_VERIFIED`; esta reconciliação de links não altera denominador de requisitos.

### G00 — crosswalk G02/U04 e CI remoto — 2026-12-13

- Revisão G02 confirmou G02:10 e destacou que G02:14 (“zero achados altos/críticos abertos”) é gate agregado; G02:15 (“testes negativos comprovados”) deve ser tratado como subcheck/evidência para evitar dupla contagem sem aceite próprio.
- Revisão U04 relacionou U04:01–11 individualmente aos candidatos G04 pertinentes, distinguindo relações parciais, cenário compartilhado e ausência de correspondência direta. U04:10 segue gate agregado; G04:25 continua gate distinto. A coluna `dependencies` U04 representa dependências normativas, não sobreposição.
- Crosswalks foram registrados como análises `NOT_VERIFIED`, sem alterar critérios-fonte, promover requisito ou recalcular denominador.
- A linha candidata G02:15 agora explicita relação `SUBCHECK de G02:14` e pede rastreio dos resultados negativos ao perfil/achados do gate; ambos mantêm `NOT_VERIFIED`.
- Commit anterior `6acf087939e91107a95a914a7f40478378d50cec`, CI `49116096945`: `completed/success`, 13/13 jobs. Incluía os ajustes G02:10/U04:03, não os crosswalks acrescentados após esse CI.
- Progresso descritivo: **0/54 fechados (0%); 23 parciais (42,6%); 31 pendentes (57,4%)**; denominador provisório, percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: CI `gh run view 49116096945 --json status,conclusion,headSha,jobs` -> completed/success, 13 jobs, SHA exato; revisões read-only G02/U04 comparadas a `STATE/PLAN_MASTER_V3.1.txt:19,21,41,94`; crosswalks candidatos em `G00_ATOMIZATION_AUDIT_DECISIONS.md` e `G00_G04_U11_RECONCILIATION_DRAFT.md`.

### CI de G02/U04 e reconferência de condições — 2026-12-13

- CI `49116505597` passou 13/13 no SHA `e1999c26357d516107bd14042c8435e77b19957d`; CI `49116809192` passou 13/13 no SHA `20ab4a1c4e55271b826a939808c9d71aa25b07cb`.
- Revisão read-only adicional do texto-fonte delimitou as condições G00:16, G01:08–09, U02:14, U05:12 e U06:09; as ressalvas não dispensam controles vizinhos nem transformam a condição em aceite cumprido.
- G02:15 segue explicitamente subcheck de G02:14 no draft, sem promoção.
- Progresso descritivo: **0/54 fechados (0%); 23 parciais (42,6%); 31 pendentes (57,4%)**; denominador provisório, percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49116505597` e `49116809192` -> completed/success, 13 jobs cada, SHAs exatos acima; `STATE/PLAN_MASTER_V3.1.txt:17–18,35,44,47` comparado ao draft; resultado sem mudança no denominador.

CI posterior do checkpoint: run `49117147411` -> `completed/success`, 13/13 jobs, SHA exato `a95d34a815578425466c3b8dd0a945564f3cad46`. Esse CI cobre a conferência textual condicional e o status documental do commit; não aprova os candidatos nem congela o denominador.

CI do registro do checkpoint: run `49117451345` -> `completed/success`, 13/13 jobs, SHA exato `9dd9164b114d660e999abdf28dd451264a490f20`. Não altera o resultado funcional nem fecha requisito.

### G00 — partição aritmética do ledger MERGE_DUPLICATE — 2026-12-13

- Corrigida ambiguidade de contagem: 10 origens endereçáveis (1 explícita + 9 shorthand) e 77 sem alvo candidato válido = 87. As duas citações U12:15–16 com destinos incompatíveis fazem parte das 77, junto a 71 generalizadas e quatro sem link.
- O ledger continua consultivo; os 87 IDs permanecem `NOT_VERIFIED`, nenhum merge foi aprovado e não há efeito no denominador de requisitos.
- Tracker descritivo permanece **0/54 fechados (0%); 23 parciais (42,6%); 31 pendentes (57,4%)**, denominador provisório; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: `docs/G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md` seção “Método e resultado”; contagem corrigida coincide com errata `G00_ATOMIZATION_AUDIT_DECISIONS.md`; total 10+77=87, sem mudança em IDs/status.

CI do checkpoint da partição: run `49117740458` -> `completed/success`, 13/13 jobs, SHA exato `7178cf10a92744f73f2295f3784d906b483d0ce7`. Nenhuma linha de requisito ou denominador foi promovida.

CI da correção aritmética do ledger: run `49118042001` -> `completed/success`, 13/13 jobs, SHA exato `64768dc99a2b05a0173d8a48a23ce570e022211c`. CI do checkpoint desse resultado: run `49118204005` -> `completed/success`, 13/13 jobs, SHA exato `c08fa4d14f0e64553c780374bd4f21c6c50abafb`. São verificações de workflow/documentação, sem promoção de requisitos.

CI do checkpoint dos resultados acima: run `49118508223` -> `completed/success`, 13/13 jobs, SHA exato `f27995599ce29c9919febd32c1aa07d868ccec35`. O CI cobre o estado documental daquele commit e não altera progresso funcional.

### Reconciliação do inventário de links G00 — 2026-12-13

- Alinhado `G00_CROSS_BATCH_INVENTORY_AUDIT.md` com o ledger: 11 links shorthand examinados (9 lote 2 +2 G09→U19); nove endereçáveis (7+2), dois U12 incompatíveis. Com U16:22 explícita são 10 origens endereçáveis; 77 sem alvo válido incluem 71 generalizados, quatro sem links e os dois incompatíveis.
- G09→U19 continua relação parcial, sem fusão aprovada. O ajuste reconcilia a divergência documental, sem alterar as 87 recomendações ou o tracker funcional.
- Tracker: **0/54 fechados (0%); 23 parciais (42,6%); 31 pendentes (57,4%)**; denominador provisório, oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: ledger `G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md` comparado ao resumo em `G00_CROSS_BATCH_INVENTORY_AUDIT.md`; contagens alinhadas; nenhum merge/status de requisito promovido.

CI desta reconciliação de inventário: run `49119215705` -> `completed/success`, 13/13 jobs, SHA exato `6763970fc52cc3827da7d3c9c8fa13483f4fd1e0`. Valida o estado documental do commit, sem promover requisito ou denominador.

### Crosswalk G07↔U14 — lacuna de rastreabilidade corrigida — 2026-12-13

- Revisão read-only independente identificou que G07:04 (registro de prompts/modelos/parâmetros) não apontava U14:06 (usar o mesmo modelo quando possível). Incluída relação `RELATED_NOT_EQUIVALENT`, limitada à dimensão de modelo.
- U14:13 (“validade”) fica como possível relação a G07:06 (correção factual) só se definição de validade incluir factualidade/fontes; a fonte não especifica isso, portanto não há correspondência estabelecida.
- Contagem do crosswalk: 5 lexical + 5 temáticas + 3 sem alvo específico =13 recomendações G07. Links brutos wildcard não viram equivalências; nenhum requisito promovido.
- Tracker: 0/54 fechado, 23 parcial, 31 pendente; denominador provisório; percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: revisão read-only contra Plano §3 G07 (`STATE/PLAN_MASTER_V3.1.txt:24`) e §4 U14 (`:71`); draft/crosswalk atualizados; CI anterior `49119215705` SUCCESS 13/13 no SHA `6763970fc52cc3827da7d3c9c8fa13483f4fd1e0` (não cobre estas alterações).

CI dos checkpoints G00: run `49119617103` -> `completed/success`, 13/13 jobs, SHA `6e6e0c02a6dc493129024bf2573382f674562abb`; run `49119897675` -> `completed/success`, 13/13 jobs, SHA `e64db00f4d554ea39fc37a066368072e4293cc1a`. O primeiro valida a reconciliação do inventário; o segundo valida o crosswalk G07:04/U14:06 e o estado documental. Nenhum requisito foi promovido.

Conferência local G08: tabela contém 17 origens; no conjunto focal U09/U10/U21 são quatro sem alvo específico, um match lexical (timeout) e 12 relações temáticas. G08:03 aponta U19:16 fora do escopo focal e explica um dos quatro “sem alvo”; a checagem estrutural não é revisão semântica independente.

Complemento analítico G08: o confronto das cláusulas normativas identificou alvos U10 temáticos faltantes: U10:19 (symlink) em G08:08, U10:14 (tool poisoning) em G08:24 e U10:18 (SSRF) em G08:25. Acrescentados como `RELATED_NOT_EQUIVALENT`; threat model não prova enforcement. Revisão independente G08 continua `NOT_VERIFIED`; sem promoção ou efeito no denominador.

### G08↔U10 e CI remoto — 2026-12-13

- Crosswalk G08 adiciona três relações temáticas candidatas: G08:08→U10:19 (symlink), G08:24→U10:14 (tool poisoning) e G08:25→U10:18 (SSRF), todas `RELATED_NOT_EQUIVALENT`. A menção no threat model não comprova prevenção nem enforcement; revisão semântica independente segue `NOT_VERIFIED`.
- CI `49120713980` passou `completed/success`, 13/13 jobs, SHA `7f6f1d5cce294ca718d212c0b6c2d29c5529013e`, cobrindo a alteração do crosswalk G08.
- CI `49120484421` passou `completed/success`, 13/13 jobs, SHA `1e233d848ff881585cd52dd664693ec71f7962c9`.
- Progresso funcional: **0/54 fechados (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**. Denominador provisório; percentual oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49120713980 --json status,conclusion,headSha,jobs` -> completed/success, 13/13, SHA exato; `gh run view 49120484421 --json status,conclusion,headSha,jobs` -> completed/success, 13/13, SHA exato; `docs/G00_G08_U09_U10_U21_CANDIDATE_RELATIONS_DRAFT.md` registra as três relações e suas limitações.

- CI do commit documental `e5ceeffc9cee6355cf018dcd6c19c315591a71a8`: run `49121144594` -> `completed/success`, 13/13 jobs. Resultado confirma os gates configurados para esse SHA, sem promover requisito funcional nem fechar G00/U10.

### Auditoria independente G08 concluída — 2026-12-13

- Copernicus the 2nd revisou as 17 decisões G08 de origem e o crosswalk focal. Não achou omissões ou divergências concretas nos vínculos G08:08→U10:19, G08:24→U10:14 e G08:25→U10:18.
- Conferiu a partição 4 sem alvo focal + 1 lexical + 12 temáticas = 17. Nenhum candidato virou equivalência ou requisito aprovado; evidência do JSON e das cláusulas não prova implementação.
- CI `49121144594` passou `completed/success`, 13/13, SHA `e5ceeffc9cee6355cf018dcd6c19c315591a71a8`.
- Progresso funcional segue **0/54 fechados (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**; denominador provisório, percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: revisor read-only Copernicus the 2nd -> JSON G08, `STATE/PLAN_MASTER_V3.1.txt:25,56,58–59,88`, crosswalk atual; `gh run view 49121144594` -> SUCCESS 13/13 no SHA exato.

CI da auditoria independente G08: run `49121646979` -> `completed/success`, 13/13 jobs no SHA `0012aa6f4d25bcd4d447d93414ea5e48d40a72b7`. CI do checkpoint documental anterior: run `49121591896` -> `completed/success`, 13/13 no SHA `b1edc7393a1d7d7cacbbd8ab770e240f325fecc2`. Ambos validam seus commits e gates configurados; não fecham requisito funcional nem a trilha U10.

### U10 — fronteira operacional de confiança do workspace esclarecida — 2026-12-13

- A política documental agora distingue autenticação/autorização MCP da permissão de filesystem: leitura usa a identidade do processo servidor, e qualquer identidade capaz de escrever na raiz configurada é tratada como writer confiável; o conteúdo que ela introduzir pode ser lido e enviado em contexto a provedores.
- `DZ23_WORKSPACE_ROOTS` permanece allowlist local/global de caminhos, não autorização por projeto, principal ou tenant. Para operação multiusuário, a orientação exige raízes e ACLs/identidades de SO separadas por domínio de confiança; se a separação não puder ser garantida, desabilitar ferramentas de workspace.
- Registrado que o addon nativo não altera a fronteira de confiança, não cria snapshot e não comprova autoria/integridade. Isso define a precondição operacional do perfil documentado, mas não prova seu enforcement nem fecha U10/G08.
- Auditoria read-only Noether the 2nd confirmou as garantias/limites nos backends e apontou que docs anteriores não nomeavam explicitamente escritor, identidade MCP/tenant e inclusão de conteúdo no contexto. Documentação e matriz foram atualizadas em resposta; nenhum requisito foi promovido.
- Tracker segue **0/54 fechados (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**; denominador provisório, percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: Noether the 2nd -> revisão read-only de `src/workspace.js`, `src/native-workspace.js`, addon Rust, `docs/TOOLS.md`, `docs/OPERATIONS.md` e `STATE/PLAN_MASTER_V3.1.txt`; docs agora declaram identidade de SO, quem é writer confiável e limite multi-tenant; `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md` mantém U10 `IN_PROGRESS` e requisitos de enforcement/distribuição/revisão independente ainda pendentes. CI `49121998010` estava em andamento, 10/13 no SHA anterior `33d88e3` (não cobre esta atualização).

### U10 — alcance token-scoped de raízes de workspace — 2026-12-13

- Leitura de `src/mcp.js:133–144` confirma que `authorizeWorkspace` confere as raízes permitidas do token contra a raiz de filesystem, mas não recebe nem correlaciona `project_id`; projetos enumerados na mesma credencial compartilham as raízes autorizadas daquela identidade.
- `src/auth.js` dá ao token primário `projectIds:null` e `workspaceRoots:null`, e a autorização o trata como principal administrativo irrestrito. Em `DZ23_AUTH_MODE=scoped`, configurar também `DZ23_MCP_TOKEN` mantém esse acesso elevado.
- `docs/TOOLS.md` e `docs/OPERATIONS.md` agora recomendam token separado por tenant/domínio, com somente seus project IDs e roots, e protegem o token primário como credencial administrativa. O teste `http-security.test.js` prova negação de raiz a outro token, mas não isolamento por projeto dentro de uma credencial multi-project; portanto o texto marca esse limite e não afirma prova de tenant isolation.
- U10 permanece `IN_PROGRESS`; trata-se de precisão de configuração e fronteira, sem mudança do roll-up.

EVIDENCE: `src/mcp.js:133–144`, `src/auth.js:119`, `test/http-security.test.js:318–339`; `docs/TOOLS.md` “Ferramentas”, `docs/OPERATIONS.md` “Workspace e Git”. CI `49122315060` -> SUCCESS 13/13 no SHA `50f674a56544ed95564c8f1d5703610c21c4dabb`; esta precisão documental posterior requer CI próprio.

### Enforcement de scope workspace por projeto — 2026-12-13

- Implementado gate fail-closed em `loadScopedTokens`: token com `workspace:read` ou `git:read` e múltiplos `project_ids` é rejeitado; tokens de memória multi-projeto continuam válidos.
- `httpSecurityProblem` também recusa arrays/sets multi-projeto quando há escopo de workspace/Git, como defesa de configuração no bind HTTP.
- `test/http-security.test.js` passou 17/17; `npm run check` passou em 173 arquivos JavaScript com 0 problemas de lint. CI do commit de base `50f674a`, run `49122315060`, passou 13/13; esta alteração espera CI próprio.
- Escopo funcional avançou em autorização de raiz por principal/projeto, mas não fecha U10: token primário continua admin irrestrito e restam escritor do filesystem, proveniência, addon nativo e matriz/aceite completo. Tracker descritivo permanece **0/54 fechados (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**; oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: `node --test test/http-security.test.js` -> 17 pass, 0 fail; `npm run check` -> “Syntax checked: 173 JavaScript files. Lint: 0 problems.”; adições em `src/auth.js`, `src/http.js`, `test/http-security.test.js`; manifesto a atualizar antes do commit.

### Follow-up independente da validação token/project — 2026-12-13

- Chandrasekhar the 2nd encontrou dois P3 no diff `d5252e1`: `httpSecurityProblem` contava duplicatas em `Array` por comprimento, divergindo de `Set`, e a mensagem para `git:read` dizia apenas workspace. Não encontrou bypass.
- Corrigido com `distinctProjectCount`, que normaliza arrays para conjunto de IDs únicos e usa `Set.size`, e mensagem “Workspace/Git-scoped”. Acrescentadas regressões para Git isolado, IDs duplicados, Set unitário e Set multi-projeto; a configuração loader já deduplica os IDs antes de aplicar a regra.
- Verificação local pós-correção: `node --test test/http-security.test.js` -> 17/17; `npm run check` -> 173 JS, lint 0. CI `49123513505` -> SUCCESS 13/13 no `d5252e14bf67239db2bd0d72751744e6c017e2b2` (não cobre o follow-up); o follow-up read-only de Hume the 2nd está pendente.
- Roll-up permanece **0/54 fechados (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**; denominador provisório, percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: revisão read-only Chandrasekhar -> findings P3 em `src/http.js` e lacunas de caso de teste; diff atual adiciona `distinctProjectCount`/mensagem e cinco novos asserts; saída local dos comandos acima. Nenhum requisito foi fechado.


### Confirmação do follow-up do revisor — 2026-12-13

- Chandrasekhar the 2nd reportou possível incompatibilidade da regex com a mensagem. Reproduzi o caso: `node --test test/http-security.test.js` passou 17/17; `/only one project_id per token/` já casava com a mensagem completa e não havia falha executável.
- Para tornar a intenção explícita, fortaleci a asserção para exigir a frase completa `Workspace/Git-scoped tokens may authorize only one project_id per token`; o mesmo teste voltou a passar 17/17. Os casos Array duplicado e Set unitário/múltiplo, além de `git:read`, passam.
- `npm run check` -> 173 JS, lint 0. O CI `49123859530` do commit anterior `1c9a149` está em andamento, 5/13 no SHA `1c9a1498c50cb231ab16b828d4001711b7a437ac`; a mudança atual ainda não tem CI.
- Roll-up funcional continua **0/54 fechados (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**; denominador provisório, oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: `node --test test/http-security.test.js` -> 17 pass/0 fail antes e depois de fortalecer regex; `npm run check` -> “Syntax checked: 173 JavaScript files. Lint: 0 problems.”; revisão Chandrasekhar no diff, finding não reproduzido no runtime.

CI da regra token/project e revisão: run `49123513505` -> SUCCESS 13/13 no SHA `d5252e14bf67239db2bd0d72751744e6c017e2b2`; run `49123859530` -> SUCCESS 13/13 no SHA `1c9a1498c50cb231ab16b828d4001711b7a437ac`; run `49124041799` -> SUCCESS 13/13 no SHA `b0a066e4bae1d26dde66c44a696279c1cf1731a3`. A suspeita de regex incompatível no follow-up do reviewer não se reproduziu; o teste HTTP passou 17/17 antes e depois, e agora confere a mensagem exata. Todos estes CIs passaram os gates configurados, mas não fecham o U10 inteiro.

### U02 — tentativa de discovery no Codex CLI — 2026-12-13

- CLI observado: `codex-cli 0.172.0` (`Get-Command codex` -> `C:\Users\lmpra\AppData\Roaming\npm\codex.ps1`).
- Com `CODEX_HOME` e `DZ23_STATE_DIR` temporários, executei `codex mcp list` apontando para o entrypoint local. A saída exibiu `dz23-subagents`, comando Node e args com **Status `enabled` / Auth `Unsupported`**; o CLI também avisou que não conseguiu criar aliases auxiliares dentro de `%TEMP%` e prosseguiu.
- Essa operação não iniciou uma sessão generativa nem provou handshake, `tools/list` ou `tools/call`. Não alegar interoperabilidade Codex verificada; U02/G01 permanecem `IN_PROGRESS`. A tentativa anterior com Windows paths sem escaping falhou no parse do TOML; a segunda configuração com forward slashes foi lida.
- CI `49124353244` -> SUCCESS 13/13 no SHA `46357dbd391c843f22e2767dc4d2dc21f580fa3d` (confirma gates do commit anterior, não o cliente real).
- Tracker continua **0/54 fechados (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**, denominador provisório, percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

EVIDENCE: `codex --version` -> `codex-cli 0.172.0`; `codex mcp list` sob configuração temporária -> entry enabled/Auth Unsupported; saída não contém handshake/catalog/tool-call. CI `gh run view 49124353244` -> completed/success 13/13, SHA exato.

### G01/U02 — Codex app-server e correção de metadados MCP — 2026-12-13

- A tentativa inicial via Codex app-server reproduziu falha real ao iniciar o MCP DZ23: `MCP startup failed ... protocolVersion is required in params._meta`. A interface experimental do app-server já havia aberto o processo DZ23, mas não conseguiu obter o catálogo.
- Corrigi `src/rpc.js` para só interpretar o envelope MCP moderno quando há uma chave reservada de contexto (`protocolVersion`, `clientInfo`, `clientCapabilities` ou `logLevel`). Chaves MCP genéricas/trace, como `progressToken` e `traceparent`, permanecem opacas em sessão legada e não apagam o contexto em requests ou notifications. O contexto moderno exige versão e capabilities; `clientInfo` é opcional, mas validado quando presente. Estruturas conhecidas de `ClientCapabilities` e níveis de `logLevel` são validados. Erros de envelope inválido retornam `-32602`; versão incompatível preserva `supported`/`requested`.
- Corrigi também a saída HTTP: notificações descartadas sem ID retornam `202` sem corpo, nunca um erro JSON-RPC; o handler não é chamado.
- Regressões em `test/spec-2026-07-28.test.js` e `test/jsonrpc.test.js`: request legado com progress/trace metadata; envelope moderno sem `clientInfo` mas com `logLevel`; capacidades internas e logLevel inválidos; metadata opaca não apaga sessão; notifications inválidas sem resposta nos níveis RPC/HTTP; dados de negociação de versão e códigos de erro.
- Repeti pelo wrapper instalado `codex.ps1` -> `pwsh -NoProfile -File ... codex.ps1 app-server --stdio`, com `CODEX_HOME`, configuração e `DZ23_STATE_DIR` temporários. Resultado: app-server `initialize` PASS; `mcpServerStatus/list` enumerou identidade e ferramentas DZ23; `thread/start` efêmera PASS; `mcpServer/tool/call` para `list_models` PASS com `structuredContent.items=[]`. Não houve `turn/start`, inferência, chamada a provedor nem custo de modelo. Isso comprova uma superfície experimental real do Codex, não `codex exec`/sessão interativa nem toda a matriz U02.
- Revisões independentes iterativas encontraram e fecharam problemas P2: optionalidade de `clientInfo`; reconhecimento de `logLevel`; ausência de resposta HTTP a notifications inválidas; campos `supported`/`requested` para versão incompatível; validação das subestruturas conhecidas de capabilities. A revisão final do diff não encontrou problema concreto restante.
- Verificação focada final: `node --test test/spec-2026-07-28.test.js test/jsonrpc.test.js` -> 22/22. `npm run test:gate` final -> PASS; cobertura 93,20% linhas / 82,82% branches / 89,65% funções, acima dos thresholds. Uma tentativa anterior concorrente falhou no teste Docker de timing; o teste isolado passou, e a execução final do gate sem carga paralela também passou o mesmo cenário.
- Outras verificações locais no diff integrado: `npm run check` -> 173 JS, 0 lint; `npm run check:release` -> PASS/295; `npm run check:public` -> PASS/296/295; `npm run check:package` -> PASS/198 e instalação offline limpa; `git diff --check` -> PASS.
- Commit `8d0b2a397544f3589ccfe815ba6808191f4d4549` enviado à branch `codex/goal-v3.1-g03`. GitHub Actions run `49128768235` -> SUCCESS 13/13 no SHA exato, incluindo Windows/Linux Node 22/24/26, MCP Inspector, contrato, cobertura, manifests, pacote e addons nativos. O CI confirma esse commit e seus gates; não fecha os requisitos amplos de G01/U02.
- G01/U02 continuam `IN_PROGRESS`; resultado parcial para uma via Codex. Nenhum requisito foi fechado. Tracker segue **0/54 fechado, 23/54 parcial, 31/54 pendente**; 54 é denominador descritivo provisório; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: `node --test test/spec-2026-07-28.test.js test/jsonrpc.test.js` -> 22/22; `npm run test:gate` -> exit 0, 93.20% lines / 82.82% branches / 89.65% functions; `npm run check` -> 173/0; `npm run check:release` -> PASS/295; `npm run check:public` -> PASS 296/295; `npm run check:package` -> PASS/198; Codex app-server probe -> `initialize`, tool inventory, ephemeral thread e `list_models` tool call passaram sem inference; revisão final independente sem findings; GitHub Actions `49128768235` -> completed/success, 13/13 jobs, commit `8d0b2a397544f3589ccfe815ba6808191f4d4549`. Sources: `src/rpc.js`, `src/http.js`, `test/spec-2026-07-28.test.js`, `test/jsonrpc.test.js`, `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md`.

### Follow-up U15/U17 — relações candidatas §§07/14/15 — 2026-12-13

O índice do crosswalk agora descreve relações candidatas: U15 com registros de autor/revisor/decisão/evidência em §07; proveniência H04/H06/H17 e handoff H07–H08 em §14; registros de decisão/revisão/efeito/custo/evidência em §15. U17 aparece ligado a papéis/concorrência/profundidade, handoff/retomada e checkpoint/orçamento/comando de retomada. As ressalvas declaram que metadados não provam independência, revisão sem escrita, execução real, recuperação correta ou entrega integral. Os drafts detalhados ainda não fazem os vínculos diretos; tudo continua hipótese analítica `NOT_VERIFIED`.

Revisão independente final pendente neste SHA. CI `49138453176` passou 19/19 para o commit-pai `c3a8d45924d0354a90264dd56baec247b095c70a`, não cobre este diff local. Manifesto regenerado; `npm run check:release`, `npm run check:public` e `git diff --check` passaram. Nenhum requisito foi promovido.

EVIDENCE: `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:58,65–66`; `npm run check:release` -> PASS 295; `npm run check:public` -> PASS 296/295; `git diff --check` -> exit 0; `gh run view 49138453176` -> completed/success no commit-pai. Tracker: 0/54 fechados, 23 parciais, 31 pendentes; denominador provisório, percentual oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

Follow-up da revisão independente: removi “auditor distinto” da relação atribuída a U17 em §07; generalizei §14 para checkpoint/retomada porque H07–H10 estão agrupados no draft; e explicitei em §15 que não há contrato de agregação U15/U17 demonstrado. Nenhum requisito foi promovido. O novo diff ainda precisa de follow-up e CI no SHA exato.

EVIDENCE: revisão read-only Goodall the 2nd comparou `STATE/PLAN_MASTER_V3.1.txt:73–80` e drafts V3.2 §§07/14/15; correções em `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:58,65–66`.

Follow-up da revisão Goodall confirmou que os três pontos foram endereçados e não encontrou novo problema material. O diff final continua documental: não promove requisito nem valida U15/U17 funcionalmente.

EVIDENCE: follow-up Goodall the 2nd -> linhas 58,65–66 consistentes com Plano U15/U17 e drafts de cláusula 07/14/15; sem novo achado.

### Relações candidatas U15/U17 — §§08/09/11/12/13 — 2026-12-13

Após auditoria read-only, o índice agora diferencia: §08 eventos U15 de estado durável e limites U17 de tentativas/retomada; §09 proveniência U15 de checkpoint/retomada U17 e de sessão nativa; §11 redaction/governança de U15 e autorização de missão/gates de U17; §12 origem dos dados U15, progresso/orçamento U17 e apresentação na interface; §13 proveniência U15 de autonomia/retomada U17. Limites explicitam o que não foi demonstrado, inclusive autorização server-side, round-trip, métricas atuais, matriz canônica, escalada e recuperação. Todas as relações seguem `NOT_VERIFIED`; não há promoção funcional.

EVIDENCE: revisão read-only Godel the 2nd; `STATE/PLAN_MASTER_V3.1.txt:74,80`; drafts §§08:15,18–21; §09:16,19–21; §11:19–21; §12:15–19; §13:24–25. Índice atualizado em `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:59–64`.

Follow-up final Godel: sem problema material nas §§08/09/11/12/13; ajuste de precisão sugerido em §11 aplicado, trocando “limita” por “descreve limites e gates”, sem alegar enforcement. Índice permanece analítico e `NOT_VERIFIED`.

EVIDENCE: follow-up read-only Godel the 2nd, linhas 59–64 comparadas às fontes citadas; ajuste em `docs/G00_GOAL_U15_U17_CROSSWALK_DRAFT.md:62`.

### G00 lote U09/U12 — alterações documentais após auditoria — 2026-12-13

- Auditorias independentes encontraram ambiguity leakage em U09, U09:31 mal descrita como cenário ausente, ausência de assertions por U09:26–31, efetivas MERGE_DUPLICATE inconsistentes com U12:10–11/U12:15–16 preservadas, e U12:13 agrupada indevidamente com arquitetura condicional.
- Crosswalk detalha assertions propostas (payload, fronteira, efeito proibido, evidência/cleanup) sem alegar execução; links V3.2 passam a ser candidatos por grupo. Recomendações JSON permanecem intactas; sem merge ou denominador.
- Revisão final independente ainda pendente; gates documentais e CI serão executados após follow-up.

EVIDENCE: relatórios read-only Confucius/Averroes; fontes Plan Master U09 `:56`, U12 `:65`, V3.2 §§05–07/11; crosswalk draft atualizado. **Progresso: 23/54 parciais (42,6%), 0 fechados, 31 pendentes; oficial NOT_VERIFIED; NOT_RELEASE_READY.**

### Revisão independente de U09/U12 e H01–H18 — 2026-12-13

A revisão Confucius confirmou as correções de U09: ambiguidades de approval confinadas ao U09:24, U09:31 descrito como cenário presente com critério/reconciliação incompletos, inventário/perfil nas tools condicionais e propostas específicas para cenários 26–31. A revisão Averroes confirmou que U12:10–11 e U12:15–16 devem permanecer candidatos separados apesar de recomendações brutas `MERGE_DUPLICATE`; U12:13 é paths Windows/Linux e não deve herdar a condicionalidade de arquitetura de U12:14. As linhas foram corrigidas; nenhuma classificação bruta foi sobrescrita e nenhum merge foi aplicado.

A revisão Fermat identificou que nenhum H01–H18 tinha no ledger um registro completo com os campos exigidos pelo Adendo §14. Acrescentei esse limite explicitamente sem alterar status e citei os artefatos parciais conhecidos para H10/H12/H14/H18. H14 aponta o CI `49140697416` do SHA `8203a3c`; H10/H18 têm testes específicos citados, mas não provam homologação ampla. O crosswalk §15 ganhou checklist dos artefatos explícitos, todos `NOT_VERIFIED`.

Checagem executada: `node --test test/budget-reservation.test.js test/audit-fixes.test.js test/provider-errors.test.js test/audit-410-missions.test.js` -> 79/79 pass. Isso verifica somente esses arquivos/test patterns, não fecha H10/H14/H18 nem o gate G00. Estado funcional não mudou: roll-up 23 parciais, 0 fechados, 31 pendentes; denominador ainda provisório.

EVIDENCE: revisões read-only Confucius/Averroes/Fermat; `docs/G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md`; `docs/GOAL_V3.2_ADENDUM_TRACEABILITY.md`; `docs/G00_V32_CLAUSE15_10_OF_10_DELIVERY_CROSSWALK_DRAFT.md`; saída local dos quatro arquivos de teste -> 79 pass/0 fail.

### Checkpoint G00: revisão U09/U12, H e §15 — 2026-12-13

- Auditorias read-only U09/U12/H encontraram correções de ambiguidade/classificação e lacunas de evidência por H; corrigidos os drafts sem alterar recomendações brutas, merge, aceite ou denominator.
- §15 agora lista artefatos de entrega separadamente para rastreabilidade. H ledger declara que os registros atuais não satisfazem por caso o esquema probatório completo do §14.
- Testes focados H10/H18: `node --test test/budget-reservation.test.js test/audit-fixes.test.js test/provider-errors.test.js test/audit-410-missions.test.js` -> 79/79 pass; CI anterior exato `49140697416` -> SUCCESS 19/19 no SHA `8203a3c`.
- Próximo: follow-up final dos revisores, validar diff e manifesto, gates, atualizar matriz G00 com SHA/CI, commit/push autorizado e CI exato. G00 continua aberto.

EVIDENCE: reports Confucius/Averroes/Fermat; teste focado 79/79; `gh run view 49140697416` -> success no SHA `8203a3c`. Progresso: 23/54 parciais (42,6%), 0 fechados, 31 pendentes; denominator provisório, oficial `NOT_VERIFIED`, `NOT_RELEASE_READY`.

Follow-ups finais: Confucius apontou excesso em U09:31 (proibição de retry até aprovação manual). Corrigi para não repetir/trocar runtime enquanto o efeito for incerto, permitir retry apenas após reconciliação ou prova confiável de segurança/idempotência sob policy, e acrescentei §08 como relação candidata específica. Averroes apontou diferença entre a classe bruta CONDITIONAL e a obrigação literal U12:13; explicitei `DISTINCT_REQUIREMENT` apenas como classe analítica candidata para paths Windows/Linux, preservando CONDITIONAL no campo bruto, enquanto U12:14 mantém a condicionalidade x64/ARM64. Nenhum denominador/status mudou.

EVIDENCE: follow-ups read-only Confucius/Averroes; `docs/G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md:57,166,180` e U12:13; sem mudança ao JSON-fonte.

Fermat confirmou follow-up: nota de cobertura do esquema §14 agora limita a afirmação aos documentos de rastreabilidade; H10/H12/H14/H18 têm referências parciais identificadas e limites explícitos; checklist dos entregáveis §15 está no crosswalk específico. Os statuses H foram preservados. U12:14 também explicita agora a classe analítica candidata `CONDITIONAL` somente para x64/ARM64 quando anunciados; U12:13 mantém `DISTINCT_REQUIREMENT` candidato para paths Windows/Linux. Nenhuma promoção/denominador.

EVIDENCE: follow-up Fermat; `docs/GOAL_V3.2_ADENDUM_TRACEABILITY.md:38,51–59`; `docs/G00_V32_CLAUSE15_10_OF_10_DELIVERY_CROSSWALK_DRAFT.md:25+`; `docs/G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md` U12:13–14.

Validação cruzada de integridade documental: parse do JSON-fonte e leitura das linhas tabulares do crosswalk -> 86 linhas (U09=32, U10=29, U12=25), 86 IDs únicos, todos existentes no JSON, 15 colunas por linha e zero divergências no campo bruto `recommended_disposition`. Essa comparação não aprova as recomendações; preserva a proveniência.

EVIDENCE: Node inline parity check -> `rows=86`, `unique=86`, `sourceIDsExist=true`, `rawRecommendationsPreserved=true`, `errors=[]`. Testes focados H10/H18 -> 79/79; `check:release` PASS/295; `check:public` PASS/296 tracked/295 listed; `git diff --check` PASS. Atualização documental ainda precisa de CI no SHA novo.

## Atualização U10 — gate local final — 2026-12-13

- O gate completo anterior encontrou duas falhas de timing sob carga: Docker staging não ativava o par de contêineres antes de 30 s; teste de encerramento de processo usava um filho de apenas 1 s e podia criar sentinel antes da asserção. Evidência no primeiro run: staging do pack tomou 56,6 s e o Docker teste passou com timeout total ajustado; o teste sentinel falhou uma vez observando o arquivo, causa temporal confirmada pelo intervalo curto mas sem prova sobre o mecanismo do SO.
- Ampliei o tempo de vida do produtor Docker para 180 s, o tempo de espera por contêineres para 75 s e o timeout da ferramenta para 90 s, ainda abaixo do `sandboxTimeoutMs=120 s`. Para sentinel, aumentei o processo filho a 5 s e a janela de verificação a 5,5 s.
- Gate final `npm run test:gate` passou: 93,21% linhas, 82,83% branches, 89,65% funções. O teste Docker de timeout observou o produtor e consumidor ativos, confirmou remoção dos dois contêineres e terminou em 125,7 s. O teste sentinel em `test/workspace.test.js` passou; suíte workspace 8/8.
- `npm run check` -> 173 JS / zero lint; `check:release` -> PASS/295; `check:public` -> PASS/296 tracked / 295 allowlisted; `git diff --check` -> PASS. O manifesto foi regenerado.
- A proteção JS de hardlink (`nlink !== 1`) permanece uma mitigação estática, não prova contra corrida de criação/remoção nem TOCTOU. U10/G08 continuam abertos. Nenhuma linha do tracker foi promovida.

EVIDENCE: `npm run test:gate` -> exit 0, 93.21/82.83/89.65; `node --test test/workspace.test.js` -> 8/8; `npm run check` -> 173 JS/0 lint; `npm run check:release` -> PASS/295; `npm run check:public` -> 296/295; `git diff --check` -> exit 0. Teste Docker -> par produtor/consumidor ativo e removido após timeout (125.7 s).

Progresso funcional: **0/54 verificadas — 0% do tracker provisório; 23 parciais (42,6%); 31 pendentes**. Percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.
## U10 — CI exato da proteção JS — 2026-12-13

Commit `fe41a1154b1e6ddb3ae7ceeac7394d015ef7b36b` enviado à branch autorizada `codex/goal-v3.1-g03`. GitHub Actions run `49150059043` terminou `SUCCESS`, 19/19 jobs, SHA exato; inclui a matriz Windows/Linux/macOS, coverage gate, Inspector, contratos, pacote e auditoria pública. Essa CI valida o commit e o gate configurado; não prova isolamento completo contra escritores hostis nem fecha U10/G08. Nenhuma linha funcional foi promovida.

EVIDENCE: `gh run view 49150059043 --json status,conclusion,headSha,jobs` -> completed/success, 19/19, SHA exato `fe41a1154b1e6ddb3ae7ceeac7394d015ef7b36b`; `git status --short` antes do commit -> limpo.

Progresso funcional: **0/54 verificadas — 0% do tracker provisório; 23 parciais (42,6%); 31 pendentes**. Percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.
## CI checkpoint documental — falha temporal e correção de espera — 2026-12-13

O run `49150512579` (SHA documental `cd561f84d46466682bb34fad540fd344292a1170`) terminou 18/19: Ubuntu/Node 24 falhou em `test/provider-adapter.test.js:59`, com o subprocesso de importação isolada excedendo a espera de 15 s durante `npm test`; o relatório final foi 614 pass, 1 fail, 1 skipped. O mesmo teste direcionado local passou em 2,6 s. A espera do filho foi aumentada a 60 s, preservando a mesma asserção de saída/código e a proteção contra processo que não termina. O teste direcionado passou 1/1; o gate local subsequente passou em 93,22% linhas / 82,83% branches / 89,65% funções. Correção ainda aguarda CI exato; o run 49150512579 permanece falho e não é substituído retroativamente.

EVIDENCE: `gh run view 49150512579 --job 151196087898` -> Ubuntu/Node 24, Regression tests failure; `gh run view --log-failed --job 151196087898` -> `test/provider-adapter.test.js:59`, subprocess timeout 15,000 ms, 614 pass/1 fail/1 skip; `node --test --test-name-pattern="injected adapter when built-in provider modules are absent" test/provider-adapter.test.js` -> 1/1; novo `npm run test:gate` -> exit 0, 93.22/82.83/89.65.

Progresso funcional permanece **0/54 verificadas; 23 parciais (42,6%); 31 pendentes**, denominador provisório; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## Reconciliação da disposição dos 87 merges — 2026-12-13

A leitura conjunta do ledger e do inventário revelou texto contraditório: a decisão integradora já rejeitava as 87 operações que reduziriam IDs/contagem, mas os resumos ainda diziam que essas decisões continuavam pendentes. Corrigi os três artefatos para separar a decisão sobre a operação de merge (REJEITADA para as 87) da classificação de cada ID (atomicidade, aplicabilidade e aceite continuam `NOT_VERIFIED`). Nenhum ID, status de implementação, aceitação ou denominador foi alterado; o trabalho restante de G00 permanece aberto.

EVIDENCE: `docs/G00_MERGE_DUPLICATE_CANDIDATE_LEDGER_DRAFT.md` -> decisão integradora Goodall e distinção entre rejeição do merge e aceite individual; `docs/G00_CROSS_BATCH_INVENTORY_AUDIT.md` -> decisão registrada, classificação individual pendente; `docs/GOAL_V3.1_REQUIREMENTS_MATRIX.md` -> aceite G00 atualizado; `npm run check:release` -> PASS/296; `npm run check:public` -> PASS/297 tracked/296 listed; `git diff --check` -> PASS. CI `49156883722` no SHA anterior `5be8ecb57071c67324cfe4b4507ec360f8627430` estava `in_progress` (15/19 jobs concluídos, zero falhas observadas); não valida estas alterações locais.

Progresso recalculado pelo tracker provisório: **0/54 verificados (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**. O denominador 54 é provisório; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G00 — revalidação de baseline e correção da identidade da tag — 2026-12-13

Reconsultei as refs remotas sem alterá-las. `main` permanece no SHA de baseline `57233db61b4317b9678e217c326d8f7db9fbdb5f`, com versão 4.4.1 e sem `package-lock.json`. O inventário completo remoto não tem tag v4.4.1; v4.4.0 é anotada: `9b11cb3…` é o objeto tag e o commit resolvido é `85a60ea…`, cujo package declara 4.4.0. Corrigi os registros do baseline/crosswalk que confundiam o objeto tag com o commit. Consulta explícita ao registry público npm retorna E404, cuja mensagem também aceita falta de permissão; disponibilidade permanece `NOT_VERIFIED`.

EVIDENCE: `git ls-remote --tags origin` -> lista até v4.4.0, objeto `9b11cb3…`, peeled commit `85a60ea…`; `git cat-file -t refs/tags/v4.4.0` -> `tag`; `git cat-file -t 'refs/tags/v4.4.0^{}'` -> `commit`; `git show refs/tags/v4.4.0:package.json` -> 4.4.0; `git show origin/main:package.json` -> 4.4.1; `git cat-file -e origin/main:package-lock.json` -> ausente; `npm view @dz23/subagents-universal-mcp version dist-tags --json --registry=https://registry.npmjs.org/` -> E404 ambíguo. Nenhum requisito foi promovido e nenhuma ref foi alterada.

Progresso continua **0/54 verificados (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**, base provisória; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.
## CI 49151895802 — barreira no fixture concorrente Windows — 2026-12-13

O CI exato `49151895802` no SHA `1b82d9e918c079eb08b09c4a8d9d177f2152f57d` terminou 18/19. O Windows N-API falhou na asserção do fixture com 7/20 swaps após 20.000 tentativas; log contou 5.347 `EBUSY` e 14.646 `EPERM`. Investigação mostrou que o worker continuava executando leituras enquanto o processo principal renomeava diretórios, sem handshake para indicar que os handles do ciclo haviam sido liberados.

O smoke agora adiciona barreira via `SharedArrayBuffer`: o worker pausa após uma rodada completa e só retoma quando o pai instala o junction. O pai aguarda read/list/search de addon e APIs do produto sob junction, espera o worker alcançar pausa novamente e então restaura o diretório. Mantém 20 swaps e asserts para chamadas ativas e zero conteúdo/nomes externos. `node --check native/workspace-napi/runtime-smoke.mjs`, `npm run check` (173 JS/0 lint), release/public e `git diff --check` passaram localmente. Não foi possível executar addon nativo Windows localmente (link.exe não instalado); exato-SHA CI para a barreira é necessário.

EVIDENCE: `gh run view 49151895802 --job 151200450729` -> Windows proof failed na etapa de runtime; `gh run view --log-failed --job 151200450729` -> 7 swaps, 5.347 EBUSY, 14.646 EPERM; diff de `native/workspace-napi/runtime-smoke.mjs` -> handshake `activity[8]`; `node --check` e gates locais acima -> PASS.

Tracker permanece 0/54 verificadas, 23 parciais (42,6%), 31 pendentes; denominador provisório; oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.
## U10/G08 — CI da sincronização do smoke Windows — 2026-12-13

O commit `31be60a9693810a9a1172f8eef7210dfaeeaf468` passou CI exato `49152894778`, `SUCCESS` 19/19. O job `Native workspace Windows proof and addon build` passou após a barreira de sincronização; `test (ubuntu-latest, node 24)` também passou após ampliar o timeout interno do subprocesso isolado para 60 s. O problema do CI anterior `49151895802` foi resolvido para esta fixture. Isso confirma o runtime-smoke e os checks do SHA; não fecha U10/G08 nem a política de writers/TOCTOU. Nenhum requisito foi promovido.

EVIDENCE: `gh run view 49152894778 --json status,conclusion,headSha,jobs` -> completed/success, 19/19, SHA exato; job Windows nativo SUCCESS; Ubuntu Node 24 SUCCESS.

Progresso funcional: **0/54 verificadas — 0% do tracker provisório; 23 parciais (42,6%); 31 pendentes**. Percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G00:24 — censo de campos nos inventários candidatos — 2026-12-13

Conteio as linhas candidatas principais nos quatro drafts: 829 IDs únicos e 17 colunas; tabelas secundárias foram excluídas. Marcadores `UNKNOWN`/`UNASSESSED`/`NOT_VERIFIED`: profile 670; priority 829; dependencies 1; owner 829; estimate 829; risk 829; acceptance criterion 139; test 447; evidence 829; rollback 822. Há ainda 219 `CRITERION_REQUIRED` e 104 valores `YES` no acceptance criterion; os rótulos descrevem o draft, não aceite aprovado. Todos os 829 seguem `UNASSESSED` / implementation `UNKNOWN` / evidence `NOT_VERIFIED`. Isso quantifica a lacuna G00:24 sem inventar valores nem transformar o inventário em denominator.

EVIDENCE: Node inline parser -> 130+271+249+179 = 829 linhas e IDs únicos, todas 17 colunas; contei marcadores por campo, excluindo 4+71 tabelas secundárias; estados de rascunho preservados em 829/829. G00:24 segue aberto; nenhum requisito foi promovido.

Progresso funcional segue **0/54 verificados (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**, tracker provisório; oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G00:25 — sincronização da dependência candidata U13:08 — 2026-12-13

Corrigi a dependência ausente em U13:08 para `G09`, herdada do requisito-pai U13 conforme a regra declarada no cabeçalho do inventário. A correção alinha o campo de rastreabilidade com o Plano e com os demais candidatos U13; não verifica a implementação do teste isolado nem fecha requisito.

EVIDENCE: `STATE/PLAN_MASTER_V3.1.txt:67–68` declara U13 (G09); draft linha U13:08 antes da correção divergia dos vizinhos; comparação pós-edição confirma campo `G09`; `git diff --check` -> PASS; `npm run check:release` -> PASS, 296 arquivos; `npm run check:public` -> PASS, 297 tracked/296 listed.

Progresso funcional permanece **0/54 verificadas (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**; denominador provisório, percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G09 — runtime das GitHub Actions e revisão read-only — 2026-12-13

Atualizei os workflows CI/release de checkout v4/setup-node v4 para checkout v7.0.1 (`3d3c42e5aac5ba805825da76410c181273ba90b1`) e setup-node v7.2.0 (`8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`), ambos com runtime `node24`; `package-manager-cache: false` explícito e `persist-credentials: false` mantido. O CI exato `49161353482` passou 19/19 no SHA `00f8efb1965e4aa4b43eeda93e54fadf89715258`.

Uma revisão read-only do Gemini não encontrou problemas concretos. Foi solicitada revisão ao DeepSeek, mas as duas tentativas terminaram `response_invalid: No assistant content`, com failover para Gemini; a diversidade observada foi um provider/modelo. Portanto essa fatia não tem auditoria independente entre providers. Nenhum requisito funcional foi promovido.

EVIDENCE: API GitHub/`git ls-remote` + `action.yml` dos [pins checkout](https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/action.yml) e [setup-node](https://github.com/actions/setup-node/blob/8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce/action.yml) -> SHAs/version/runtime Node24 confirmados; `npm run check` -> 173 JS/0 lint; `check:release` PASS 296; `check:public` PASS 297/296; `git diff --check` PASS; CI exato 49161353482 -> SUCCESS 19/19; tool reviewer -> Gemini sem achados, DeepSeek 2× response_invalid, diversidade 1/1.

Progresso funcional permanece **0/54 verificadas (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**; denominator provisório, percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G02:05 — teste negativo de revogação de token scoped — 2026-12-13

Adicionei dois testes complementares. O teste HTTP unitário confirma que novo autenticador rejeita token retirado da allowlist; o teste de integração em `test/cli.test.js` usa o arquivo configurado, inicia o processo real, valida o token antigo, encerra o processo, rotaciona a allowlist, reinicia o processo e valida HTTP 401 para o token revogado e HTTP 200 para o substituto. Hot revocation durante execução não é fornecida pelo fluxo atual. A regra operacional — remover entrada e reiniciar o processo — já consta em `docs/SECURITY_AND_SECRETS.md`. U20:11 continua ambíguo quanto a consentimento, credencial de provedor ou cópias exportadas; a evidência cobre o requisito separado de G02 para token revogado. G02:05 permanece `NOT_VERIFIED` até reconciliação do denominador, revisão do critério e gate de segurança G02; nenhum requisito pai foi promovido.

Revisão read-only independente do Banach the 2nd identificou que uma falha de readiness poderia deixar o processo de teste ativo. Corrigi o timeout para parar e aguardar o filho antes de rejeitar. No follow-up, o revisor confirmou que a lacuna está corrigida, a rotação/process lifecycle não tem outro defeito concreto no diff e a documentação corresponde ao teste. O revisor não executou testes.

EVIDENCE: `node --test test/http-security.test.js` -> 18/18 PASS; `node --test --test-name-pattern='HTTP process restart loads a rotated scoped-token allowlist' test/cli.test.js` -> 1/1 PASS (processo, arquivo de configuração, rotação, reinício, antigo 401/substituto 200); auditoria Banach the 2nd -> timeout leak corrigido, sem outro achado material no diff, revisão sem executar testes; `src/auth.js:109–125` -> authenticator materializa tokens na inicialização; `STATE/PLAN_MASTER_V3.1.txt:507–511` -> D05 requer revogação/rotação documentadas e teste de token revogado; `docs/G00_ATOMS_G00_G02_U01_U06_DRAFT.md` G02:05 -> estado permanece `NOT_VERIFIED`. Progresso funcional permanece **0/54 verificados (0%); 23 parciais (42,6%); 31 pendentes (57,4%)**, denominator provisório, percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G00:27 — auditoria de herança de dependencies — 2026-12-13

Auditei o campo de dependências das linhas candidatas principais. Para G00–G10 e U01–U24, 800 registros em 35 grupos coincidem com as dependências do respectivo pai após normalização de espaços. G11 foi tratado à parte: G11:23 depende do candidato de revisão G11:22 (sequência revisão → correção/reteste). Isso confirma a consistência de mapeamento do campo, sem validar a semântica de independência, aplicabilidade ou aceite.

EVIDENCE: parser Node inline sobre os quatro drafts + Plano -> 800 linhas primárias/35 grupos comparados, zero divergências; G11:22–23 inspecionados separadamente; `npm run check:release` -> PASS 296; `npm run check:public` -> PASS 297/296; `git diff --check` -> PASS.

Progresso funcional permanece **0/54 verificadas (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**; denominador provisório, percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G00:26 — sincronização do campo de dependências U02:14 — 2026-12-13

Apliquei a regra explícita do draft: candidatos U01–U06 herdam o campo `deps` do pai, ainda que o fragmento de texto seja mais estreito. U02:14 agora registra `G01, G09`, igual ao pai U02; mantive o estado de aceitação/evidência como `UNASSESSED`/`NOT_VERIFIED`.

EVIDENCE: Plano §4 U02 em `STATE/PLAN_MASTER_V3.1.txt:34–35` declara G01/G09; cabeçalho do draft G00–G02/U01–U06 define deps como o campo do pai; campo U02:14 corrigido; `npm run check:release` -> PASS 296; `npm run check:public` -> PASS 297/296; `git diff --check` -> PASS.

Progresso funcional permanece **0/54 verificadas (0%); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**; denominador provisório, percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G00 — correção de proveniência do crosswalk §10 — 2026-12-13

Corrigi a referência no cabeçalho de `GOAL_V3.1_18_CRITERIA_CROSSWALK.md`: o texto do Plan Master havia sido atribuído ao commit `628ea316`, mas `STATE/` é ignorado por `.gitignore` e aquele commit não contém a fonte. O crosswalk agora identifica o arquivo master de entrada deste GOAL pelo SHA-256 e declara explicitamente que a cópia em `STATE` é local e não versionada. Os bytes da cópia local e do arquivo master em `outputs` têm hashes idênticos. Revisão independente read-only não encontrou erro material na correção; observou que hash comprova igualdade de conteúdo, não a origem externa, que é registrada separadamente na entrada do GOAL. Nenhum critério §10, requisito pai ou denominador foi alterado; G00 continua sem freeze.

EVIDENCE: `Get-FileHash -Algorithm SHA256` -> master em `outputs` e `STATE/PLAN_MASTER_V3.1.txt` ambos `164A71476F9F1A1C89205BCDC89CF976A56698DF3FA235A729ACB22242905D66`; `git check-ignore -v STATE/PLAN_MASTER_V3.1.txt` -> `.gitignore:14`; `git cat-file -e 628ea31603dcfe60cf47a0852133e28a3e0d87d7:STATE/PLAN_MASTER_V3.1.txt` -> caminho ausente. Progresso funcional permanece **0/54 verificados (0%); 23 parciais (42,6%); 31 pendentes (57,4%)**, denominador provisório, percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## U17 — fallbacks do limite de workers — 2026-12-13

Uma revisão independente do commit U17 anterior identificou fallback interno ainda configurado em 7 quando `maxConcurrency` era omitido. Alinhei o fallback do `Router` e o do `swarm_run` ao padrão 2 do GOAL U17 e acrescentei regressão que confirma tanto o limite do `ConcurrencyLimiter` quanto a quantidade de workers retornada. Override explícito continua vindo da configuração validada. A revisão independente do follow-up não encontrou achados P0–P3; não executou testes. Esta correção não prova o restante de U17 nem fecha requisito funcional.

EVIDENCE: `STATE/GOAL_MASTER_V3.1.txt:24` -> U17 define default 2; `src/core.js:90` e `src/orchestration.js:121` -> fallbacks 2; `test/audit-fixes.test.js:54-58` -> sem configuração, limiter e swarm retornam limite 2; auditoria read-only independente -> nenhum achado P0–P3; `npm test` -> 620/620; `npm run test:gate` -> 620/620, 93,21% linhas / 82,87% branches / 89,65% funções; `npm run check` -> 173 JS/0 lint; `npm run check:package` -> PASS, 199 arquivos; release -> PASS/296; public -> PASS/297 rastreados/296 listados; CI `49170900010` -> SUCCESS 19/19 no SHA exato `13832de9f84c886a700d69fd03baf7f69656512e`; checkpoint documental `891b7ec9c5c463d6848acf047ad509b36f1dcd47` CI `49171580450` -> SUCCESS 19/19 no SHA exato. Nenhum requisito foi promovido.

Progresso funcional permanece **0/54 verificados (0% do tracker provisório); 23/54 parciais (42,6%); 31/54 pendentes (57,4%)**. Percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## U17 — auditoria de enforcement além da concorrência — 2026-12-13

Reconcilei outros controles U17 com implementação executável. O runner de missão atribui `deadline_at` persistido e aborta ao atingir o limite configurado. O plano DAG normaliza `max_attempts` para 1–3; a configuração de saída impõe máximo de 4096 tokens por chamada. O ledger verifica tokens/chamadas/custo por missão quando as variáveis correspondentes estão configuradas, mas `DZ23_MAX_MISSION_TOKENS` e `DZ23_MAX_MISSION_CALLS` são opcionais e retornam `null` por padrão, e `DZ23_MAX_MISSION_COST_USD` também não tem default. Portanto não há teto cumulativo de missão garantido pela configuração padrão.

O código consultado não implementa campo nem propagação para profundidade de delegação, nem uma política de escalada automática por nível/complexidade. O loop para após resultados de integração repetidos por similaridade; isso não mede avanço material por tarefa e termina o job (`failed_safe`), não bloqueia somente uma tarefa. A revisão delegada desse escopo não foi concluída: o agente recusou a tarefa com motivo não relacionado ao código; portanto este registro é uma autoauditoria local, não revisão independente. Nada aqui fecha U17 ou G00:25.

EVIDENCE: `src/mission-manager.js:70,195-214,264,327-330` -> similaridade/stagnation e deadline persisted/abort; `src/mission-dag.js:50,278-282` -> tentativas 1–3 e retry; `src/config.js:104-106,175` -> limites opcionais sem default para missão e max output 4096; `src/config.js:76-82` -> variável opcional ausente retorna `null`; `src/budget.js:118-124` -> tokens/chamadas/custos de missão dependem dos valores configurados; `rg -n -i 'max_depth|delegation_depth|escalation|escalate|complexity' src` -> apenas limite de profundidade de redaction, sem runtime de delegação/escalada. Auditor independente indisponível para este escopo.

Tracker inalterado: **0/54 aceitos; 23/54 parciais (42,6%); 31/54 pendentes**. Percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## U17 — limites cumulativos padrão por missão — 2026-12-13

Fechei uma lacuna parcial de enforcement: quando o operador não informa limites, a configuração passa a aplicar teto cumulativo de 1.000.000 tokens e 1.000 chamadas por missão. Os limites continuam configuráveis dentro das faixas validadas (tokens 1–1.000.000.000; chamadas 1–1.000.000); o ledger mantém o escopo por `project_id/mission_id`, portanto uma nova missão começa uma nova contagem. O Router construído diretamente também usa os mesmos defaults. Os tetos monetários continuam dependentes de configuração/política de custo; estes novos números não são orçamento em dólares nem teto agregado entre missões. Valores são defaults operacionais provisórios e precisam de calibração com telemetria de uso antes de uma política de produto definitiva.

O teste confirma que o default cumulativo de tokens bloqueia a chamada antes do provider dispatch, além de defaults, overrides e configuração direta do Router. Suíte completa: 621/621. Gate de cobertura: exit 0, 93,17% linhas, 82,72% branches e 89,65% funções. Einstein fez revisão read-only e não apontou P0–P3 concretos; revisão estática, sem executar testes ou inspecionar concorrência de reservas entre processos/backends. U17 continua aberto: profundidade de delegação, escalada automática por complexidade/falha e critério verificável de avanço material por tarefa ainda não estão implementados. Nenhum requisito pai foi promovido.

EVIDENCE: `src/config.js` -> defaults 1.000.000 tokens/1.000 chamadas e faixas numéricas; `src/budget.js` -> fallback do Router alinhado; `.env.example` e `docs/OPERATIONS.md` -> defaults e escopo documentados; `test/budget.test.js` -> default, override e bloqueio pré-dispatch; `npm test` -> 621/621 PASS; `npm run test:gate` -> exit 0, 93,17/82,72/89,65; revisão read-only Einstein -> nenhum P0–P3 concreto, static-only.

Progresso funcional continua **0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes** no tracker provisório; oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## CI 49174254335 — defaults de orçamento cumulativo — 2026-12-13

CI exato no commit `c4cc33ff377c03ccd999452b9ebff010112cba7f`: SUCCESS, 19/19 jobs. Passaram a matriz Linux/macOS/Windows, gate de cobertura, auditoria pública, contratos MCP e provas de runtime N-API Linux e Windows. Resultado comprova o SHA e os gates executados; não fecha U17, G00, o denominador de release nem valida a política contra telemetria de uso em produção.

EVIDENCE: `gh run view 49174254335 --json status,conclusion,headSha,jobs` -> completed/success, 19/19, failed=0, SHA exato `c4cc33ff377c03ccd999452b9ebff010112cba7f`.

Tracker continua **0/54 aceitos, 23 parciais (42,6%), 31 pendentes** no contador provisório; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## CI 49174813354 — checkpoint de budget — 2026-12-13

CI exato no SHA documental `cafd096158a3d78f201401f1b32b59d33e73a00e`: SUCCESS 19/19, sem falhas. A matriz incluiu testes multiplataforma, cobertura, contratos MCP, auditoria pública, Inspector e provas nativas Linux/Windows. O estado funcional continua parcialmente verificado conforme acima; este CI valida o commit/checks executados, não homologa o GOAL completo.

EVIDENCE: `gh run view 49174813354 --json status,conclusion,headSha,jobs` -> completed/success, 19/19, failed=0, SHA exato `cafd096158a3d78f201401f1b32b59d33e73a00e`.

## U17 — concorrência de nós DAG alinhada ao default 2 — 2026-12-13

Ajustei DZ23_MISSION_PARALLEL_NODES de 3 para 2 em configuração, fallback do executor, exemplo e documentação, para que um plano não admita mais nós ativos que o default de workers indicado pelo U17. O override continua limitado a 1–8. A regressão executa três nós independentes com as chamadas fake bloqueadas e verifica que só dois iniciam até haver vaga. A configuração/override é coberta separadamente.

A revisão read-only independente encontrou um P2 inicial: o teste de integração usava o default configurado e não percorria o fallback. Corrigi a fixture removendo missionParallelNodes antes de iniciar a missão; o revisor confirmou que isso cobre o fallback e não apontou outro problema concreto. Revisão estática; não executou testes.

Suíte completa: 622/622. Gate cobertura: exit 0, 93,22% linhas, 82,84% branches, 89,65% funções. npm run check: 173 arquivos JS, 0 lint; contrato 47/47; pacote smoke 199 PASS; release 296 PASS; public 297 rastreados/296 listados PASS. CI 49175187294 no SHA b84bdff2f124dd811714505cf6011e9de3499851: SUCCESS 19/19. A auditoria arquitetural independente também confirmou que custo tier, sucesso/latência e capability de catálogo não classificam robustez/qualidade relativa; não faremos essa inferência. Sem métrica validada de robustez, escalada semântica para um “modelo mais robusto” segue NOT_VERIFIED.

EVIDENCE: src/config.js:192, src/mission-manager.js:249, .env.example, docs/OPERATIONS.md, docs/TOOLS.md -> default/fallback/documentação 2; test/cli-diagnostics.test.js -> default 2 e override 5; test/audit-410-missions.test.js -> fallback ausente, 3 nós, pico observado 2; npm test -> 622/622; npm run test:gate -> exit 0, 93,22/82,84/89,65; contrato 47/47; npm run check -> 173/0; package/release/public PASS; auditor Russell -> P2 de cobertura corrigido e follow-up confirmou resolução; auditor Laplace -> tier não é capacidade/robustez; CI 49175187294 -> SUCCESS 19/19 no SHA exato.

Nenhum requisito pai foi promovido. Tracker continua **0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; denominador provisório, oficial NOT_VERIFIED; NOT_RELEASE_READY. Profundidade de delegação 3, escalada automática, progresso material por tarefa e budgets de engenharia/produto continuam pendentes.

## CI 49177997570 — limite default de concorrência DAG — 2026-12-13

CI exato do SHA 87494a5ce321fd796f06162d5a58b75aa3914a4b: SUCCESS 19/19, failed=0. Cobriu matriz Linux/macOS/Windows, gate de cobertura, Inspector, contratos MCP, auditoria pública e runtime N-API Linux/Windows. Esta checagem confirma os jobs executados nesse SHA, mas não representa homologação do GOAL integral.

EVIDENCE: gh run view 49177997570 --json status,conclusion,headSha,jobs -> completed/success, 19/19, zero falhas, SHA exato 87494a5ce321fd796f06162d5a58b75aa3914a4b.

## U17 — alvo explícito de escalada e profundidade interna autenticada — 2026-12-13

Implementei `DZ23_ESCALATION_TARGET` como escolha exata do operador e `DZ23_ESCALATION_TASK_TYPES` (default `security,ops`). O alvo só é elegível se já estiver na rotação e passar a política normal de custo; nunca é inferida robustez por preço, latência, histórico ou catálogo. Para os tipos configurados com `target=auto`, o alvo é a primeira chamada; se estiver indisponível, a tarefa falha fechada. Para outros tipos, tenta o alvo uma única vez após a primeira falha de provider com efeito conhecido como não aplicado. A tentativa especial não retenta nem faz failover; com escalada ativa, o alvo primário tem no máximo um retry, limitando dispatches a duas chamadas primárias mais uma escalada. Efeitos incertos continuam impedindo failover.

Em tarefas DAG, a seleção é reivindicada e persistida no ponto pré-dispatch; o claim é transportado pelo `TaskState` em retry/restart, impedindo reutilização automática na mesma geração. O DAG usa seu próprio mecanismo de retry e desabilita retry interno do provider; o contador de provider dispatches (máximo 3) persiste no `TaskState` e soma failover/retry/retomada. Um redrive explicitamente autorizado inicia nova geração e zera contador e claim; recuperação pré-dispatch preserva esse estado. Jobs legados com tentativas mas sem contador confiável falham fechados. O runtime usa `AsyncLocalStorage` interno: MCP inicia raiz confiável em profundidade zero; somente o servidor incrementa, aceita profundidades até três e recusa a quarta antes do provider dispatch. Campos do cliente/modelo não definem ancestry. Esse contador de profundidade cobre uma cadeia assíncrona viva, não é persistido como ancestry entre reinícios; a execução retomada começa como nova raiz, e o código atual não cria delegações aninhadas entre jobs. Chamadas MCP externas independentes também continuam sem ancestry autenticada obrigatória e não podem ser contadas como cadeia universal.

Revisão read-only independente encontrou dois P1 (reinserção de alvo já tentado e dispatch count apenas por chamada); ambos foram corrigidos. Follow-up apontou claim de escalada antecipado em negativa de orçamento e contador de ancestry não durável entre reinícios; o evento/claim foi movido ao ponto pré-dispatch após admissão, e a limitação de ancestry segue documentada. Uma segunda revisão não iniciou porque o ambiente atingiu o limite de threads de agente; ela não é contabilizada. Focal original: 69/69; reconciliação/redrive: 51/51. `npm run check`: 176 arquivos JS, zero lint; `npm run test:contract`: 48/48; `npm run check:package`: PASS. Repetição final `npm test`: 635/635, exit 0. `npm run test:gate`: exit 0, 93,31% linhas / 83,09% branches / 89,77% funções. O teste Docker timeout passou no suite gate; execução isolada também passou 1/1, levando 103,9s devido ao encerramento dos containers. `check:release` -> PASS, 299 arquivos; `check:public` -> PASS, 300 rastreados/299 listados. CI `49187437147`: SUCCESS 19/19, zero falhas, SHA exato `42d22e4463e348dc3e409886d6e6f7207d2bb63d`.

EVIDENCE: `node --test test/mission-dlq-redrive.test.js test/mission-task-reconciliation.test.js` -> 51/51 PASS; `npm run check` -> 176 JS/0 lint; `npm test` -> 635/635 PASS, exit 0; `npm run test:gate` -> exit 0, 93,31% linhas / 83,09% branches / 89,77% funções; `npm run test:contract` -> 48/48; `npm run check:package` -> PASS; `node --test --test-name-pattern="patch_validate timeout terminates" test/dashboard-sandbox-420.test.js` -> 1/1 PASS, exit 0; arquivos de implementação: `src/delegation-depth.js`, `src/delegate.js`, `src/provider-call-attempt.js`, `src/mission-dag.js`, `src/mission-task-redrive-recovery.js`; regressões em `test/delegation-depth.test.js`, `test/jsonrpc.test.js`, `test/router.test.js`, `test/roadmap-420.test.js`, `test/mission-dlq-redrive.test.js`, `test/mission-task-reconciliation.test.js`, `test/provider-errors.test.js`.

U17 continua parcial: limite e escalada entre chamadas MCP independentes/harnesses sem gateway cooperante permanecem `NOT_VERIFIED`; seleção por qualidade comparativa também permanece `NOT_VERIFIED`. Nenhum requisito pai foi promovido. Tracker provisório permanece **0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## U17 — separação entre failover e escalada semântica — 2026-12-13

Auditoria do runtime: `Router.delegate` tenta alvos elegíveis e pode fazer failover após erros permitidos. Isto é tolerância operacional; não existe evidência de que o alvo seguinte seja cognitivamente mais robusto. Tier é política de custo, telemetria de sucesso/latência mede histórico operacional, e capabilities são declarações; nenhum desses sinais, isolado, valida qualidade comparável. Documentação agora proíbe essa inferência e exige política explícita, comparável, com salvaguardas de orçamento e privacidade antes de qualquer claim de escalada por risco/complexidade.

A profundidade universal também não está implementada: chamadas MCP externas independentes não carregam ancestry autenticada propagada pelo servidor. O DAG interno passa correlação de tarefa, mas isso não limita cadeias externas. Metadados do modelo/cliente não podem servir como prova de profundidade. A política documenta este limite como `NOT_VERIFIED`; U17 continua parcial e nenhum requisito pai foi promovido.

EVIDENCE: `src/core.js:397-463` -> delegate forma candidatos e faz failover por erro permitido; `src/targets.js` -> tiers de roteamento; `src/routing-stats.js` -> estatísticas operacionais; `src/providers.js` -> capabilities declaradas; `src/mission-dag.js:252` -> correlação de tarefa interna; `docs/OPERATIONS.md` -> fronteiras e limites documentados; `rg -n -i 'max_depth|delegation_depth|escalation|escalate|complexity' src` -> sem enforcement de depth/escalada semântica.

Tracker permanece **0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes**, denominador provisório; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## U17 — revisão adversarial do fluxo de escalada — 2026-12-13

Duas revisões independentes, somente leitura, do SHA `2594cb5bb891678b4e3feea56fb96a98f9d861a9` confirmaram que a escalada disponível é um alvo alternativo explícito do operador, não evidência de modelo mais robusto. Os revisores identificaram que o contrato atual não fornece sinais confiáveis para número de subsistemas, confiança LOW, divergência P0/P1 ou NOT_VERIFIED bloqueante; `task_type` é entrada do chamador. A saída estruturada é validada depois de `delegate` em `src/mcp.js`, com uma segunda chamada após falha, fora do mecanismo que registra a escalada; os nós DAG não recebem `output_schema`. Os limites de tentativas diferem entre delegate direto, retry de resposta estruturada, tentativas DAG e iterações de missão; não há evidência de um limite universal de dispatch/custo entre todos esses modos.

Decisão de engenharia provisória: não afirmar escalada por complexidade/robustez e não transformar declaração do chamador ou confiança autodeclarada pelo modelo em prova de capacidade. Qualquer extensão deve preservar admissão individual de orçamento, não despachar após orçamento negado, bloquear failover quando efeito externo for desconhecido, persistir claim por tarefa/geração e definir accounting exato de tentativas entre modos. Gatilhos sem sinal validado permanecem `NOT_VERIFIED`. Modelo-alvo só pode ser descrito como “mais robusto” depois de qualificação comparativa versionada e evidenciada; custo, tier e latência não bastam.

Revisões independentes: Raman (arquitetura; sem alterações, sem chamadas externas) e Dewey (adversarial; sem alterações, sem chamadas externas). Ambos recomendam testes de fronteira para dispatch/custo, efeito desconhecido, retomada/restart, concorrência, validação estruturada, modos direto/DAG/loop e spoofing/omissão de entradas. As revisões não executaram testes.

EVIDENCE: `src/mcp.js:190-217` -> `parseStructured` acontece após cada `scoped.delegate`; retry altera o prompt e inicia nova delegação; `src/tool-extensions.js:37-45` -> erro `response_invalid`; `src/tools.js:105` -> contrato documenta retry uma vez; `src/tools.js:316-317` -> nó DAG não contém `output_schema`; `src/mission-dag.js:262-279` -> delegação DAG desabilita retry interno e persiste claim/dispatch por tarefa; `src/mission-manager.js:195-215` -> loop de missão tem iterações próprias; `src/provider-call-attempt.js:45-64` -> admissão de orçamento por provider call antes do dispatch. Raman e Dewey -> revisão read-only com achados convergentes e limites citados acima.

EVIDENCE local no SHA `2594cb5bb891678b4e3feea56fb96a98f9d861a9`: `npm run check` -> PASS, 177 arquivos JavaScript e zero problemas de lint; `npm run test:contract` -> PASS, 48/48; `npm run check:release` -> PASS, 300 arquivos; `npm run check:public` -> PASS, 301 rastreados/300 listados; `npm test -- --test-name-pattern="escalation|dispatch limit|structured output"` -> PASS, 66/66 coletados sob esse filtro; não é execução integral da suíte. Nenhuma implementação ou promoção de requisito ocorreu neste bloco.

Tracker permanece **0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes**, denominador provisório; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## U17 — limite e escalada após saída estruturada inválida — 2026-12-13

Implementei no fluxo MCP `delegate` um helper que compartilha um máximo de três provider dispatches entre a chamada inicial, o retry por `output_schema` e a escalada estruturada. Todas as etapas compartilham um único deadline/sinal da chamada MCP. Depois de duas respostas inválidas, ele tenta uma vez o `DZ23_ESCALATION_TARGET` exato se estiver elegível; sem alvo configurado, retorna `response_invalid` sem uma terceira chamada. Cada provider call continua submetida à admissão normal de orçamento. Efeito `provider_effect_unknown` propaga sem novo dispatch. Os retries de estrutura usam IDs internos distintos para não serem confundidos pelo ledger com replay da mesma tentativa; o reparo preserva a atribuição mesmo quando a entrada interna traz só `goal`. O limite é por chamada MCP direta; não é claim durável entre chamadas independentes ou reinícios. `output_schema` ainda não existe em nós DAG; paridade com DAG e loop não foi implementada. O destino alternativo segue sem certificação de robustez comparativa.

Verificação local: `node --test test/structured-output-escalation.test.js` -> 6/6 PASS; `npm test` -> 641/641 PASS, zero falhas. A revisão independente inicial do diff identificou a regressão goal-only; corrigi-a e acrescentei teste. O revisor confirmou como restantes limites o claim e o teto do delegate direto serem por invocação, e a ausência de paridade de `output_schema` no DAG; isso está declarado acima e no contrato público. Ele confirmou também necessidade de efeito desconhecido, que agora tem teste no helper. Não foi possível obter uma segunda revisão independente do diff final porque `multi_agent_v1__spawn_agent` retornou `agent thread limit reached`; nenhuma revisão independente final é declarada. `npm run test:gate` terminou exibindo 93,20% de linhas, 82,93% de branches e 89,71% de funções (limites 90/75/80); o terminal perdeu o processo antes de capturar exit code, então uso a CI exata como evidência conclusiva do gate.

EVIDENCE do diff em `b5ea736976f2a01b05107983e6181537a0bc4459`: `src/tool-extensions.js` -> contador compartilhado por chamada MCP, validação e escalada após duas respostas inválidas; `src/mcp.js` -> usa o helper na ferramenta direta, um único deadline compartilhado e cache preservado; `src/delegate.js` -> alvo exato elegível, trigger auditável e fail-closed quando indisponível; `src/constants.js` e `src/mission-dag.js` -> limite comum de 3; `src/tools.js` -> contrato público atualizado e escopo direto vs DAG; `test/structured-output-escalation.test.js` -> seis regressões. `npm run check` -> PASS, 178 arquivos/zero lint; `npm test` -> PASS 641/641; `npm run test:contract` -> PASS 48/48; `npm run check:package` -> PASS, instalação offline e CLI shim; `npm run check:release` -> PASS, 301 arquivos; `npm run check:public` -> PASS, 302 tracked/301 listed; `git diff --cached --check` -> PASS antes do commit do follow-up. CI run `49197905251` -> SUCCESS, 19/19, zero falhas, SHA exato `b5ea736976f2a01b05107983e6181537a0bc4459`; jobs `coverage report`, `MCP contract fixtures`, `public files audit`, testes Node 22/24/26 em Linux/macOS/Windows, runtime N-API Linux e Windows, MCP Inspector Linux/Windows. O CI anterior do código principal `49197593650` também passou 19/19 no SHA `bb8780d`. Nenhum requisito pai ou progresso foi promovido.

Tracker permanece **0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes**, denominador provisório; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G00 — paridade dos inventários e errata de schema — 2026-12-13

Revisão independente somente de leitura encontrou descrição incorreta de 16 colunas; esclarecido como 16 campos-base mais a recomendação consultiva na 17ª coluna. Os quatro JSONs fonte locais tiveram hashes SHA-256 conferidos com a provenance. Adicionei `scripts/verify-g00-atomization-parity.mjs` para validar hashes, schemas, cabeçalhos/células, IDs e recomendações nos inventários primários. O verificador exige todos os 823 IDs de origem, rejeita candidatos extras e duplicados e permite exatamente as seis adições locais G00:22–27 no primeiro lote. A execução real resultou em 823 IDs encontrados, zero ausentes, zero extras inesperados e zero divergências após normalizar `retain_distinct`→`DISTINCT_REQUIREMENT` e `aggregate`→`AGGREGATE_GATE`; um fixture temporário de ID adulterado foi rejeitado. Seis valores da recomendação consultiva do primeiro lote foram corrigidos para o original `CONDITIONAL` (G01:15, G02:10, U02:01, U05:08, U05:09, U06:08). Follow-up independente por inspeção não encontrou problemas materiais; registrou como limite que o parser pressupõe as células Markdown atuais sem pipes literais. O revisor não executou a ferramenta; PASS positivo e negativo são execução local. Nenhum estado funcional ou denominador foi promovido.

EVIDENCE: auditor Chandrasekhar e follow-ups -> 16/17 corrigido e script revisado sem achado material; `node scripts/verify-g00-atomization-parity.mjs <source-json-directory>` -> PASS, 823/823; caso negativo temporário -> ID extra/omissão rejeitados; `npm run check` -> 177 JS, 0 lint; `npm run check:release`, `npm run check:public`, `git diff --cached --check` -> PASS; CI run `49191336440` -> SUCCESS, 19/19 no SHA exato `a45eb3cf331901a580f01d86627cb1e683869e9a`. Roll-up provisório: 0/54 aceitos; 23/54 parciais (42,6%); 31/54 pendentes; oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G00 — §§01–02 V3.2 no crosswalk de cobertura — 2026-12-14

O adendo V3.2 fonte define §§01–02 além das dez lacunas de auditoria §§03–12. Acrescentei no `G00_V32_MISSING_CLAUSES_RECONCILIATION_DRAFT.md` duas linhas complementares que mapeiam missão/precedência e resultado esperado a destinos candidatos, com limites e aceites ainda abertos. Isso evita tratar o relatório de dez gaps como cobertura de todo o adendo. Relações/aceites permanecem `NOT_VERIFIED`; revisão independente e CI do diff atual pendentes. O commit anterior `c764c36d8a3c11c9d0ed1650b6c2fe37b4c25caa` passou CI `49191834655`, 19/19, SHA exato; esse CI não inclui esta alteração posterior.

EVIDENCE: `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt:5–9` confrontado com as novas linhas em `G00_V32_MISSING_CLAUSES_RECONCILIATION_DRAFT.md`; auditoria independente corrigiu omissões e follow-up final confirmou fidelidade sem achados restantes; CI `49192575802` -> SUCCESS 19/19 no SHA exato `75ec7b99eb8a1c0723750edcf860fa494c38f3ec`. Este registro posterior e a atualização do manifesto não estão cobertos por aquele run; gates locais serão repetidos. Roll-up provisório mantém 0/54 aceitos; 23 parciais (42,6%); 31 pendentes; oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G03 — prepared statement v7 durante migração SQLite v8 — 2026-12-13

Acrescentei uma prova focal de compatibilidade operacional: um subprocesso abre um banco no schema v7, prepara o `INSERT` legado de três colunas para `system_provider_reconciliations` e permanece conectado enquanto outro processo inicializa `SQLiteMemory` e migra para v8. Após a migração, o statement pré-preparado do subprocesso grava usando o schema novo; a conexão v8 também grava o mesmo `attempt_id`. O teste verificou `user_version = 8` e as duas linhas persistidas. A fixture simula o contrato SQL v7; não executa um binário histórico completo.

Duas revisões independentes read-only recomendaram este limite de teste. Nas revisões do diff final, ambas encontraram falhas P2/P3 no cleanup/prazo do subprocesso; corrigi os caminhos de falha de liberação, iniciei o prazo só após liberar e fiz a espera terminar apenas no evento real de saída. Follow-ups independentes confirmaram que esses achados estão fechados e não apontaram outros problemas concretos. Os revisores não executaram testes. A prova demonstra somente o caso v7→v8 com conexão aberta e statement preparado/inativo; não demonstra transação legada aberta, dois migradores simultâneos, outras versões/binaries, contenção sob carga ou compatibilidade integral de processos mistos. A migração segue serializada por `BEGIN IMMEDIATE`; nenhuma mudança de produto foi necessária.

Verificação local em Windows, Node `v26.13.1`: `node --test --test-reporter=spec --test-name-pattern="open v7 writer" test/sqlite-memory.test.js` -> 1/1 PASS; `node --test --test-reporter=spec test/sqlite-memory.test.js` -> 33/33 PASS; `npm run check` -> 178 JavaScript, 0 lint. O primeiro rascunho do helper falhou no sinal de sincronização e foi corrigido; um resultado intermediário também exigiu normalizar o protótipo dos registros SQLite no assert. O passe final ocorreu após essas correções.

EVIDENCE: `test/sqlite-memory.test.js` -> fixture v7, prepared statement em subprocesso sobrevivendo à migração e inserções de ambas as conexões; `src/sqlite-memory-migration.js` -> rebuild v7→v8 em transação; `src/sqlite-memory-transactions.js` -> `BEGIN IMMEDIATE`; Raman e Peirce -> duas revisões independentes do diff final e follow-ups sem achados concretos restantes, somente leitura. `npm run check:release` -> PASS, 301 arquivos; `npm run check:public` -> PASS, 302 rastreados/301 listados; `git diff --check` -> PASS. Commit `0cfe9c75c28cb3074e0f3eed3306ae48803bdacf`; CI `49200383536` -> SUCCESS 19/19, 0 falhas, no SHA exato. G03 permanece `IN_PROGRESS`; continuam abertos testes de transação legada concorrente se exigidos pelo contrato, múltiplos migradores, crash nos demais pontos de publicação, indisponibilidade do scheduler/RPO, rollback/reconciliação e paridade integral.

Tracker provisório permanece **0/54 requisitos aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; denominador/percentual oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — recuperação do agendador de backup após falha transitória — 2026-12-13

Acrescentei injeção local de `scheduleTimer`/`cancelTimer` no agendador para tornar a cadência recorrente determinística nos testes, mantendo `setTimeout`/`clearTimeout` como defaults de produção. A regressão força a primeira exportação a falhar com `EIO`, verifica que o próximo callback é programado com o intervalo configurado de 12 horas, avança esse callback sem esperar 12 horas reais e confirma que a segunda execução grava um backup verificado contendo a atualização feita após a falha. O teste restaura esse snapshot e confirma integridade; também confirma que `stop()` cancela o próximo timer. Revisões independentes read-only não encontraram defeitos concretos; uma observação de cobertura sobre cancelamento foi fechada com uma asserção.

Esse cenário comprova recuperação depois de uma falha transitória sintética no processo ativo. Não comprova RPO medido: o relógio não avançou 12 horas, não houve outage prolongado/restart do scheduler, e backup automático continua opt-in via `DZ23_MEMORY_BACKUP_DIR`. O objetivo proposto de RPO 24h permanece `NOT_MEASURED`; falhas repetidas podem ultrapassar esse valor e hoje dependem de observabilidade/ação operacional.

Verificação local em Windows, Node `v26.13.1`: `node --test --test-reporter=spec --test-name-pattern="scheduled backup retries" test/memory-backup-scheduler.test.js` -> 1/1 PASS; `node --test --test-reporter=spec test/memory-backup-scheduler.test.js` -> 6/6 PASS; `npm run check` -> 178 JavaScript, 0 lint. Dois revisores independentes -> sem achados concretos na revisão estática; não executaram testes. Commit `288ee66d5dd12be5dd3f95fa6865bb6e92a0ebe9`; CI `49202122388` -> SUCCESS 19/19, 0 falhas, SHA exato.

G03 permanece `IN_PROGRESS`. Próximo aceite relacionado: medida de RPO sob cadência configurada e janela de falha/restart, além de monitoramento de backup velho/falha persistente, restantes limites de rollback/publicação e paridade dos stores.

## G03/G06 — telemetria da saúde do backup — 2026-12-14

O scheduler automático agora registra gauges `memory_backup_enabled`, `memory_backup_last_success_timestamp_seconds`, `memory_backup_age_seconds`, `memory_backup_last_failure_timestamp_seconds` e contador `memory_backup_failures_total`, conectados ao `/metrics` HTTP. O sucesso só se atualiza depois de `backupOnce()` concluir criação e verificação; falha aumenta o contador e atualiza a falha mais recente sem apagar o último sucesso, então a idade continua crescendo. Métricas ficam no processo e reiniciam com ele. Após revisão adversarial, a documentação esclarece que backups manuais executados pelo CLI em outro processo não atualizam estes gauges; eles são evidência do scheduler automático deste servidor, não inventário global de backups.

Verificação local em Windows, Node `v26.13.1`: `node --test --test-reporter=spec test/memory-backup-scheduler.test.js test/observability.test.js` -> 12/12 PASS; `npm run check` -> 178 JavaScript, 0 lint; `npm run check:release` -> PASS, 301 arquivos; `npm run check:public` -> PASS, 302 rastreados/301 listados; `git diff --check` -> PASS. Raman não encontrou achados; Peirce identificou a ambiguidade entre backups agendados e manuais, corrigida em `docs/OPERATIONS.md`; follow-up de verificação pendente. Commit `4b4c0b8297fb30c24eb209e4827f679d14a19c69`; CI `49203245400` -> SUCCESS 19/19, 0 falhas, SHA exato.

Essas métricas não medem RPO e não detetam backups manuais fora deste processo. A meta de 24 horas permanece `NOT_MEASURED`; monitoramento externo/alertas e teste de outage/restart representativo continuam necessários. G03/G06 ficam abertos.

## G03 — ensaio determinístico de idade do ponto de recuperação — 2026-12-14

- Ampliei o teste do scheduler para representar um snapshot validado em T0, uma falha sintética de export no ciclo de T+12h e recuperação no ciclo de T+24h. O teste verifica que `memory_backup_age_seconds` cresce para 24h antes do retry, que o timestamp de sucesso anterior não avança após falha, que o contador de falhas incrementa e que o snapshot recuperado inclui dado escrito depois do ciclo perdido.
- O relógio e os timers são injetados; portanto isto prova accounting determinístico e restauração do estado modelado, não tempo real, falha física, workload representativo ou garantia de RPO. G03 continua aberto; RPO real permanece `NOT_VERIFIED`.
- Nenhum pai/requisito foi promovido. Tracker provisório continua 0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE local na branch `codex/goal-v3.1-g03`: `node --test test/memory-backup-scheduler.test.js test/observability.test.js` -> 12/12 PASS; `npm test` -> 644/644 PASS, zero falhas, zero skips; `npm run check` -> 178 arquivos JS, 0 lint; `npm run check:release` -> PASS/301; `npm run check:public` -> PASS, 302 tracked/301 listed; `git diff --check` -> PASS. Manifesto `PUBLIC_FILES.json` regenerado após alterações documentais. CI remoto e revisão independente deste diff ainda pendentes; nenhuma promoção de requisito.

## G03 — migração SQLite concorrente entre dois processos — 2026-12-14

- Adicionei uma regressão que cria dados válidos em schema v8, prepara o mesmo arquivo como schema v1 preservando projeto/missão/evento, libera dois processos por uma barreira e inicia ambos sobre o mesmo banco legado. Cada processo deve concluir abertura em schema v8 e gravar um evento; a reabertura verifica ambos os eventos, o dado legado e integridade sem issues.
- A primeira execução do teste revelou duas falhas do harness/asserção (detecção de newline e leitura do payload do journal); ambas foram corrigidas com base na saída real. O helper aguarda fechamento dos pipes, tem limites de prontidão/execução e cleanup dos processos.
- A cobertura demonstra duas aberturas/migrações concorrentes no perfil local Windows executado. Não prova todos os sistemas de arquivos, power-loss, disputa prolongada sob carga ou paridade cross-OS. G03 permanece aberto.
- Revisão independente não realizada: o serviço de agentes recusou criação por limite de threads. Auto-inspeção do teste realizada; a revisão independente continua pendente e não foi tratada como PASS.
- Nenhum requisito pai foi promovido. Tracker provisório continua 0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE local na branch `codex/goal-v3.1-g03`: teste focal -> 1/1 PASS; `node --test test/sqlite-memory.test.js` -> 34/34 PASS; `npm run test:contract` -> 48/48 PASS; `npm test` -> 645/645 PASS, zero skips; `npm run check` -> 178 arquivos JS, 0 lint; `npm run check:release` -> PASS/301; `npm run check:public` -> PASS, 302 tracked/301 listed; `git diff --check` -> PASS. CI remoto deste SHA pendente.

### G03 concorrência de migração — CI remoto

EVIDENCE: GitHub Actions `49207081404` -> `completed/success`, 19/19 jobs, zero falhas, SHA exato `cbf93a88b87899a8d6ae96de4f6dd0e62a8cc25f`. A branch está sincronizada com `origin`; a revisão independente deste teste segue pendente por limite de agentes. Nenhum status de requisito ou contagem do tracker foi promovido.

## G03 — pré-checagem de espaço e retry de backup automático — 2026-12-14

- O scheduler agora recebe uma função `statFs` injetável (padrão `fs.statfs`) para testar deterministically a precondição de espaço livre. A regressão injeta espaço insuficiente e confirma `ENOSPC` antes de criar snapshot parcial, incremento do contador de falhas, retry no intervalo configurado e recuperação depois de espaço suficiente: o snapshot posterior restaura o estado atualizado e passa inspeção de integridade.
- Isto valida a recusa por falta de espaço reportada na pré-checagem e recuperação agendada. Não simula esgotamento físico do volume nem `ENOSPC` durante escrita/sync; esses comportamentos seguem `NOT_VERIFIED` e estão documentados em `docs/OPERATIONS.md`.
- Nenhum requisito-pai foi promovido. Tracker provisório continua 0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE local na branch `codex/goal-v3.1-g03`: suíte scheduler+observability -> 13/13 PASS; `npm run test:contract` -> 48/48 PASS; `npm test` -> 646/646 PASS, zero skips; `npm run check` -> 178 arquivos JS, 0 lint; `npm run check:release` -> PASS/301; `npm run check:public` -> PASS, 302 tracked/301 listed; `git diff --check` -> PASS. Revisão independente não realizada: limite de threads de agentes. CI deste SHA pendente.

### G03 pré-checagem de espaço — CI remoto

EVIDENCE: GitHub Actions `49208671314` -> `completed/success`, 19/19 jobs, zero falhas, SHA exato `d531d3c50d298b34ab428e5aeba81b9598e9305a`. A branch de trabalho está sincronizada; nenhum requisito pai ou tracker foi promovido.

## G03 — ENOSPC durante gravação parcial do snapshot — 2026-12-14

- Acrescentei uma função `openFile` injetável ao scheduler, mantendo `fs.open` como padrão de produção. O teste permite precheck `statfs`, escreve bytes no arquivo `.partial` e então lança `ENOSPC`. Verifica fechamento/limpeza do parcial, ausência de snapshot final, falha contabilizada, retry sem a falha, publicação de exatamente um snapshot íntegro e restauração do estado posterior.
- A falha de escrita é sintética e determinística. Ela exercita rollback/cleanup do estágio após escrita parcial, mas não esgota fisicamente um dispositivo nem valida comportamento de hardware/controlador/FS sob falta real de espaço. Essas garantias permanecem `NOT_VERIFIED`.
- Nenhum requisito-pai foi promovido. Tracker provisório continua 0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE local: teste focal `node --test --test-name-pattern="partially written snapshot" test/memory-backup-scheduler.test.js` -> 1/1 PASS; `node --test test/memory-backup-scheduler.test.js` -> 9/9 PASS; `npm test` -> 647/647 PASS, zero skips; `npm run check` -> 178 arquivos JS, 0 lint; `npm run check:release` -> PASS/301; `npm run check:public` -> PASS, 302 tracked/301 listed; agente Euclid realizou revisão read-only estática e não encontrou achados; não executou testes. CI deste SHA pendente.

### G03 ENOSPC após escrita parcial — CI remoto

EVIDENCE: GitHub Actions `49210668837` -> `completed/success`, 19/19 jobs, zero falhas, SHA exato `d07c4a344a5c1558c3b7ee2463e7a4425967f13a`. Agente Euclid fez revisão independente read-only estática e não encontrou achados; não executou testes. Nenhum requisito pai foi promovido.

## G03 — ensaio de rollback SQLite para filesystem — 2026-12-14

- O ensaio do CLI confirma backup portátil a partir do SQLite, restauração verificada em novo perfil filesystem, leitura da missão após reabrir via CLI e preservação do banco SQLite original. A documentação agora descreve a sequência operacional com escritores parados e mantém o original até validação.
- O teste expôs e corrigiu uma falha: a detecção de memória filesystem legada tentava ler o banco SQLite como UTF-8 durante a inicialização do adaptador SQLite. O scanner de snapshots filesystem agora ignora os arquivos regulares `memory.sqlite`, `memory.sqlite-wal` e `memory.sqlite-shm` somente na raiz; rejeita links simbólicos e tipos não regulares, e o adaptador SQLite continua responsável por exportar os dados.
- O ensaio não comprova troca automática, parada de serviço real, RPO/RTO em carga, falha de máquina nem reconciliação de gravações posteriores ao snapshot. Esses aspectos permanecem `NOT_VERIFIED`.
- Nenhum requisito-pai foi promovido. Tracker provisório continua 0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: teste focal `node --test --test-name-pattern="SQLite memory backup can be restored" test/cli.test.js` -> 1/1 PASS, incluindo arquivos WAL/SHM presentes durante o backup, restore, checkpoint restaurado, leitura via CLI e preservação do SQLite original; teste `node --test --test-name-pattern="non-file SQLite adapter paths" test/memory-snapshot.test.js` -> 1/1 PASS. `npm run check` -> 178 arquivos JavaScript, 0 lint; `npm run check:release` -> PASS, 301 arquivos sem padrões de segredo; `npm run check:public` -> PASS, 302 rastreados/301 listados; `git diff --check` -> PASS. A suíte completa teve uma execução anterior 648/648 antes da ampliação final da fixture. A repetição posterior não concluiu verde: interrompida sem resumo após stalls; a repetição isolada de três testes em `test/audit-410-missions.test.js` terminou 0/3 após 367,5 s, com dois resultados `deadline_exceeded` e um helper incapaz de alcançar `paused`. Esses testes não foram alterados neste bloco; causa ambiental versus regressão ainda não comprovada e permanece `NOT_VERIFIED`. Lovelace fez revisão independente estática: encontrou P2 (sidecars SQLite não ignorados) e P3 (checkpoint sem assert), corrigidos e cobertos; no follow-up retirou um falso positivo sobre symlink após confirmar `lstat` e não identificou achado concreto restante. CI remoto foi consultado no registro seguinte.

### G03 rollback SQLite → filesystem — CI remoto

EVIDENCE: GitHub Actions `49216888047` -> `completed/success`, 19/19 jobs, zero falhas, SHA exato `aabcabf398f82a55b11f05906c1219ba3b13eaeb`. Incluiu testes completos da matriz Node 22/24/26 em Ubuntu, Windows e macOS, cobertura, Inspector MCP e builds/provas nativas Linux/Windows. CI remoto passou; as falhas locais nos três testes de workflow permanecem registradas como evidência divergente, sem promoção do requisito pai.

## G03 — restart do scheduler após outage modelado — 2026-12-14

- Acrescentei uma regressão com dois subprocessos Node independentes por adaptador (filesystem e SQLite): o primeiro inicializa o scheduler e publica um snapshot verificado; sem processo de scheduler ativo, um segundo registro é gravado; após reinício com relógio avançado sinteticamente em 24 horas, o scheduler publica um novo snapshot e o restore contém a gravação intermediária com integridade limpa.
- O ensaio confirma o backup imediato no startup após restart e atravessa limites de processo nos dois stores. Não mede 24 horas reais, workload representativo, falha física de host/volume nem RPO de produção. Meta delegada de RPO permanece `NOT_MEASURED`/`NOT_VERIFIED`; não há promoção do requisito G03.
- Roll-up provisório permanece 0/54 aceitos; 23/54 parciais (42,6%); 31/54 pendentes; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE local: `node --test --test-name-pattern="scheduler restart after a modeled 24-hour outage" test/memory-backup-scheduler.test.js` -> 1/1 PASS; `node --test test/memory-backup-scheduler.test.js` -> 10/10 PASS, zero skips. Lovelace realizou revisão independente estática sem achados; não executou testes. Confirmou que o relógio injetado cobre métricas do scheduler, mas não `new Date()` nem timestamps internos das stores. CI deste SHA ainda pendente.

## G03 — transação legada ativa durante migração SQLite — 2026-12-14

- A primeira versão usava o marcador `MIGRATION_STARTING` antes do construtor e uma janela fixa de 500 ms; esse sinal não provava que o lock estava sendo tentado. Foi substituída por instrumentação somente no subprocesso de teste: um wrapper de `DatabaseSync.prototype.exec` emite `MIGRATION_LOCK_ATTEMPT` imediatamente antes de `BEGIN IMMEDIATE` e `MIGRATION_LOCK_ACQUIRED` somente depois de a chamada SQLite retornar.
- Mantendo o escritor legado dentro de `BEGIN IMMEDIATE`, o teste espera o sinal de tentativa, aguarda 500 ms, confirma que o migrador permanece vivo e ainda não adquiriu o lock; depois libera o escritor e verifica sinal de aquisição, migração para v8, dado preservado e integridade sem problemas. O código de produção não foi alterado.
- Limites remanescentes: o sinal é emitido imediatamente antes da chamada síncrona SQLite e, por si só, não instrumenta o estado interno do engine; a janela confirma que a chamada não retornou enquanto o escritor retinha a transação. A fixture v1 é construída removendo estruturas do v8, não por execução de um binário histórico. Isso não prova todas as versões, sistemas de arquivos ou condições de falha.
- Novo teste focal `node --test --test-name-pattern="schema migration waits at BEGIN IMMEDIATE" test/sqlite-memory.test.js` -> 1/1 PASS no Windows local. Revisão independente e CI para esta revisão do teste ainda pendentes; nenhum requisito-pai foi promovido.
- Timeout de prontidão de 10 s, timeout de processo de 20 s, liberação/espera em `finally` e término de fallback em `t.after` foram preservados. G03 permanece `IN_PROGRESS`.

Tracker provisório permanece **0/54 requisitos aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; percentual oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G00 — baseline de comparação e ensaio de checkout limpo — 2026-12-14

- Fixei a referência de comparação no snapshot público `origin/main@57233db61b4317b9678e217c326d8f7db9fbdb5f`: o ZIP corresponde a 150/150 blobs. O branch candidato é avaliado separadamente em `d70d97598184c42e52249fc7845c8815cbc73ac0`; isso não escolhe SHA de release.
- No worktree limpo do baseline, um lockfile de ensaio foi gerado offline e permaneceu não rastreado. `npm ci` passou. `npm test`: 288/293 pass, 3 fail, 1 cancelado e 1 skipped. Três casos sensíveis à carga passaram isoladamente; leituras concorrentes excederam 60 s. No branch candidato, a reprodução direta completou corretamente em 185.711 ms, confirmando lentidão/contenda local sem deadlock permanente.
- CI do branch candidato `49276526927` passou 19/19 jobs no SHA exato, incluindo Windows com Node 22/24/26. A evidência não substitui o resultado histórico do baseline nem fecha G00:08; a `main` não tem lockfile rastreado e a execução local completa não passou limpa.
- Revisão independente read-only identificou também como pendentes: disposição/classificação por ID; crosswalk cláusula→G/U/§10/A/H/V3.2; e reconciliação dos registros U15/U17 ao GOAL. Nenhum requisito-pai foi promovido.

Tracker provisório segue **0/54 aceitos, 23/54 parciais (42,6%), 31 pendentes**; progresso oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G00 — reconciliação documental dos registros U15/U17 — 2026-12-14

- Acrescentei a tabela por oito tipos de registro de GOAL §8 com campos literais, artefatos existentes, relação candidata U15/U17 e verificação necessária. Onde não há artefato verificável, ficou declarado como lacuna; isso não implementa um ledger canônico nem comprova retomada entre harnesses.
- Revisão independente read-only confirmou os campos do GOAL e apontou um caminho de checkpoint sem localização e testes não nomeados. Corrigi ambos: explicitei que não há checkpoint de harness versionado encontrado no repo e listei os testes relacionados, qualificando-os como cobertura parcial. O revisor não executou testes.
- A tabela melhora o crosswalk, mas não fecha G00/U15/U17 e não promove requisito-pai.

Tracker provisório segue **0/54 aceitos, 23/54 parciais (42,6%), 31 pendentes**; progresso oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G08 — verificação local da suíte de patch sandbox — 2026-12-14

- Reexecutei a suíte completa de sandbox no SHA `b3a3eb68eee663b90fcd3fbb491482e09d5fffa4`, sem alterações no worktree. Resultado: 22/22 PASS, 0 FAIL, 0 skipped; duração 513.507 ms.
- A cobertura executada incluiu feature desligada por padrão, allowlist, staging em cópia sem alterar o checkout original, limites de tamanho, timeout, rede ausente no Docker, filesystem temporário limitado, remoção dos containers e encerramento do par produtor/consumidor em timeout de staging.
- Evidência local reforça a fatia técnica de G08. Não promove requisito-pai: continuam pendentes o freeze/auditoria G00, cobertura completa dos critérios e revisão independente de release no escopo integral. A suíte local também não demonstra suporte de sandbox seguro em todos os perfis/plataformas.

EVIDENCE: `node --test test/dashboard-sandbox-420.test.js` -> exit code 0, 22/22 PASS, SHA `b3a3eb68eee663b90fcd3fbb491482e09d5fffa4`; `docker ps --filter name=dz23-sandbox-` após a suíte -> nenhum container de teste DZ23 remanescente.

Tracker provisório permanece **0/54 requisitos aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; percentual oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — tornar injeção de crash de transação de uso multiplataforma — 2026-12-14

- O CI do commit `70e2d21` mostrou que monkey-patch global de `fs.rename` não intercepta a publicação em macOS/Windows (processo terminava em 87). Mudar import estático para dinâmico também falhou em macOS no commit `1d2b0b0`; portanto essa primeira tentativa está rejeitada.
- Substituí o monkey-patch por um hook interno `_testHooks.afterUsageProjectionPublished`, chamado depois do rename atômico real de cada projeção e ausente por padrão. O subprocesso de teste agora encerra com código 86 na publicação da projeção da missão; suíte `node --test test/usage-transactions.test.js` -> 9/9 PASS em Windows local. `npm run check` -> 178 arquivos JavaScript, 0 lint; `check:release` -> PASS (301 arquivos); `check:public` -> PASS (302 rastreados/301 listados). CI `49255954331` -> SUCCESS 19/19 no SHA exato `1e18e20a3e6d829cdc0afcff148a8d051a28c4ed`, incluindo Windows/macOS ARM/Intel/Linux e Node 22/24/26. A regressão do primeiro CI `49254050369` está resolvida, mas permanece fora dos limites desta única fatia.
- Revisão independente somente leitura no SHA `1e18e20a3e6d829cdc0afcff148a8d051a28c4ed`: nenhum achado concreto; reviewer confirmou que hook unset não altera o comportamento do runtime. Não executou testes. Tentativa de calcular teto de revisão multimodelo Gemini/DeepSeek retornou custo máximo desconhecido; por isso nenhuma chamada externa foi feita e o limite de US$0,10 foi preservado.
- O hook só é configurado pelo teste. Isso valida um ponto de recuperação e não fecha crash boundaries restantes, RPO, paridade comportamental ou G03.

Nenhum requisito-pai foi promovido. Tracker provisório permanece **0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; denominador e percentual oficiais `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — tentativa de lock explícita no teste de migração SQLite — 2026-12-14

- Substituí no helper de teste o marcador genérico pré-construtor por instrumentação do `DatabaseSync.prototype.exec` dentro do subprocesso de migração. O teste agora observa os sinais `MIGRATION_LOCK_ATTEMPT` antes de `BEGIN IMMEDIATE` e `MIGRATION_LOCK_ACQUIRED` após a chamada SQLite retornar.
- Com writer legado segurando `BEGIN IMMEDIATE`, três execuções do teste focal confirmaram que a chamada de migração ainda não retornou depois de 500 ms; após liberar o writer, a migração adquiriu o lock, chegou ao schema v8 e preservou o registro. Nenhum código de produção mudou.
- Limite: o sinal é imediatamente antes da chamada síncrona; não inspeciona estado interno do engine SQLite. A prova usa fixture v1 sintética e Windows local, não binário histórico ou matriz ampla.
- Revisão independente não disponível nesta sessão por limite de threads de agentes; chamada externa segue sem custo máximo demonstrável dentro do teto autorizado. Nenhum revisor foi simulado.
- G03 continua `IN_PROGRESS`; nenhum requisito-pai promovido.

EVIDENCE: três execuções de `node --test --test-name-pattern="schema migration waits at BEGIN IMMEDIATE" test/sqlite-memory.test.js` -> 3/3 PASS; `npm run check` -> PASS, 178 arquivos JavaScript, zero lint; `npm run check:release` -> PASS, 301 arquivos; `npm run check:public` -> PASS, 302 rastreados/301 listados; `git diff --check` -> PASS. Commit `fc71c848f5b804796b76d7137f368833f137e95e` enviado à branch autorizada; GitHub Actions `49233550564` -> SUCCESS 19/19 jobs, zero falhas, SHA exato. Revisão independente permanece não realizada.

Tracker provisório: **0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; progresso oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G03 — comparação comportamental core filesystem/SQLite — 2026-12-14

- Acrescentei teste que executa a mesma sequência de operações nos dois adaptadores: projeto, início/atualização da missão, evento, checkpoint, receipt de uso, agregados diários, histórico e atualização de status de provider. Compara os campos públicos estáveis e a sequência do journal.
- A amostra não encontrou divergência nesse recorte. O follow-up também compara erro de `recordUsage` para missão inexistente: mesmo código/mensagem nos dois stores e nenhum incremento no agregado diário. Em conjunto com o teste separado de exclusão, aumenta a cobertura comportamental comparativa, mas não é auditoria completa de todos os métodos nem de toda concorrência.
- EBUSY inicial ocorreu só porque a fixture SQLite foi removida antes de fechar a conexão; teardown foi corrigido com ordem explícita. Nenhum defeito de comportamento foi ocultado por esse erro, e o teste final passa.
- Curie fez revisão independente read-only do diff e encontrou P2 no teardown: dois hooks `t.after` podiam executar em ordem inversa e apagar o banco antes de fechá-lo. Corrigi com um único hook assíncrono que fecha SQLite e depois remove o diretório. O revisor não relatou outros achados concretos no escopo; não executou testes nem reviu o follow-up da correção. O custo máximo externo continua não demonstrável abaixo do teto, então nenhum provedor foi chamado. O commit base `21534609840cf4fd8641aa04fb87d8eb4a2091f2` passou no CI `49236073025`, 19/19; follow-up negativo em `0c1c8a45dc7c24095362d089b79a1827f5d1cfd1` passou no CI `49237183260`, 19/19, zero falhas. A correção do teardown ainda é local e aguarda CI próprio. G03 permanece `IN_PROGRESS`; nenhum requisito-pai promovido.

EVIDENCE local: `node --test --test-name-pattern="equivalent core MemoryStore results|schema migration waits at BEGIN IMMEDIATE" test/sqlite-memory.test.js` -> 2/2 PASS no commit base; após acrescentar o caso negativo, teste core -> 1/1 PASS; após corrigir a ordem de cleanup, teste core -> 1/1 PASS. `npm run check` -> PASS, 178 JavaScript, zero lint; `npm run check:release` -> PASS, 301 arquivos; `npm run check:public` -> PASS, 302 rastreados/301 listados. CI do follow-up `0c1c8a45dc7c24095362d089b79a1827f5d1cfd1` -> SUCCESS 19/19; o delta de cleanup aguarda CI próprio.

Tracker provisório: **0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; progresso oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## G03 — CI do lock de backup e auditoria nominal de adaptadores — 2026-12-14

- GitHub Actions run `49228159571` concluiu `SUCCESS`, 19/19 jobs, zero falhas, no SHA exato `79bd8a3db34b61f57c71472005e9a5a187ca6fea`. Fecha o CI pendente da política de lock registrada acima; não fecha G03.
- Reflexão sobre os protótipos atuais encontrou todos os métodos declarados presentes nos dois stores: API de domínio v2, manutenção v2 e orçamento v7. Resultado limitado à presença de métodos/versões; paridade comportamental permanece NOT_VERIFIED e exige comparação de resultados e falhas para operações compartilhadas.
- Limite operacional registrado: o timeout de 65 s pode atrasar operações de backup; lock genérico e critérios de owner/stale continuam sem exceção.
- Nenhum requisito-pai foi promovido. Tracker provisório: 0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes; progresso oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

EVIDENCE: `gh run view 49228159571 --json status,conclusion,headSha,jobs` -> completed/success, 19/19 jobs; SHA `79bd8a3db34b61f57c71472005e9a5a187ca6fea`. Reflexão Node sobre `ProjectMemory` e `SQLiteMemory` comparada às listas exportadas de métodos -> missing `[]` para os três contratos em ambos; esta verificação estática não exercita comportamento.

## G03 — paridade do resultado de exclusão entre adaptadores — 2026-12-14

- A comparação comportamental encontrou que `SQLiteMemory.eraseMission/eraseProject` devolvia `removed_missions`, usado também pelo evento de auditoria MCP, enquanto `ProjectMemory` omitia o campo. A resposta filesystem agora inclui o campo tanto em exclusões efetivas como em no-op; o número é contado por IDs distintos de missão que têm `state.json`, alinhado ao conceito de missão persistida no SQLite.
- Regressões com os mesmos três projetos/missões, eventos e receipts comparam os campos públicos de exclusão de missão, projeto e repetição idempotente entre filesystem e SQLite. Também verificam contagens diretas do snapshot portátil: missão=1 e projeto=2.
- O primeiro ensaio combinado encontrou EBUSY no teardown Windows do próprio teste (SQLite ainda aberto ao apagar fixture). A ordem de cleanup foi corrigida; a execução focal posterior passou. Nenhuma alteração de produto foi revertida por esse erro de fixture.
- Revisão por outro agente não ficou disponível porque o limite de threads de agentes já estava ocupado. A estimativa de consenso DeepSeek/Gemini retornou custo máximo desconhecido (`max_total_cost_usd=null`), acima do que pode ser comprovado dentro do teto autorizado de US$ 0,10; a chamada externa não foi feita. Apenas revisão adversarial local está contabilizada, não revisão independente.
- A correção fecha uma diferença observável deste contrato de saída; não comprova paridade integral dos adaptadores nem promove requisito-pai. G03 continua `IN_PROGRESS`.

EVIDENCE: `node --test test/memory-erasure-snapshot.test.js test/memory-erase-filesystem.test.js` -> 7/7 PASS após correção do cleanup; `npm run check` -> PASS, 178 JavaScript, zero lint; `npm run check:release` -> PASS, 301 arquivos e nenhum padrão de segredo detectado; `npm run check:public` -> PASS, 302 rastreados/301 listados; `git diff --check` -> PASS. Commit `db3bad6fcbb7bd39ca1fef02919c77b894d1c2a3` foi enviado à branch autorizada; GitHub Actions `49231264222` -> SUCCESS 19/19 jobs, zero falhas, SHA exato. Esta evidência CI não promove G03.

Tracker provisório: **0/54 aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; progresso oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — crash imediatamente antes da publicação de backup/restore SQLite — 2026-12-14

- Ampliei o worker de crash para morrer dentro da chamada de publicação por hard link: no modo `before-link`, encerra sem criar o destino; o modo existente continua encerrando após o link. O novo cenário exercita ambos os caminhos, backup e restore: comprova ausência do destino após o crash, executa retry, verifica cópia íntegra e os dados restaurados, limpa apenas staging órfão com marcador de processo morto e preserva um diretório staging alheio sem marcador.
- Testes focais `node --test --test-name-pattern="SQLite backup and restore (recover orphaned staging after process death at publication|recover process death immediately before publication)" test/sqlite-memory.test.js` -> 2/2 PASS. Suíte `node --test test/sqlite-memory.test.js` -> 36/36 PASS, zero skips. Revisão independente read-only: nenhum achado concreto restante após acrescentar a inspeção do arquivo SQLite órfão antes do retry; a revisão não executou testes. Nenhum requisito pai promovido.
- Limite: encerramento de processo é simulado de forma determinística no ponto da chamada de filesystem; não representa queda de energia, falha de hardware, persistência física de metadados do filesystem ou todos os sistemas operacionais. G03 permanece `IN_PROGRESS`.

Tracker provisório permanece **0/54 requisitos aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; percentual oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — crash real durante reescrita de backups de exclusão — 2026-12-14

- Adicionei uma regressão com subprocesso que executa a reescrita de dois backups configurados e morre com código 86 imediatamente após fazer o rename real do primeiro arquivo. O estado observado deixa o primeiro backup sem o projeto selecionado, o segundo ainda com o original e a intenção durável presente. A recuperação subsequente conclui o segundo rename, valida os dois snapshots e confirma que o projeto não selecionado continua preservado.
- A função de reescrita ganhou uma dependência opcional `rename` apenas no core desbloqueado para permitir a falha determinística do teste; o wrapper de produção não aceita nem encaminha opções. Defesa adicional: depois de cada rename, o arquivo publicado é lido, validado e comparado ao SHA-256 esperado antes de a intenção poder ser removida. Um teste negativo injeta um rename no-op e confirma `memory_erasure_partial`, intent preservada e recuperação correta.
- A primeira tentativa de interceptar globalmente `fs.rename` também atingia heartbeats de lock e expirou sem alcançar a publicação; foi descartada e não entrou no commit. A revisão independente encontrou P1 na injeção encaminhada pelo wrapper; foi corrigido removendo o encaminhamento e verificando hash pós-publicação. Revisão read-only final não encontrou achados concretos restantes; o revisor não executou testes.
- Limites: encerramento de processo é simulado imediatamente após o rename real em Windows local; não comprova power loss, persistência do hardware/FS nem todos os pontos de falha e sistemas operacionais. A autorização, guarda da operação, auditoria e retomada ponta a ponta permanecem cobertas pelas outras suítes; G03 continua aberto.

EVIDENCE: `node --test test/memory-erasure-backups.test.js` -> 5/5 PASS, incluindo crash real de subprocesso e teste negativo de rename sem publicação; `npm run check` -> 178 arquivos JavaScript, zero lint. O diff desta fatia ainda requer manifesto de release/public atualizado e gates repetidos.

Tracker provisório permanece **0/54 requisitos aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; percentual oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — recuperação segura do lock de backup após crash — 2026-12-14

- A tentativa de recuperar imediatamente um lock recente por PID morto foi rejeitada após revisão independente apontar que hostname igual não prova máquina nem namespace de PID iguais. A opção `removeDeadOwnerImmediately` foi removida; não faz parte do estado atual.
- A causa reproduzida era o default `staleMs=30 s` maior que `timeoutMs=20 s`: recuperação terminava em `lock_timeout` antes de a regra padrão considerar stale um dono morto recente. A correção atual mantém a regra normal de `inspectLock` e aumenta apenas o timeout de `withMemoryBackupLock` para 65 s, acima do limiar ownerless de 60 s. Dono remoto, ownerless recente, dono vivo ou desconhecido nunca recebe exceção de remoção.
- O teste de crash real agora comprova que o subprocesso morreu, marca o heartbeat do lock como stale (>30 s) no fixture e então executa recuperação através do wrapper bloqueado do startup. Isso prova recuperação para lock stale com dono morto; não mede uma espera real de 31 s nem recuperação antes do limiar natural. Outra regressão confirma que proprietário vivo mantém o lock até liberá-lo, e lock ownerless recém-criado não é removível.
- Primeiro revisor detectou o risco do override imediato; removido. Revisões de acompanhamento da política substituta estão pendentes.

EVIDENCE final: `node --test test/memory-erasure-backups.test.js` -> 6/6 PASS; `node --test test/memory-v2.test.js` -> 12/12 PASS; `npm run check` -> 178 arquivos JS, zero lint; `npm run check:release` -> PASS (301 arquivos); `npm run check:public` -> PASS (302 rastreados/301 listados); `git diff --check` -> PASS. Dois revisores independentes fizeram leitura estática desta política substituta e não encontraram achados concretos; nenhum executou testes. CI da política substituta concluiu SUCCESS 19/19 em `49228159571`, SHA exato `79bd8a3db34b61f57c71472005e9a5a187ca6fea`. Nenhum requisito-pai foi promovido.

Tracker provisório permanece **0/54 requisitos aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; percentual oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — alinhamento do timeout com recuperação segura de locks — 2026-12-14

- Corrigi a incompatibilidade geral em que `staleMs=30 s` permitia que um processo terminasse a espera em `timeoutMs=20 s` antes que um lock de dono morto pudesse ser removido pelas regras existentes. O timeout padrão agora é 35 s; ao personalizar `DZ23_LOCK_STALE_MS`, o default passa a ser `max(35 s, stale + 5 s)`. Configurações explícitas menores que `stale + 5 s` são erro de configuração. O limite máximo de timeout acompanha o stale máximo de 1 h mais a margem de 5 s.
- Propaguei as opções para `SQLiteMemory`, que antes mantinha valores hardcoded, e alinhei os timeouts de coordenação e audit log com o default comum. A regra conservadora de recuperação não mudou: continua exigindo lock stale e prova de dono morto local; dono remoto, vivo, desconhecido ou lock ownerless recente não é removido.
- A regressão de recuperação pós-crash usa o default e envelhece explicitamente o timestamp do fixture para testar o caminho stale sem aguardar 30 s. Isso não mede recuperação por espera natural, nem prova queda de energia ou persistência física do filesystem.
- Revisão independente read-only do diff atual: nenhum bug concreto encontrado. Risco de compatibilidade registrado: a espera padrão sobe de 20 para 35 s e os caminhos de coordenação de 10 para 35 s, aumentando a latência máxima de `lock_timeout` sob contenção.

EVIDENCE: `node --test test/usage-transactions.test.js test/memory-store-factory.test.js test/coordination.test.js test/audit-round5.test.js` -> 21/21 PASS; `npm run check` -> PASS, 178 JavaScript, zero lint; `npm run check:release` -> PASS, 301 arquivos sem padrões de segredo; `npm run check:public` -> PASS, 302 rastreados/301 listados; `git diff --check` -> PASS. Revisão independente não executou os gates; a revisão foi somente leitura. GitHub Actions `49261960707` concluiu `SUCCESS`, 19/19 jobs, zero falhas no SHA exato `28ed5e33edfc964927e114f6c15eafcd6bd01680`, incluindo regressões Windows/macOS ARM/Intel/Linux e Node 22/24/26, cobertura, Inspector, contratos, manifesto e provas N-API. O run anterior `49261363299` em `aa34e06` teve 13 jobs falhos no passo de manifesto CRLF/LF: auditoria pública e verificações de release nas 12 matrizes; os 12 passos de regressão concluíram SUCCESS. O manifesto foi corrigido em `28ed5e3`; o CI posterior passou 19/19.

Tracker provisório permanece **0/54 requisitos aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; percentual oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G00 — auditoria independente do esquema de campos — 2026-12-14

- Revisão independente read-only do lote G00–G02/U01–U06 identificou inicialmente a omissão do campo `critério` na linha `V31:P:G00:24`. A primeira resposta também alegou que o Plano V3.1 estava ausente; esse ponto foi retirado após verificar que `STATE/PLAN_MASTER_V3.1.txt` (70.184 bytes, SHA-256 `164A71476F9F1A1C89205BCDC89CF976A56698DF3FA235A729ACB22242905D66`) é idêntico ao original em Downloads.
- Na reavaliação com a fonte verificada, o reviewer retirou os apontamentos de fonte ausente, dependências G00/G01/U06, G00:22, U06:08 e U06:12. Confirmou somente a omissão de `critério` em G00:24, pois o GOAL §5 linha 22 enumera campos e §5 linha 35 inclui `critério` no esquema REQUIREMENTS.
- Corrigi o crosswalk para citar GOAL §5 L22 e L35 e incluir `critério` na lista. G00:24 permanece candidato, `UNASSESSED` e `NOT_VERIFIED`; essa correção documental não aprova o requisito nem altera o denominador.

EVIDENCE: revisão independente em duas passadas, final com SHA do Plano verificado; `npm run check:release` -> PASS (301 arquivos); `npm run check:public` -> PASS (302 rastreados/301 listados); `git diff --check` -> PASS. GitHub Actions `49264652460` concluiu `SUCCESS`, 19/19 jobs, zero falhas no SHA exato `f840a5a932830b33e4dcf6382fab66e601e135ba`.

Tracker provisório permanece **0/54 requisitos aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; percentual oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — fechamento da validação do crash matrix de transações — 2026-12-14

- CI do SHA `0ad497a381e512349d44fa9457dd701591fe11a5` concluiu `SUCCESS`, 19/19 jobs, zero falhas, zero jobs pendentes (GitHub Actions run `49294005324`). Isso inclui a matriz Node 22/24/26 em Windows, macOS ARM/Intel e Linux, além dos gates de contrato, cobertura, Inspector, manifesto/publicação e addon nativo.
- Revisão independente read-only de Ohm no mesmo SHA: nenhum achado na recuperação após publicação do manifesto. O revisor confirmou os cinco pontos de interrupção exercitados (manifesto, missão, log, agregado de projeto e agregado diário), validação de valores recuperados e replay idempotente. A revisão declara explicitamente que cobre somente esta fatia e não fecha G03.
- Resultado: evidência da fatia atualizada para CI remoto e revisão independente aprovados; nenhum requisito-pai promovido.

EVIDENCE: `gh run view 49294005324 --json status,conclusion,headSha,jobs` -> `completed/success`, SHA exato acima, 19 jobs `success`, 0 `failure`, 0 não concluídos; revisão independente Ohm -> verificação do mesmo SHA, nenhum achado, escopo limitado à fatia; testes locais previamente registrados -> `node --test test/usage-transactions.test.js` 10/10, `npm run check` PASS (178 JS, 0 lint), `npm run check:release` PASS (301 arquivos), `npm run check:public` PASS (302 rastreados/301 listados), `git diff --check` PASS.

Tracker provisório permanece **0/54 requisitos aceitos, 23/54 parciais (42,6%), 31/54 pendentes**; **progresso oficial do projeto `NOT_VERIFIED`** porque G00 ainda não congelou o denominador normativo; projeto `NOT_RELEASE_READY`.

## G00 — rechecagem pública da versão npm/tag/release — 2026-12-14

- Revalidei o estado remoto sem publicar ou alterar tags: `git ls-remote` mostra `main` em `57233db…`, tag `v4.4.0` presente e nenhuma `v4.4.1`; `git show` dos manifests confirma `main=4.4.1` e commit da tag `v4.4.0=4.4.0`. GitHub Releases lista `v4.4.0` como `Latest`.
- Consulta sem autenticação ao endpoint público do npm retornou HTTP 404 via `curl.exe`; `npm view @dz23/subagents-universal-mcp@4.4.1 ... --registry=https://registry.npmjs.org` também retornou E404. O resultado comprova indisponibilidade para busca/download público naquele momento; a resposta não diferencia pacote inexistente, privado ou oculto por permissão. Nenhuma tentativa de login ou publicação foi feita.
- Efeito: a ambiguidade sobre a resposta observada foi reduzida a uma constatação de inacessibilidade pública, com causa ainda `NOT_VERIFIED`. A divergência source/tag/release segue aberta; G00 não fecha e o denominador não muda.

EVIDENCE: `git ls-remote origin refs/heads/main refs/tags/v4.4.0 refs/tags/v4.4.1` -> main/tag only; `git show 57233db…:package.json` -> 4.4.1; `git show 85a60ea…:package.json` -> 4.4.0; `gh release list --repo LMPrado-DZ23/dz23-subagents-universal-mcp --limit 5 --json tagName,isLatest,publishedAt,isDraft,isPrerelease` -> v4.4.0 `isLatest=true`; anonymous `curl.exe` -> HTTP_STATUS=404; `npm view` -> E404. Nenhuma mudança externa.

Tracker provisório **0/54 aceitos, 23 parciais, 31 pendentes**; 54 segue apenas roll-up provisório. Progresso percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

## U02 — catálogo de descoberta e revisão do alias Cursor — 2026-12-14

- A descoberta foi ampliada para 43 entradas CLI/harness/runtime/utilitário, incluindo todos os nomes explícitos do proprietário e opções adicionais com potencial de agente. Ela verifica arquivos executáveis em `PATH` (inclui `PATHEXT` e `.ps1` no Windows; bit `X_OK` em Unix), sem executar binários ou abrir credenciais. O relatório MCP revela apenas o basename.
- A revisão independente encontrou P3: `cursor` (lançador do editor) estava mapeado ao adaptador `cursor-agent`, embora o adaptador só resolva o comando `cursor-agent`. Separei `cursor-editor` (capacidade de agente não verificada) e `cursor-agent`; novo teste confirma que o lançador não implica a presença do agente.
- O follow-up independente detectou P2 no fixture Unix sem permissão executável. Corrigi-o com `chmod 0755` em Unix; o mesmo revisor confirmou o P2 fechado e não encontrou novo issue concreto. `node --test test/cli-discovery.test.js` -> 2/2 PASS no Windows depois desta correção; execução real em Linux continua pendente.
- `node --test test/cli-discovery.test.js` após a correção -> 2/2 PASS no Windows. Revisão somente read-only; não verificou G08 nem runtime. Unix `X_OK` depende do CI Linux.
- `npm run check:release` PASS (303 arquivos); `npm run check:public` PASS (304 rastreados/303 listados); `npm run test:contract` PASS 48/48; `npm run check:package` PASS (tarball 203 arquivos; instalação offline e shim CLI). `npm run test:gate` terminou 667/669, com falhas em teste de DAG (expectativa 2→3 dentro de deadline de 20 s) e em `docker ps` durante carga Docker. Cobertura global PASS (93,44% linhas, 83,48% branches, 87,71% funções). Ambos os testes passaram numa execução isolada; o DAG ainda levou 20,7 s com deadline de 20 s, por isso o fixture agora usa 60 s sem mudar assertions. A segunda execução isolada do Docker test atingiu o timeout do teste (180 s) enquanto seu build explícito permitia 240 s; alinhei timeout exterior a 300 s e `docker ps` a 30 s. Essa última configuração aguarda CI; NÃO declarar o teste Docker como PASS depois das mudanças de timeout. A suíte anterior `npm test` teve uma falha adicional sob concorrência; o gate integral continua FAIL local.
- O comando `cursor` do host é descoberto como lançador de editor, enquanto `cursor-agent` não foi encontrado. Descoberta automática não significa suporte universal: CLIs fora do catálogo não serão identificadas; instalação/login e capacidade são estados distintos. Adaptadores de tarefa e isolamento permanecem incompletos, logo o requisito do proprietário “usar qualquer CLI de IA como subagente” segue aberto.

Tracker provisório permanece **0/54 aceitos, 23 parciais, 31 pendentes**; progresso funcional oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## U02 — distinguir resposta de texto de execução de agente — 2026-12-14

- A revisão do relatório revelou que `task_adapter` era preenchido pela existência em `CLI_SPECS`, embora esses adapters só chamem a CLI para retornar texto e não executem a tarefa no checkout. Renomeei para `text_response_adapter`, adicionei `agent_task_adapter:false` explicitamente e atualizei a projeção MCP para reportar `agent_execution_unsupported_until_adapter_and_policy_verified`.
- Testes agora garantem que Claude/Cursor possuem adapter de resposta textual mas nenhum executor de tarefa; cada CLI descoberta sem adapter permanece só descoberta.
- Esta alteração corrige semântica do inventário, não implementa executor universal.
- Revisão independente read-only confirmou que o resumo não anuncia execução de tarefas; apontou que `accounts[].verified_adapter` era ambíguo e que o schema `account_status` omitia `discovered`. Renomeei para `verified_text_response_adapter`, declarei `discovered` com todos os campos no output schema e restrinjo `agent_task_adapter` a `false` no catálogo atual.
- `node --test test/cli-discovery.test.js test/schema.test.js test/account-providers-430.test.js` -> 26/26 PASS; `npm run test:contract` -> 49/49 PASS; `npm run check` -> 179 JavaScript, 0 lint; `check:release` PASS (303); `check:public` PASS (304 rastreados/303 listados); `git diff --check` PASS. CI do SHA `48eb1890438c8ae0f148cf3f8d8ecf5b519e0272`, run `49326279062` -> SUCCESS, 19/19 jobs.
- Follow-up read-only do revisor independente confirmou paridade entre os campos retornados por `accountStatus` e o `outputSchema`, sem achado restante neste diff. SHA revisado `b2b6859` + alterações locais; a revisão final não executou testes.

Tracker provisório permanece **0/54 aceitos, 23 parciais, 31 pendentes**; progresso funcional oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G08 — registrar arquitetura candidata ACP — 2026-12-14

- A pesquisa das fontes oficiais confirma ACP como protocolo JSON-RPC sobre stdio para cliente/agente; agentes podem pedir operações de filesystem/terminal. O cliente controla essas capacidades. O registro ACP lista implementações atuais para vários CLIs do catálogo, mas o registro não comprova instalação, autenticação, versão local nem isolamento. A referência de código é `docs/ACP_AGENT_RUNTIME_ADR.md`; registry não é executado nem usado para auto-instalação.
- ADR `PROPOSED` seleciona ACP como caminho de interoperabilidade apenas quando a versão/distribuição real for verificada; wrappers fixos continuam necessários para os demais CLIs. O documento separa os perfis V3.2 e determina sandbox OS, deny-by-default, credencial sem HOME do host, limites de rede/recursos e patch descartável.
- Revisão independente read-only encontrou P2 de recuperação/retry e janela TOCTOU do binário. Corrigi critérios da fatia C para persistência de `mission/task/job/attempt`, reconciliação antes de retry após crash, e artefato de execução imutável verificado por digest (inclui wrapper/runtime/dependências). Falha de prova implica `UNSUPPORTED`.
- ADR não está aprovado/implementado; nenhum agente passa a executar tarefa. Ainda faltam escolher um CLI com política de credencial e sandbox provada, implementar teste TCK/cliente ACP, broker de recursos, runtime isolado, crash recovery, E2E e homologação G08.

Tracker provisório permanece **0/54 aceitos, 23 parciais, 31 pendentes**; progresso funcional oficial `NOT_VERIFIED`; projeto `NOT_RELEASE_READY`.

## G03 — paridade de fencing entre os adaptadores — 2026-12-14

- Acrescentei um cenário comum no contrato filesystem/SQLite: ambos aceitam recordAgentResult, appendEvent e recordHandoff com o fence atual; após liberar o dono, ambos rejeitam as mesmas três escritas com mission_lease_lost.
- O cenário compara a missão inteira, normalizando apenas timestamps gerados, verifica estado idêntico antes/depois das tentativas stale e confirma que elas não criam checkpoint nem evento órfão.
- Revisão independente read-only encontrou um P3 inicial porque a contagem de checkpoints não era comparada. Corrigi a regressão para contar checkpoints nos dois backends e normalizar a missão completa. Follow-up do mesmo revisor: P3 fechado, nenhum issue restante nesse diff; SHA base revisado 4390b32f6585e027d58bf610ba13772217a5af99, diff local somente test/sqlite-memory.test.js.
- Esta mudança adiciona evidência de paridade e de isolamento de escritas obsoletas, mas não prova toda a paridade dos contratos, operações e recuperação exigida por G03. Nenhum requisito-pai foi promovido.

EVIDENCE final do worktree: node --test --test-name-pattern="filesystem and SQLite enforce the same fencing behavior for mission writes" test/sqlite-memory.test.js -> 1/1; node --test test/mission-fencing.test.js -> 4/4; node --test test/sqlite-memory.test.js -> 38/38; npm run check -> PASS, 178 JavaScript, 0 lint; npm run check:release -> PASS, versão 4.4.1, 301 arquivos; npm run check:public -> PASS, 302 rastreados/301 listados; git diff --check -> PASS. Revisão independente read-only final -> achado P3 fechado, nenhum restante. O CI remoto para o SHA deste teste aguarda commit/push; status NOT_RUN até o novo run concluir.

Tracker provisório 0/54 aceitos, 23 parciais, 31 pendentes; G03 IN_PROGRESS; percentual oficial NOT_VERIFIED; projeto NOT_RELEASE_READY.

## G05 / U02 — corrigir lançamento de shims npm no Windows — 2026-12-14

- Reconhecimento do worktree em `codex/goal-v3.1-g03`, SHA base `7a80b957ec04f7a8aeedb1b8a6a813bb32ba8d12`; árvore inicialmente limpa. A descoberta nesta máquina encontrou 16 entradas do catálogo, entre elas Claude, Codex, Gemini, Copilot, Qwen e OpenCode. Encontrado não significa autenticado ou autorizado como agente.
- Reproduzido que Node `spawn(.cmd, ..., shell:false)` falha com `EINVAL` no shim npm instalado `gemini.cmd`. Adicionado `resolveCliLaunch()` para interpretar somente os dois formatos npm de shim reconhecidos, resolver `.js`/`.exe` sob o `node_modules` canônico, negar destinos fora do pacote/target inválido e iniciar alvo diretamente com argv separado e sem shell. Nenhuma capability `agent_task_adapter` foi habilitada.
- Revisor independente encontrou inicialmente escape lexical por junction; corrigido canonicalizando alvo e raiz, e adicionando regressão com symlink/junction. Revisão final confirmou fechamento e nenhum achado adicional.
- `node --test test/cli-windows-launch.test.js test/cli-discovery.test.js test/account-providers-430.test.js` -> 18/18 PASS. `npm run check` -> 190 arquivos JS, 0 lint. `npm run test:contract` -> 49/49. `npm run check:release` -> PASS/315; `npm run check:public` -> PASS (316 rastreados/315 listados); `git diff --cached --check` -> PASS.
- `npm test` -> FAIL, 722 total: 716 PASS, 4 FAIL, 2 SKIP, exit 1. Quatro testes falhos repetidos individualmente -> PASS 1/1 cada; sintomas foram deadlines sob carga no loop de missão e Git, e o teste novo do processo local inicialmente com 5s. O teste novo agora usa 30s sem mudar asserções e passou isolado. A suíte completa ainda não foi repetida após esse ajuste.
- `--version` sem prompts: `claude.cmd` 2.1.347, `codex.cmd` 0.172.0, `qwen.cmd` 0.29.1, `opencode.cmd` 1.19.6; resolução direta de `gemini.cmd` excedeu timeout 15s; PowerShell `gemini --version` reportou 0.71.1. Nenhuma inferência/provedor foi chamada.
- Estado funcional permanece: adapters de tarefa todos falsos; execução real de subagente continua NOT_VERIFIED até isolamento OS, auth isolada, runtime ACP e integração missão/task/job. Tracker global provisório: 0/54 aceitos, 23 parciais, 31 pendentes; progresso oficial NOT_VERIFIED; NOT_RELEASE_READY.
- CI exata do commit `499ec45311a9aa295351b2d80a01d1fc3addda56`, run `49397925379`: FAILURE 13/19; seis jobs macOS falharam nas expectativas `/var/...` versus `/private/var/...`. O follow-up `8dbaa4f5fc20792fdb3fd3ff38e281ab47f6318c`, run `49400098246`, passou 16/19 e falhou em três jobs Windows pelo alias curto 8.3 `RUNNER~1` retornado por `realpathSync`, versus nome longo de `fs.realpath()`. O commit de normalização `2f7cd4727afbc9c3d6e790d371f581f2687f75c2` concluiu o CI exato `49401885981` com SUCCESS 19/19, incluindo matriz Windows/macOS/Linux, cobertura, contratos MCP/Inspector, prova do workspace nativo e audits release/public. As duas falhas anteriores eram de expectativa dos fixtures; o código do launcher não mudou nesses follow-ups.

## G03 + descoberta automática de CLIs — 2026-12-14

- Corrigido `mutateMission` para rejeitar callbacks assíncronos/retornos inválidos antes de persistir, de forma igual nos backends filesystem e SQLite. A regressão confirma rejeição e estado persistido inalterado nos dois backends.
- Adicionado catálogo automático dos nomes CLI fornecidos pelo proprietário. A descoberta procura executáveis em `PATH`, sem executá-los nem inspecionar credenciais; `accountStatus` passa a informar encontrados e se existe adaptador DZ23. Descoberta não concede execução: adaptadores de texto continuam distintos de agentes com leitura/escrita do workspace. Consulte `docs/CLI_DELEGATION_TRACEABILITY.md` para a lista, versões observadas, cenários CLI-01..05 e limites.
- Inventário local detectou 13 aliases: `claude`, `codex`, `gemini`, `copilot`, `gh`, `vibe`, `qwen`, `kimi`, `grok`, `opencode`, `aider`, `cline`, `ollama`. Foram lidas versões de sete comandos, registradas no documento de rastreabilidade. Não foram consultados logins nem enviados prompts a provedores.
- `node --test test/cli-discovery.test.js test/account-providers-430.test.js test/memory-store.test.js test/mission-fencing.test.js test/sqlite-memory.test.js` -> 62/62 PASS; `npm run check` -> 179 arquivos JavaScript, zero lint; `npm run check:release` -> PASS, 303 arquivos, após regenerar o manifesto; `npm run check:public` -> PASS, 304 rastreados/303 listados. Revisão independente desta nova implementação ainda não executada.
- CI do SHA `1ac17392b5f0db5d896ea2193876460b5aa5b9e5`, run `49309357214`, concluiu SUCCESS (19/19 jobs).
- Revisão independente read-only do commit encontrou P3: no Unix, arquivo sem bit executável era apresentado como CLI instalado. Corrigi discovery para exigir `X_OK` em Unix e acrescentei cobertura para executável/não executável. Follow-up independente confirmou o P3 fechado e não encontrou issue concreta; não executou testes. A projeção MCP agora retorna somente o basename do executável e estado explícito `discovery_only`/`unsupported_until_adapter_verified`; o caminho absoluto não é exposto. O teste focal foi executado neste host Windows e exercitou `.cmd` e `.ps1`. A condição Unix `X_OK` está coberta pelo mesmo teste no código, mas requer execução do teste em Linux, ainda pendente.
- A ferramenta local AI Bridge relatou saúde `ok` e `execution_enabled=false`; inventário retornou 30 entradas (17 descobertas, 12 não encontradas, uma wrapper_rejected, zero executáveis). Ajuda de dez CLIs foi examinada sem prompts; versões/flags verificadas constam em `docs/CLI_DELEGATION_TRACEABILITY.md`. Estes dados não habilitam execução e não validam isolamento.
- A execução local anterior do `npm test` encerrou com exit code 1; a saída completa/contagem não foi preservada. Falhas observadas incluíram recuperação/leases e roteamento sob timeouts; causa não confirmada. Não tratar testes focais aprovados como aprovação da suíte completa.
- G03 segue `IN_PROGRESS`; requisitos pais não promovidos. CLI-01..05 permanecem `NOT_VERIFIED` até executar cenários com políticas e versões reais. O percentual funcional oficial continua `NOT_VERIFIED`; tracker provisório continua 0/54 aceitos, 23 parciais, 31 pendentes. Projeto `NOT_RELEASE_READY`.

## Broker ACP v1 de leitura e confirmação de cancelamento — 2026-12-14

- A sessão ACP anuncia `fs.readTextFile` somente com leitor configurado. `createAcpReadOnlyFileReader` falha antes da negociação se o backend nativo não estiver habilitado/abrir a raiz, prende uma raiz autorizada, valida contenção de caminho, traversal, UNC/URL e nomes protegidos, mascara padrões de segredo e aplica limites de byte/linhas. O peer limita chamadas de capability concorrentes. Escrita, terminal e métodos desconhecidos seguem negados.
- Corrigida a semântica do cancelamento de prompt: cancelar o request local removia a resposta tardia do agente, impossibilitando confirmar o cancelamento e reutilizar a sessão. Agora o cliente envia `session/cancel`, mantém o `session/prompt` pendente e só retorna estado `ready` quando chega `stopReason: "cancelled"`; sem resposta até o timeout, bloqueia novo prompt com estado `uncertain`.
- Revisão read-only independente anterior também questionou `stopReason` desconhecido como inválido; verificação do schema ACP v1 mostra que motivos futuros/customizados são preserváveis. O teste agora garante que um valor futuro passa sem ser convertido em sucesso/erro local inventado.
- EVIDENCE focal: `rtk node --test --test-concurrency=1 test/acp-jsonl-peer.test.js test/acp-session.test.js test/acp-process.test.js test/acp-readonly-filesystem.test.js` -> 33 PASS, 0 FAIL, 2 SKIP, exit 0. Os skips são a prova de árvore POSIX no host Windows e a integração de leitura quando addon nativo não está configurado. `rtk npm run test:contract` -> 49/49 PASS; `rtk npm run check` -> 189 arquivos JavaScript, lint 0, exit 0. Depois executar manifesto/release/public e CI no novo SHA.
- Duas revisões independentes read-only do diff estão em andamento. A matriz de requirements não foi promovida: backend nativo ACP e CLI real ainda não foram exercitados. Nenhuma CLI foi iniciada, não houve login/chamada a provedor e todo `agent_task_adapter` permanece `false`. G08, CLI-01..05 e progresso oficial continuam `NOT_VERIFIED`; release `NOT_RELEASE_READY`.

### Follow-up local — cancelamento, mascaramento e erro de sobrecarga

- Regressões novas da revisão independente foram corrigidas: `maskSecrets` agora cobre userinfo em URI/DSN; `AcpSession.close()` reporta `cancelConfirmed:false` quando não chega `stopReason: "cancelled"` e é seguro contra reentrada; `AcpProcessAgent.close()` ainda termina a árvore e devolve o estado da confirmação da sessão e da terminação da árvore.
- A rejeição de capability por sobrecarga usa `-32001` (slot ACP “Other”/erro server não definido), preservando `-32002` para recurso inexistente conforme o schema ACP. O protocolo não define um código específico de overload.
- Uma segunda revisão detectou que uma exceção de listener `close` podia interromper a limpeza. A rotina agora agenda cancelamento/aborto antes de emitir o evento, registra/rejeita o erro do listener depois da limpeza e o wrapper do processo ainda termina a árvore antes de devolver o erro.
- EVIDENCE após estas mudanças: `rtk node --test --test-concurrency=1 test/acp-session.test.js test/acp-process.test.js test/acp-jsonl-peer.test.js test/acp-readonly-filesystem.test.js` -> 41 PASS, 0 FAIL, 2 SKIP, exit 0; contrato e check executados antes da última correção de listener precisam ser repetidos.
- `rtk npm test` terminou com exit 1: 718 testes, 714 PASS, 2 FAIL, 1 CANCELLED, 2 SKIP. Falhas: (a) corrida de admissão entre processos ultrapassou seu timeout de 30 s; (b) teste Windows da árvore Git encontrou o arquivo sentinela de um filho após timeout. As duas falhas passaram quando executadas isoladamente (`test/audit-410-missions.test.js` e `test/workspace.test.js`), logo há instabilidade sob carga comprovada; a ausência do arquivo no teste isolado não resolve a semântica geral de árvore de processos no Windows. Aumentei somente o timeout da corrida de admissão para 90 s, sem alterar assertions. Uma segunda rodada `rtk npm test -- --test-concurrency=4` permaneceu mais de 15 min no worker de missões sem saída; foi interrompida e não é PASS nem FAIL conclusivo. O gate integral local permanece `PARTIAL/NOT_VERIFIED`.
- Revisões independentes estáticas dos reparos finais não encontraram bloqueadores. Gates repetidos no diff anterior ao ajuste do timeout: ACP focal 41/41 executados, 2 skips; contrato 49/49; `check` 189 arquivos/0 lint; `check:release` PASS (314 arquivos); `check:public` PASS (315 rastreados/314 listados); diff check PASS. O teste ACP integrado aparece verde dentro da suíte completa.
- Modelo/custo: inventário encontrou Gemini `gemini-3.1-flash-lite` e DeepSeek `deepseek-flash` configurados e previamente verificados, mas a estimativa retorna custo máximo `null` para ambos. Nenhuma chamada foi enviada, pois não há garantia de respeitar o teto autorizado de US$ 0,10; revisões locais não equivalem à revisão multimodelo solicitada anteriormente.
- Nenhum requisito-pai promovido. O addon nativo real segue `NOT_TESTED` nesta sessão; G08 e CLI-01..05 permanecem `NOT_VERIFIED`; `agent_task_adapter` segue `false`; progresso oficial `NOT_VERIFIED`; release `NOT_RELEASE_READY`.

## Checkpoint de continuidade — 2026-12-15

- Estado do código: branch `codex/goal-v3.1-g03`, SHA base `45cd1a59cbf042d518df993cc9dd62399422529d`; implementação da contenção de processos ACP no Windows está em progresso no working tree e ainda não foi publicada neste checkpoint.
- A suíte integral foi concluída no working tree: `npm test -- --test-concurrency=2` -> 755 testes, 745 PASS, 0 FAIL, 0 cancelados, 10 SKIP; duração 1.065.322 ms; exit 0. Este resultado confirma a suíte JavaScript local, mas não substitui teste real do addon Windows nem cobertura de CI no SHA final.
- Gates repetidos no estado atual: `npm run check` -> PASS, 192 arquivos JS/0 problemas; `npm run test:contract` -> PASS, 49/49; `cargo fmt --manifest-path native/workspace-napi/Cargo.toml -- --check` -> PASS; `cargo check --offline --locked --tests --manifest-path native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc` -> PASS; `npm run check:release` -> PASS, 320 arquivos; `npm run check:public` -> PASS, 321 rastreados/320 listados; `git diff --check` -> exit 0 (aviso de normalização CRLF/LF em `docs/ACP_AGENT_RUNTIME_ADR.md`).
- O teste integral reporta 10 skips sem discriminar suas causas no resumo capturado. O addon/launcher Windows ainda não foi executado em runtime neste host; não inferir que esses skips comprovem a integração nativa.
- A implementação ainda não foi revisada no diff integrado final nem submetida ao CI remoto no SHA final. Revisões independentes estáticas anteriores cobriram as correções de timeout/limpeza, mas não equivalem a homologação Windows real.
- As três rotas Gemini permanecem implementadas e separadas: `gemini_vertex` (ADC/OAuth via Vertex AI), `gemini` (Gemini Developer API com `GEMINI_API_KEY`) e `gemini-cli` (CLI isolada com chave API). O OAuth pessoal do Gemini CLI continua bloqueado por política upstream; chamadas reais Google seguem `NOT_VERIFIED`.
- Roll-up do GOAL não muda: 0/54 requisitos-pai aceitos, 23 parciais, 31 pendentes (denominador provisório); progresso oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

### Follow-up da revisão independente — shutdown do supervisor nativo

- Epicurus identificou risco médio de thread/handles presos por `rx.recv()` bloqueante quando o supervisor já tinha confirmado Job vazio e drenado stdout/stderr; `Drop` só marcava um AtomicBool, que não acordava o receptor.
- Correção aplicada: `ProcessControl::drop` define o sinal e tenta enfileirar `ControlCommand::Shutdown`; o caminho parked usa `recv_timeout(50ms)` para observar o sinal mesmo se a fila estiver cheia. Teste unitário Windows verifica que o descarte efetivamente acorda o receiver via comando, sem depender do atomic fallback. CI nativo Windows agora executa também a suíte unitária Rust do addon.
- Verificação após a correção: `cargo fmt --manifest-path native/workspace-napi/Cargo.toml -- --check` -> PASS; `cargo check --offline --locked --tests --manifest-path native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc` -> PASS. Tentativa de executar `cargo test --offline --locked ... --target x86_64-unknown-linux-gnu` -> FAIL antes da execução por linker `cc` indisponível; não é evidência de falha do código nem PASS dos testes. A execução de teste Windows real e a revisão independente de follow-up ainda estão pendentes.
- O smoke do pacote confirma `nativeRuntimePayloadIncluded=false`: o addon não é empacotado e este protótipo continua sem distribuição utilizável no npm. Não habilitar `agent_task_adapter`; G08/release continuam abertos.
- Limite de evidência do teste unitário: a revisão follow-up notou que a sinalização do receiver ocorre imediatamente antes de `recv_timeout`, sem instrumentação que prove o escalonador já o estacionou. O teste agora se chama `dropping_process_control_enqueues_shutdown_for_supervisor`; demonstra enfileiramento/recepção concorrente do `Shutdown`, não afirma determinismo sobre estado interno da thread. A correção de produção também tem timeout de 50 ms para observar o atomic se a fila estiver cheia. O runtime real e o resultado da nova execução Windows no CI são pendentes.

### Falhas do primeiro CI nativo e regressão multiplataforma — 2026-12-15

- Run `49460846450` no SHA `74f8ecfc085e0d457fb0ac642cfe7c46fba8176b` terminou `failure`. Os passos MSVC Build, Windows native supervisor unit test e workspace runtime smoke passaram. O smoke Job Object falhou porque o nome N-API `agent_process_abi_version` em Rust é exposto em JavaScript como `agentProcessAbiVersion`; corrigido o smoke para camelCase. A matriz Ubuntu Node 22 também revelou asserção de teste multiplataforma incorreta: em Linux, o guard de sistema operacional recusa antes da validação de caminho relativo; ajuste agora verifica `windows_job_process_unsupported_platform` para ambos caminhos em Unix e mantém `TypeError` para relativo em Windows.
- Verificação local após a correção do teste: teste focal Windows wrapper -> PASS 24/24 no Windows local; branch Unix validada por chamada direta com `process.platform` isolado para `linux` -> PASS. `npm run check` está rodando; novo SHA/CI ainda pendentes.

### Segundo ajuste do smoke Windows — resultado `Option::None`

Run `49461894632` avançou até a chamada nativa e revelou que o objeto JS `RootExitResult` omite `signal` quando Rust fornece `None` (resultado `{code:0}`). O wrapper validava somente `null`/string e rejeitaria uma saída válida. Corrigido: `waitRootExit` normaliza propriedade ausente para `signal:null`; o teste agora cobre esse contrato e o smoke nativo verifica código zero com sinal nulo ou ausente. Suíte focal pós-correção -> 28 PASS, 0 FAIL, 9 SKIP; os 9 skips são runtime Windows sem addon local/condições de SO. Novo CI e release manifest ainda pendentes.

### Terceiro smoke Windows — heartbeat descendente

Run `49462355942` falhou no requisito de que o heartbeat do filho continue aumentando depois que a raiz sai. Build, unit tests do supervisor e smoke de workspace passaram; o passo de contenção confirma que a raiz saiu, mas `ticks` não avançou. A evidência antiga não registrava se o PID ainda existia nem os valores de ticks; causa permanece `NOT_VERIFIED`. Fixture agora atualiza o mesmo arquivo diretamente, com polling resiliente por até 5 s; smoke reporta se o PID morreu ou se a contagem ficou parada, com diagnóstico. Tentativa de build MSVC local não iniciou por `link.exe` ausente; compilação e runtime nativos dependem do CI Windows. Revisão e CI para o diff diagnóstico pendentes.

### Causa da falha de heartbeat isolada — fixture Node no Windows

A fixture foi reproduzida localmente sem o addon nativo: Node raiz com filho `detached:false` terminou e o filho também encerrou (`ticks 0 -> 0`). Com `detached:true` mais `unref()` no filho, ele persistiu e atualizou ticks de 0 para 7 em 800 ms. A falha no run `49462875005` era comportamento da fixture/libuv ao encerrar a raiz, não evidência suficiente contra o Job Object do DZ23. Corrigi a fixture para desacoplar a vida do filho da raiz; o CI Windows do novo SHA é o primeiro teste de contenção integrado válido. A integração continua sem promoção até esse runtime passar.

## Checkpoint — prova do descendente Windows após revisão — 2026-12-15

- ABI do addon: o CI anterior mostrou a exportação JavaScript camelCase `agentProcessAbiVersion`; loader e testes locais foram alinhados. Commit `0f418ce` já está enviado e seu CI `49464388450` ainda precisa ser consultado até o estado terminal.
- Revisão independente encontrou que o smoke aceitava `activeProcesses: 0` sem confirmar a saída do PID descendente. Corrigi `native/workspace-napi/process-smoke.mjs`: após a confirmação do Job Object, aguarda até 5 s com `performance.now()` e exige `ESRCH` em `process.kill(pid, 0)`. Follow-up independente considerou a correção suficiente para o smoke; limite residual: PID pode ser reutilizado raramente antes da checagem. Revisores não executaram testes.
- Verificações locais antes da última alteração do smoke: ACP focal 28 PASS/0 FAIL/9 SKIP (addon Windows ausente); `npm run check` 192 arquivos/0 lint; `check:release` 320 arquivos PASS; `check:public` 321 rastreados/320 listados PASS. Após a última alteração, o manifesto foi regenerado, mas os gates de release/public precisam ser repetidos.
- Próximo: repetir lint, gates, diff check; revisar o diff; commit e push autorizados; acompanhar CI exato no novo SHA, incluindo `Prove Windows Job Object descendant containment` e os testes ACP em Node 22/24/26. Não promover requisito antes desses resultados.
- Gemini segue com três rotas de produto documentadas: Vertex ADC/OAuth, Developer API por chave, e CLI com chave. OAuth pessoal da CLI segue bloqueado pela nota oficial de termos e não pode ser apresentado como rota suportada.

Roll-up provisório: **0/54 aceitos, 23 parciais, 31 pendentes**; percentual oficial `NOT_VERIFIED`; `NOT_RELEASE_READY`.

CI run `49464388450` terminou `failure` no SHA `0f418cebd4b8fc50fdb4fe28d4fc3b3e1d7736a8`: o job nativo Windows (MSVC, supervisor, workspace smoke, heartbeat/cleanup) passou; os jobs de regressão ACP falharam em Node 22/24/26 após carregar o addon. O log mostrou `windows_job_process_native_error`, mas o adaptador havia descartado o código nativo específico; cinco testes ACP falharam em cada versão do Node. Adicionei instrumentação segura que mantém somente identificadores em formato uppercase underscore e converte qualquer valor arbitrário para `UNKNOWN`, com teste de regressão. Root cause permanece `NOT_VERIFIED` até novo CI expor o código fixo.

### CI `49465627915` e normalização do evento exit

- No SHA `72bb831dbae3feb894f025b74bb9acdd9ab100d0`, o job nativo Windows passou, inclusive o smoke que comprova que o PID descendente deixa de existir após a terminação. A matriz ACP falhou em Node 22/24/26.
- Os logs permanecem com erro genérico `Windows job process failed`, não com um dos códigos fixos do supervisor. A inspeção do contrato N-API e a reproducibilidade do teste identificaram a causa: `NativeEvent::Exit` também usa `Option::None` para `signal`, propriedade omitida no objeto JavaScript; `acceptNativeEvent` exigia que ela fosse explicitamente `null`. O handler agora normaliza `undefined` para `null` e a regressão focal cobre o resultado de `waitRootExit` e o evento callback.
- Validação local após a mudança: ACP/wrapper focal -> 29 PASS, 0 FAIL, 9 SKIP (sem addon Windows local); `npm run check` precisa terminar e os gates de manifesto/publicação precisam ser repetidos antes do commit.
- O run `49465627915` não valida essa correção posterior. Próximo gate é novo CI no SHA atualizado; verificar especificamente a matriz Windows e o smoke nativo.

### Validação estrita do exit code Windows

Follow-up independente do commit `b62d12c` confirmou que `signal: undefined` deve virar `null`, mas observou que `Number.isInteger` aceita valores incompatíveis com o tipo nativo `u32`. A validação de eventos `exit` e `waitRootExit` agora exige inteiro seguro entre 0 e `0xFFFFFFFF`; `null`, valores negativos, acima de DWORD e inteiros JS não seguros falham fechados. Regressão cobre os quatro limites nos dois caminhos. Verificação focal local após o ajuste -> 30 PASS, 0 FAIL, 9 SKIP (sem addon Windows); `npm run check` está em execução. O CI `49466670270` ainda testa o SHA anterior `b62d12c`; nova execução será necessária para o diff mais recente.

### Correção do contrato threadsafe function do napi-rs

A hipótese registrada acima de `signal: undefined` não explica, sozinha, as falhas ACP. A pilha do CI localizou a rejeição em `acceptNativeEvent` no teste, e a leitura da implementação instalada `napi` 3.17.0 confirmou: `.callee_handled::<true>()` prepõe `null` como primeiro argumento em callbacks bem-sucedidos, seguido do evento como segundo argumento (convenção `(error, event)`). O adaptador passava um callback de um argumento, portanto recebia `null` em vez do evento e falhava no guard de objeto. Corrigi a assinatura, converto falhas da callback para um identificador fixo sanitizado, alinhei o mock e ampliei o smoke nativo para exigir o evento `exit` da callback.

Run `49467018625` do SHA `c5ef025e4f2a78abb23e9ecb70ae3afef2e2b9af` terminou `failure` nos três jobs de Node Windows; esse commit ainda antecede a correção da assinatura callback. Smoke nativo de heartbeat e contenção passou no SHA anterior. Verificação local após a correção callback: teste ACP/wrapper focal -> 31 PASS, 0 FAIL, 9 SKIP; lint e gates de manifesto/publicação precisam ser concluídos para o próximo SHA. A hipótese anterior de sinal omitido foi preservada como correção defensiva de contrato, não como causa raiz destas falhas.

Revisão read-only do commit `244b560` não achou falhas no mapeamento `(erro, evento)`, mas apontou uma janela no smoke: a primeira checagem de `nativeEventError` ocorria antes de aguardar a callback `exit`. Repeti a verificação depois de receber `exit` e depois de `terminateAndWait`, cobrindo erros tardios na janela observada. Nenhum teste foi executado pelo revisor.

### Correção da lista de argumentos da callback N-API — 2026-12-15

Os runs `49468164495` (SHA `244b560`) e `49468400469` (SHA `05c9ea3`) falharam no smoke nativo: a callback observou `event.type` ausente (`observed invalid`). A inspeção de `napi-3.17.0` explicou o formato: `to_js_event(...).map(|event| (event,))` retorna um tuple Rust que `ToNapiValue` serializa como array JS `[event]`; junto ao erro nulo de `callee_handled`, o callback recebia `(null, [event])`, não `(null, event)`. Corrigi a conversão para `FnArgs { data: (event,) }`, o wrapper de argumentos individuais fornecido por napi-rs. Uma tentativa de retornar `Object` diretamente não compilou devido ao lifetime N-API; foi descartada, e o código atual mantém a conversão `Unknown` com uso imediato dentro da callback.

EVIDENCE local: `cargo fmt --manifest-path native/workspace-napi/Cargo.toml -- --check` -> PASS; `cargo check --offline --locked --tests --manifest-path native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc` -> PASS (checagem/cross-compilação, não build MSVC nem execução); teste Windows wrapper/ACP focal -> 31 PASS, 0 FAIL, 9 SKIP por addon ausente; `npm run check` -> 192 arquivos, 0 lint. A correção com `FnArgs` ainda não foi enviada nem executada em runtime Windows; o próximo CI é o teste decisivo.
