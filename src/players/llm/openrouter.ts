/**
 * The OpenRouter chat provider (see docs/PROVIDERS.md, section 8). It calls the chat endpoint of OpenRouter with
 * a non-streaming POST, asks for a JSON reply with `response_format`, and reads the reasoning text from
 * `reasoning`. The key comes from the credential source under OPENROUTER_API_KEY, and it is sent only in the
 * Authorization header: no error message carries it. It does the network I/O only, like llamacpp.ts: the prompt
 * comes from messages.ts and the reply is checked by parse.ts.
 */

import {
  DEFAULT_TIMEOUT_MS,
  type FetchFunction,
  badResponse,
  bodyNote,
  isRecord,
  parseJson,
  readUsage,
  send,
  timeoutLimit,
} from "./http.js";
import {
  type CredentialSource,
  type LlmProvider,
  type LlmRequest,
  type LlmResult,
  type ModelInfo,
  type ModelQuery,
  ProviderError,
} from "./provider.js";
import type { LlmSettings, OpenAIEffort } from "./settings.js";

/** The settings of an OpenRouter seat: the branch of LlmSettings that carries a reasoning effort. */
export type OpenRouterSettings = Extract<LlmSettings, { reasoningEffort: OpenAIEffort }>;

/** The options of the OpenRouter provider. The credential source gives the key. Tests may pass their own fetch. */
export interface OpenRouterOptions {
  credentials: CredentialSource;
  fetch?: FetchFunction;
}

/** The environment variable that holds the OpenRouter key. */
export const OPENROUTER_KEY_VARIABLE = "OPENROUTER_API_KEY";

const BASE_URL = "https://openrouter.ai/api";
const CHAT_URL = `${BASE_URL}/v1/chat/completions`;
const MODELS_URL = `${BASE_URL}/v1/models`;
/** The attribution headers that OpenRouter asks for. They name the app and are not secret. */
const APP_HEADERS: Record<string, string> = {
  "HTTP-Referer": "https://github.com/kirisoraa/llm-money-games",
  "X-Title": "LLM Money Games",
};

/**
 * The OpenRouter settings of a request. Throws a RangeError when the request holds the settings of another
 * provider, which is a bug in the caller.
 */
export function openRouterSettingsOf(req: LlmRequest): OpenRouterSettings {
  const { settings } = req;
  if (settings.provider !== "openrouter") {
    throw new RangeError(
      `The OpenRouter provider cannot send settings for "${settings.provider}".`,
    );
  }
  return settings;
}

/** The `reasoning` field that a reasoning effort adds to the body. `default` adds none, so OpenRouter decides. */
export function reasoningFields(effort: OpenAIEffort): Record<string, unknown> {
  return effort === "default" ? {} : { reasoning: { effort } };
}

/** The JSON body of a chat request: the model, the messages, the schema and the reasoning field. */
export function buildChatBody(req: LlmRequest): Record<string, unknown> {
  const settings = openRouterSettingsOf(req);
  return {
    model: settings.model,
    messages: req.messages,
    stream: false,
    response_format: {
      type: "json_schema",
      json_schema: { name: "turn_reply", strict: true, schema: req.jsonSchema },
    },
    ...reasoningFields(settings.reasoningEffort),
  };
}

/** The key from the credential source, or null when it is missing or empty. */
function optionalKey(credentials: CredentialSource): string | null {
  const key = credentials.apiKey(OPENROUTER_KEY_VARIABLE);
  return key === null || key === "" ? null : key;
}

/** The headers of a call: the attribution headers, and the bearer key when there is one. */
function headersOf(key: string | null): Record<string, string> {
  return key === null ? { ...APP_HEADERS } : { ...APP_HEADERS, Authorization: `Bearer ${key}` };
}

/** Removes the key before an error excerpt is shortened. */
function redactKey(key: string | null): (text: string) => string {
  return (text) => (key === null ? text : text.split(key).join("[key]"));
}

/**
 * The error that a failed call reports. A 401 or 403 answer is an `auth` error, and its message names the
 * variable and carries no part of the body. Any other ProviderError keeps its kind, and the key is taken out
 * of its message. Errors that are not ProviderErrors pass through unchanged.
 */
function safeError(error: unknown, key: string | null): unknown {
  if (!(error instanceof ProviderError)) {
    return error;
  }
  if (error.kind === "http" && (error.status === 401 || error.status === 403)) {
    return new ProviderError(
      "auth",
      `OpenRouter refused the request (HTTP ${error.status}). Check ${OPENROUTER_KEY_VARIABLE} in .env.`,
      error.status,
    );
  }
  const message = redactKey(key)(error.message);
  return new ProviderError(error.kind, message, error.status);
}

/** Reads the first choice of a chat completion. The content must be text, and the reasoning is read when given. */
function readChatBody(
  text: string,
  redact: (text: string) => string,
): Omit<LlmResult, "durationMs"> {
  const body = parseJson(text);
  if (isRecord(body) && isRecord(body.error)) {
    const message = typeof body.error.message === "string" ? body.error.message : "";
    return badResponse(`The server's answer carries an error${bodyNote(redact(message))}`);
  }
  const choice = isRecord(body) && Array.isArray(body.choices) ? body.choices[0] : undefined;
  if (!isRecord(choice) || !isRecord(choice.message)) {
    return badResponse("The reply has no choices[0].message.");
  }
  const { content, reasoning } = choice.message;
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

/** A price as a number, or undefined when it is missing or is not a number. Prices may be sent as text. */
function priceOf(value: unknown): number | undefined {
  const parsed: unknown = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : undefined;
}

/** True when both the prompt and the completion price are zero, and null when either price is missing. */
function freeOf(pricing: unknown): boolean | null {
  if (!isRecord(pricing)) {
    return null;
  }
  const prompt = priceOf(pricing.prompt);
  const completion = priceOf(pricing.completion);
  if (prompt === undefined || completion === undefined) {
    return null;
  }
  return prompt === 0 && completion === 0;
}

/** Reads the models of GET /v1/models, sorted by label. A model without a name is labelled with its id. */
function readModels(text: string): ModelInfo[] {
  const body = parseJson(text);
  if (!isRecord(body) || !Array.isArray(body.data)) {
    return badResponse("The model list has no data array.");
  }
  const models = body.data.map((item: unknown): ModelInfo => {
    if (!isRecord(item) || typeof item.id !== "string") {
      return badResponse("A model in the list has no text id.");
    }
    const label = typeof item.name === "string" && item.name.trim() !== "" ? item.name : item.id;
    return { id: item.id, label, free: freeOf(item.pricing) };
  });
  return models.sort((a, b) => a.label.localeCompare(b.label, "en"));
}

/**
 * Creates an OpenRouter provider. It is stateless, so one instance serves every seat. Each call reads the key
 * again from the credential source, and a chat call with no key makes no request.
 */
export function createOpenRouterProvider(options: OpenRouterOptions): LlmProvider {
  const { credentials } = options;
  const fetcher: FetchFunction = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  return {
    id: "openrouter",

    async chat(req: LlmRequest): Promise<LlmResult> {
      const timeoutMs = timeoutLimit(req.timeoutMs);
      const key = optionalKey(credentials);
      if (key === null) {
        throw new ProviderError("auth", `Set ${OPENROUTER_KEY_VARIABLE} in .env.`);
      }
      const started = performance.now();
      const redact = redactKey(key);
      try {
        const text = await send(
          fetcher,
          CHAT_URL,
          {
            method: "POST",
            headers: headersOf(key),
            body: JSON.stringify(buildChatBody(req)),
          },
          { signal: req.signal, timeoutMs, redact },
        );
        return { ...readChatBody(text, redact), durationMs: performance.now() - started };
      } catch (error) {
        throw safeError(error, key);
      }
    },

    async listModels(_query: ModelQuery, signal?: AbortSignal): Promise<ModelInfo[]> {
      // The list is public. The key is sent when there is one, and the query has no server address to read.
      const key = optionalKey(credentials);
      try {
        const text = await send(
          fetcher,
          MODELS_URL,
          { method: "GET", headers: headersOf(key) },
          { signal, timeoutMs: DEFAULT_TIMEOUT_MS, retry: false, redact: redactKey(key) },
        );
        return readModels(text);
      } catch (error) {
        throw safeError(error, key);
      }
    },
  };
}
