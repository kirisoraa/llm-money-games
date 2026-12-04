/** The ChatGPT subscription provider uses the private Codex Responses SSE endpoint. */
import {
  DEFAULT_TIMEOUT_MS,
  type FetchFunction,
  badResponse,
  isRecord,
  parseJson,
  send,
  sendStreaming,
  timeoutLimit,
} from "./http.js";
import {
  type CredentialSource,
  type LlmProvider,
  type ModelInfo,
  ProviderError,
} from "./provider.js";
import { buildResponsesBody, readResponsesOutput, readTextParts } from "./responses.js";
import { readSse } from "./sse.js";

const BASE_URL = "https://chatgpt.com/backend-api/codex";
// A released Codex client version for model catalog negotiation.
const CLIENT_VERSION = "0.173.0";

// Keep deltas by output and part index so a done item can replace its deltas
// without duplicating them or overwriting text from other items.
class StreamParts {
  private readonly items = new Map<number, Map<number, string>>();

  append(outputIndex: number, partIndex: number, delta: string) {
    if (!delta) return;
    let parts = this.items.get(outputIndex);
    if (!parts) this.items.set(outputIndex, (parts = new Map()));
    parts.set(partIndex, (parts.get(partIndex) ?? "") + delta);
  }

  finish(outputIndex: number, texts: string[]) {
    if (texts.some(Boolean)) this.items.set(outputIndex, new Map(texts.entries()));
  }

  parts(type: string) {
    const ordered = <T>(map: Map<number, T>) => [...map].sort(([a], [b]) => a - b);
    return ordered(this.items).flatMap(([, parts]) =>
      ordered(parts).map(([, text]) => ({ type, text })),
    );
  }
}

async function readCompletion(response: Response, redact: (text: string) => string) {
  if (!response.body) return badResponse("The Codex reply has no event stream.");
  const text = new StreamParts();
  const reasoning = new StreamParts();
  for await (const frame of readSse(response.body)) {
    if (frame.data === "[DONE]") break;
    const event = parseJson(frame.data);
    if (!isRecord(event)) return badResponse("The Codex stream contains an invalid event.");
    const type = event.type ?? frame.event;
    const outputIndex = typeof event.output_index === "number" ? event.output_index : 0;
    if (type === "response.output_text.delta" || type === "response.reasoning_summary_text.delta") {
      if (typeof event.delta !== "string") return badResponse("A Codex delta has no text.");
      const isText = type === "response.output_text.delta";
      const parts = isText ? text : reasoning;
      const index = isText ? event.content_index : event.summary_index;
      parts.append(outputIndex, typeof index === "number" ? index : 0, event.delta);
    }
    if (type === "response.output_item.done" && isRecord(event.item)) {
      if (event.item.type === "message") {
        text.finish(outputIndex, readTextParts(event.item.content, "output_text"));
      } else if (event.item.type === "reasoning") {
        reasoning.finish(outputIndex, readTextParts(event.item.summary ?? [], "summary_text"));
      }
    }
    if (
      type === "response.completed" ||
      type === "response.done" ||
      type === "response.incomplete"
    ) {
      const final = event.response;
      if (!isRecord(final)) return badResponse("The Codex stream has no final response object.");
      const content = text.parts("output_text");
      const summary = reasoning.parts("summary_text");
      const output = [
        ...(content.length ? [{ type: "message", content }] : []),
        ...(summary.length ? [{ type: "reasoning", summary }] : []),
      ];
      const incomplete = type === "response.incomplete" || final.status === "incomplete";
      const result = readResponsesOutput(
        {
          ...final,
          output: output.length ? output : (final.output ?? (incomplete ? [] : undefined)),
        },
        { allowEmptyText: incomplete, redact },
      );
      if (!incomplete) return result;
      const details = final.incomplete_details;
      const reason = isRecord(details) ? details.reason : undefined;
      return {
        ...result,
        finishReason: typeof reason === "string" && reason ? reason : "incomplete",
      };
    }
    if (type === "response.failed" || type === "error") {
      const failure = isRecord(event.response) ? event.response.error : event.error;
      const message = isRecord(failure) ? failure.message : event.message;
      throw new ProviderError(
        "http",
        redact(typeof message === "string" ? message : "The Codex response failed."),
      );
    }
  }
  return badResponse("The Codex stream ended without a completed response.");
}

function readModels(text: string): ModelInfo[] {
  const body = parseJson(text);
  if (!isRecord(body) || !Array.isArray(body.models)) {
    return badResponse("The Codex model list has no models array.");
  }
  const models: ModelInfo[] = [];
  for (const model of body.models as unknown[]) {
    if (!isRecord(model)) return badResponse("The Codex model list contains an invalid model.");
    if (model.visibility === "hide" || model.visibility === "none") continue;
    if (typeof model.slug !== "string") return badResponse("A Codex model has no text slug.");
    const label =
      typeof model.display_name === "string" && model.display_name
        ? model.display_name
        : model.slug;
    models.push({ id: model.slug, label, free: null });
  }
  return models;
}

export function createCodexSubscriptionProvider({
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
    request: (headers: Record<string, string>, redact: (text: string) => string) => Promise<T>,
  ): Promise<T> {
    const { accessToken, accountId } = await credentials.subscriptionToken("codex", signal);
    if (!accessToken || !accountId)
      throw new ProviderError("auth", "Sign in to Codex in the Setup tab first.");
    const redact = (text: string) => text.replaceAll(accessToken, "[token]");
    try {
      return await request(
        {
          Authorization: `Bearer ${accessToken}`,
          "chatgpt-account-id": accountId,
          "OpenAI-Beta": "responses=experimental",
          originator: "llm_money_games",
        },
        redact,
      );
    } catch (error) {
      if (
        error instanceof ProviderError &&
        error.kind === "http" &&
        (error.status === 401 || error.status === 403)
      ) {
        throw new ProviderError(
          "auth",
          "The Codex sign-in was rejected. Sign in again in the Setup tab.",
          error.status,
        );
      }
      throw error;
    }
  }

  return {
    id: "codex-subscription",
    async chat(req) {
      const timeoutMs = timeoutLimit(req.timeoutMs);
      if (req.settings.provider !== "codex-subscription") {
        throw new RangeError(
          `The Codex subscription provider cannot send settings for "${req.settings.provider}".`,
        );
      }
      const started = performance.now();
      const body = buildResponsesBody(req.settings, req.messages, req.jsonSchema, { stream: true });
      const result = await withSignIn(req.signal, (headers, redact) =>
        sendStreaming(
          fetcher,
          `${BASE_URL}/responses`,
          {
            method: "POST",
            headers: { ...headers, Accept: "text/event-stream" },
            body: JSON.stringify({
              ...body,
              ...(body.reasoning ? { include: ["reasoning.encrypted_content"] } : {}),
            }),
          },
          { signal: req.signal, timeoutMs, redact, retry: (status) => status !== 429 },
          (response) => readCompletion(response, redact),
        ),
      );
      return { ...result, durationMs: performance.now() - started };
    },
    listModels(_query, signal) {
      return withSignIn(signal, async (headers, redact) =>
        readModels(
          await send(
            fetcher,
            `${BASE_URL}/models?client_version=${CLIENT_VERSION}`,
            { method: "GET", headers },
            {
              signal,
              timeoutMs: DEFAULT_TIMEOUT_MS,
              redact,
              retry: false,
            },
          ),
        ),
      );
    },
  };
}
