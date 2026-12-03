import { expect, it, vi } from "vitest";
import { createClaudeSubscriptionProvider } from "./claudeSubscription.js";
import type { LlmRequest } from "./provider.js";
import { NO_CREDENTIALS } from "./registry.js";

const ACCESS = "secret-claude-access";
const BASE = "https://api.anthropic.com/v1";
const IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude.";
const request = {
  settings: {
    provider: "claude-subscription",
    model: "test-model",
    thinking: "default",
    thinkingBudget: null,
    effort: "default",
  },
  messages: [
    { role: "system", content: "Game rules" },
    { role: "user", content: "Play" },
  ],
  jsonSchema: {},
} satisfies LlmRequest;

function signedIn(fetch: typeof globalThis.fetch) {
  const credentials = {
    apiKey: vi.fn(() => "unused-key"),
    subscriptionToken: vi.fn(async () => ({ accessToken: ACCESS, accountId: null })),
  };
  return { provider: createClaudeSubscriptionProvider({ credentials, fetch }), credentials };
}

function expectOAuthHeaders(init: RequestInit | undefined) {
  const headers = new Headers(init?.headers);
  expect(headers.get("authorization")).toBe(`Bearer ${ACCESS}`);
  expect(headers.get("anthropic-version")).toBe("2023-06-01");
  expect(headers.get("anthropic-beta")).toBe("claude-code-20250219,oauth-2025-04-20");
  expect(headers.get("user-agent")).toBe("claude-cli/2.1.322");
  expect(headers.get("x-app")).toBe("cli");
  expect(headers.get("anthropic-dangerous-direct-browser-access")).toBe("true");
  expect(headers.has("x-api-key")).toBe(false);
}

it("prepends the Claude Code identity to the request and extracts the Messages output", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    expect(url).toBe(`${BASE}/messages`);
    expect(init?.method).toBe("POST");
    expectOAuthHeaders(init);
    expect(JSON.parse(init?.body as string)).toEqual({
      model: "test-model",
      max_tokens: 8192,
      system: [
        { type: "text", text: IDENTITY },
        { type: "text", text: "Game rules" },
      ],
      messages: [{ role: "user", content: [{ type: "text", text: "Play" }] }],
    });
    return Response.json({
      content: [
        { type: "thinking", thinking: "Reason" },
        { type: "text", text: "{}" },
      ],
      usage: { input_tokens: 5, output_tokens: 7 },
      stop_reason: "end_turn",
    });
  });
  const { provider, credentials } = signedIn(fetch);
  await expect(provider.chat(request)).resolves.toEqual({
    content: "{}",
    reasoning: "Reason",
    finishReason: "end_turn",
    usage: { promptTokens: 5, completionTokens: 7 },
    durationMs: expect.any(Number),
  });
  expect(credentials.subscriptionToken).toHaveBeenCalledExactlyOnceWith("claude", undefined);
  expect(credentials.apiKey).not.toHaveBeenCalled();
  expect(JSON.stringify(request.messages)).not.toContain(IDENTITY);
});

it.each([401, 403])("reports HTTP %s as a rejected sign-in for either endpoint", async (status) => {
  const { provider } = signedIn(async () => new Response(ACCESS, { status }));
  for (const result of [() => provider.chat(request), () => provider.listModels({})]) {
    await expect(result()).rejects.toMatchObject({
      kind: "auth",
      status,
      message: "The Claude sign-in was rejected. Sign in again in the Setup tab.",
    });
  }
});

it("reports the 429 usage limit without retrying or exposing the token", async () => {
  const fetch = vi.fn(
    async () =>
      new Response(`Usage limit reached for ${ACCESS}`, {
        status: 429,
        headers: { "Retry-After": "0" },
      }),
  );
  const { provider } = signedIn(fetch);
  await expect(provider.chat(request)).rejects.toMatchObject({
    kind: "http",
    status: 429,
    message: expect.stringContaining("Usage limit reached for [token]"),
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("follows model cursors with OAuth headers", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      Response.json({ data: [{ id: "z/?", display_name: "Z" }], has_more: true, last_id: "z/?" }),
    )
    .mockResolvedValueOnce(
      Response.json({ data: [{ id: "a", display_name: "A" }], has_more: false }),
    );
  const { provider, credentials } = signedIn(fetch);
  await expect(provider.listModels({})).resolves.toEqual([
    { id: "z/?", label: "Z", free: null },
    { id: "a", label: "A", free: null },
  ]);
  expect(
    fetch.mock.calls.map(([url, init]) => {
      expectOAuthHeaders(init);
      return [url, init?.method];
    }),
  ).toEqual([
    [`${BASE}/models`, "GET"],
    [`${BASE}/models?after_id=z%2F%3F`, "GET"],
  ]);
  expect(credentials.subscriptionToken).toHaveBeenCalledExactlyOnceWith("claude", undefined);
});

it("does not retry a transient model-list failure and redacts the token", async () => {
  const fetch = vi.fn(
    async () =>
      new Response(`Echo: ${ACCESS}`, {
        status: 503,
        headers: { "Retry-After": "0" },
      }),
  );
  const { provider } = signedIn(fetch);
  await expect(provider.listModels({})).rejects.toMatchObject({
    kind: "http",
    status: 503,
    message: expect.stringContaining("Echo: [token]"),
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("requires Claude sign-in before calling either endpoint", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const provider = createClaudeSubscriptionProvider({ credentials: NO_CREDENTIALS, fetch });
  await expect(provider.chat(request)).rejects.toMatchObject({ kind: "auth" });
  await expect(provider.listModels({})).rejects.toMatchObject({ kind: "auth" });
  expect(fetch).not.toHaveBeenCalled();
});
