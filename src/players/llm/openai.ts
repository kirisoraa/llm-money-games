/** The API-key OpenAI provider uses the non-streaming Responses API. */
import {
  DEFAULT_TIMEOUT_MS,
  type FetchFunction,
  badResponse,
  isRecord,
  parseJson,
  send,
  timeoutLimit,
} from "./http.js";
import {
  type CredentialSource,
  type LlmProvider,
  type ModelInfo,
  ProviderError,
} from "./provider.js";
import { buildResponsesBody, readResponsesOutput } from "./responses.js";

export const OPENAI_KEY_VARIABLE = "OPENAI_API_KEY";
const BASE_URL = "https://api.openai.com/v1";

export interface OpenAIOptions {
  credentials: CredentialSource;
  fetch?: FetchFunction;
}

function readModels(text: string): ModelInfo[] {
  const body = parseJson(text);
  if (!isRecord(body) || !Array.isArray(body.data)) {
    return badResponse("The model list has no data array.");
  }
  return body.data
    .map((item: unknown): ModelInfo => {
      if (!isRecord(item) || typeof item.id !== "string") {
        return badResponse("A model in the list has no text id.");
      }
      return { id: item.id, label: item.id, free: null };
    })
    .sort((a, b) => a.id.localeCompare(b.id, "en"));
}

export function createOpenAIProvider({ credentials, fetch }: OpenAIOptions): LlmProvider {
  const fetcher: FetchFunction = fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function request(
    path: string,
    signal: AbortSignal | undefined,
    timeoutMs: number,
    body?: string,
  ) {
    const key = credentials.apiKey(OPENAI_KEY_VARIABLE);
    if (!key) {
      throw new ProviderError("auth", `Set ${OPENAI_KEY_VARIABLE} in .env.`);
    }
    const base = (process.env.OPENAI_BASE_URL?.trim() || BASE_URL).replace(/\/+$/, "");
    const redact = (text: string): string => text.split(key).join("[key]");
    try {
      const text = await send(
        fetcher,
        `${base}/${path}`,
        {
          method: body === undefined ? "GET" : "POST",
          headers: { Authorization: `Bearer ${key}` },
          body,
        },
        { signal, timeoutMs, redact, retry: body !== undefined },
      );
      return { text, redact };
    } catch (error) {
      if (!(error instanceof ProviderError)) {
        throw error;
      }
      if (error.kind === "http" && (error.status === 401 || error.status === 403)) {
        throw new ProviderError(
          "auth",
          redact(
            `OpenAI refused the request (HTTP ${error.status}). Check ${OPENAI_KEY_VARIABLE} in .env.`,
          ),
          error.status,
        );
      }
      throw new ProviderError(error.kind, redact(error.message), error.status);
    }
  }

  return {
    id: "openai",
    async chat(req) {
      const timeoutMs = timeoutLimit(req.timeoutMs);
      if (req.settings.provider !== "openai") {
        throw new RangeError(
          `The OpenAI provider cannot send settings for "${req.settings.provider}".`,
        );
      }
      const started = performance.now();
      const body = buildResponsesBody(req.settings, req.messages, req.jsonSchema, {
        stream: false,
      });
      const { text, redact } = await request(
        "responses",
        req.signal,
        timeoutMs,
        JSON.stringify(body),
      );
      return {
        ...readResponsesOutput(parseJson(text), { redact }),
        durationMs: performance.now() - started,
      };
    },
    async listModels(_query, signal) {
      const { text } = await request("models", signal, DEFAULT_TIMEOUT_MS);
      return readModels(text);
    },
  };
}
