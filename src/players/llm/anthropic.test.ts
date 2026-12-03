import { afterEach, expect, it, vi } from "vitest";
import { createAnthropicProvider } from "./anthropic.js";
import type { LlmRequest } from "./provider.js";
import { NO_CREDENTIALS } from "./registry.js";

const KEY = "secret-anthropic-key";
const credentials = { ...NO_CREDENTIALS, apiKey: vi.fn(() => KEY) };
const request = {
  settings: {
    provider: "anthropic",
    model: "claude-test",
    thinking: "default",
    thinkingBudget: null,
    effort: "default",
  },
  messages: [{ role: "user", content: "U" }],
  jsonSchema: {},
} satisfies LlmRequest;
const reply = {
  content: [
    { type: "thinking", thinking: "First" },
    { type: "redacted_thinking", data: "opaque" },
    { type: "thinking", thinking: "Second" },
    { type: "text", text: "{" },
    { type: "text", text: "}" },
  ],
  stop_reason: "end_turn",
  usage: { input_tokens: 12, output_tokens: 34 },
};

afterEach(() => vi.unstubAllEnvs());

it.each([
  ["default", null, "default", {}],
  ["disabled", null, "low", { thinking: { type: "disabled" }, output_config: { effort: "low" } }],
  [
    "enabled",
    2048,
    "medium",
    { thinking: { type: "enabled", budget_tokens: 2048 }, output_config: { effort: "medium" } },
  ],
  ["adaptive", null, "high", { thinking: { type: "adaptive" }, output_config: { effort: "high" } }],
  ["adaptive", null, "max", { thinking: { type: "adaptive" }, output_config: { effort: "max" } }],
] as const)(
  "sends %s thinking with budget %s and %s effort",
  async (thinking, thinkingBudget, effort, fields) => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "");
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (url, init) => {
      expect(url).toBe("https://api.anthropic.com/v1/messages");
      expect(init?.method).toBe("POST");
      const headers = new Headers(init?.headers);
      expect(headers.get("x-api-key")).toBe(KEY);
      expect(headers.get("anthropic-version")).toBe("2023-06-01");
      expect(headers.get("content-type")).toBe("application/json");
      expect(JSON.parse(init?.body as string)).toStrictEqual({
        model: "claude-test",
        system: [],
        messages: [{ role: "user", content: [{ type: "text", text: "U" }] }],
        max_tokens: thinking === "enabled" ? 6144 : 8192,
        ...fields,
      });
      return Response.json(reply);
    });
    await expect(
      createAnthropicProvider({ credentials, fetch }).chat({
        ...request,
        settings: { ...request.settings, thinking, thinkingBudget, effort },
      }),
    ).resolves.toEqual({
      content: "{}",
      reasoning: "First\nSecond",
      finishReason: "end_turn",
      usage: { promptTokens: 12, completionTokens: 34 },
      durationMs: expect.any(Number),
    });
    expect(credentials.apiKey).toHaveBeenLastCalledWith("ANTHROPIC_API_KEY");
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

it.each(["https://example.test/", "https://example.test/v1/"])(
  "follows model cursors on %s and preserves API order",
  async (base) => {
    vi.stubEnv("ANTHROPIC_BASE_URL", base);
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json({ data: [{ id: "z/?", display_name: "Z" }], has_more: true, last_id: "z/?" }),
      )
      .mockResolvedValueOnce(
        Response.json({ data: [{ id: "a", display_name: "A" }], has_more: false, last_id: "a" }),
      );
    await expect(createAnthropicProvider({ credentials, fetch }).listModels({})).resolves.toEqual([
      { id: "z/?", label: "Z", free: null },
      { id: "a", label: "A", free: null },
    ]);
    expect(fetch.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ["https://example.test/v1/models", "GET"],
      ["https://example.test/v1/models?after_id=z%2F%3F", "GET"],
    ]);
  },
);

it("rejects a repeated pagination cursor", async () => {
  const fetch = vi.fn(async () => Response.json({ data: [], has_more: true, last_id: "same" }));
  await expect(
    createAnthropicProvider({ credentials, fetch }).listModels({}),
  ).rejects.toMatchObject({ kind: "bad-response" });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([
  [401, "auth"],
  [403, "auth"],
  [503, "http"],
])("maps HTTP %s without exposing the key or retrying models", async (status, kind) => {
  const fetch = vi.fn(
    async () => new Response(`Echo: ${KEY}`, { status, headers: { "Retry-After": "0" } }),
  );
  await expect(
    createAnthropicProvider({ credentials, fetch }).listModels({}),
  ).rejects.toMatchObject({
    kind,
    status,
    message: expect.not.stringContaining(KEY),
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("reports network failures without exposing the key", async () => {
  const fetch = vi.fn(async () => {
    throw new Error(`Echo: ${KEY}`);
  });
  await expect(createAnthropicProvider({ credentials, fetch }).chat(request)).rejects.toMatchObject(
    {
      kind: "unreachable",
      message: expect.stringContaining("Echo: [key]"),
    },
  );
});

it("reports malformed replies as bad-response", async () => {
  const fetch = vi.fn(async () => Response.json({ content: [{ type: "text" }] }));
  await expect(createAnthropicProvider({ credentials, fetch }).chat(request)).rejects.toMatchObject(
    { kind: "bad-response" },
  );
});

it("distinguishes cancellation from timeout", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(
    async (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }),
  );
  const provider = createAnthropicProvider({ credentials, fetch });
  await expect(provider.chat({ ...request, timeoutMs: 5 })).rejects.toMatchObject({
    kind: "timeout",
  });
  const controller = new AbortController();
  const pending = provider.chat({ ...request, signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ kind: "aborted" });
});

it("requires a key before calling either endpoint", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const provider = createAnthropicProvider({ credentials: NO_CREDENTIALS, fetch });
  await expect(provider.chat(request)).rejects.toMatchObject({
    kind: "auth",
    message: expect.stringContaining("ANTHROPIC_API_KEY"),
  });
  await expect(provider.listModels({})).rejects.toMatchObject({ kind: "auth" });
  expect(fetch).not.toHaveBeenCalled();
});
