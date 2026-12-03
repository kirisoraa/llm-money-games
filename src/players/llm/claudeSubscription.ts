/** Claude subscription sign-in over the non-streaming Messages API. */
import { buildMessagesBody, listMessagesModels, readMessagesOutput } from "./anthropicMessages.js";
import { DEFAULT_TIMEOUT_MS, type FetchFunction, parseJson, send, timeoutLimit } from "./http.js";
import { type CredentialSource, type LlmProvider, ProviderError } from "./provider.js";

const BASE_URL = "https://api.anthropic.com/v1";
const CLAUDE_CODE_VERSION = "2.1.322";

export function createClaudeSubscriptionProvider({
  credentials,
  fetch,
}: {
  credentials: CredentialSource;
  fetch?: FetchFunction;
}): LlmProvider {
  const fetcher: FetchFunction = (url, init) =>
    (fetch ?? globalThis.fetch)(url, { ...init, redirect: "error" });

  async function withSignIn<T>(
    signal: AbortSignal | undefined,
    use: (
      request: (path: string, timeoutMs: number, body?: string) => Promise<string>,
    ) => Promise<T>,
  ): Promise<T> {
    const { accessToken } = await credentials.subscriptionToken("claude", signal);
    if (!accessToken) {
      throw new ProviderError("auth", "Sign in to Claude in the Setup tab first.");
    }
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "claude-code-20250219,oauth-2025-04-20",
      "user-agent": `claude-cli/${CLAUDE_CODE_VERSION}`,
      "x-app": "cli",
      "anthropic-dangerous-direct-browser-access": "true",
    };
    const redact = (text: string) => text.replaceAll(accessToken, "[token]");
    try {
      return await use((path, timeoutMs, body) =>
        send(
          fetcher,
          `${BASE_URL}/${path}`,
          { method: body === undefined ? "GET" : "POST", headers, body },
          {
            signal,
            timeoutMs,
            redact,
            retry: body === undefined ? false : (status) => status !== 429,
          },
        ),
      );
    } catch (error) {
      if (
        error instanceof ProviderError &&
        error.kind === "http" &&
        (error.status === 401 || error.status === 403)
      ) {
        throw new ProviderError(
          "auth",
          "The Claude sign-in was rejected. Sign in again in the Setup tab.",
          error.status,
        );
      }
      throw error;
    }
  }

  return {
    id: "claude-subscription",
    async chat(req) {
      const timeoutMs = timeoutLimit(req.timeoutMs);
      if (req.settings.provider !== "claude-subscription") {
        throw new RangeError(
          `The Claude subscription provider cannot send settings for "${req.settings.provider}".`,
        );
      }
      const started = performance.now();
      const body = buildMessagesBody(req.settings, req.messages);
      body.system.unshift({
        type: "text",
        text: "You are Claude Code, Anthropic's official CLI for Claude.",
      });
      const text = await withSignIn(req.signal, (request) =>
        request("messages", timeoutMs, JSON.stringify(body)),
      );
      return { ...readMessagesOutput(parseJson(text)), durationMs: performance.now() - started };
    },
    listModels(_query, signal) {
      return withSignIn(signal, (request) =>
        listMessagesModels((path) => request(path, DEFAULT_TIMEOUT_MS)),
      );
    },
  };
}
