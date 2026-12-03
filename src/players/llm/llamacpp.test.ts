import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "./messages.js";
import {
  buildChatBody,
  createLlamacppProvider,
  llamacppProvider,
  normaliseServerUrl,
  thinkingFields,
} from "./llamacpp.js";
import { type LlmRequest, ProviderError, type ThinkingLevel } from "./provider.js";

const URL_BASE = "http://localhost:33635";
const CHAT_URL = `${URL_BASE}/v1/chat/completions`;
const MODELS_URL = `${URL_BASE}/v1/models`;

const MESSAGES: ChatMessage[] = [
  { role: "system", content: "SYSTEM" },
  { role: "user", content: "USER" },
];
const SCHEMA = {
  type: "object",
  properties: { message: { type: ["string", "null"] } },
  additionalProperties: false,
};

/** The llama.cpp settings and the call's own options of a test request. Anything left out takes the default. */
interface RequestOverrides {
  serverUrl?: string;
  model?: string;
  thinking?: ThinkingLevel;
  signal?: AbortSignal;
  timeoutMs?: number;
}

function request(overrides: RequestOverrides = {}): LlmRequest {
  const {
    serverUrl = URL_BASE,
    model = "test-model",
    thinking = "off",
    signal,
    timeoutMs,
  } = overrides;
  return {
    settings: { provider: "llamacpp", serverUrl, model, thinking },
    messages: MESSAGES,
    jsonSchema: SCHEMA,
    signal,
    timeoutMs,
  };
}

/** A chat completion with one choice. The message fields can be replaced. */
function completion(message: Record<string, unknown> = {}, finishReason = "stop"): unknown {
  return {
    choices: [
      {
        index: 0,
        finish_reason: finishReason,
        message: { role: "assistant", content: '{"message":null}', ...message },
      },
    ],
    usage: { prompt_tokens: 12, completion_tokens: 7 },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Stubs the global fetch and returns the mock, so the tests can read the calls. */
function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response>) {
  const mock = vi.fn(impl);
  vi.stubGlobal("fetch", mock);
  return mock;
}

/** The URL and the parsed JSON body of the first call to the mock. */
function firstCall(mock: { mock: { calls: unknown[][] } }): { url: string; body: unknown } {
  const call = mock.mock.calls[0];
  if (call === undefined) {
    throw new Error("The fetch mock was not called.");
  }
  const [url, init] = call as [string, RequestInit];
  return { url, body: init.body === undefined ? undefined : JSON.parse(String(init.body)) };
}

/** A fetch that never answers, and rejects with an AbortError once its signal fires. */
function hangUntilAborted(): (url: string, init: RequestInit) => Promise<Response> {
  return (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => {
        reject(new DOMException("The operation was aborted.", "AbortError"));
      });
    });
}

async function errorOf(promise: Promise<unknown>): Promise<ProviderError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ProviderError) {
      return error;
    }
    throw error;
  }
  throw new Error("The call was expected to fail.");
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("normaliseServerUrl", () => {
  it("adds http:// when the scheme is missing", () => {
    expect(normaliseServerUrl("localhost:33635")).toBe("http://localhost:33635");
  });

  it("keeps an existing scheme and removes trailing slashes", () => {
    expect(normaliseServerUrl("https://example.com:8080//")).toBe("https://example.com:8080");
  });

  it("trims the spaces around the address", () => {
    expect(normaliseServerUrl("  127.0.0.1:8080 ")).toBe("http://127.0.0.1:8080");
  });

  it("refuses an empty address", () => {
    expect(() => normaliseServerUrl("   ")).toThrow(RangeError);
  });
});

describe("the request body for each thinking level", () => {
  const cases: [ThinkingLevel, Record<string, unknown>][] = [
    ["off", { chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0 }],
    ["low", { chat_template_kwargs: { enable_thinking: true }, reasoning_budget_tokens: 1024 }],
    ["medium", { chat_template_kwargs: { enable_thinking: true }, reasoning_budget_tokens: 4096 }],
    ["high", { chat_template_kwargs: { enable_thinking: true }, reasoning_budget_tokens: 16384 }],
  ];

  it.each(cases)("sends the fields of %s", (level, fields) => {
    expect(thinkingFields(level)).toEqual(fields);
  });

  it("sends no thinking fields for default", () => {
    expect(thinkingFields("default")).toEqual({});
  });

  it.each(["default", "off", "low", "medium", "high"] as ThinkingLevel[])(
    "posts the same chat body shape for %s",
    async (level) => {
      const mock = stubFetch(async () => jsonResponse(completion()));
      await llamacppProvider.chat(request({ thinking: level }));
      const { url, body } = firstCall(mock);
      expect(url).toBe(CHAT_URL);
      expect(body).toEqual({
        model: "test-model",
        messages: MESSAGES,
        stream: false,
        response_format: {
          type: "json_schema",
          json_schema: { name: "turn_reply", schema: SCHEMA, strict: true },
        },
        ...thinkingFields(level),
      });
    },
  );

  it("sends no thinking keys at all for default", () => {
    const body = buildChatBody(request({ thinking: "default" }));
    expect(body).not.toHaveProperty("chat_template_kwargs");
    expect(body).not.toHaveProperty("reasoning_budget_tokens");
  });

  it("sends a POST with a JSON body and no streaming", async () => {
    const mock = stubFetch(async () => jsonResponse(completion()));
    await llamacppProvider.chat(request({ serverUrl: "localhost:33635/" }));
    const init = mock.mock.calls[0]?.[1];
    expect(mock.mock.calls[0]?.[0]).toBe(CHAT_URL);
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({ "Content-Type": "application/json" });
    expect(JSON.parse(String(init?.body)).stream).toBe(false);
  });
});

describe("the reply", () => {
  it("reads the content, the reasoning, the finish reason and the usage", async () => {
    stubFetch(async () =>
      jsonResponse(
        completion({ content: '{"message":"hi"}', reasoning_content: "I think first." }, "stop"),
      ),
    );
    const result = await llamacppProvider.chat(request({ thinking: "medium" }));
    expect(result.content).toBe('{"message":"hi"}');
    expect(result.reasoning).toBe("I think first.");
    expect(result.finishReason).toBe("stop");
    expect(result.usage).toEqual({ promptTokens: 12, completionTokens: 7 });
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("returns a null reasoning when the server sends none", async () => {
    stubFetch(async () => jsonResponse(completion({ content: "{}" })));
    const result = await llamacppProvider.chat(request());
    expect(result.reasoning).toBeNull();
  });

  it("keeps an empty reasoning text as empty, not null", async () => {
    stubFetch(async () => jsonResponse(completion({ content: "{}", reasoning_content: "" })));
    const result = await llamacppProvider.chat(request());
    expect(result.reasoning).toBe("");
  });

  it("returns a null usage and a null finish reason when the server omits them", async () => {
    const body = { choices: [{ message: { content: "{}" } }] };
    stubFetch(async () => jsonResponse(body));
    const result = await llamacppProvider.chat(request());
    expect(result.usage).toBeNull();
    expect(result.finishReason).toBeNull();
  });

  it("returns a null usage when the token counts are not numbers", async () => {
    const body = { ...(completion({ content: "{}" }) as object), usage: { prompt_tokens: "12" } };
    stubFetch(async () => jsonResponse(body));
    const result = await llamacppProvider.chat(request());
    expect(result.usage).toBeNull();
  });

  it("sends the signal to fetch, so the caller can cancel the call", async () => {
    const mock = stubFetch(async () => jsonResponse(completion()));
    await llamacppProvider.chat(request());
    expect(mock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses a time limit that is not a positive number", async () => {
    stubFetch(async () => jsonResponse(completion()));
    await expect(llamacppProvider.chat(request({ timeoutMs: 0 }))).rejects.toThrow(RangeError);
  });
});

describe("the error kinds of chat", () => {
  it("maps a network failure to unreachable", async () => {
    stubFetch(async () => {
      throw new TypeError("fetch failed");
    });
    const error = await errorOf(llamacppProvider.chat(request()));
    expect(error.kind).toBe("unreachable");
    expect(error.message).toContain("fetch failed");
  });

  it("maps a non-2xx answer to http, with the status and a body excerpt", async () => {
    vi.useFakeTimers();
    stubFetch(async () => new Response("  the   model\n is busy ", { status: 503 }));
    const pending = errorOf(llamacppProvider.chat(request()));
    await vi.advanceTimersByTimeAsync(14_000);
    const error = await pending;
    expect(error.kind).toBe("http");
    expect(error.status).toBe(503);
    expect(error.message).toBe("The server answered HTTP 503: the model is busy");
  });

  it("shortens a long error body and marks the cut", async () => {
    stubFetch(async () => new Response("x".repeat(1000), { status: 500 }));
    const error = await errorOf(llamacppProvider.chat(request()));
    expect(error.kind).toBe("http");
    expect(error.message.endsWith("...")).toBe(true);
    expect(error.message.length).toBeLessThan(400);
  });

  it("says when an error answer has no body", async () => {
    vi.useFakeTimers();
    stubFetch(async () => new Response("", { status: 502 }));
    const pending = errorOf(llamacppProvider.chat(request()));
    await vi.advanceTimersByTimeAsync(14_000);
    const error = await pending;
    expect(error.message).toBe("The server answered HTTP 502 with no body");
  });

  it("maps a call that runs past its time limit to timeout", async () => {
    stubFetch(hangUntilAborted());
    const error = await errorOf(llamacppProvider.chat(request({ timeoutMs: 20 })));
    expect(error.kind).toBe("timeout");
    expect(error.message).toContain("20 ms");
  });

  it("maps a time limit that runs out while the body is still arriving to timeout", async () => {
    stubFetch(
      async (_url, init) =>
        ({
          ok: true,
          status: 200,
          text: () =>
            new Promise<string>((_resolve, reject) => {
              init.signal?.addEventListener("abort", () => {
                reject(new DOMException("The operation was aborted.", "AbortError"));
              });
            }),
        }) as unknown as Response,
    );
    const error = await errorOf(llamacppProvider.chat(request({ timeoutMs: 20 })));
    expect(error.kind).toBe("timeout");
  });

  it("maps a cancel by the caller to aborted", async () => {
    stubFetch(hangUntilAborted());
    const controller = new AbortController();
    const pending = llamacppProvider.chat(
      request({ signal: controller.signal, timeoutMs: 60_000 }),
    );
    controller.abort();
    const error = await errorOf(pending);
    expect(error.kind).toBe("aborted");
  });

  it("does not send a call whose signal is already cancelled", async () => {
    const mock = stubFetch(async () => jsonResponse(completion()));
    const controller = new AbortController();
    controller.abort();
    const error = await errorOf(llamacppProvider.chat(request({ signal: controller.signal })));
    expect(error.kind).toBe("aborted");
    expect(mock).not.toHaveBeenCalled();
  });

  it("maps a 2xx body that is not JSON to bad-response", async () => {
    stubFetch(async () => new Response("<html>oops</html>", { status: 200 }));
    const error = await errorOf(llamacppProvider.chat(request()));
    expect(error.kind).toBe("bad-response");
  });

  it("maps a body without choices to bad-response", async () => {
    stubFetch(async () => jsonResponse({ choices: [] }));
    const error = await errorOf(llamacppProvider.chat(request()));
    expect(error.kind).toBe("bad-response");
    expect(error.message).toContain("choices[0].message");
  });

  it("maps a reply whose content is not text to bad-response", async () => {
    stubFetch(async () => jsonResponse(completion({ content: null })));
    const error = await errorOf(llamacppProvider.chat(request()));
    expect(error.kind).toBe("bad-response");
    expect(error.message).toContain("content");
  });

  it("maps a body that is not an object to bad-response", async () => {
    stubFetch(async () => jsonResponse(["not", "an", "object"]));
    const error = await errorOf(llamacppProvider.chat(request()));
    expect(error.kind).toBe("bad-response");
  });
});

describe("listModels", () => {
  it("reports a model-list HTTP 503 without retrying", async () => {
    vi.useFakeTimers();
    const fetch = stubFetch(async () => new Response("Loading", { status: 503 }));
    const provider = llamacppProvider;
    const result = expect(provider.listModels({ serverUrl: URL_BASE })).rejects.toMatchObject({
      kind: "http",
      status: 503,
      message: "The server answered HTTP 503: Loading",
    });
    await vi.runAllTimersAsync();
    await result;
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reads GET /v1/models and returns the ids in the server's order", async () => {
    const mock = stubFetch(async () =>
      jsonResponse({
        data: [{ id: "model-a", object: "model" }, { id: "model-b" }],
      }),
    );
    const ids = await llamacppProvider.listModels({ serverUrl: "localhost:33635/" });
    expect(ids).toEqual([
      { id: "model-a", label: "model-a", free: null },
      { id: "model-b", label: "model-b", free: null },
    ]);
    expect(mock.mock.calls[0]?.[0]).toBe(MODELS_URL);
    expect(mock.mock.calls[0]?.[1]?.method).toBe("GET");
  });

  it("returns an empty list when the server has no models", async () => {
    stubFetch(async () => jsonResponse({ data: [] }));
    await expect(llamacppProvider.listModels({ serverUrl: URL_BASE })).resolves.toEqual([]);
  });

  it("maps a non-2xx answer to http", async () => {
    stubFetch(async () => new Response("down", { status: 500 }));
    const error = await errorOf(llamacppProvider.listModels({ serverUrl: URL_BASE }));
    expect(error.kind).toBe("http");
    expect(error.status).toBe(500);
  });

  it("maps a network failure to unreachable", async () => {
    stubFetch(async () => {
      throw new TypeError("connect ECONNREFUSED");
    });
    const error = await errorOf(llamacppProvider.listModels({ serverUrl: URL_BASE }));
    expect(error.kind).toBe("unreachable");
  });

  it("maps a list without a data array to bad-response", async () => {
    stubFetch(async () => jsonResponse({ models: [] }));
    const error = await errorOf(llamacppProvider.listModels({ serverUrl: URL_BASE }));
    expect(error.kind).toBe("bad-response");
  });

  it("maps a model without a text id to bad-response", async () => {
    stubFetch(async () => jsonResponse({ data: [{ id: 3 }] }));
    const error = await errorOf(llamacppProvider.listModels({ serverUrl: URL_BASE }));
    expect(error.kind).toBe("bad-response");
  });

  it("maps a cancel by the caller to aborted", async () => {
    stubFetch(hangUntilAborted());
    const controller = new AbortController();
    const pending = llamacppProvider.listModels({ serverUrl: URL_BASE }, controller.signal);
    controller.abort();
    const error = await errorOf(pending);
    expect(error.kind).toBe("aborted");
  });

  it("refuses a list without a server address", async () => {
    await expect(llamacppProvider.listModels({})).rejects.toThrow(RangeError);
  });

  it("has the llamacpp id", () => {
    expect(llamacppProvider.id).toBe("llamacpp");
  });
});

describe("the settings and the fetch of the provider", () => {
  it("refuses the settings of another provider, and makes no call", async () => {
    const mock = stubFetch(async () => jsonResponse(completion()));
    const other: LlmRequest = {
      settings: { provider: "openai", model: "gpt", reasoningEffort: "low" },
      messages: MESSAGES,
      jsonSchema: SCHEMA,
    };
    await expect(llamacppProvider.chat(other)).rejects.toThrow(RangeError);
    expect(mock).not.toHaveBeenCalled();
  });

  it("calls the fetch it was given, and not the global one", async () => {
    const globalMock = stubFetch(async () => jsonResponse(completion()));
    const injected = vi.fn(async () => jsonResponse(completion({ content: '{"message":"x"}' })));
    const provider = createLlamacppProvider({ fetch: injected });
    const result = await provider.chat(request());
    expect(result.content).toBe('{"message":"x"}');
    expect(injected).toHaveBeenCalledTimes(1);
    expect(globalMock).not.toHaveBeenCalled();
  });
});
