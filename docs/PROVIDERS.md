# Providers

The players layer builds a seat's messages and reply schema, sends them through the selected provider, and checks the reply with `parse.ts`. The provider contract is in `src/players/llm/provider.ts`. Providers share transport helpers in `http.ts`.

| Provider                          | Credential           | Structured output method                              | Thinking fields (when not default)                                             | Verification                                                     |
| --------------------------------- | -------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| llama.cpp                         | None                 | `response_format` JSON Schema, `strict: true`         | `chat_template_kwargs.enable_thinking`, `reasoning_budget_tokens`              | Live local server ([sections 4–5](#4-verified-server-behaviour)) |
| OpenRouter                        | `OPENROUTER_API_KEY` | `response_format` JSON Schema, `strict: true`         | `reasoning.effort`                                                             | Live free models only ([section 8](#8-openrouter))               |
| OpenAI API                        | `OPENAI_API_KEY`     | `text.format` JSON Schema, `strict: false`            | `reasoning.effort`, `reasoning.summary: "auto"`                                | Hand-written response fixtures only                              |
| Anthropic API                     | `ANTHROPIC_API_KEY`  | JSON instructions in the prompt; no API output schema | `thinking.type`, `thinking.budget_tokens` when enabled, `output_config.effort` | Hand-written response fixtures only                              |
| Codex (ChatGPT subscription)      | Codex sign-in        | `text.format` JSON Schema, `strict: false`, streamed  | `reasoning.effort`, `reasoning.summary: "auto"`                                | Hand-written SSE response fixtures only                          |
| Claude Code (Claude subscription) | Claude sign-in       | JSON instructions in the prompt; no API output schema | `thinking.type`, `thinking.budget_tokens` when enabled, `output_config.effort` | Hand-written response fixtures only                              |

## 1. The contract

1.1 `ThinkingLevel` is `default`, `off`, `low`, `medium` or `high`.

1.2 `LlmRequest` holds the provider settings of the seat (`settings`, see section 7), the chat messages, the JSON Schema of the reply, and optionally an abort signal and a time limit in milliseconds. The system prompt is not a setting: it is part of the messages.

1.3 `LlmResult` holds the reply text (`content`), the reasoning text (`reasoning`, or null when the server sends none), the finish reason, the token usage (or null) and the call duration in milliseconds.

1.4 `ProviderError` has a `kind` and a message, and for an `http` error also the HTTP `status`. The kinds are:

- `unreachable`: the server could not be reached (a refused connection, a DNS failure, or a connection that failed while the reply was read).
- `http`: the server answered with a status that is not 2xx. The message has the status and the start of the body.
- `timeout`: the call ran past its time limit. The default limit is 600 seconds.
- `aborted`: the caller cancelled the call through its signal. A caller's cancel and a time limit are told apart, so a timeout is never reported as an abort.
- `bad-response`: the server answered 2xx, but the body is not JSON or does not have the shape the provider expects.
- `auth`: a credential is missing, such as an API key that is not set, a sign-in that does not exist, or a token that could not be renewed. llama.cpp never sends this kind. OpenRouter, OpenAI API and Anthropic API report it for missing required keys and HTTP 401 or 403. Codex and Claude Code report it for missing, unrenewable or rejected sign-ins (HTTP 401 or 403).

The shared HTTP transport retries 429, 502, 503 and 504 chat responses up to three times. Model listing does not retry. It uses `Retry-After` (seconds or an HTTP date), capped at 60 seconds, or waits 2, 4 and 8 seconds if the header is absent or invalid. A 429 with a body that indicates exhausted quota or credits (such as `insufficient_quota`) is not retried. The call timeout covers all attempts and waits, and cancellation stops a pending wait immediately. A timeout during a retry wait names the HTTP status that triggered the wait.

1.5 The llama.cpp server URL is normalised before each call. `http://` is added when the scheme is missing, and trailing slashes are removed. An empty URL is a RangeError.

## 2. The llama.cpp request

2.1 Every chat call is a non-streaming `POST {serverUrl}/v1/chat/completions` with `Content-Type: application/json`. The body has these fields:

- `model`: the model id.
- `messages`: the chat messages, in order.
- `stream`: `false`.
- `response_format`: `{ "type": "json_schema", "json_schema": { "name": "turn_reply", "schema": <reply schema>, "strict": true } }`.
- the thinking fields of section 3, when the level is not `default`.

2.2 The reply is read from `choices[0].message.content`. The reasoning is read from `choices[0].message.reasoning_content` when it is a string. The finish reason is `choices[0].finish_reason`. The usage is `usage.prompt_tokens` and `usage.completion_tokens`.

2.3 Model listing is `GET {serverUrl}/v1/models`. The ids are read from the `data` list. Each id becomes a model with the same label, and its `free` flag is null, because llama.cpp does not say whether a model is free.

2.4 No `max_tokens` is sent. The server's own generation limit applies.

## 3. The thinking mapping

| Level     | Fields added to the body                                                            |
| --------- | ----------------------------------------------------------------------------------- |
| `default` | none                                                                                |
| `off`     | `chat_template_kwargs: { enable_thinking: false }`, `reasoning_budget_tokens: 0`    |
| `low`     | `chat_template_kwargs: { enable_thinking: true }`, `reasoning_budget_tokens: 1024`  |
| `medium`  | `chat_template_kwargs: { enable_thinking: true }`, `reasoning_budget_tokens: 4096`  |
| `high`    | `chat_template_kwargs: { enable_thinking: true }`, `reasoning_budget_tokens: 16384` |

Each field was checked on the development server (section 5). No field was rejected, so the mapping is the one in the ticket.

## 4. Verified server behaviour

The development server is at `http://localhost:33635`. Model: `gemma4-26b-a4b-qat-uncensored-mtp`.

4.1 **Build.** `/props` reports `build_info` `b12625-cbb1c1c50`, and every chat response has `system_fingerprint` `b12625-cbb1c1c50`. The server is a router with `models_autoload` on. The model was listed as `unloaded` at the start, and the first chat request loaded it (about 24 seconds for the first call).

4.2 **Health and models.** `GET /health` returns `{"status":"ok"}`. `GET /v1/models` lists the model with `context_length` 262144. The model preset runs with `--ctx-size 65536` and `--parallel 1`, so the server handles one request at a time.

4.3 **Structured output with thinking.** The `response_format` is honoured with thinking on. At `low`, `medium` and `high`, the content was a JSON object that matched the schema, and the reasoning came back in `reasoning_content`. So the grammar does not block the reasoning. Checks were made on a short Game 1 prompt and on a harder negotiation prompt, and every content value parsed as JSON. The unit tests check the provider with a mocked `fetch`, so this is the only check against the real server.

4.4 **Thinking fields.**

- `enable_thinking: false` with `reasoning_budget_tokens: 0`: no `reasoning_content`, and the reply is short (about 40 completion tokens).
- `enable_thinking: true` with `reasoning_budget_tokens: 0`: no `reasoning_content` either. The budget of 0 turns reasoning off.
- `enable_thinking: false` with `reasoning_budget_tokens: 4096`: no `reasoning_content`. `enable_thinking` decides.
- `enable_thinking: true` with `reasoning_budget_tokens: 1024`: about 3,400 reasoning characters, and 1,077 completion tokens in total.
- `enable_thinking: true` with `reasoning_budget_tokens: 4096`: 6,800 to 11,400 reasoning characters, and 2,850 to 4,120 completion tokens in total.
- `enable_thinking: true` with `reasoning_budget_tokens: 16384`: 7,800 reasoning characters, and 2,550 completion tokens in total.

The budget is applied approximately. At `medium` the completion came to 4,123 tokens against a budget of 4,096, and the reply itself is only a few dozen tokens of that. Because the server ignores unknown fields (4.5), these numbers, not a 200 status, show that the budget took effect.

4.5 **Unknown fields are ignored.** A request with an unknown key (`bogus_xyz`) returned 200 and a normal reply. The server does not reject unknown fields. A field that is accepted is therefore not proof that it is used, and the checks in 4.4 look at the reasoning and token counts.

4.6 **The default level.** With no thinking fields, the server still thinks: the reasoning was 5,900 to 10,100 characters. With no `response_format`, the content came back wrapped in a ```json fence. The `response_format` is always sent, so this does not happen in the provider. `parse.ts` also strips a fence.

4.7 **Errors.** An unknown model id returns HTTP 400 with the JSON body `{"error":{"code":400,"message":"model 'no-such-model' not found","type":"invalid_request_error"}}`, which maps to `http` with status 400. A closed port refuses the connection, which maps to `unreachable`.

## 5. Smoke runs

`npm run smoke:llamacpp -- <level>` builds one real Game 1 pre-choice request for Seat 1 from `createGame` and `getPlayerView`, sends it, and checks the reply with `parseReply`. It exits with a non-zero code when the call or the parse fails. The default level is `off`. It is not part of `npm test`.

Results on the development server (run on the current branch):

- `off`: 1.2 seconds, finish reason `stop`, 1,443 prompt tokens and 43 completion tokens, no reasoning. The reply `{"message": "Let's play! ...", "submit": 15}` was accepted.
- `medium`: 31.7 seconds, finish reason `stop`, 1,441 prompt tokens and 4,123 completion tokens, reasoning of 11,432 characters. The reply `{"message": null, "submit": 20}` was accepted.

The smoke test uses a 300-second time limit for the chat call, and a 15-second limit for listing the models.

## 6. llama.cpp gaps

- The llama.cpp provider does not stream or set `max_tokens`.
- The timeouts, aborts and the `bad-response` kind are tested with a mocked `fetch` only. The real server was not stopped mid-call.
- The structured output check with thinking used a handful of prompts, not a full game. Replies that fail `parseReply` are not counted in the smoke runs above; they would be reported as rejected.

## 7. Provider contract

This section describes the parts that every provider shares: the catalog, the settings, the registry and the credentials. The code is in `catalog.ts`, `settings.ts`, `registry.ts` and `provider.ts`.

7.1 **The catalog.** `PROVIDER_CATALOG` in `catalog.ts` lists each provider once. An entry has the id, the label, the group (`local`, `api` or `subscription`), the credential it needs (none, an environment variable, or a sign-in), whether it needs a server address, whether its model list says which models are free, and its settings. A setting is a `select` (a list of values) or an `integer` (with a range, and a `shownWhen` that shows it only when another setting has a given value). llama.cpp (one select setting, `thinking`), OpenRouter, OpenAI, and Codex (one select setting each, `reasoningEffort`), and Anthropic and Claude Code (`thinking`, `thinkingBudget`, `effort`) are listed. `catalogEntry(id)` returns the entry, or null for an id that the catalog does not list.

7.2 **The settings.** `LlmSettings` in `settings.ts` is a union with one shape for each family of providers: a server address, a model and a thinking level for llama.cpp; a model and a reasoning effort for the OpenAI-style providers; a model, a thinking mode, a thinking budget and an effort for the Anthropic-style providers. A seat's setup holds its settings and its system prompt. `validateLlmSettings(seat, llm)` checks them against the catalog, and it reports a provider that the catalog does not list without checking the other catalog fields. `cleanLlmSettings(llm)` keeps only the provider, the model, the system prompt, the server address when the provider needs one, and the catalog fields. Any other key is dropped, so a key or a token that a client sends is never saved. A llama.cpp record saved before this contract still loads and validates, because its shape did not change.

7.3 **The registry.** `createProviderRegistry({ credentials, fetch? })` in `registry.ts` holds the providers by id. `get(id)` returns the provider, or null for an id with no provider. This version registers llama.cpp, OpenRouter, OpenAI, Anthropic, Codex, and Claude Code. The run controller looks up the provider of each LLM seat. A seat whose provider is missing gets a provider failure with the message `No provider is set up for "<id>" on this server.`, and no call is made. The model list route uses the same registry.

7.4 **The credentials.** A provider never reads credentials from the environment itself. It asks a `CredentialSource` (in `provider.ts`) for an API key by variable name, or for a subscription token for `codex` or `claude`. The server and the command-line runner use `createEnvCredentials` (in `src/server/credentials.ts`), which reads the keys from the process environment. Both load the settings file first: `ENV_FILE` names it, and `.env` is the default. `loadDotEnv` (in `src/server/env.ts`) keeps every variable that the environment already sets, and a missing file is not an error. A key that is unset or only spaces counts as missing. Subscription tokens come from the local auth store, with refresh when needed. The default path is `~/.config/llm-money-games/auth.json` (under `$XDG_CONFIG_HOME` if set), overridden by `LLM_MONEY_GAMES_AUTH_FILE`. A missing subscription sign-in is reported as an `auth` error. `NO_CREDENTIALS` finds no key and refuses every token. The screenshot tool uses it, because it calls no provider. The model list route answers an `auth` error with HTTP 401 and the kind `auth`. `GET /api/providers` lists each catalog entry that has a registered provider, with `status: { ready, detail }`. For an environment key, the detail names the variable and never the value. A subscription shows whether it is signed in, and a provider with no credential is ready. No key value is sent to the browser.

7.5 **The model list.** `POST /api/llm/models` takes `{ provider?, serverUrl? }`. A missing provider means llama.cpp. An unknown provider gets 400, and so does a provider that needs a server address when none is given. The answer is `{ models: [{ id, label, free }] }`.

## 8. OpenRouter

The OpenRouter provider is in `src/players/llm/openrouter.ts`. Its id is `openrouter`, its catalog entry is in `catalog.ts`, and it is registered in `registry.ts` with the credential source of the server.

8.1 **Endpoints.** A chat call is a non-streaming `POST https://openrouter.ai/api/v1/chat/completions`. The model list is `GET https://openrouter.ai/api/v1/models`. Every call sends `Accept: application/json`, `HTTP-Referer: https://github.com/kirisoraa/llm-money-games` and `X-Title: LLM Money Games`. A chat call also sends `Content-Type: application/json`.

8.2 **The key.** The key comes from the credential source under `OPENROUTER_API_KEY` (section 7.4). It is sent as `Authorization: Bearer <key>`. A chat call with no key, or with an empty one, throws an `auth` error with the message `Set OPENROUTER_API_KEY in .env.` and sends nothing. The model list sends the key when there is one, because the list is public. The key is never put in an error message: if a server or network text contains it, the text shows `[key]` instead.

8.3 **The chat body.** The body has `model`, `messages`, `stream: false`, and `response_format: { type: "json_schema", json_schema: { name: "turn_reply", strict: true, schema } }`. No `max_tokens` is sent.

8.4 **The effort mapping.** The setup field `reasoningEffort` is sent as follows. `default` adds no field, so OpenRouter decides. Every other value adds `reasoning: { effort: <value> }`.

| Setup value | Field added to the body            |
| ----------- | ---------------------------------- |
| `default`   | none                               |
| `none`      | `reasoning: { effort: "none" }`    |
| `minimal`   | `reasoning: { effort: "minimal" }` |
| `low`       | `reasoning: { effort: "low" }`     |
| `medium`    | `reasoning: { effort: "medium" }`  |
| `high`      | `reasoning: { effort: "high" }`    |
| `xhigh`     | `reasoning: { effort: "xhigh" }`   |

8.5 **The reply.** The reply text is `choices[0].message.content`, and it must be text. The reasoning is `choices[0].message.reasoning` when it is text, and null otherwise. The field `reasoning_content` that llama.cpp sends is not read. The finish reason and the usage (`prompt_tokens`, `completion_tokens`) are read as in section 2.2. An `error` object inside a 200 answer is a `bad-response` with the message of that error.

8.6 **Errors.** `unreachable`, `timeout` and `aborted` are as in section 1.4. Any other non-2xx answer is an `http` error with the status and the start of the body. A 401 or a 403 is an `auth` error with its status. Its message names `OPENROUTER_API_KEY` and carries no part of the body. A non-JSON body, a body with no `choices[0].message`, or a content that is not text is a `bad-response`.

8.7 **The model list.** Each model has its `id`, and its label is its `name` (the id when there is no name). `free` is true when `pricing.prompt` and `pricing.completion` are both zero, as a number or as text. It is false when a price is another number, and null when a price is missing or is not a number. The list is sorted by label. The server address is not used.

8.8 **Setup and the smoke run.** Select OpenRouter in Setup or use a setup file such as `examples/openrouter-setup.json`, which uses `liquid/lfm-3-1.7b:free`. In Setup, **Free models only** filters model suggestions by default; it does not restrict manually entered IDs. `npm run smoke:openrouter` loads the settings file (section 7.4), lists the models, and picks a free model. `OPENROUTER_MODEL` names the model, and it must be marked free in the list, so that the smoke cannot spend money. Without it, the first free model is used, with an id that ends in `:free` preferred. The smoke then sends one Game 1 pre-choice request for Seat 1 and prints the parse result and the reasoning length. The key is passed on the command line, for example `OPENROUTER_API_KEY="$(...)" npm run smoke:openrouter`.

8.9 **Observed behaviour of the free models.** These checks were made on 2026-12-02 with a test key, and only free models were called. The count of 51 real calls includes the rate-limited ones. The provider's answers did vary between calls, so the figures are for these runs only.

| Model                                | Calls                                  | What happened                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `google/gemma-4-31b-it:free`         | 1                                      | HTTP 429 from the upstream provider on the first call. Not retried.                                                                                                                                                                                                                                                                                                                    |
| `nvidia/nemotron-3.5-super-vl:free`  | 1                                      | Accepted, with `"submit": 20` and `"message"` text. It took 234 s, with 1,407 prompt and 23,552 completion tokens and 82,331 reasoning characters at the default effort. Too slow for a game.                                                                                                                                                                                          |
| `baidu/ernie-5.5-flash-preview:free` | 1 probe, 1 smoke, 9 in the Game 1 run  | Probe: HTTP 429 from the upstream provider. Smoke: accepted in 8.3 s (1,493 completion tokens, 4,974 reasoning characters). Game 1 run: 6 turns accepted, 0 parse rejections, 3 HTTP 429 from the upstream provider. The run stopped in error and was not finished.                                                                                                                    |
| `liquid/lfm-3-1.7b:free`             | 1 probe, 1 smoke, 32 in the Game 1 run | Probe: accepted in 12.3 s. Smoke: accepted in 24.9 s (4,225 completion tokens, 16,883 reasoning characters). Game 1 run (`examples/openrouter-setup.json`): all 21 turns accepted, 0 parse rejections, 10 HTTP 429 from the upstream provider, and 1 reply with no `content` (`bad-response`), which the next attempt replaced. The run paused before Game 2, as `--until game2` asks. |

8.10 **What the runs showed.**

- The main failure was HTTP 429 from the upstream provider of a free model. These are rate limits of the free pool, not of the key. The run controller treats a provider error as a run error, so the run stops. It can be continued with `npm run play -- --resume <run-id>`, and the same turn is then tried again. The waits between the attempts were 1 to 10 minutes.
- Every one of the 27 accepted replies in the two Game 1 runs was a bare JSON object: none was wrapped in a code fence or in text. So the fence handling of `parse.ts` was not needed in these runs. The probe and smoke replies were bare JSON too.
- The `bad-response` reply had no `content`. The finish reason was not kept, so the cause (for example, a reply cut short while reasoning) is not known.

8.11 **Gaps.** Only the free models above were tried, and only one Game 1 run was finished. No paid model was called. The rate limits were not tested with a backoff of the controller, and `maxRetries` in the example is 3 as in the llama.cpp example. The smoke's default model is the first free one in the list, which was rate-limited during the first probe, so `OPENROUTER_MODEL` is the reliable choice.

## 9. OpenAI API (Codex and GPT models)

Set `OPENAI_API_KEY` in `.env` and choose OpenAI API in Setup, or set the seat’s provider to `openai` in a setup file. Both chat and model listing require the key, sent as a bearer token. Chat sends a non-streaming `POST https://api.openai.com/v1/responses`; model listing sends `GET https://api.openai.com/v1/models`. `OPENAI_BASE_URL` can replace `https://api.openai.com/v1` (include `/v1` if your endpoint requires it). Only point it at an endpoint you trust with your API key.

The request sends `store: false` and uses the `turn_reply` JSON schema under `text.format` with `strict: false`. System messages become `developer` messages; user and assistant roles are unchanged. The default reasoning effort sends no `reasoning` field. `none`, `minimal`, `low`, `medium`, `high` and `xhigh` send `reasoning: { effort, summary: "auto" }`. The provider concatenates output text parts, collects reasoning summaries when present, and reads the response status and input/output token counts.

The model list returns all IDs sorted, without filtering for Responses API compatibility. Each label is the ID, and `free` is null. HTTP 401 and 403 are reported as `auth` errors without the response body. Other HTTP failures follow section 1.4; error messages do not include the key.

An embedded Responses API error in a successful HTTP response is reported as `bad-response` with the server message and code when available, with the API key redacted.

This provider is tested only against hand-written response fixtures with mocked fetch. No live OpenAI API calls were made. It does not support Codex subscription sign-in.

## 10. Anthropic API (Claude models)

Set `ANTHROPIC_API_KEY` in `.env` and select `anthropic` for the seat. Chat sends a non-streaming `POST https://api.anthropic.com/v1/messages`. Model listing follows `has_more` and `last_id` from `GET https://api.anthropic.com/v1/models`, preserving API order and using `display_name` as the label and null for `free`. Both endpoints use `x-api-key` and `anthropic-version: 2023-06-01`. `ANTHROPIC_BASE_URL` replaces `https://api.anthropic.com`. The provider appends `/v1` unless the base already ends in `/v1`; only use an endpoint you trust with the key.

System messages become top-level `system` text blocks. Adjacent turns with the same role are merged. The prompt specifies the reply format; no tools or output format are sent. Default thinking and effort send no fields. Disabled, enabled and adaptive thinking send their corresponding `thinking.type`. Enabled thinking requires a budget of 1,024–64,000 tokens and sets `max_tokens` to the budget plus 4,096; all other modes use 8,192. Non-default effort sends `output_config.effort`.

The provider collects text and thinking blocks separately and reads `stop_reason` and input/output token counts. HTTP 401 and 403 are `auth` errors. Other failures follow section 1.4; model listings are not retried and error messages redact the key.

This provider is tested only against hand-written response fixtures with mocked fetch. No live Anthropic API calls were made. For Claude subscription sign-in, see section 12.

## 11. Codex (ChatGPT subscription)

Sign in to Codex in the Setup tab. This provider uses the private Codex backend in the same way as pi: it sends the subscription access token and ChatGPT account ID to the Codex Responses endpoint and reads server-sent events. It uses no WebSocket or request compression. It collects the reply and reasoning summary from stream events, falling back to the terminal response output when the stream supplies neither. It reads usage and completion status from the terminal response. An embedded error in that response is reported as `bad-response` with the server message and code when available, with the access token redacted.

Model selection uses `GET /backend-api/codex/models?client_version=0.173.0`. The [official Codex model client](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/codex-api/src/endpoint/models.rs) defines the request and the [protocol types](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/protocol/src/openai_models.rs) define the `models` array, `slug`, `display_name`, and `visibility`. Hidden and unlisted models are skipped. If the fetch fails, Setup falls back to free-text model entry; there is no built-in catalog.

**Not verified against the real service.** The tests use hand-written SSE fixtures and mocked fetch. The private backend can change independently of this project.

## 12. Claude Code (Claude subscription)

Sign in to Claude in the Setup tab. This provider uses the Anthropic Messages API with the subscription access token and adds the Claude Code identity before the game's system prompt at request time. That identity is not saved in attempt messages. It uses the same thinking and effort settings as the Anthropic API provider. If the model list endpoint rejects the subscription token, Setup falls back to free-text model entry.

**Not verified against the real service.** Tests use hand-written response fixtures and mocked fetch. Anthropic's terms limit subscription sign-ins to its own apps. This mechanism imitates Claude Code as pi does, so your account may be flagged.
