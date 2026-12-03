import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "./messages.js";
import { buildChatBody, createOpenRouterProvider, reasoningFields } from "./openrouter.js";
import { type CredentialSource, type LlmRequest, ProviderError } from "./provider.js";
import type { OpenAIEffort } from "./settings.js";

const CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
const MODELS_URL = "https://openrouter.ai/api/v1/models";
/** A fake key. It is not a real key, and it must never appear in a message or a log. */
const KEY = "test-key-7731";
const MESSAGES: ChatMessage[] = [
  { role: "system", content: "SYSTEM" },
  { role: "user", content: "USER" },
];
const SCHEMA = {
  type: "object",
  properties: { message: { type: ["string", "null"] } },
  additionalProperties: false,
};

/** A credential source that holds the fake key under OPENROUTER_API_KEY, and no other variable. */
function credentialsWith(key: string | null): CredentialSource {
  return {
    apiKey: (envVar) => (envVar === "OPENROUTER_API_KEY" ? key : null),
    subscriptionToken: () => Promise.reject(new Error("Not used by OpenRouter.")),
  };
}

function request(
  effort: OpenAIEffort = "default",
  signal?: AbortSignal,
  timeoutMs?: number,
): LlmRequest {
  return {
    settings: {
      provider: "openrouter",
      model: "test/model:free",
      reasoningEffort: effort,
    },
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

/** A fetch mock that answers every call with the same response. */
function answering(response: () => Response) {
  return vi.fn(async () => response());
}

/** A fetch that never answers, and rejects with an AbortError once its signal fires. */
function hangUntilAborted() {
  return vi.fn(
    (_input: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      }),
  );
}

/** The URL, the headers and the parsed JSON body of the first call to a fetch mock. */
function firstCall(mock: { mock: { calls: unknown[][] } }): {
  url: string;
  method: string | undefined;
  headers: Record<string, string>;
  body: Record<string, unknown> | undefined;
} {
  const call = mock.mock.calls[0];
  if (call === undefined) {
    throw new Error("The fetch mock was not called.");
  }
  const [url, init] = call as [string, RequestInit];
  return {
    url,
    method: init.method,
    headers: { ...(init.headers as Record<string, string>) },
    body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
  };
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

describe("the chat request", () => {
  it("posts a non-streaming body with the messages and the strict schema, to the chat endpoint", async () => {
    const fetch = answering(() => jsonResponse(completion()));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    await provider.chat(request());

    const call = firstCall(fetch);
    expect(call.url).toBe(CHAT_URL);
    expect(call.method).toBe("POST");
    expect(call.body).toEqual({
      model: "test/model:free",
      messages: MESSAGES,
      stream: false,
      response_format: {
        type: "json_schema",
        json_schema: { name: "turn_reply", strict: true, schema: SCHEMA },
      },
    });
  });

  it("sends the bearer key and the attribution headers, and the JSON content type", async () => {
    const fetch = answering(() => jsonResponse(completion()));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    await provider.chat(request());

    expect(firstCall(fetch).headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${KEY}`,
      "HTTP-Referer": "https://github.com/kirisoraa/llm-money-games",
      "X-Title": "LLM Money Games",
    });
  });

  it("sends no reasoning field for the default effort", () => {
    expect(reasoningFields("default")).toEqual({});
    expect(buildChatBody(request("default")).reasoning).toBeUndefined();
    expect("reasoning" in buildChatBody(request("default"))).toBe(false);
  });

  it("sends the reasoning effort as an object for every other effort", () => {
    const efforts: OpenAIEffort[] = ["none", "minimal", "low", "medium", "high", "xhigh"];
    for (const effort of efforts) {
      expect(buildChatBody(request(effort))).toHaveProperty("reasoning", { effort });
    }
  });

  it("uses the global fetch when no fetch is given, looked up at the call", async () => {
    const global = answering(() => jsonResponse(completion()));
    vi.stubGlobal("fetch", global);
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY) });
    await provider.chat(request());
    expect(global).toHaveBeenCalledTimes(1);
  });

  it("refuses the settings of another provider with a RangeError, before any call", async () => {
    const fetch = answering(() => jsonResponse(completion()));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    const wrong: LlmRequest = {
      ...request(),
      settings: {
        provider: "llamacpp",
        serverUrl: "http://localhost:1",
        model: "m",
        thinking: "off",
      },
    };
    await expect(provider.chat(wrong)).rejects.toThrow(RangeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses a time limit that is not positive, before any call", async () => {
    const fetch = answering(() => jsonResponse(completion()));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    await expect(provider.chat(request("default", undefined, 0))).rejects.toThrow(RangeError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("the chat reply", () => {
  it("reads the content, the reasoning, the finish reason and the usage", async () => {
    const fetch = answering(() =>
      jsonResponse(completion({ content: '{"message":"hi"}', reasoning: "I think first." })),
    );
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    const result = await provider.chat(request());
    expect(result).toMatchObject({
      content: '{"message":"hi"}',
      reasoning: "I think first.",
      finishReason: "stop",
      usage: { promptTokens: 12, completionTokens: 7 },
    });
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("gives a null reasoning and a null usage when the server sends neither", async () => {
    const body = { choices: [{ message: { content: "{}" } }] };
    const fetch = answering(() => jsonResponse(body));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    await expect(provider.chat(request())).resolves.toMatchObject({
      content: "{}",
      reasoning: null,
      finishReason: null,
      usage: null,
    });
  });

  it("does not read the llama.cpp field reasoning_content", async () => {
    const fetch = answering(() => jsonResponse(completion({ reasoning_content: "llama only" })));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    await expect(provider.chat(request())).resolves.toMatchObject({ reasoning: null });
  });

  it("fails with bad-response when the reply has no choice, no message or no text", async () => {
    const bodies: unknown[] = [
      {},
      { choices: [] },
      { choices: [{ finish_reason: "stop" }] },
      { choices: [{ message: { content: null } }] },
    ];
    for (const body of bodies) {
      const fetch = answering(() => jsonResponse(body));
      const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
      const error = await errorOf(provider.chat(request()));
      expect(error.kind).toBe("bad-response");
    }
  });

  it("fails with bad-response for a body that is not JSON", async () => {
    const fetch = answering(() => new Response("<html>gateway</html>", { status: 200 }));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    expect((await errorOf(provider.chat(request()))).kind).toBe("bad-response");
  });

  it("reports an error that arrives inside a 200 answer as bad-response, with its message", async () => {
    const fetch = answering(() =>
      jsonResponse({ error: { code: 502, message: "Upstream provider is busy." } }),
    );
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    const error = await errorOf(provider.chat(request()));
    expect(error.kind).toBe("bad-response");
    expect(error.message).toContain("Upstream provider is busy.");
  });
});

describe("the chat errors", () => {
  it("maps a refused connection to unreachable", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    expect((await errorOf(provider.chat(request()))).kind).toBe("unreachable");
  });

  it("maps a non-2xx answer to http, with the status and the start of the body", async () => {
    vi.useFakeTimers();
    const fetch = answering(
      () =>
        new Response(JSON.stringify({ error: { message: "Rate limit exceeded" } }), {
          status: 429,
        }),
    );
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    const pending = errorOf(provider.chat(request()));
    await vi.advanceTimersByTimeAsync(14_000);
    const error = await pending;
    expect(error.kind).toBe("http");
    expect(error.status).toBe(429);
    expect(error.message).toContain("HTTP 429");
    expect(error.message).toContain("Rate limit exceeded");
  });

  it("maps a 401 and a 403 to auth, without the body or the key", async () => {
    for (const status of [401, 403]) {
      const fetch = answering(() => new Response(`No auth for ${KEY} at all`, { status }));
      const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
      const error = await errorOf(provider.chat(request()));
      expect(error.kind).toBe("auth");
      expect(error.status).toBe(status);
      expect(error.message).toContain("OPENROUTER_API_KEY");
      expect(error.message).not.toContain(KEY);
    }
  });

  it("maps a time limit to timeout, and not to aborted", async () => {
    const fetch = hangUntilAborted();
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    const error = await errorOf(provider.chat(request("default", undefined, 20)));
    expect(error.kind).toBe("timeout");
    expect(error.message).toContain("20 ms");
  });

  it("maps a caller's cancel to aborted, and an abort before the call starts too", async () => {
    const fetch = hangUntilAborted();
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    const controller = new AbortController();
    const pending = errorOf(provider.chat(request("default", controller.signal)));
    controller.abort();
    expect((await pending).kind).toBe("aborted");

    const done = new AbortController();
    done.abort();
    const before = answering(() => jsonResponse(completion()));
    const second = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch: before });
    expect((await errorOf(second.chat(request("default", done.signal)))).kind).toBe("aborted");
    expect(before).not.toHaveBeenCalled();
  });
});

describe("the key", () => {
  it("throws an auth error without making a call when the key is missing", async () => {
    const fetch = answering(() => jsonResponse(completion()));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(null), fetch });
    const error = await errorOf(provider.chat(request()));
    expect(error.kind).toBe("auth");
    expect(error.message).toBe("Set OPENROUTER_API_KEY in .env.");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("treats an empty key as missing", async () => {
    const fetch = answering(() => jsonResponse(completion()));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(""), fetch });
    expect((await errorOf(provider.chat(request()))).kind).toBe("auth");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("never puts the key in a message, even when the server or the network echoes it", async () => {
    const echoBody = answering(
      () => new Response(`Bad key ${KEY} for this account`, { status: 500 }),
    );
    const failing = createOpenRouterProvider({
      credentials: credentialsWith(KEY),
      fetch: echoBody,
    });
    const httpError = await errorOf(failing.chat(request()));
    expect(httpError.kind).toBe("http");
    expect(httpError.message).not.toContain(KEY);
    expect(httpError.message).toContain("[key]");

    const echoNetwork = vi.fn(async () => {
      throw new TypeError(`socket hang up while sending ${KEY}`);
    });
    const network = createOpenRouterProvider({
      credentials: credentialsWith(KEY),
      fetch: echoNetwork,
    });
    const unreachable = await errorOf(network.chat(request()));
    expect(unreachable.kind).toBe("unreachable");
    expect(unreachable.message).not.toContain(KEY);
  });

  it.each(["chat HTTP error", "chat error in a 200 response", "model list HTTP error"])(
    "redacts the reflected key before truncating a %s",
    async (scenario) => {
      const message = `${"x".repeat(290)} ${KEY}`;
      const inBody = scenario === "chat error in a 200 response";
      const fetch = answering(() =>
        inBody ? Response.json({ error: { message } }) : new Response(message, { status: 500 }),
      );
      const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
      const error = await errorOf(
        scenario === "model list HTTP error" ? provider.listModels({}) : provider.chat(request()),
      );
      expect(error.kind).toBe(inBody ? "bad-response" : "http");
      expect(error.message).toContain("[key]");
      for (let start = 0; start <= KEY.length - 8; start++) {
        expect(error.message).not.toContain(KEY.slice(start, start + 8));
      }
    },
  );

  it("never puts the key in the message of a model list error", async () => {
    const fetch = answering(() => new Response(`Denied ${KEY}`, { status: 500 }));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    const error = await errorOf(provider.listModels({}));
    expect(error.message).not.toContain(KEY);
  });
});

describe("listModels", () => {
  it("reports a model-list HTTP 503 without retrying", async () => {
    vi.useFakeTimers();
    const fetch = answering(() => new Response("Loading", { status: 503 }));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    const result = expect(provider.listModels({})).rejects.toMatchObject({
      kind: "http",
      status: 503,
      message: "The server answered HTTP 503: Loading",
    });
    await vi.runAllTimersAsync();
    await result;
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("gets the public model list, sends the key when there is one, and reads the labels", async () => {
    const fetch = answering(() =>
      jsonResponse({
        data: [
          {
            id: "b/model",
            name: "Beta Model",
            pricing: { prompt: "0", completion: "0" },
          },
          { id: "a/model", name: "Alpha Model", pricing: { prompt: "0.000001", completion: "0" } },
        ],
      }),
    );
    const provider = createOpenRouterProvider({ credentials: credentialsWith(KEY), fetch });
    const models = await provider.listModels({});

    const call = firstCall(fetch);
    expect(call.url).toBe(MODELS_URL);
    expect(call.method).toBe("GET");
    expect(call.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(models).toEqual([
      { id: "a/model", label: "Alpha Model", free: false },
      { id: "b/model", label: "Beta Model", free: true },
    ]);
  });

  it("lists without an Authorization header when no key is set", async () => {
    const fetch = answering(() => jsonResponse({ data: [{ id: "x/y" }] }));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(null), fetch });
    await provider.listModels({});
    expect(firstCall(fetch).headers.Authorization).toBeUndefined();
  });

  it("labels a model with no name by its id", async () => {
    const fetch = answering(() => jsonResponse({ data: [{ id: "x/y", name: "  " }] }));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(null), fetch });
    await expect(provider.listModels({})).resolves.toEqual([
      { id: "x/y", label: "x/y", free: null },
    ]);
  });

  it("marks a model free only when both prices are zero, as a number or as text", async () => {
    const fetch = answering(() =>
      jsonResponse({
        data: [
          { id: "num-zero", name: "A", pricing: { prompt: 0, completion: 0 } },
          { id: "text-zero", name: "B", pricing: { prompt: "0", completion: "0.0" } },
          { id: "only-prompt", name: "C", pricing: { prompt: 0, completion: "0.5" } },
          { id: "only-completion", name: "D", pricing: { prompt: "0.2", completion: 0 } },
          { id: "minus-one", name: "E", pricing: { prompt: "-1", completion: "-1" } },
          { id: "no-pricing", name: "F" },
          { id: "missing-completion", name: "G", pricing: { prompt: "0" } },
          { id: "blank-price", name: "H", pricing: { prompt: "", completion: "0" } },
        ],
      }),
    );
    const provider = createOpenRouterProvider({ credentials: credentialsWith(null), fetch });
    const models = await provider.listModels({});
    const freeById = Object.fromEntries(models.map((model) => [model.id, model.free]));
    expect(freeById).toEqual({
      "num-zero": true,
      "text-zero": true,
      "only-prompt": false,
      "only-completion": false,
      "minus-one": false,
      "no-pricing": null,
      "missing-completion": null,
      "blank-price": null,
    });
  });

  it("sorts the models by label", async () => {
    const fetch = answering(() =>
      jsonResponse({
        data: [
          { id: "3", name: "Charlie" },
          { id: "1", name: "alpha" },
          { id: "2", name: "Bravo" },
        ],
      }),
    );
    const provider = createOpenRouterProvider({ credentials: credentialsWith(null), fetch });
    const models = await provider.listModels({});
    expect(models.map((model) => model.label)).toEqual(["alpha", "Bravo", "Charlie"]);
  });

  it("fails with bad-response when the list has no data array or a model has no id", async () => {
    const bodies: unknown[] = [{}, { data: "nope" }, { data: [{ name: "no id" }] }];
    for (const body of bodies) {
      const fetch = answering(() => jsonResponse(body));
      const provider = createOpenRouterProvider({ credentials: credentialsWith(null), fetch });
      expect((await errorOf(provider.listModels({}))).kind).toBe("bad-response");
    }
  });

  it("maps a 500 answer to http with the status", async () => {
    const fetch = answering(() => new Response("down", { status: 500 }));
    const provider = createOpenRouterProvider({ credentials: credentialsWith(null), fetch });
    const error = await errorOf(provider.listModels({}));
    expect(error.kind).toBe("http");
    expect(error.status).toBe(500);
  });

  it("stops the list call when the caller's signal aborts", async () => {
    const fetch = hangUntilAborted();
    const provider = createOpenRouterProvider({ credentials: credentialsWith(null), fetch });
    const controller = new AbortController();
    const pending = errorOf(provider.listModels({}, controller.signal));
    controller.abort();
    expect((await pending).kind).toBe("aborted");
  });
});
