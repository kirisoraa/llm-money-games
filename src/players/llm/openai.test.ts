import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FetchFunction } from "./http.js";
import { createOpenAIProvider } from "./openai.js";
import type { LlmRequest } from "./provider.js";
import { NO_CREDENTIALS } from "./registry.js";
import type { OpenAIEffort } from "./settings.js";

const KEY = "sk-test-placeholder-123";
const CHAT_URL = "https://api.openai.com/v1/responses";
const efforts: OpenAIEffort[] = ["default", "none", "minimal", "low", "medium", "high", "xhigh"];

function request(reasoningEffort: OpenAIEffort = "default"): LlmRequest {
  return {
    settings: { provider: "openai", model: "gpt-5-codex", reasoningEffort },
    messages: [
      { role: "system", content: "Play the game." },
      { role: "user", content: "Your first turn." },
      { role: "assistant", content: '{"choice":1}' },
    ],
    jsonSchema: { type: "object", properties: { choice: { type: "integer" } } },
  };
}

// Offline Responses API fixture with the wire fields used by the provider.
const responseBody = {
  id: "resp_test",
  object: "response",
  model: "gpt-5-codex",
  status: "completed",
  error: null,
  output: [
    {
      id: "rs_test",
      type: "reasoning",
      summary: [
        { type: "summary_text", text: "Compare the options." },
        { type: "summary_text", text: "Choose the second option." },
      ],
    },
    {
      id: "msg_test",
      type: "message",
      role: "assistant",
      status: "completed",
      content: [
        { type: "output_text", text: '{"choice":', annotations: [] },
        { type: "output_text", text: "2}", annotations: [] },
      ],
    },
  ],
  usage: {
    input_tokens: 210,
    output_tokens: 76,
    total_tokens: 286,
    output_tokens_details: { reasoning_tokens: 64 },
  },
};

function providerWith(fetch: FetchFunction) {
  return createOpenAIProvider({
    fetch,
    credentials: {
      ...NO_CREDENTIALS,
      apiKey: (name) => (name === "OPENAI_API_KEY" ? KEY : null),
    },
  });
}

beforeEach(() => vi.stubEnv("OPENAI_BASE_URL", undefined));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it.each(efforts)("sends a non-streaming Responses request for %s effort", async (effort) => {
  const fetch = vi.fn<FetchFunction>(async () => Response.json(responseBody));
  const req = request(effort);
  await expect(providerWith(fetch).chat(req)).resolves.toMatchObject({
    content: '{"choice":2}',
    reasoning: "Compare the options.\nChoose the second option.",
    finishReason: "completed",
    usage: { promptTokens: 210, completionTokens: 76 },
    durationMs: expect.any(Number),
  });
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    CHAT_URL,
    expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({
        Authorization: `Bearer ${KEY}`,
        "Content-Type": "application/json",
      }),
    }),
  );
  expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
    model: "gpt-5-codex",
    input: [{ role: "developer", content: "Play the game." }, ...req.messages.slice(1)],
    store: false,
    stream: false,
    text: {
      format: { type: "json_schema", name: "turn_reply", schema: req.jsonSchema, strict: false },
    },
    ...(effort === "default" ? {} : { reasoning: { effort, summary: "auto" } }),
  });
});

it("uses the base override for both endpoints and lists all model IDs sorted", async () => {
  vi.stubEnv("OPENAI_BASE_URL", "https://proxy.example.invalid/openai/v1/");
  const fetch = vi
    .fn<FetchFunction>()
    .mockResolvedValueOnce(Response.json(responseBody))
    .mockResolvedValueOnce(
      Response.json({
        object: "list",
        data: [
          { id: "whisper-1", object: "model" },
          { id: "gpt-5-codex", object: "model" },
        ],
      }),
    );
  const provider = providerWith(fetch);
  await provider.chat(request());
  await expect(provider.listModels({})).resolves.toEqual([
    { id: "gpt-5-codex", label: "gpt-5-codex", free: null },
    { id: "whisper-1", label: "whisper-1", free: null },
  ]);
  expect(fetch).toHaveBeenNthCalledWith(
    1,
    "https://proxy.example.invalid/openai/v1/responses",
    expect.anything(),
  );
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    "https://proxy.example.invalid/openai/v1/models",
    expect.objectContaining({
      method: "GET",
      headers: { Accept: "application/json", Authorization: `Bearer ${KEY}` },
    }),
  );
});

it("reports a model-list HTTP 503 without retrying", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(async () => new Response("Loading", { status: 503 }));
  const provider = providerWith(fetch);
  const result = expect(provider.listModels({})).rejects.toMatchObject({
    kind: "http",
    status: 503,
    message: "The server answered HTTP 503: Loading",
  });
  await vi.runAllTimersAsync();
  await result;
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([null, ""])("rejects missing keys (%s) without making a request", async (key) => {
  const fetch = vi.fn<FetchFunction>();
  const provider = createOpenAIProvider({
    credentials: { ...NO_CREDENTIALS, apiKey: () => key },
    fetch,
  });
  await expect(provider.chat(request())).rejects.toMatchObject({
    kind: "auth",
    message: expect.stringContaining("OPENAI_API_KEY"),
  });
  await expect(provider.listModels({})).rejects.toMatchObject({ kind: "auth" });
  expect(fetch).not.toHaveBeenCalled();
});

it.each([401, 403])("maps HTTP %i to auth without including the response body", async (status) => {
  const provider = providerWith(async () => new Response(`denied for ${KEY}`, { status }));
  await expect(provider.chat(request())).rejects.toMatchObject({
    kind: "auth",
    status,
    message: `OpenAI refused the request (HTTP ${status}). Check OPENAI_API_KEY in .env.`,
  });
});

it("redacts the request key in embedded Responses errors", async () => {
  const provider = providerWith(async () =>
    Response.json({ error: { message: `Rejected ${KEY}`, code: KEY }, output: [] }),
  );
  await expect(provider.chat(request())).rejects.toMatchObject({
    kind: "bad-response",
    message: "The server reported an error: Rejected [key] ([key])",
  });
});

it("redacts the key before truncating an HTTP error's body", async () => {
  const prefix = "a".repeat(296);
  const provider = providerWith(async () => new Response(`${prefix} ${KEY}`, { status: 400 }));
  await expect(provider.chat(request())).rejects.toMatchObject({
    kind: "http",
    status: 400,
    message: `The server answered HTTP 400: ${prefix} [ke...`,
  });
});

it("redacts the key in an unreachable error", async () => {
  const provider = providerWith(async () => {
    throw new TypeError(`fetch failed: ${KEY}`);
  });
  await expect(provider.chat(request())).rejects.toMatchObject({
    kind: "unreachable",
    message: "The server could not be reached: fetch failed: [key]",
  });
});

it("classifies malformed chat and model list bodies", async () => {
  const provider = providerWith(async () => new Response("not JSON"));
  await expect(provider.chat(request())).rejects.toMatchObject({ kind: "bad-response" });
  const malformed = providerWith(async () => Response.json({ data: [{ id: 42 }] }));
  await expect(malformed.listModels({})).rejects.toMatchObject({ kind: "bad-response" });
});

it.each(["timeout", "aborted"])("classifies %s while fetching", async (kind) => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const provider = providerWith(
    async (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }),
  );
  const result = expect(
    provider.chat({ ...request(), signal: controller.signal, timeoutMs: 10 }),
  ).rejects.toMatchObject({ kind });
  if (kind === "timeout") {
    await vi.advanceTimersByTimeAsync(10);
  } else {
    controller.abort();
  }
  await result;
});
