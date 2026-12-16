# ADR: usar ACP como protocolo de agentes CLI no DZ23

Status: PROPOSED — transporte, sessão ACP v1 e launcher de processo têm protótipos locais; sem CLI de provedor, sandbox ou runtime de agente aprovado
Data: 2026-12-14
Escopo: adaptadores de execução de agentes CLI para o GOAL V3.1/V3.2

## Contexto

O catálogo DZ23 detecta comandos locais, e os adapters em `src/cli-providers.js` executam respostas de texto numa pasta temporária. Eles não dão ao CLI acesso ao checkout, não gerenciam operações de agente e não constituem delegação real. O campo de descoberta declara `agent_task_adapter: false` até haver execução e política verificadas.

O [ACP v1](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v1/overview.mdx) oferece uma interface cliente-agente baseada em JSON-RPC 2.0, normalmente sobre stdio. O fluxo base inclui inicialização, autenticação quando requerida, criação de sessão, prompt, atualizações, cancelamento e fim da resposta. O agente pode solicitar ao cliente capacidades como leitura/escrita de arquivos e criação/encerramento de terminais; o cliente é responsável por administrar acesso a esses recursos.

O [registro ACP oficial](https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json) lista, entre outros, Gemini CLI, GitHub Copilot CLI, Cursor Agent, Kiro CLI, Kimi Code, Qwen Code, Mistral Vibe, Cline, OpenCode, Claude Agent ACP e Codex ACP. O registro muda independentemente do DZ23 e descreve distribuições/comandos; sua presença não prova instalação, autenticação, disponibilidade de inferência, identidade do binário nem isolamento. Não executar comandos, argumentos, URLs ou variáveis provenientes diretamente do registro remoto.

## Decisão proposta

1. Usar ACP como protocolo comum somente para agentes que tenham compatibilidade e modo de inicialização verificados para a versão, plataforma e distribuição instaladas. Manter adaptadores nativos versionados para CLIs sem ACP.
2. Manter discovery, `text_response_adapter`, suporte ACP, `agent_task_adapter`, autenticação e estado de isolamento como fatos independentes. A detecção nunca habilita execução.
3. Implementar um cliente ACP com JSON-RPC sobre stdio e handshake estrito. Não passar a linha de comando ACP como texto livre; cada entrada permitida usa executável e argv fixados no catálogo/revisão local.
4. Tratar toda saída do agente como dado não confiável. Rejeitar versões/protocolos/métodos desconhecidos. Nunca aceitar a solicitação de permissão do agente como consentimento do proprietário.
5. Aplicar perfis por operação, sem herança implícita:
   - `ANALYSIS_ONLY`: execução desabilitada; planejamento textual.
   - `READ_ONLY_REVIEW`: leitura somente de raiz autorizada; escritas e terminal negados.
   - `PATCH_PROPOSAL`: gravação somente numa cópia descartável isolada; sem integração no checkout original.
   - `ISOLATED_EXECUTION`: execução e rede conforme política explícita no sandbox, com limites.
   - `APPROVED_INTEGRATION`: promoção de patch exige autorização separada e evidência de validação.
6. Exigir um sandbox de sistema operacional comprovado para qualquer perfil que inicie um agente de código. O `cwd` temporário, worktree Git e prompts de “somente leitura” não são isolamento. Se a plataforma não conseguir aplicar o perfil, responder `UNSUPPORTED` sem iniciar o CLI.
7. Preferir checkout descartável sem secrets, com política de rede explícita e allowlist do endpoint do provedor. Não montar o diretório pessoal inteiro, socket Docker, SSH, credenciais de nuvem ou tokens do host no agente. A autenticação por sessão CLI permanece indisponível até um método de credencial isolado, revogável e aprovado ser demonstrado.
8. Não auto-instalar CLIs nem wrappers do registro. O proprietário instala separadamente o executável; o DZ23 detecta a instalação e verifica somente a identidade/versão por estratégia aprovada, sem executar candidatos desconhecidos durante discovery.

## Ameaças e controles obrigatórios

| Ameaça | Controle antes de habilitar tarefa |
|---|---|
| Binário homônimo no PATH / shadowing / troca entre validação e spawn | Executar somente runtime imutável protegido por identidade/digest verificados; incluir entrypoint, wrapper, interpretador e dependências carregadas no artefato fixado. Arquivo no PATH mutável ou cuja identidade de execução atômica não possa ser provada resulta em `UNSUPPORTED` |
| Prompt injection em arquivos ou resposta | Contexto como dado não confiável; ACP client valida cada request; nenhuma permissão concedida pelo conteúdo |
| Escrita fora do projeto isolado | API de filesystem limitada a raiz real/cópia temporária, sem seguir symlinks para fora |
| Comando ou terminal arbitrário | Terminal negado por padrão; se autorizado, executado dentro do sandbox com limite de comandos/tempo/recursos |
| Saída ou stream sem limites | Limites de bytes, mensagens, sessões, duração, fila e custo; término confirmado de toda árvore de processos |
| Exfiltração via rede | Egress negado por padrão; allowlist de provedor aplicada no sistema de rede, não no prompt |
| Vazamento de sessão/API | Sem HOME do proprietário; credencial curta e isolada quando suportada; nunca registrar args/env/stdin secretos |
| Resposta parcial ou cancelamento ignorado | `session/cancel` mais término da árvore de processos após deadline; status permanece incerto até término confirmado |
| Protocolo incompatível ou agente malformado | Version negotiation, schemas fechados, IDs correlacionados, timeouts, limites e encerramento seguro |

O ACP `session/request_permission` é um pedido do agente ao cliente, não prova de política imposta. A permissão efetiva permanece no broker de ferramentas do DZ23 e no sandbox de OS.

### Observação de sandbox Windows no host executor — 2026-12-15

Probe local com Codex CLI `0.172.0`, `windows.sandbox=mxc` e perfil `:workspace`: criei um arquivo-canário fora da raiz de trabalho e tentei lê-lo por um processo filho sandboxed. Resultado observado: `sandbox_exit=0`, `outside_marker_read=true`; o processo leu o marcador externo. Logo, esse perfil não prova confinamento de leitura do CLI ao checkout. Esta observação é sobre o sandbox do Codex CLI neste host, não sobre uma política de processo imposta pelo DZ23, e não habilita nenhum adapter. O teste não abriu arquivo de usuário nem continha segredo, e não fez geração/chamada de modelo. Mesmo que a escrita externa seja negada nesse perfil, um auditor poderia ler arquivos fora do projeto; portanto o perfil não satisfaz `READ_ONLY_REVIEW` sem uma fronteira adicional de leitura.

EVIDENCE: processo `cmd.exe /d /c type <arquivo-canário-aleatório>` lançado por `codex -c windows.sandbox=mxc sandbox --include-managed-config --permission-profile :workspace -C <raiz-do-checkout> -- ...`; exit code 0 e marcador lido. A conclusão limita-se ao binário/perfil/plataforma observados. Exigir novo enforcement e reteste de negação de leitura fora da raiz antes de iniciar CLIs reais no workspace.

## Fatias e critérios de aceite

### A — Transporte ACP sem acesso ao workspace

- Cliente stdio validado com fixture local controlada e protocolo oficial versionado.
- Testar handshake, JSON-RPC IDs, notifications, progress, resposta final, cancelamento, stderr, truncamento, timeout, saída inválida e morte do processo.
- Fixture não acessa provedores, arquivos do projeto ou rede.
- Nenhuma CLI de usuário fica marcada como executor por completar esta fatia.

### B — broker de capacidades sem terminal

- `READ_ONLY_REVIEW` só serve arquivos contidos na raiz autorizada e bloqueia escrita, terminal, symlink escape, path traversal, URLs e pedidos desconhecidos.
- `PATCH_PROPOSAL` só escreve numa cópia temporária; o checkout original conserva hash/dirty state.
- Evidência inclui testes de cross-platform e revisão de segurança independente.

### C — runtime isolado para um agente ACP

- Selecionar um CLI por decisão técnica após verificar seu protocolo, processo de autenticação e suporte ao sandbox em Windows/Linux/macOS alvo.
- Sandbox contém só CLI, workspace descartável e credencial específica, sem home, sockets ou segredos do host.
- Provar rede, filesystem, processo, memória, CPU, output, cancelamento e cleanup adversarialmente.
- Persistir `mission_id`, `task_id`, `job_id`, tentativa, runtime digest, sessão ACP, timestamps e estado antes de iniciar efeitos externos; vincular resultado/artefatos/hash e evidência de validação ao mesmo job. Depois de crash, detectar tentativa incerta e reconciliar efeitos antes de retomar/repetir; nunca disparar automaticamente um prompt novo quando o estado do agente/provedor não puder ser provado.
- Provar retomada após encerramento do DZ23 nas fronteiras antes/depois do spawn, envio de prompt, efeitos de arquivo, resposta ACP, armazenamento do resultado e integração do patch. Garantir cancelamento/timeout idempotentes e que retry conserva o mesmo plano/escopo.
- Verificar o digest do runtime imutável utilizado pelo sandbox, incluindo CLI ACP, wrapper, runtime de linguagem, dependências e configuração de inicialização; trocar o artefato entre verificação e execução deve ser impossível pela fronteira do OS. Se houver path do host gravável ou componente carregado sem identidade fixada, responder `UNSUPPORTED`.
- Teste ponta a ponta: host A → DZ23 → agente ACP B → patch isolado → testes allowlisted → patch/hash/result → integração somente em cópia com autorização.
- Só depois da evidência deste agente pode `agent_task_adapter` ser verdadeiro para aquela distribuição/plataforma/perfil. Não generalizar aprovação para outros agentes.

## Fora de escopo desta decisão

- Afirmar que todo CLI suporta ACP.
- Confiar em qualquer campo ou comando remoto do registry sem revisão local.
- Reusar a pasta pessoal do host como credential store do sandbox.
- Usar ACP como substituto de isolamento, autorização, auditoria, cancelamento ou política de rede.
- Promover patch, commit, push, merge ou deploy automaticamente.

## Situação presente

`src/acp-jsonl-peer.js` implementa transporte sobre streams JSONL UTF-8; `src/acp-session.js` implementa o ciclo local ACP v1; `src/acp-process.js` liga esses componentes a um processo filho local. O launcher usa caminho absoluto, argv sem shell, ambiente explícito, pipes separados, limites cumulativos de stdout/stderr e término da árvore de processos. A revisão independente encontrou um P2: `close()` podia pular a limpeza quando o processo raiz já havia saído. Agora `close()` solicita a terminação mesmo após a saída; POSIX sinaliza o grupo destacado. Limpeza de descendentes Windows após saída do processo raiz segue não comprovada sem Job Object, e erro de terminação não confirmado falha fechado. Os testes fixture iniciam Node local, completam handshake/sessão/prompt, confirmam stderr separado, limitam saída, exercitam falha de spawn e o caminho pós-saída do processo raiz. Isso completa apenas parte da fatia A: nenhum CLI de provedor ou modo ACP de distribuição instalada foi validado, não há sandbox de OS, broker de capacidades, autenticação isolada, crash recovery ou confirmação de cancelamento remoto. O launcher não está ligado a MCP tool de execução. Nenhum `agent_task_adapter` foi habilitado.

EVIDENCE: `node --test test/acp-jsonl-peer.test.js` -> PASS 11/11 nesta árvore local, incluindo regressões para cancelamento repetido e resposta atrasada, rajada normal num evento de dados, frame fragmentado, backpressure real e fechamento do stream antes de `drain`. Revisão read-only independente encontrou seis problemas em quatro passes (IDs de cancelamento sem limite, saída recebida sem limite, falso fechamento de rajada, cópia quadrática de fragmentos, late response após rollover e promessa pendente quando o stream fecha sob backpressure); todos foram corrigidos com teste focal. A revisão final confirmou que esses achados estão fechados e não encontrou P1/P2 adicionais no transporte. `npm run check` -> sintaxe de 181 arquivos JavaScript, lint 0 problemas. `npm run check:release` e `npm run check:public` -> PASS. `npm test` foi interrompido após falhas locais em testes não ACP sob carga: um teste de swarm excedeu 60,55 s e um teste de limite de transições falhou após 232,14 s; outra rodada anterior também mostrou deadlines nos testes de missão, dois dos quais passaram em execução isolada após aumentar o deadline configurado apenas no teste para 60 s. A suíte local está `FAIL/INCOMPLETE`, não PASS. Entretanto, CI do SHA exato `ad8a07e27a3ac630f0d001f03c4e7906d4e871fc`, run `49337018470`, concluiu SUCCESS 19/19 jobs em 2026-12-14, incluindo matriz de testes, cobertura, contratos MCP, Windows nativo, release e arquivos públicos. O run anterior no SHA `d28b0590f12d83c8e8d5184b1ecf871d493add6d`, `49328203300`, havia falhado por hash de manifesto desatualizado e foi substituído pela evidência verde do commit atual.

A aprovação deste ADR, a escolha do primeiro agente, a conclusão da fatia A, o runtime seguro das fatias B/C e os gates G08 continuam pendentes. Este documento é uma proposta em evolução, e a implementação local descrita acima não prova execução de subagente.

### Negação de permissões ACP v1

Pedidos `session/request_permission` são tratados como negação segura: durante um prompt ativo, o cliente primeiro envia `session/cancel` e só depois responde com o resultado ACP v1 `{outcome:{outcome:"cancelled"}}`. Não concede opção de ferramenta. Se a entrega de cancelamento falhar, não envia resultado de permissão e marca a sessão `uncertain`. A sessão só retorna a `ready` quando chega a resposta terminal do prompt confirmando `stopReason: "cancelled"`; isso reconcilia o estado remoto. Se essa resposta não chegar, o timeout preserva `uncertain`. Fora de um prompt ativo ou para outro `sessionId`, rejeita os parâmetros e não declara cancelamento.

EVIDENCE: `node --test test/acp-jsonl-peer.test.js test/acp-session.test.js test/acp-process.test.js test/acp-readonly-filesystem.test.js` -> 52 testes, 40 PASS, 0 FAIL, 12 SKIP, exit 0. Os skips são integrações dependentes do addon nativo Windows/POSIX indisponíveis neste host. `npm run check` -> sintaxe de 192 arquivos JavaScript, lint 0 problemas. Revisão independente read-only examinou a diff e não encontrou outro defeito concreto; observou que o estado `uncertain` do teste de falha é transitório. A sequência do teste confirma que ele permanece incerto até a resposta terminal ACP chegar, e só então volta a `ready`. Não houve teste com CLI ACP real para `session/request_permission`; o teste é de protocolo com fixture local. Fonte: [ACP v1 tool calls](https://agentclientprotocol.com/protocol/v1/tool-calls#requesting-permission) e [schema v1](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/schema/v1/schema.json).

### Protótipo local do ciclo de sessão ACP v1

`src/acp-session.js` adiciona inicialização ACP v1 estrita, criação de sessão com `cwd` absoluto e `mcpServers: []`, encaminhamento de `session/update`, prompt de texto e envio de `session/cancel` ao abortar/expirar. Negociação de outra versão falha fechada. `auth_required` é exposto explicitamente sem fingir autenticação. Fechamento aborta operações locais pendentes e mantém o estado terminal; resultado ambíguo de prompt ou `session/new` fica `uncertain`, bloqueando tentativas repetidas. ACP define `session/new` e a resposta `sessionId` no [guia oficial de sessões](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v1/session-setup.mdx), além da negociação no [guia oficial de inicialização](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v1/initialization.mdx) e cancelamento no [guia de prompt/cancelamento](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v1/prompt-turn.mdx).

EVIDENCE local: `node --test test/acp-process.test.js test/acp-session.test.js test/acp-jsonl-peer.test.js` -> PASS 26, FAIL 0, SKIP 1 (teste POSIX de descendente, skipped no Windows); saída local exit 0. Quatro testes do launcher usam subprocessos Node controlados, sem CLI de provedor ou rede. O teste do processo pós-saída confirma que `close()` ainda solicita terminação; a prova POSIX de grupo não executa neste host Windows. Sem Job Object, o encerramento de descendente Windows após saída do root permanece `NOT_VERIFIED` e pode retornar `acp_process_tree_kill_unconfirmed`. O launcher não prova isolamento de workspace, credenciais, rede, terminal, crash recovery, confirmação remota de cancelamento ou compatibilidade de distribuição. Essa camada não habilita `agent_task_adapter`. A revisão independente do follow-up e CI do SHA que contém o launcher estão pendentes.

### Protótipo do broker ACP v1 de leitura do workspace

`AcpSession` agora anuncia `clientCapabilities.fs.readTextFile` somente quando recebe um leitor configurado e o peer consegue responder a requests do agente. As chamadas `fs/read_text_file` exigem o `sessionId` ativo e caminho absoluto, passam apenas linha/limite validados, e erros do workspace são sanitizados antes da resposta JSON-RPC. `fs/write_text_file`, terminal e métodos desconhecidos continuam sem capability. O peer limita a 32 requests de capability pendentes e recusa os excedentes.

`createAcpReadOnlyFileReader` resolve e abre uma única raiz autorizada com o backend nativo handle-relative antes de retornar o callback; com o backend JavaScript ou addon ausente, a criação falha e a capability não pode ser anunciada. O leitor restringe caminho à raiz selecionada, bloqueia traversal/UNC/URLs e nomes protegidos, usa o limite de bytes, mascara padrões de segredo e limita a quantidade de linhas. Isso é somente o broker da API ACP: ainda não impede um processo filho host-native de ler diretamente outros caminhos. Por isso o caller precisa aplicar isolamento do SO antes de iniciar agente não confiável, e o helper não está conectado a uma ferramenta MCP de execução.

A revisão independente estática identificou que o cancelamento anterior removia localmente o request `session/prompt` antes de observar a resposta ACP. Corrigido: o abort envia `session/cancel`, mantém o prompt pendente e só informa cancelamento confirmado quando recebe `stopReason: "cancelled"`; nesse caso, a sessão volta a `ready` e aceita outro prompt. Sem resposta até o timeout, a sessão permanece `uncertain`. A revisão também questionou stop reasons desconhecidos; a especificação/schema ACP v1 permite valores futuros/customizados, então o cliente os preserva e não deve inventar enumeração fechada.

EVIDENCE local nesta árvore de trabalho: `rtk node --test --test-concurrency=1 test/acp-jsonl-peer.test.js test/acp-session.test.js test/acp-process.test.js test/acp-readonly-filesystem.test.js` -> 41 PASS, 0 FAIL, 2 SKIP, exit 0. Foram exercitados cancelamento confirmado e não confirmado, fechamento reentrante e falha de listener, timeout com escrita bloqueada, término de árvore, mascaramento de credenciais URI/DSN, capability read-only, sessão incorreta, sanitização de erro, limite de requests e validação de path. Os skips são a prova POSIX de descendentes e leitura contra addon nativo não configurado. Revisões independentes localizaram exposição heurística de DSN, falta de relato de cancelamento não confirmado, close reentrante, exceção de listener interrompendo cleanup e uso semântico indevido de -32002; correções locais adicionam mascaramento de userinfo, estado explícito de confirmação, promessa idempotente, preservação do erro após a limpeza e uso do código genérico ACP -32001 para sobrecarga (ACP define -32002 como recurso não encontrado, sem código específico de overload). A revisão independente final após estas correções ainda está pendente. A leitura contra addon nativo real permanece `NOT_TESTED` aqui. Ainda sem CLI de provedor, autenticação, runtime isolado, ferramenta MCP executora, recovery, ou teste real de compatibilidade ACP; todos `agent_task_adapter` continuam `false`.

### Protótipo local — contenção ACP com Job Object no Windows

O launcher ACP em Windows agora falha fechado sem o addon nativo N-API e rejeita `spawnProcess` fornecido pelo chamador, evitando um caminho de teste/injeção que contornaria o Job Object. O addon cria o processo já associado ao Job Object e o wrapper JS só declara término confirmado após a resposta nativa comprovar zero processos ativos. Os testes Windows na matriz da CI compilam e carregam o addon em cada job Windows antes de `npm test`; a suíte falha se `GITHUB_ACTIONS=true` e o caminho do addon não estiver configurado. Em desenvolvimento local sem o addon, somente cenários que exigem esse runtime são `SKIP`, com motivo explícito.

`cancelStartupAndWait()` usa um único prazo para reconciliação do startup, terminação e descarte; timeout retorna `windows_job_process_start_unreconciled`, nunca confirmação de ausência de processo. Um cancelamento pendente é propagado ao wrapper: se o início nativo concluir depois, o handle é anexado, os eventos pendentes são drenados e o Job é terminado/confirmado antes de qualquer evento `spawn`. Limpeza incerta aciona até três retries limitados em segundo plano. O handle nativo não é descartado enquanto processos ativos não forem confirmados em zero. Se a chamada síncrona Win32 `CreateProcessW` ficar bloqueada por tempo indeterminado, não há confirmação de limpeza até ela retornar; o chamador recebe estado incerto dentro do seu limite, e não se promete que a syscall ou a reconciliação nativa tenham prazo rígido.

EVIDENCE local em 2026-12-15: `node --test test/acp-process.test.js test/windows-job-process.test.js` -> 27 PASS, 0 FAIL, 9 SKIP; os skips incluem cenários ACP que precisam do addon Windows ausente localmente, testes de injeção proibidos em Windows e prova POSIX. Novos testes de wrapper comprovam cancelamento antes de `spawn`, resposta limitada com estado incerto, término de uma inicialização tardia, retries e retenção de handles quando a limpeza não é confirmada. `npm run check` -> 192 arquivos JavaScript, 0 lint; repetido após as últimas alterações em 2026-12-15. `cargo fmt --manifest-path native/workspace-napi/Cargo.toml -- --check` e `cargo check --offline --locked --tests --manifest-path native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc` -> PASS (checagem/formatação; não executa o addon). Revisões independentes estáticas confirmaram que o CI atual compila o addon por job Windows, que o helper não copia o ambiente inteiro e que os overrides ACP são rejeitados; uma revisão adversarial posterior identificou que o limite inicial não cobria terminação/descarte pós-startup, agora tratado com um prazo único e retries limitados. Execução nativa Windows, deadline sob chamada Win32 realmente bloqueada e CI do SHA final permanecem `NOT_VERIFIED`.

Atualização de estado em 2026-12-16: a afirmação anterior de que o addon não era distribuído no npm ficou desatualizada. O pacote agora inclui prebuilds configurados somente para `win32-x64` e `linux-x64`; o smoke instala o tarball, resolve e carrega o addon empacotado e, no Windows, inicia uma fixture ACP local que conclui `initialize` e `session/new`, depois confirma o término pelo Job Object auto-descoberto. Isso verifica a cadeia de distribuição/launcher/protocolo contra uma fixture quando o smoke roda com um artefato nativo real; não comprova compatibilidade com um CLI ACP de provedor real. O launcher ainda não está ligado a uma ferramenta MCP de execução de tarefa, não há acesso de agente a workspace e nenhum `agent_task_adapter` foi habilitado; o perfil executável continua incompleto e G08/release permanecem abertos. macOS e arquiteturas ARM não têm prebuild configurado nem suporte alegado.

### Revisão independente do descarte do supervisor — 2026-12-15

A revisão estática encontrou vazamento de thread/handles quando o supervisor ficava em `recv()` indefinido depois da saída da raiz e drenagem dos streams. Corrigido com `ControlCommand::Shutdown` emitido no `Drop` de `ProcessControl` e espera `recv_timeout(50ms)` como fallback caso a fila limitada não aceite o comando. Adicionado teste unitário Windows que prova o wakeup enfileirado; a CI Windows agora executa `cargo test --locked --manifest-path native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc` antes do smoke nativo. Regressão cross-target de compilação: `cargo check --offline --locked --tests --manifest-path native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc` -> PASS; `cargo fmt --manifest-path native/workspace-napi/Cargo.toml -- --check` -> PASS. O teste Rust executável local no alvo Linux não iniciou: falhou no linker ausente `cc` (ambiente, exit 1); a prova do teste Windows permanece aguardando execução no CI remoto. Follow-up independente da correção ainda pendente.
- Revisão estática de follow-up (Russell/Newton) confirmou que a rota de produção tem wake command e fallback `recv_timeout`; apontou que um teste unitário não pode provar deterministicamente, só pela sinalização prévia, que a thread já entrou no wait. O teste foi renomeado para afirmar o que realmente comprova: entrega do comando `Shutdown` a um receptor concorrente; não declarar como teste determinístico de processo/thread parked. Runtime nativo no Windows continua aguardando CI.

### CI do SHA 74f8ecf — falhas observadas e correção

O workflow `Validate source`, run `49460846450`, SHA `74f8ecfc085e0d457fb0ac642cfe7c46fba8176b`, falhou em dois pontos confirmados: (1) o smoke Windows procurava `agent_process_abi_version`, mas napi-rs expõe a função como `agentProcessAbiVersion` em JS; a assertion foi corrigida para camelCase; (2) Ubuntu Node 22 falhou em `loads no native addon except on Windows...`, pois o teste esperava validação de path relativo antes do guard de plataforma, enquanto a implementação fail-closed retorna `windows_job_process_unsupported_platform`; teste ajustado para a semântica correta em Unix. Os demais passos nativos observados no run passaram: build MSVC, testes unitários Windows do supervisor e smoke de workspace. Run terminou `failure`; a correção ainda não foi enviada no momento deste registro.

### CI do SHA 2f6542d — contrato N-API de resultado sem sinal

O run `49461894632` confirmou que o smoke passou pela carga do addon e pela inicialização, mas falhou no primeiro `waitRootExit`: napi-rs serializa `Option::None` omitindo a propriedade JS `signal`, produzindo `{code: 0}`. O wrapper estava exigindo `signal === null | string`, logo também rejeitaria este retorno real. Correção aplicada: wrapper normaliza `undefined` para `null` e teste de regressão cobre o formato nativo; smoke verifica `code === 0` e sinal nulo/ausente. Reexecução focal do ACP + wrapper Windows no host local -> 28 PASS, 0 FAIL, 9 SKIP; o smoke Windows real do SHA corretivo está pendente.

### CI do SHA 0940456 — heartbeat da descendente

O run `49462355942` passou pelo resultado `RootExitResult` normalizado, build MSVC, testes nativos e smoke do workspace, mas falhou porque `ticks` não avançou no marcador da descendente depois da saída da raiz. A evidência disponível não discrimina se o processo morreu ou se a publicação do heartbeat falhou: a assertion anterior não capturava `process.kill` nem ticks atuais. A fixture foi alterada para escrever o JSON diretamente (o leitor tolera JSON parcial e tenta novamente), o smoke agora aguarda até 5 s, verifica explicitamente a existência do PID e inclui PID/ticks no erro. Motivo raiz permanece `NOT_VERIFIED` até novo runtime Windows. Build local MSVC não executável: `link.exe` ausente; CI é o ambiente de runtime disponível.

Diagnóstico adicional do heartbeat: a fixture isolada foi executada no Windows local sem qualquer addon/Job Object do DZ23. O Node raiz saía com código 0 e o filho também morria com `detached:false` (`ticks 0 -> 0`); ao iniciar o filho com `detached:true` e `unref()`, ele permaneceu ativo e atualizou de 0 para 7 ticks em 800 ms. Portanto, a falha do run `49462875005` não demonstra falha da contenção nativa: a própria fixture fazia o libuv encerrar o filho quando a raiz terminava. A fixture agora desanexa a descendente, preservando a associação ao Job Object do processo-raiz no desenho de teste; o smoke CI real ainda precisa confirmar a semântica de membership e cleanup.

Revisão independente do smoke observou que `activeProcesses: 0` não provava, isoladamente, o término do PID descendente. O smoke agora aguarda até 5 s, usando `performance.now()`, e exige que `process.kill(pid, 0)` retorne `ESRCH` depois da terminação confirmada; `EPERM` permanece tratado como processo vivo. A revisão de acompanhamento não encontrou defeito material; registrou como limite a rara possibilidade de reutilização do PID antes da checagem. O runtime Windows integrado e esta asserção aguardam CI no SHA atualizado.
