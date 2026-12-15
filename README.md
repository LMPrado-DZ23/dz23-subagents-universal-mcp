# DZ23 Subagents Universal MCP

[![CI](https://github.com/LMPrado-DZ23/dz23-subagents-universal-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/LMPrado-DZ23/dz23-subagents-universal-mcp/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@dz23/subagents-universal-mcp.svg)](https://www.npmjs.com/package/@dz23/subagents-universal-mcp)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](package.json)

**Um projeto. Vários modelos. Uma memória compartilhada.**

Roteador MCP self-hosted para delegar tarefas de texto/código a modelos de IA,
coordenar especialistas em paralelo e guardar o estado explícito de cada missão.
**v4.4.1 · MIT · prévia de engenharia · Node.js 22+ · sem dependências npm de runtime.**

[English](README.en.md) · **[Começar em 60 s](docs/QUICKSTART_60S.md)** · [Instalação](docs/INSTALL_ANY_HARNESS.md) · [Ferramentas](docs/TOOLS.md) · [Operação](docs/OPERATIONS.md) · [Arquitetura](docs/ARCHITECTURE.md) · [Provedores](docs/PROVIDER_ARCHITECTURE.md) · [Segurança](SECURITY.md) · [Validação](docs/VALIDATION.md)

## Para que serve

Claude pode registrar uma missão; Codex, Hermes ou outro cliente pode consultar
esse registro e continuar o trabalho. Para isso, ambos precisam usar **a mesma
instância de memória**, `project_id` e `mission_id`. A memória não vem automaticamente
da conversa privada do harness: ele deve enviar os fatos, decisões e checkpoints.

Se uma chamada ao provider falhar, o roteador classifica o erro, repete apenas falhas
temporárias e tenta o próximo alvo elegível com o estado persistido da missão. Não há
recuperação de pensamentos internos, tokens não recebidos ou efeitos externos não registrados.

Os subagentes são **chamadas independentes de modelo com papéis especializados**, não
processos com terminal, navegador ou acesso ao repositório. Eles produzem texto/código;
o harness aplica patches, executa testes e revisa os resultados sob as próprias permissões.

## O fluxo

```text
Claude / Codex / Hermes / cliente MCP
                 |
     stdio (local) ou HTTP autenticado
                 |
  validação de schema · escopos · rate limit · request_id
                 |
     roteador · orçamento · retry/failover · diversidade
          |                          |
   memória versionada           pool de modelos
   estado / journal / uso       architect / backend / frontend
   checkpoints / contexto       security / QA / devops / reviewer
          |                          |
          +------ resposta e handoff ------+
                       |
           o harness aplica e verifica
```

## O que existe hoje

| Área | Implementado nesta versão |
| --- | --- |
| MCP | 24 ferramentas (11 da 4.0.0 + 13 novas); `server/discover`; modo moderno 2026-07-28 stateless por request; modos legados 2025-11-25 e 2025-06-18 via `initialize`; cache hints; resources e prompts; `outputSchema` nas tools estruturadas; erros JSON-RPC padronizados |
| Projeto e missões | Leitura segura de pastas permitidas e Git somente leitura; contexto anexado com máscara de segredos; missões assíncronas e em grafo; travas entre harnesses; log de auditoria |
| Roteamento | A MCP escolhe o modelo: faixa de custo primeiro e, dentro dela, o de melhor histórico para o tipo de tarefa; `routing_explain` e `cost_estimate` |
| Rotas de conta e CLI 4.3.0 | CLIs oficiais e gateways selecionados podem entrar na faixa `account`; `account_status` mostra o estado observado (opt-in por `DZ23_ACCOUNT_PROVIDERS`). Exceção Gemini: o Gemini CLI só é habilitado com `GEMINI_API_KEY`, usa a Developer API e não é uma rota OAuth de assinatura nem de custo zero. OAuth Google Cloud/Vertex e Developer API são providers Gemini separados. |
| Operação 4.2.0 | Painel local somente leitura (`dashboard`); validação de patch em cópia isolada (`patch_validate`, desligada por padrão) |
| Transporte | stdio; HTTP JSON opcional (desligado por padrão), sem SSE/sessões/OAuth. HTTP é token-based; OAuth 2.1/OIDC (spec 2026-07-28) não está implementado — para enterprise, use um gateway autenticado na frente do servidor |
| Segurança HTTP | Token por variável ou arquivo, escopos por token, Host/Origin, rate limit e limites por processo |
| Delegação | OpenAI-compatible e Anthropic Messages; ledger por chamada; efeitos ambíguos bloqueiam retry/failover; retry exige prova explícita do adapter |
| Roteamento | `first`, `round_robin`, diversidade de provider/modelo, custo e latência, com diversidade observada |
| Consenso | Revisores em alvos distintos e síntese heurística rotulada como não verificada |
| Custos | Limites de tokens, chamadas e custo por chamada/missão/projeto/dia; preços só por tabela explícita |
| Providers | Inventário com flags de configuração, catálogo e inferência verificada; `verify_model` |
| Memória | Schema versionado, integridade, locks com dono, journal com sequência, contexto em camadas, reparo |
| Operação | Logs JSONL redigidos, métricas de processo, CLI (`doctor`, `providers`, `missions`, `memory repair`...) |

**Não entregue esta prévia como um SaaS multitenant ou como execução autônoma
completa de projetos.** Limites, contadores e orçamento são por processo. Veja
[Arquitetura](docs/ARCHITECTURE.md). O nome Universal descreve o objetivo de portabilidade;
não é certificação de compatibilidade com todos os hosts.

## Começar no computador

Clone o repositório e, na pasta do projeto:

```bash
node --version
npm run check
npm test
node scripts/install-harness.mjs all
node src/index.js doctor
```

Não é necessário `npm install`: o código usa apenas módulos nativos do Node.js 22+.
O pacote não declara `private: true` e configura publicação pública no npm; a existência e o acesso ao pacote no registry precisam ser verificados separadamente.

**Linux/macOS:** `bash scripts/install-local.sh` cria `.env` se ausente, preserva uma
configuração existente, executa a regressão e gera snippets.

**Windows (PowerShell):** `powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1`
realiza as mesmas etapas.

**Já tem 2.2.x ou 3.0.0 instalado?** Siga o [roteiro de atualização](docs/OPERATIONS.md#atualizando-de-22x300-para-400):
levantar o ambiente e o diretório de estado de cada harness, backup completo, pasta nova, revisão do
`.env`, `config validate`/`doctor` e substituição das entradas nos harnesses.

O repositório contém **somente `.env.example`**, com todos os provedores cadastrados (chave vazia) e
todas as variáveis suportadas: copie para `.env` e preencha só as chaves que tiver. O processo lê o
`.env` da instalação, não o do projeto do harness. Exemplo inicial com um servidor local que você
precisa iniciar:

```env
DZ23_ROTATION=custom:qwen3-coder
CUSTOM_BASE_URL=http://127.0.0.1:11434/v1
CUSTOM_MODEL=qwen3-coder
DZ23_ALLOW_PAID=false
```

Para nuvem: configure a chave em privado, rode `discover_models`, confirme com
`verify_model` (`confirm_billable: true`) e só então acrescente `provider:model` à rotação.

### Configurar Gemini: três caminhos independentes

Escolha o bloco correspondente ao seu método de autenticação. Configure os valores no `.env` da
instalação; não use uma chave real em exemplos, issues ou no Git. Substitua `SEU_MODELO` por um
identificador de modelo disponível na sua conta. As três rotas são classificadas como `mixed`:
com `DZ23_ALLOW_PAID=false`, só ficam elegíveis se o modelo exato estiver em `DZ23_FREE_MODELS`
e for realmente gratuito para sua conta; do contrário, habilite uso pago conscientemente.

**1. Google Cloud ADC/OAuth com Vertex AI (`gemini_vertex`)** — autentique o ambiente do servidor
com Application Default Credentials do Google Cloud e informe projeto, região e modelo. Não requer
`GEMINI_API_KEY`:

```env
DZ23_GEMINI_VERTEX_PROJECT_ID=meu-projeto-google
DZ23_GEMINI_VERTEX_LOCATION=global
DZ23_GEMINI_VERTEX_MODEL=SEU_MODELO
DZ23_ROTATION=gemini_vertex:SEU_MODELO
```

**2. Gemini Developer API (`gemini`)** — use uma chave da Gemini Developer API:

```env
GEMINI_API_KEY=sua-chave-da-developer-api
DZ23_GEMINI_MODEL=SEU_MODELO
DZ23_ROTATION=gemini:SEU_MODELO
```

**3. Gemini CLI oficial (`gemini-cli`) com chave explícita** — instale o Gemini CLI oficial e
forneça a chave da Developer API. A rota CLI fica opt-in e é habilitada por `DZ23_ACCOUNT_PROVIDERS`:

```env
GEMINI_API_KEY=sua-chave-da-developer-api
DZ23_ACCOUNT_PROVIDERS=gemini-cli
DZ23_CLI_GEMINI_PATH=
DZ23_ROTATION=gemini-cli:SEU_MODELO
```

Deixe `DZ23_CLI_GEMINI_PATH` vazio para descoberta automática pelo `PATH`; preencha-o somente se
precisar indicar o executável instalado em outro local. O modo `gemini-cli` usa a Developer API e
pode gerar cobrança por uso. O login OAuth pessoal do Gemini CLI não pode ser usado por esta
integração de terceiros, conforme a política do Gemini CLI; para OAuth Google Cloud, use
`gemini_vertex`.

Você pode configurar uma, duas ou as três rotas ao mesmo tempo. Para fallback, liste os alvos em
`DZ23_ROTATION`, separados por vírgula, com o modelo de cada rota. `DZ23_ROUTING_POLICY=free-first`
(padrão) pode reordenar alvos por faixa de custo; use `DZ23_ROUTING_POLICY=rotation-order` para
respeitar a ordem listada. O DZ23 mantém o método de autenticação próprio de cada alvo e não converte
OAuth em API automaticamente; após uma falha, pode tentar outro alvo que você configurou, conforme
a política de roteamento e as regras de retry/failover.

### Qualquer API, sem editar código

Provedor fora do catálogo entra pelo próprio `.env` — qualquer endpoint compatível com OpenAI
ou Anthropic:

```env
DZ23_PROVIDERS=minhaapi
DZ23_MINHAAPI_BASE_URL=https://api.exemplo.com/v1
DZ23_MINHAAPI_API_KEY=sk-...
DZ23_MINHAAPI_MODEL=modelo-padrao
DZ23_MINHAAPI_PROTOCOL=openai     # ou anthropic
DZ23_MINHAAPI_TIER=mixed          # paid | low-cost | mixed | free-tier | local
DZ23_ROTATION=minhaapi:modelo-padrao
```

Dá para declarar quantos quiser (`DZ23_PROVIDERS=a,b,c`), cada um com seu protocolo, tier e modelo.
`TIER=local` dispensa chave e aceita HTTP em loopback/rede privada. Detalhes e exemplos em
[docs/PROVIDERS_QUALQUER_API.md](docs/PROVIDERS_QUALQUER_API.md).


## Custos e orçamento

`free-first` apenas ordena categorias. `DZ23_ALLOW_PAID=false` bloqueia `paid` e `low-cost`,
inclusive alvos explícitos e, sem `DZ23_ROTATION`, modelos que não sejam o padrão do provider.
Também bloqueia `mixed` (OpenRouter, Gemini, Mistral, Together, Ollama cloud e outros que cobram
alguns modelos), exceto `provider:modelo` listados em `DZ23_FREE_MODELS` ou modelos `:free` do
OpenRouter: declare ali só modelos realmente gratuitos na sua conta. Modelos `:cloud` servidos por um
Ollama local também contam como `mixed`, e `free-tier` pode cobrar acima da cota grátis. `doctor`
mostra cada alvo como `eligible` ou `skipped(motivo)`.
Para limitar gasto, defina uma tabela de preços (`DZ23_PRICES_FILE`) e um teto agregado como
`DZ23_MAX_DAILY_COST_USD`, `DZ23_MAX_MISSION_COST_USD` ou `DZ23_MAX_PROJECT_COST_USD`; alvos
potencialmente faturáveis sem preço conhecido ou teto agregado são negados antes do envio.
`DZ23_COST_POLICY` usa `deny_unknown_cost` por padrão; `allow_unknown_cost` não contorna essa proteção.
O orçamento é verificado antes de cada chamada, inclusive retries, revisores e `health_check`.
`health_check` e `verify_model` exigem `confirm_billable: true`.
Preços nunca são inventados: sem tabela, o custo aparece como `unknown`. Configure também
limites de gasto no fornecedor. Detalhes em [Operação](docs/OPERATIONS.md#orçamento).

## Conectar o harness

`node scripts/install-harness.mjs all` gera **snippets para revisão**, sem editar
as configurações existentes de Claude/Codex:

```text
config/generated/claude_code_add_command.txt
config/generated/codex_config.snippet.toml
config/generated/claude_desktop_config.snippet.json
```

- **Claude Code**: rode o comando de `claude_code_add_command.txt`
  (`claude mcp add -s user dz23-subagents -- ...`) e confira com `claude mcp get dz23-subagents`.
- **Codex**: substitua a tabela `[mcp_servers.dz23-subagents]` de `~/.codex/config.toml` pelo snippet,
  que inclui `startup_timeout_sec = 30` e `tool_timeout_sec = 900`; nunca crie uma segunda tabela.
- Hermes e outros clientes precisam mapear `command`, `args` e transporte stdio ao próprio formato.

Ao atualizar, substitua a entrada existente em cada harness; não mantenha duas.
[Guia completo](docs/INSTALL_ANY_HARNESS.md) · [Prompt para o harness](HERMES_SELF_INSTALL_PROMPT.txt)

## CLI operacional

```bash
node src/index.js doctor --json
node src/index.js config validate
node src/index.js providers
node src/index.js missions list
node src/index.js memory repair
node src/index.js memory backup --directory /path/to/backup-volume
node src/index.js memory restore --input /path/to/backup.json --destination /path/to/restored-state --yes
node src/index.js health --yes
```

Nenhum comando imprime segredos; `health` exige `--yes` porque pode cobrar e
`memory repair --apply` exige `--yes`. Códigos de saída: 0, 1, 2 e 78.
Backup grava uma cópia portátil sem sobrescrita; restore exige `--yes` e cria
uma pasta nova sem trocar automaticamente o estado ativo. Consulte
[`docs/OPERATIONS.md`](docs/OPERATIONS.md) para limites e configuração de cadência.

## Exemplo de uso pela IA

> Use o MCP dz23-subagents. Registre o projeto `minha-app` e a missão `m-001`.
> Consulte o inventário sem expor segredos. Delegue análises de backend, frontend
> e QA com `swarm_run`, estratégia `provider_diversity`, limite de três agentes.
> Revise as propostas antes de editar arquivos. Execute os testes localmente.
> Salve decisões, critérios e o próximo passo com `memory_checkpoint`.

Outro harness conecta à mesma memória, chama `mission_status` com os mesmos IDs,
confere Git/arquivos/testes por conta própria e continua.

## Testes e publicação

```bash
npm run check
npm test
npm run check:release
npm run check:public
```

CI roda lint, testes em Linux/Windows com Node 22/24, contratos MCP por fixtures, relatório de
cobertura e auditoria dos arquivos públicos. Os testes usam apenas fixtures locais, sem credenciais.
[Publicar no GitHub](docs/PUBLISH_GITHUB.md) descreve a primeira publicação e as atualizações.

## Contribuir

Leia [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md),
[SECURITY.md](SECURITY.md) e [ROADMAP](docs/ROADMAP.md). Relatórios devem separar
fixtures, testes locais e validação real de provedores. Sem benchmarks comparativos,
não alegamos que o produto seja mais rápido ou melhor que outros roteadores.

## Licença

MIT, com o aviso de copyright DZ23 original preservado em [LICENSE](LICENSE).
As marcas dos clientes e provedores pertencem aos respectivos titulares; não há
alegação de afiliação ou endosso. A licença do código não fornece créditos de API.
