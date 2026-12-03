/**
 * The llama.cpp chat provider (see docs/PROVIDERS.md). It calls the OpenAI-compatible endpoint of a
 * llama-server with a non-streaming POST, asks for a JSON reply with `response_format`, and reads the
 * reasoning text from `reasoning_content`. It uses the global `fetch` unless the caller gives another
 * one. It does the network I/O only: the prompt comes from messages.ts and the reply is checked by
 * parse.ts.
 */

import {
  DEFAULT_TIMEOUT_MS,
  type FetchFunction,
  badResponse,
  isRecord,
  parseJson,
  readUsage,
  send,
  timeoutLimit,
} from "./http.js";
import {
  type LlmProvider,
  type LlmRequest,
  type LlmResult,
  type ModelInfo,
  type ModelQuery,
  type ThinkingLevel,
} from "./provider.js";
import type { LlmSettings } from "./settings.js";

/** The settings of a llama.cpp seat: the branch of LlmSettings for this provider. */
export type LlamacppSettings = Extract<LlmSettings, { provider: "llamacpp" }>;

/** The options of the llama.cpp provider. Tests may pass their own fetch (see http.ts for the type). */
export interface LlamacppOptions {
  fetch?: FetchFunction;
}

const CHAT_PATH = "/v1/chat/completions";
const MODELS_PATH = "/v1/models";

/** The reasoning token budget of each thinking level that thinks (see docs/PROVIDERS.md). */
const REASONING_BUDGET: Record<Exclude<ThinkingLevel, "default" | "off">, number> = {
  low: 1024,
  medium: 4096,
  high: 16384,
};

/** The request fields that a thinking level adds to the body. `default` adds none. */
export function thinkingFields(level: ThinkingLevel): Record<string, unknown> {
  switch (level) {
    case "default":
      return {};
    case "off":
      return { chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0 };
    case "low":
    case "medium":
    case "high":
      return {
        chat_template_kwargs: { enable_thinking: true },
        reasoning_budget_tokens: REASONING_BUDGET[level],
      };
  }
}

/**
 * Turns a server address into a base URL: `http://` is added when the scheme is missing, and trailing
 * slashes are removed. Throws a RangeError for an empty address.
 */
export function normaliseServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "") {
    throw new RangeError("The server URL is empty.");
  }
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return withScheme.replace(/\/+$/, "");
}

/**
 * The llama.cpp settings of a request. Throws a RangeError when the request holds the settings of another
 * provider, which is a bug in the caller.
 */
export function llamacppSettingsOf(req: LlmRequest): LlamacppSettings {
  const { settings } = req;
  if (settings.provider !== "llamacpp") {
    throw new RangeError(`The llama.cpp provider cannot send settings for "${settings.provider}".`);
  }
  return settings;
}

/** The JSON body of a chat request: the model, the messages, the schema and the thinking fields. */
export function buildChatBody(req: LlmRequest): Record<string, unknown> {
  const settings = llamacppSettingsOf(req);
  return {
    model: settings.model,
    messages: req.messages,
    stream: false,
    response_format: {
      type: "json_schema",
      json_schema: { name: "turn_reply", schema: req.jsonSchema, strict: true },
    },
    ...thinkingFields(settings.thinking),
  };
}

/** Reads the first choice of a chat completion. The content must be text. */
function readChatBody(text: string): Omit<LlmResult, "durationMs"> {
  const body = parseJson(text);
  const choice = isRecord(body) && Array.isArray(body.choices) ? body.choices[0] : undefined;
  if (!isRecord(choice) || !isRecord(choice.message)) {
    return badResponse("The reply has no choices[0].message.");
  }
  const { content, reasoning_content: reasoning } = choice.message;
  if (typeof content !== "string") {
    return badResponse("The reply has no text in choices[0].message.content.");
  }
  return {
    content,
    reasoning: typeof reasoning === "string" ? reasoning : null,
    finishReason: typeof choice.finish_reason === "string" ? choice.finish_reason : null,
    usage: isRecord(body) ? readUsage(body.usage) : null,
  };
}

/** Reads the model ids from the `data` list of GET /v1/models. */
function readModelIds(text: string): string[] {
  const body = parseJson(text);
  if (!isRecord(body) || !Array.isArray(body.data)) {
    return badResponse("The model list has no data array.");
  }
  return body.data.map((item) => {
    if (!isRecord(item) || typeof item.id !== "string") {
      return badResponse("A model in the list has no text id.");
    }
    return item.id;
  });
}

/**
 * Creates a llama.cpp provider. It is stateless, so one instance serves every seat. Without options it calls
 * the global fetch, which is looked up at each call.
 */
export function createLlamacppProvider(options: LlamacppOptions = {}): LlmProvider {
  const fetcher: FetchFunction = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  return {
    id: "llamacpp",

    async chat(req: LlmRequest): Promise<LlmResult> {
      const timeoutMs = timeoutLimit(req.timeoutMs);
      const url = `${normaliseServerUrl(llamacppSettingsOf(req).serverUrl)}${CHAT_PATH}`;
      const started = performance.now();
      const text = await send(
        fetcher,
        url,
        { method: "POST", body: JSON.stringify(buildChatBody(req)) },
        { signal: req.signal, timeoutMs },
      );
      return { ...readChatBody(text), durationMs: performance.now() - started };
    },

    async listModels(query: ModelQuery, signal?: AbortSignal): Promise<ModelInfo[]> {
      if (query.serverUrl === undefined) {
        throw new RangeError("A llama.cpp model list needs a server URL.");
      }
      const url = `${normaliseServerUrl(query.serverUrl)}${MODELS_PATH}`;
      const text = await send(
        fetcher,
        url,
        { method: "GET" },
        { signal, timeoutMs: DEFAULT_TIMEOUT_MS, retry: false },
      );
      // The label is the id: llama.cpp gives no display name, and it does not say whether a model is free.
      return readModelIds(text).map((id) => ({ id, label: id, free: null }));
    },
  };
}

/** The llama.cpp provider that the server and the CLI use. */
export const llamacppProvider: LlmProvider = createLlamacppProvider();
