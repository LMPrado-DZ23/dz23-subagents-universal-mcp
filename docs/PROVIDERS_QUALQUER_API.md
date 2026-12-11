# Qualquer API em um único `.env`

O roteador não depende de o provedor estar no catálogo. Qualquer endpoint compatível
com **OpenAI Chat Completions** ou **Anthropic Messages** entra pela declaração abaixo.

## O contrato

```dotenv
DZ23_PROVIDERS=minhaapi,equipe

# ── provedor 1 ──────────────────────────────────────────────
DZ23_MINHAAPI_BASE_URL=https://api.exemplo.com/v1
DZ23_MINHAAPI_API_KEY=sk-...
DZ23_MINHAAPI_MODEL=modelo-padrao
DZ23_MINHAAPI_PROTOCOL=openai        # openai (padrão) | anthropic
DZ23_MINHAAPI_TIER=mixed             # paid | low-cost | mixed | free-tier | local
DZ23_MINHAAPI_LABEL=Minha API        # opcional, só exibição

# ── provedor 2 (gateway interno, sem chave) ─────────────────
DZ23_EQUIPE_BASE_URL=http://10.0.0.5:8080/v1
DZ23_EQUIPE_TIER=local
DZ23_EQUIPE_MODEL=llama-3.3-70b
```

E para o roteador usá-los:

```dotenv
DZ23_ROTATION=minhaapi:modelo-padrao,equipe:llama-3.3-70b,openai:gpt-4o
```

## Regras

| Campo | Obrigatório | Observação |
|---|---|---|
| `DZ23_PROVIDERS` | sim | lista separada por vírgula; nomes normalizados para minúsculo |
| `DZ23_<NOME>_BASE_URL` | sim | HTTP(S) sem credenciais, query ou fragment |
| `DZ23_<NOME>_API_KEY` | em provedor de nuvem | vazio = provedor fica desligado |
| `DZ23_<NOME>_API_KEY_FILE` | alternativa | lê a chave do arquivo; melhor em servidor |
| `DZ23_<NOME>_MODEL` | recomendado | modelo padrão quando o alvo não traz `:modelo` |
| `DZ23_<NOME>_PROTOCOL` | não | `openai` (padrão) ou `anthropic` |
| `DZ23_<NOME>_TIER` | não | `mixed` por padrão; controla a política de custo |

## Segurança embutida

- **HTTP sem TLS é recusado** fora de loopback, IP privado ou host em `DZ23_PRIVATE_HOSTS`.
- Nome inválido, `BASE_URL` ausente, protocolo ou tier desconhecido **falham na inicialização**
  com mensagem explícita — não existe provedor meio-configurado.
- Provedor de nuvem sem chave simplesmente não liga; nada é chamado em vazio.
- `TIER=local` dispensa chave e libera HTTP privado, como os adaptadores `custom`/`vllm`.

## Exemplos reais

| Serviço | Configuração |
|---|---|
| OpenRouter | já vem no catálogo — só `OPENROUTER_API_KEY` |
| Ollama local | `DZ23_PROVIDERS=ollama_local` + `BASE_URL=http://127.0.0.1:11434/v1` + `TIER=local` |
| vLLM no servidor da equipe | `BASE_URL=http://10.0.0.5:8000/v1` + `TIER=local` |
| Revenda de API | `BASE_URL=https://revenda.exemplo/v1` + `API_KEY` + `TIER=paid` |
| Gateway com auth Anthropic | `PROTOCOL=anthropic` + `BASE_URL=https://gateway.exemplo` |

### AI Bridge (gateway local opcional)

O [AI Bridge](https://github.com/LMPrado-DZ23/ai-bridge-chatgpt-web) oferece uma rota local
OpenAI Chat Completions. Isso permite que o DZ23 envie inferência pelo Bridge mantendo a
orquestração e a escolha do alvo no próprio DZ23; não incorpora a interface desktop nem o runtime
Python ao servidor MCP.

```dotenv
DZ23_PROVIDERS=aibridge
DZ23_AIBRIDGE_BASE_URL=http://127.0.0.1:38771/v1
DZ23_AIBRIDGE_API_KEY=local
DZ23_AIBRIDGE_MODEL=deepseek/deepseek-chat
DZ23_AIBRIDGE_PROTOCOL=openai
DZ23_AIBRIDGE_TIER=mixed
DZ23_ROTATION=aibridge:deepseek/deepseek-chat
DZ23_ALLOW_PAID=false
```

Troque `deepseek/deepseek-chat` pelo ID exato anunciado pelo endpoint `/v1/models` do Bridge.
O valor `local` é um marcador para habilitar o provider genérico: o adapter OpenAI do DZ23 não
envia bearer token quando a chave é exatamente `local`, e a rota de inferência do Bridge não pede
token de controle. Mantenha o Bridge vinculado a loopback. O tier `mixed` é intencional: o endereço
é local, mas o modelo selecionado pelo Bridge pode enviar dados a um serviço remoto e gerar cobrança.
`privacy: local_only` não considera esse provider um destino local.

Com `DZ23_ALLOW_PAID=false`, o alvo misto fica bloqueado até o operador declarar aquele alvo em
`DZ23_FREE_MODELS`; faça isso somente se o modelo for realmente gratuito na conta configurada.
O catálogo de modelos do Bridge não informa custo nem comprova acesso à inferência. Defina preço e
limite no ledger do DZ23 antes de autorizar modelos potencialmente pagos. A configuração demonstra
compatibilidade de protocolo, não homologação ponta a ponta de cada versão do AI Bridge.

## Diferença para `CUSTOM_*`

`custom`, `lmstudio`, `vllm` e `omniroute` são adaptadores locais fixos, um por endpoint.
A declaração genérica permite **quantos provedores quiser**, cada um com seu protocolo,
tier e modelo padrão, sem tocar no código.
