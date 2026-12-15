# Registro de providers e configuração

Este inventário descreve o código v4.4.1, sem chamadas de rede e sem valores de
credencial. Endpoints/modelos sugeridos são configuração, não prova de serviço
atual, gratuidade, autenticação ou entitlement. Descubra/valide modelos na sua conta.
Um campo de modelo vazio exige MODEL configurado ou alvo provider:model explícito.

| Provider | Adapter | Chave | Base URL configurada | Modelo sugerido | Categoria de roteamento |
| --- | --- | --- | --- | --- | --- |
| `openai` | OpenAI-compatible | `OPENAI_API_KEY` | `https://api.openai.com/v1` | `gpt-4o` | paid |
| `anthropic` | Anthropic Messages | `ANTHROPIC_API_KEY` | `https://api.anthropic.com/v1` | `` | paid |
| `gemini` | OpenAI-compatible, Gemini Developer API | `GEMINI_API_KEY` | `https://generativelanguage.googleapis.com/v1beta/openai` | `` | mixed |
| `gemini_vertex` | OpenAI-compatible, Vertex AI via Google Cloud ADC/OAuth | ADC (`google-auth-library`) | `https://aiplatform.googleapis.com/v1/projects/<project>/locations/<location>/endpoints/openapi` | `DZ23_GEMINI_VERTEX_MODEL` | mixed |
| `openrouter` | OpenAI-compatible | `OPENROUTER_API_KEY` | `https://openrouter.ai/api/v1` | `openrouter/auto` | mixed |
| `deepseek` | OpenAI-compatible | `DEEPSEEK_API_KEY` | `https://api.deepseek.com/v1` | `deepseek-chat` | low-cost |
| `groq` | OpenAI-compatible | `GROQ_API_KEY` | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` | free-tier |
| `huggingface` | OpenAI-compatible | `HUGGINGFACE_TOKEN` (genérica: `HF_TOKEN`) | `https://router.huggingface.co/v1` | `deepseek-ai/DeepSeek-R1:fastest` | free-tier |
| `together` | OpenAI-compatible | `TOGETHER_API_KEY` | `https://api.together.xyz/v1` | `meta-llama/Llama-3.3-70B-Instruct-Turbo` | mixed |
| `fireworks` | OpenAI-compatible | `FIREWORKS_API_KEY` | `https://api.fireworks.ai/inference/v1` | `accounts/fireworks/models/llama-v3p3-70b-instruct` | mixed |
| `cerebras` | OpenAI-compatible | `CEREBRAS_API_KEY` | `https://api.cerebras.ai/v1` | `llama-3.3-70b` | free-tier |
| `mistral` | OpenAI-compatible | `MISTRAL_API_KEY` | `https://api.mistral.ai/v1` | `mistral-large-latest` | mixed |
| `xai` | OpenAI-compatible | `XAI_API_KEY` | `https://api.x.ai/v1` | `grok-4` | paid |
| `perplexity` | OpenAI-compatible | `PERPLEXITY_API_KEY` | `https://api.perplexity.ai` | `sonar` | paid |
| `github` | OpenAI-compatible | `GITHUB_MODELS_TOKEN` (genérica: `GITHUB_TOKEN`) | `https://models.inference.ai.azure.com` | `gpt-4o-mini` | free-tier |
| `sambanova` | OpenAI-compatible | `SAMBANOVA_API_KEY` | `https://api.sambanova.ai/v1` | `Meta-Llama-3.3-70B-Instruct` | free-tier |
| `nvidia` | OpenAI-compatible | `NVIDIA_API_KEY` | `https://integrate.api.nvidia.com/v1` | `` | free-tier |
| `novita` | OpenAI-compatible | `NOVITA_API_KEY` | `https://api.novita.ai/v3/openai` | `` | mixed |
| `upstage` | OpenAI-compatible | `UPSTAGE_API_KEY` | `https://api.upstage.ai/v1` | `solar-pro2` | mixed |
| `ollama` | OpenAI-compatible | `OLLAMA_API_KEY` | `https://ollama.com/v1` | `` | mixed |
| `hyperbolic` | OpenAI-compatible | `HYPERBOLIC_API_KEY` | `https://api.hyperbolic.xyz/v1` | `` | mixed |
| `alibaba` | OpenAI-compatible | `ALIBABA_API_KEY` | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | `qwen-plus` | mixed |
| `cloudflare` | OpenAI-compatible | `CLOUDFLARE_WORKERS_AI_TOKEN` (genéricas: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_AUTH_TOKEN`) | `` | `@cf/openai/gpt-oss-120b` | free-tier |
| `custom` | OpenAI-compatible | `CUSTOM_API_KEY` | `http://127.0.0.1:11434/v1` | `qwen3-coder` | local |
| `lmstudio` | OpenAI-compatible | `LMSTUDIO_API_KEY` | `http://127.0.0.1:1234/v1` | `local-model` | local |
| `vllm` | OpenAI-compatible | `VLLM_API_KEY` | `http://127.0.0.1:8000/v1` | `local-model` | local |

Cloudflare usa `CLOUDFLARE_ACCOUNT_ID` ou `DZ23_CLOUDFLARE_BASE_URL`. O endpoint da tabela
fica vazio enquanto a conta não é configurada. Alibaba usa variáveis próprias,
não sobrescreve as de OpenAI. O nome `ollama` refere-se ao endpoint cloud; Ollama
local usa `custom` com endpoint local. LM Studio e vLLM também exigem servidor rodando.

Provedores de nuvem só aceitam sobrescrever endpoint e modelo com `DZ23_<PROVIDER>_BASE_URL` e
`DZ23_<PROVIDER>_MODEL` (provider em maiúsculas); nomes sem prefixo (`OPENAI_BASE_URL`,
`OLLAMA_BASE_URL`, `GROQ_MODEL`...) são ignorados. Os adapters locais aceitam também os nomes antigos
`CUSTOM_BASE_URL`, `LMSTUDIO_BASE_URL`, `VLLM_BASE_URL` e `*_MODEL`. `http://` só é aceito para endpoint
privado (IP de loopback ou privado, `localhost`, `host.docker.internal` ou host em `DZ23_PRIVATE_HOSTS`);
os demais endereços exigem HTTPS. `<CHAVE>_FILE` lê um arquivo de segredo; arquivo ilegível falha
explicitamente. Together aceita o alias TogetherAIAPI_KEY.

DZ23 exposes three separately selected Gemini routes: `gemini_vertex` uses Google Cloud ADC/OAuth for Vertex AI; `gemini` uses `GEMINI_API_KEY` with the Gemini Developer API; `gemini-cli` invokes the installed official CLI in a temporary profile, but only when `GEMINI_API_KEY` is present. For example, `DZ23_ACCOUNT_PROVIDERS=gemini-cli` enables CLI discovery and `DZ23_ROTATION=gemini-cli:<model>` selects that route. The CLI child receives only the Gemini API key and explicit API-auth environment, with temporary HOME/config directories and empty Gemini system settings; it cannot reuse the user's cached Google-account OAuth. The CLI OAuth/subscription route remains blocked because the official Gemini CLI terms prohibit third-party tools from accessing services through that OAuth. Selecting Vertex OAuth, Developer API, or CLI is explicit configuration; DZ23 does not silently change the authentication/billing mode on fallback. Do not send Google Cloud OAuth tokens to the Developer API endpoint. Live Google inference, pricing, quotas, IAM and account entitlement were not exercised; a configured route is not evidence of live service access. No `/models` call is made for Vertex because that catalog endpoint was not established from official OpenAI-compatibility documentation; configure the model explicitly. ADC is not reported as a present credential until token verification exists.

To configure the local OAuth/ADC route, authenticate ADC independently with the [Google Cloud authentication instructions](https://cloud.google.com/docs/authentication/provide-credentials-adc#local-dev), then set the three `DZ23_GEMINI_VERTEX_*` values from `.env.example`. Vertex AI inference can incur Google Cloud charges; the existing `mixed` cost policy still applies. The DZ23 process does not open a login browser, save OAuth refresh tokens itself, or call Google during startup.

The installed `gemini-cli` integration is a text-response route, not a verified workspace-editing agent. Its personal Google-account OAuth remains blocked; the CLI route is limited to explicit API-key authentication in isolated temporary user settings. The [Gemini CLI terms](https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md) prohibit third-party software directly accessing the services behind its OAuth and enumerate API-key/Vertex authentication separately.

Credenciais genéricas (`GITHUB_TOKEN`, `HF_TOKEN`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_AUTH_TOKEN`) só
habilitam o provider quando `DZ23_ROTATION` o cita ou com `DZ23_ALLOW_GENERIC_CREDENTIALS=true`; caso
contrário o inventário mostra `ignored_credential_source` com o nome da variável. `discover_models` só
consulta providers habilitados.

## Categoria de roteamento e política de custo

Sem `DZ23_ALLOW_PAID=true`: `paid` e `low-cost` são pulados (`paid_not_allowed`); `mixed` é pulado
(`mixed_not_allowed`), exceto quando `provider:modelo` está em `DZ23_FREE_MODELS` ou é um modelo `:free`
do OpenRouter; `local` e `free-tier` são permitidos. Um adapter local (`custom`, `lmstudio`, `vllm`)
apontado para endpoint que não é privado passa a `mixed`, e um modelo `:cloud`/`-cloud` servido por
adapter local também. `doctor` mostra cada alvo com tier e motivo; `providers` inclui as colunas `TIER`,
`ELIGIBLE` e `NOTE`. Tiers são rótulos fixos: `free-tier` pode cobrar acima da cota grátis da conta.

## Estados de um provider

`provider_inventory.status_flags` separa quatro fatos que antes se confundiam:

| Flag | Significa | Não significa |
| --- | --- | --- |
| `configured` | Endpoint e modelo definidos | credencial válida |
| `credential_present` | Valor de credencial encontrado (`credential_required` indica se é necessária) | autorização no fornecedor |
| `catalog_discovered` | Última consulta a `/models` teve sucesso | acesso à inferência |
| `inference_verified` | Última `verify_model` gerou texto | disponibilidade futura ou quota restante |

`discover_models` persiste o resultado do catálogo; `verify_model` persiste
`last_verified_at`, `last_success_at`, latência e o último tipo de erro. Nenhuma verificação
cobrável roda na inicialização.

## Erros, retry e cooldown

Falhas são classificadas em `rate_limited`, `quota_exhausted`, `billing_required`,
`authentication_failed`, `permission_denied`, `model_not_found`, `endpoint_not_found`,
`context_length_exceeded`, `provider_timeout`, `provider_unavailable`, `invalid_request`,
`response_invalid`, `provider_error` e `configuration_error`, a partir do status HTTP e de padrões no
corpo (que nunca é devolvido ou gravado).

- Retry no mesmo alvo apenas para `rate_limited`, `provider_timeout` e `provider_unavailable`
  (`DZ23_MAX_RETRIES`, padrão 1; backoff exponencial a partir de `DZ23_RETRY_BASE_DELAY_MS`;
  `Retry-After` respeitado até `DZ23_RETRY_AFTER_CAP_MS`, acima disso vai direto ao failover).
- `context_length_exceeded`: HTTP 413, ou 400/422 cujo corpo diz que o contexto/prompt é longo demais.
  Não é repetido, faz failover para o próximo alvo (que pode ter janela maior) e não gera cooldown.
  Um 413 só é `rate_limited` quando o corpo fala de rate limit sem dizer que a requisição é grande ou
  longa demais (por exemplo "Rate limit reached"). "Request too large ... tokens per minute (TPM)"
  continua `context_length_exceeded`: aquela requisição nunca cabe no limite daquele alvo.
- `invalid_request` (400/422 sem sinal de modelo ou de contexto) não é repetido nem enviado a outros
  providers.
- Cooldown: 60 s para `rate_limited`, `response_invalid` e `provider_error`; 30 s para timeout e
  indisponibilidade; 15 min para quota, cobrança, autenticação, permissão, modelo, endpoint e
  configuração; nenhum para `invalid_request` e `context_length_exceeded`. Um `Retry-After` maior
  prolonga o cooldown, até no máximo 1 hora.
- Quando todos os alvos falham com `context_length_exceeded`, a ferramenta devolve
  `context_too_large` em vez de `all_providers_failed`.
- Com `DZ23_SHARED_COOLDOWNS=true` (padrão), cooldowns transitórios (`rate_limited`, `quota_exhausted`,
  `provider_unavailable`, `provider_timeout`) são persistidos em `<estado>/providers/status.json`; outros
  processos que usam o mesmo diretório (Claude Code, Codex, Hermes) pulam o alvo até o fim do cooldown.
  Falhas de autenticação, permissão, cobrança e modelo não são compartilhadas, porque cada harness pode
  ter credenciais próprias.

## Capabilities

O adapter expõe texto não-streaming. `capabilities` descreve essa superfície: vision, tools,
embeddings e streaming são `false` porque não são expostos, mesmo que o fornecedor os ofereça.
`catalog_capabilities` reproduz o que o catálogo declara (modalidades, parâmetros suportados,
contexto e limite de saída) e usa `unknown` quando o catálogo não informa. Coding/reasoning não são
benchmarkados. ElevenLabs e Deepgram não são adapters desta versão.

A classificação de custo é estática: mixed/free-tier não certifica uso gratuito. A chave ausente
desabilita cloud; alvos explícitos precisam estar na rotação quando DZ23_ROTATION tiver lista.
Para inferência paga, low-cost ou mixed não declarada gratuita, `DZ23_ALLOW_PAID` deve ser habilitado
pelo operador, e o orçamento e os limites do fornecedor devem ser configurados.
