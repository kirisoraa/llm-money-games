import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_CREDENTIALS, createProviderRegistry } from "./registry.js";
import { ProviderError } from "./provider.js";
import type { ProviderId } from "./settings.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("createProviderRegistry", () => {
  it("holds llama.cpp, OpenRouter, OpenAI and Anthropic, and no other provider in this version", () => {
    const registry = createProviderRegistry({ credentials: NO_CREDENTIALS });
    expect(registry.get("llamacpp")?.id).toBe("llamacpp");
    expect(registry.get("openrouter")?.id).toBe("openrouter");
    expect(registry.get("openai")?.id).toBe("openai");
    expect(registry.get("anthropic")?.id).toBe("anthropic");
    const others: ProviderId[] = ["codex-subscription", "claude-subscription"];
    for (const id of others) {
      expect(registry.get(id)).toBeNull();
    }
  });

  it("gives the same provider object on each get", () => {
    const registry = createProviderRegistry({ credentials: NO_CREDENTIALS });
    expect(registry.get("llamacpp")).toBe(registry.get("llamacpp"));
  });

  it("calls the fetch it was given for the llama.cpp provider", async () => {
    const globalMock = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", globalMock);
    const injected = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "m1" }] })));
    const registry = createProviderRegistry({ credentials: NO_CREDENTIALS, fetch: injected });
    const provider = registry.get("llamacpp");
    await expect(provider?.listModels({ serverUrl: "http://192.0.2.1:9" })).resolves.toEqual([
      { id: "m1", label: "m1", free: null },
    ]);
    expect(injected).toHaveBeenCalledTimes(1);
    expect(globalMock).not.toHaveBeenCalled();
  });
});

describe("NO_CREDENTIALS", () => {
  it("finds no API key, even when the variable is set", () => {
    vi.stubEnv("FAKE_TEST_API_KEY", "sk-test-value");
    expect(NO_CREDENTIALS.apiKey("FAKE_TEST_API_KEY")).toBeNull();
  });

  it("refuses a subscription token for either vendor with an auth error", async () => {
    for (const vendor of ["codex", "claude"] as const) {
      const error = await NO_CREDENTIALS.subscriptionToken(vendor).then(
        () => null,
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(ProviderError);
      expect((error as ProviderError).kind).toBe("auth");
      expect((error as ProviderError).message).toContain(vendor);
    }
  });
});
