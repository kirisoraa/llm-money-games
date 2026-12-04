import { expect, it, vi } from "vitest";
import { createCodexSubscriptionProvider } from "./codexSubscription.js";
import type { LlmRequest } from "./provider.js";
import { NO_CREDENTIALS } from "./registry.js";

const BASE = "https://chatgpt.com/backend-api/codex";
const ACCESS = "fixture-access-token";
const ACCOUNT = "fixture-account-id";
const request: LlmRequest = {
  settings: { provider: "codex-subscription", model: "test-model", reasoningEffort: "high" },
  messages: [{ role: "system", content: "Play the game." }],
  jsonSchema: { type: "object" },
};

// Offline wire-format fixture; no subscription credentials or live calls are used.
const completed = `event: response.completed
data: {"type":"response.completed","response":{"status":"completed","error":null,"output":[{"type":"reasoning","summary":[{"type":"summary_text","text":"Compare the options."},{"type":"summary_text","text":"Choose two."}]},{"type":"message","content":[{"type":"output_text","text":"{\\"choice\\":2}"}]}],"usage":{"input_tokens":17,"output_tokens":9}}}

`;

function fixture(fetch: typeof globalThis.fetch) {
  const subscriptionToken = vi.fn(async () => ({ accessToken: ACCESS, accountId: ACCOUNT }));
  return {
    subscriptionToken,
    provider: createCodexSubscriptionProvider({
      fetch,
      credentials: { ...NO_CREDENTIALS, subscriptionToken },
    }),
  };
}

it.each(["high", "default"] as const)(
  "sends the streaming Responses body with %s effort",
  async (reasoningEffort) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(completed));
    const { provider, subscriptionToken } = fixture(fetch);
    const signal = new AbortController().signal;
    await expect(
      provider.chat({
        ...request,
        settings: { ...request.settings, provider: "codex-subscription", reasoningEffort },
        signal,
      }),
    ).resolves.toMatchObject({
      content: '{"choice":2}',
      reasoning: "Compare the options.\nChoose two.",
      finishReason: "completed",
      usage: { promptTokens: 17, completionTokens: 9 },
      durationMs: expect.any(Number),
    });
    expect(subscriptionToken).toHaveBeenCalledWith("codex", signal);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${BASE}/responses`);
    expect(init?.method).toBe("POST");
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      authorization: `Bearer ${ACCESS}`,
      "chatgpt-account-id": ACCOUNT,
      "openai-beta": "responses=experimental",
      originator: "llm_money_games",
      accept: "text/event-stream",
      "content-type": "application/json",
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      model: "test-model",
      stream: true,
      store: false,
      input: [{ role: "developer", content: "Play the game." }],
      text: {
        format: {
          type: "json_schema",
          name: "turn_reply",
          schema: request.jsonSchema,
          strict: false,
        },
      },
      ...(reasoningEffort === "default"
        ? {}
        : {
            reasoning: { effort: "high", summary: "auto" },
            include: ["reasoning.encrypted_content"],
          }),
    });
  },
);

function stream(...events: Array<Record<string, unknown>>) {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
}

const textDelta = (delta: string, output_index = 1) => ({
  type: "response.output_text.delta",
  output_index,
  content_index: 0,
  delta,
});
const summaryDelta = (delta: string, summary_index = 0) => ({
  type: "response.reasoning_summary_text.delta",
  output_index: 0,
  summary_index,
  delta,
});
const messageItem = (text: string) => ({
  type: "message",
  content: [{ type: "output_text", text }],
});
const reasoningItem = (text: string) => ({
  type: "reasoning",
  summary: [{ type: "summary_text", text }],
});
const itemDone = (output_index: number, item: object) => ({
  type: "response.output_item.done",
  output_index,
  item,
});

it("collects deltas with an empty terminal output, using terminal status and usage", async () => {
  const wire = stream(
    summaryDelta("Compare"),
    summaryDelta(" options."),
    summaryDelta("Choose two.", 1),
    textDelta('{"choice":'),
    textDelta("2}"),
    {
      type: "response.completed",
      response: {
        output: [],
        status: "completed",
        usage: { input_tokens: 17, output_tokens: 9 },
      },
    },
  );
  await expect(
    fixture(async () => new Response(wire)).provider.chat(request),
  ).resolves.toMatchObject({
    content: '{"choice":2}',
    reasoning: "Compare options.\nChoose two.",
    finishReason: "completed",
    usage: { promptTokens: 17, completionTokens: 9 },
  });
});

it("collects done items without deltas and handles response.done with partial final output", async () => {
  const wire = stream(
    itemDone(2, messageItem("2}")),
    itemDone(0, reasoningItem("Choose two.")),
    itemDone(1, messageItem('{"choice":')),
    { type: "response.done", response: { output: [messageItem("2}")], status: "completed" } },
  );
  await expect(
    fixture(async () => new Response(wire)).provider.chat(request),
  ).resolves.toMatchObject({
    content: '{"choice":2}',
    reasoning: "Choose two.",
    finishReason: "completed",
  });
});

it("replaces deltas for a finished item without duplicating or discarding other items", async () => {
  const wire = stream(
    summaryDelta("Choose"),
    itemDone(0, reasoningItem("Choose two.")),
    textDelta('{"choice'),
    itemDone(1, messageItem('{"choice":')),
    textDelta("2}", 2),
    { type: "response.completed", response: { status: "completed" } },
  );
  await expect(
    fixture(async () => new Response(wire)).provider.chat(request),
  ).resolves.toMatchObject({
    content: '{"choice":2}',
    reasoning: "Choose two.",
  });
});

it.each([
  {
    content: '{"choice":2}',
    details: { reason: "max_output_tokens" },
    reason: "max_output_tokens",
  },
  { content: "", details: undefined, reason: "incomplete" },
])("returns incomplete output with finish reason $reason", async ({ content, details, reason }) => {
  const wire = stream(textDelta(content), {
    type: "response.incomplete",
    response: {
      status: "incomplete",
      output: [],
      incomplete_details: details,
      usage: { input_tokens: 17, output_tokens: 9 },
    },
  });
  await expect(
    fixture(async () => new Response(wire)).provider.chat(request),
  ).resolves.toMatchObject({
    content,
    finishReason: reason,
    usage: { promptTokens: 17, completionTokens: 9 },
  });
});

it("surfaces a redacted embedded error in response.completed", async () => {
  const wire = stream({
    type: "response.completed",
    response: { error: { message: `Rejected ${ACCESS}` }, output: [] },
  });
  const { provider } = fixture(async () => new Response(wire));
  await expect(provider.chat(request)).rejects.toMatchObject({
    kind: "bad-response",
    message: "The server reported an error: Rejected [token]",
  });
});

it.each([
  `data: {"type":"response.failed","response":{"error":{"message":"Rejected ${ACCESS}"}}}\n\n`,
  `event: error\ndata: {"message":"Rejected ${ACCESS}"}\n\n`,
])("maps streamed failure to a redacted HTTP error", async (stream) => {
  const { provider } = fixture(async () => new Response(stream));
  await expect(provider.chat(request)).rejects.toMatchObject({
    kind: "http",
    message: "Rejected [token]",
  });
});

it("rejects a stream cut off in an undispatched completion event", async () => {
  const { provider } = fixture(async () => new Response(completed.trimEnd()));
  await expect(provider.chat(request)).rejects.toMatchObject({
    kind: "bad-response",
    message: expect.stringContaining("without a completed response"),
  });
});

it.each([401, 403])("maps HTTP %s to rejected sign-in", async (status) => {
  const { provider } = fixture(async () => new Response(ACCESS, { status }));
  await expect(provider.chat(request)).rejects.toMatchObject({
    kind: "auth",
    status,
    message: "The Codex sign-in was rejected. Sign in again in the Setup tab.",
  });
});

it("shows the 429 usage limit without retrying or leaking the token", async () => {
  const fetch = vi.fn(async () =>
    Response.json(
      { error: { type: "usage_limit_reached", message: `Usage limit reached for ${ACCESS}` } },
      { status: 429 },
    ),
  );
  await expect(fixture(fetch).provider.chat(request)).rejects.toMatchObject({
    kind: "http",
    status: 429,
    message: expect.stringContaining("Usage limit reached for [token]"),
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("fetches the official model catalog and filters non-listed models", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({
      models: [
        { slug: "one", display_name: "First", visibility: "list" },
        { slug: "internal", visibility: "hide" },
        { slug: "two", visibility: "list" },
        { slug: "unlisted", visibility: "none" },
      ],
    }),
  );
  await expect(fixture(fetch).provider.listModels({})).resolves.toEqual([
    { id: "one", label: "First", free: null },
    { id: "two", label: "two", free: null },
  ]);
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toMatch(new RegExp(`^${BASE}/models\\?client_version=\\d+\\.\\d+\\.\\d+$`));
  expect(init?.method).toBe("GET");
  const headers = new Headers(init?.headers);
  expect(headers.get("authorization")).toBe(`Bearer ${ACCESS}`);
  expect(headers.get("chatgpt-account-id")).toBe(ACCOUNT);
});

it("passes model list errors through without retries", async () => {
  const fetch = vi.fn(async () => new Response(ACCESS, { status: 503 }));
  await expect(fixture(fetch).provider.listModels({})).rejects.toMatchObject({
    kind: "http",
    status: 503,
    message: "The server answered HTTP 503: [token]",
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("rejects missing sign-in before calling fetch", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const provider = createCodexSubscriptionProvider({ fetch, credentials: NO_CREDENTIALS });
  await expect(provider.chat(request)).rejects.toMatchObject({ kind: "auth" });
  await expect(provider.listModels({})).rejects.toMatchObject({ kind: "auth" });
  expect(fetch).not.toHaveBeenCalled();
});

it("applies the transport timeout while waiting for SSE body bytes", async () => {
  const { provider } = fixture(
    async (_url, init) =>
      new Response(
        new ReadableStream({
          start(controller) {
            init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason), {
              once: true,
            });
          },
        }),
      ),
  );
  await expect(provider.chat({ ...request, timeoutMs: 10 })).rejects.toMatchObject({
    kind: "timeout",
  });
});

it("returns at completion and cancels the body without waiting for EOF", async () => {
  const cancel = vi.fn();
  const { provider } = fixture(
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(completed));
          },
          cancel,
        }),
      ),
  );
  await expect(provider.chat({ ...request, timeoutMs: 100 })).resolves.toMatchObject({
    content: '{"choice":2}',
  });
  expect(cancel).toHaveBeenCalledOnce();
});
