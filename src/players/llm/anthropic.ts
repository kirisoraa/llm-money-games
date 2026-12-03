/** The API-key Anthropic provider uses the non-streaming Messages API. */
import { DEFAULT_TIMEOUT_MS, type FetchFunction, parseJson, send, timeoutLimit } from "./http.js";
import { type CredentialSource, type LlmProvider, ProviderError } from "./provider.js";
import { buildMessagesBody, listMessagesModels, readMessagesOutput } from "./anthropicMessages.js";

export const ANTHROPIC_KEY_VARIABLE = "ANTHROPIC_API_KEY";
const BASE_URL = "https://api.anthropic.com";

export interface AnthropicOptions {
  credentials: CredentialSource;
  fetch?: FetchFunction;
}

export function createAnthropicProvider({ credentials, fetch }: AnthropicOptions): LlmProvider {
  const fetcher: FetchFunction = fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function request(
    path: string,
    signal: AbortSignal | undefined,
    timeoutMs: number,
    body?: string,
  ): Promise<string> {
    const key = credentials.apiKey(ANTHROPIC_KEY_VARIABLE);
    if (!key) {
      throw new ProviderError("auth", `Set ${ANTHROPIC_KEY_VARIABLE} in .env.`);
    }
    const base = (process.env.ANTHROPIC_BASE_URL?.trim() || BASE_URL).replace(/\/+$/, "");
    const apiBase = base.endsWith("/v1") ? base : `${base}/v1`;
    const redact = (text: string): string => text.split(key).join("[key]");
    try {
      return await send(
        fetcher,
        `${apiBase}/${path}`,
        {
          method: body === undefined ? "GET" : "POST",
          headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
          body,
        },
        { signal, timeoutMs, redact, retry: body !== undefined },
      );
    } catch (error) {
      if (!(error instanceof ProviderError)) {
        throw error;
      }
      if (error.kind === "http" && (error.status === 401 || error.status === 403)) {
        throw new ProviderError(
          "auth",
          redact(
            `Anthropic refused the request (HTTP ${error.status}). Check ${ANTHROPIC_KEY_VARIABLE} in .env.`,
          ),
          error.status,
        );
      }
      throw new ProviderError(error.kind, redact(error.message), error.status);
    }
  }

  return {
    id: "anthropic",
    async chat(req) {
      const timeoutMs = timeoutLimit(req.timeoutMs);
      if (req.settings.provider !== "anthropic") {
        throw new RangeError(
          `The Anthropic provider cannot send settings for "${req.settings.provider}".`,
        );
      }
      const started = performance.now();
      const body = buildMessagesBody(req.settings, req.messages);
      const text = await request("messages", req.signal, timeoutMs, JSON.stringify(body));
      return { ...readMessagesOutput(parseJson(text)), durationMs: performance.now() - started };
    },
    async listModels(_query, signal) {
      return listMessagesModels((path) => request(path, signal, DEFAULT_TIMEOUT_MS));
    },
  };
}
