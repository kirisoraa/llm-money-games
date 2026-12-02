# Providers

This document describes the LLM chat providers that the players layer uses (see ARCHITECTURE.md, section 1.2). The contract is in `src/players/llm/provider.ts`, and the llama.cpp provider is in `src/players/llm/llamacpp.ts`. The provider sends one seat's messages (built by `messages.ts`) with the reply schema (from `schema.ts`), and the reply is checked by `parse.ts`.

## 1. The contract

1.1 `ThinkingLevel` is `default`, `off`, `low`, `medium` or `high`.

1.2 `LlmRequest` holds the provider settings of the seat (`settings`, see section 7), the chat messages, the JSON Schema of the reply, and optionally an abort signal and a time limit in milliseconds. The system prompt is not a setting: it is part of the messages.

1.3 `LlmResult` holds the reply text (`content`), the reasoning text (`reasoning`, or null when the server sends none), the finish reason, the token usage (or null) and the call duration in milliseconds.

1.4 `ProviderError` has a `kind` and a message, and for an `http` error also the HTTP `status`. The kinds are:

- `unreachable`: the server could not be reached (a refused connection, a DNS failure, or a connection that failed while the reply was read).
- `http`: the server answered with a status that is not 2xx. The message has the status and the start of the body.
- `timeout`: the call ran past its time limit. The default limit is 600 seconds.
- `aborted`: the caller cancelled the call through its signal. A caller's cancel and a time limit are told apart, so a timeout is never reported as an abort.
- `bad-response`: the server answered 2xx, but the body is not JSON, has no `choices[0].message.content` text, or (for model listing) has no `data` list of ids.
- `auth`: a credential is missing, such as an API key that is not set, a sign-in that does not exist, or a token that could not be renewed. llama.cpp never sends this kind.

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

## 6. Gaps

- Streaming, other providers and `max_tokens` are outside the scope of this ticket.
- The timeouts, aborts and the `bad-response` kind are tested with a mocked `fetch` only. The real server was not stopped mid-call.
- The structured output check with thinking used a handful of prompts, not a full game. Replies that fail `parseReply` are not counted in the smoke runs above; they would be reported as rejected.

## 7. Provider contract

This section describes the parts that every provider shares: the catalog, the settings, the registry and the credentials. The code is in `catalog.ts`, `settings.ts`, `registry.ts` and `provider.ts`.

7.1 **The catalog.** `PROVIDER_CATALOG` in `catalog.ts` lists each provider once. An entry has the id, the label, the group (`local`, `api` or `subscription`), the credential it needs (none, an environment variable, or a sign-in), whether it needs a server address, whether its model list says which models are free, and its settings. A setting is a `select` (a list of values) or an `integer` (with a range, and a `shownWhen` that shows it only when another setting has a given value). Only llama.cpp is listed in this version, with one select setting, `thinking`. `catalogEntry(id)` returns the entry, or null for an id that the catalog does not list.

7.2 **The settings.** `LlmSettings` in `settings.ts` is a union with one shape for each family of providers: a server address, a model and a thinking level for llama.cpp; a model and a reasoning effort for the OpenAI-style providers; a model, a thinking mode, a thinking budget and an effort for the Anthropic-style providers. A seat's setup holds its settings and its system prompt. `validateLlmSettings(seat, llm)` checks them against the catalog, and it reports a provider that the catalog does not list without checking the other catalog fields. `cleanLlmSettings(llm)` keeps only the provider, the model, the system prompt, the server address when the provider needs one, and the catalog fields. Any other key is dropped, so a key or a token that a client sends is never saved. A llama.cpp record saved before this contract still loads and validates, because its shape did not change.

7.3 **The registry.** `createProviderRegistry({ credentials, fetch? })` in `registry.ts` holds the providers by id. `get(id)` returns the provider, or null for an id with no provider. This version registers llama.cpp only. The run controller looks up the provider of each LLM seat. A seat whose provider is missing gets a provider failure with the message `No provider is set up for "<id>" on this server.`, and no call is made. The model list route uses the same registry.

7.4 **The credentials.** A provider never reads the environment itself. It asks a `CredentialSource` (in `provider.ts`) for an API key by variable name, or for a subscription token for `codex` or `claude`. The server and the command-line runner use `createEnvCredentials` (in `src/server/credentials.ts`), which reads the keys from the process environment. Both load the settings file first: `ENV_FILE` names it, and `.env` is the default. `loadDotEnv` (in `src/server/env.ts`) keeps every variable that the environment already sets, and a missing file is not an error. A key that is unset or only spaces counts as missing. A subscription token is refused with an `auth` error, because sign-in is not set up in this version. `NO_CREDENTIALS` finds no key and refuses every token. The screenshot tool uses it, because it calls no provider. The model list route answers an `auth` error with HTTP 401 and the kind `auth`. `GET /api/providers` lists each catalog entry that has a registered provider, with `status: { ready, detail }`. For an environment key, the detail names the variable and never the value. A sign-in is 'Not signed in', and a provider with no credential is ready. No key value is sent to the browser.

7.5 **The model list.** `POST /api/llm/models` takes `{ provider?, serverUrl? }`. A missing provider means llama.cpp. An unknown provider gets 400, and so does a provider that needs a server address when none is given. The answer is `{ models: [{ id, label, free }] }`.
