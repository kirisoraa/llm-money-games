import { describe, expect, it } from "vitest";
import { PROVIDER_CATALOG, catalogEntry } from "./catalog.js";
import {
  type SeatLlmSettings,
  cleanLlmSettings,
  providerSettingsOf,
  validateLlmSettings,
} from "./settings.js";

const SEAT = "Seat 1";

/** A complete llama.cpp seat, as the setup form sends it. Each test changes only what it needs. */
function llamacpp(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    provider: "llamacpp",
    serverUrl: "http://localhost:33635",
    model: "gemma4-26b-a4b-qat-uncensored-mtp",
    thinking: "off",
    systemPrompt: "You play the game.",
    ...overrides,
  };
}

describe("the provider catalog", () => {
  it("lists the registered providers with the settings of the setup form", () => {
    expect(PROVIDER_CATALOG.map((entry) => entry.id)).toEqual([
      "llamacpp",
      "openrouter",
      "openai",
      "anthropic",
      "codex-subscription",
      "claude-subscription",
    ]);
    expect(catalogEntry("llamacpp")).toMatchObject({
      label: "llama.cpp",
      group: "local",
      credential: { kind: "none" },
      needsServerUrl: true,
      modelsHaveFreeFlag: false,
    });
    const [field] = catalogEntry("llamacpp")?.settings ?? [];
    expect(field).toMatchObject({ type: "select", key: "thinking", defaultValue: "default" });
    expect(field?.type === "select" ? field.options.map((option) => option.value) : []).toEqual([
      "default",
      "off",
      "low",
      "medium",
      "high",
    ]);
  });

  it("lists OpenRouter as an API provider with its key variable and the reasoning efforts", () => {
    expect(catalogEntry("openrouter")).toMatchObject({
      label: "OpenRouter",
      group: "api",
      credential: { kind: "env", envVar: "OPENROUTER_API_KEY" },
      needsServerUrl: false,
      modelsHaveFreeFlag: true,
    });
    const [field] = catalogEntry("openrouter")?.settings ?? [];
    expect(field).toMatchObject({
      type: "select",
      key: "reasoningEffort",
      label: "Reasoning effort",
      defaultValue: "default",
    });
    expect(field?.type === "select" ? field.options.map((option) => option.value) : []).toEqual([
      "default",
      "none",
      "minimal",
      "low",
      "medium",
      "high",
      "xhigh",
    ]);
  });

  it("lists OpenAI as an API provider with its key variable and the reasoning efforts", () => {
    expect(catalogEntry("openai")).toMatchObject({
      label: "OpenAI API (Codex and GPT models)",
      group: "api",
      credential: { kind: "env", envVar: "OPENAI_API_KEY" },
      needsServerUrl: false,
      modelsHaveFreeFlag: false,
    });
    const fields = catalogEntry("openai")?.settings;
    expect(fields).toHaveLength(1);
    const field = fields?.[0];
    expect(field).toMatchObject({
      type: "select",
      key: "reasoningEffort",
      label: "Reasoning effort",
      defaultValue: "default",
    });
    expect(field?.type === "select" ? field.options[0] : null).toEqual({
      value: "default",
      label: "Default (send nothing)",
    });
    expect(field?.type === "select" ? field.options.map(({ value }) => value) : []).toEqual([
      "default",
      "none",
      "minimal",
      "low",
      "medium",
      "high",
      "xhigh",
    ]);
  });

  it("lists Codex as a subscription provider with the OpenAI reasoning settings", () => {
    expect(catalogEntry("codex-subscription")).toMatchObject({
      label: "Codex (ChatGPT subscription)",
      group: "subscription",
      credential: { kind: "sign-in", vendor: "codex" },
      needsServerUrl: false,
      modelsHaveFreeFlag: false,
    });
    expect(catalogEntry("codex-subscription")?.settings).toEqual(catalogEntry("openai")?.settings);
  });

  it("offers Claude subscription sign-in with the Anthropic API settings", () => {
    expect(catalogEntry("claude-subscription")).toMatchObject({
      label: "Claude Code (Claude subscription)",
      group: "subscription",
      credential: { kind: "sign-in", vendor: "claude" },
      needsServerUrl: false,
      modelsHaveFreeFlag: false,
    });
    expect(catalogEntry("claude-subscription")?.settings).toEqual(
      catalogEntry("anthropic")?.settings,
    );
  });

  it("returns null for a provider that the catalog does not list", () => {
    expect(catalogEntry("unknown")).toBeNull();
    expect(catalogEntry("")).toBeNull();
  });
});

describe("validateLlmSettings", () => {
  it("accepts a complete llama.cpp seat", () => {
    expect(validateLlmSettings(SEAT, llamacpp())).toEqual([]);
  });

  it("accepts a server address without a scheme, as the server does", () => {
    expect(validateLlmSettings(SEAT, llamacpp({ serverUrl: "localhost:33635/" }))).toEqual([]);
  });

  it("needs LLM settings when the value is not an object", () => {
    for (const value of [null, undefined, "llamacpp", 3, []]) {
      expect(validateLlmSettings(SEAT, value)).toEqual(["Seat 1 needs LLM settings."]);
    }
  });

  it("rejects a provider that the catalog does not list, and checks no catalog field for it", () => {
    for (const provider of ["unknown", "", undefined]) {
      expect(validateLlmSettings(SEAT, llamacpp({ provider, thinking: "maximum" }))).toEqual([
        "Seat 1 has an unknown LLM provider.",
      ]);
    }
  });

  it("rejects a server address that cannot be used, with the llama.cpp text", () => {
    for (const serverUrl of ["", "   ", "ftp://example.com", "http://a b", undefined]) {
      expect(validateLlmSettings(SEAT, llamacpp({ serverUrl }))).toEqual([
        "Seat 1 needs a valid server URL, such as http://localhost:33635.",
      ]);
    }
  });

  it("rejects a missing or blank model id", () => {
    expect(validateLlmSettings(SEAT, llamacpp({ model: undefined }))).toEqual([
      "Seat 1 needs a model id.",
    ]);
    expect(validateLlmSettings(SEAT, llamacpp({ model: "  " }))).toEqual([
      "Seat 1 needs a model id.",
    ]);
  });

  it("rejects a select value that the field does not offer", () => {
    expect(validateLlmSettings(SEAT, llamacpp({ thinking: "maximum" }))).toEqual([
      "Seat 1 has an unknown thinking level.",
    ]);
    expect(validateLlmSettings(SEAT, llamacpp({ thinking: undefined }))).toEqual([
      "Seat 1 has an unknown thinking level.",
    ]);
  });

  it("rejects a system prompt that is not text", () => {
    expect(validateLlmSettings(SEAT, llamacpp({ systemPrompt: undefined }))).toEqual([
      "Seat 1 needs a system prompt.",
    ]);
  });

  it("reports every problem in the order of the checks", () => {
    expect(
      validateLlmSettings(
        SEAT,
        llamacpp({ serverUrl: "ftp://x", model: "", thinking: "x", systemPrompt: 3 }),
      ),
    ).toEqual([
      "Seat 1 needs a valid server URL, such as http://localhost:33635.",
      "Seat 1 needs a model id.",
      "Seat 1 has an unknown thinking level.",
      "Seat 1 needs a system prompt.",
    ]);
  });

  it("ignores extra keys, because the cleaning drops them", () => {
    expect(validateLlmSettings(SEAT, llamacpp({ apiKey: "sk-secret" }))).toEqual([]);
  });
});

describe("cleanLlmSettings", () => {
  it("drops an extra key such as apiKey from a seat setup", () => {
    const dirty = {
      provider: "llamacpp" as const,
      serverUrl: "http://localhost:33635",
      model: "gemma",
      thinking: "low" as const,
      systemPrompt: "You play.",
      apiKey: "sk-secret",
      token: "tok-secret",
    };
    const clean = cleanLlmSettings(dirty);
    expect(clean).toEqual({
      provider: "llamacpp",
      serverUrl: "http://localhost:33635",
      model: "gemma",
      thinking: "low",
      systemPrompt: "You play.",
    });
    expect(JSON.stringify(clean)).not.toContain("sk-secret");
  });

  it("keeps the fields of the seat, and returns a copy", () => {
    const input: SeatLlmSettings = {
      provider: "llamacpp",
      serverUrl: "http://10.0.0.5:8080",
      model: "m",
      thinking: "high",
      systemPrompt: "P",
    };
    const clean = cleanLlmSettings(input);
    expect(clean).toEqual(input);
    expect(clean).not.toBe(input);
  });

  it("refuses a provider that the catalog does not list", () => {
    const unknown = {
      provider: "unknown",
      model: "gpt",
      systemPrompt: "P",
    } as unknown as SeatLlmSettings;
    expect(() => cleanLlmSettings(unknown)).toThrow(RangeError);
  });
});

describe("providerSettingsOf", () => {
  it("returns the provider settings without the system prompt", () => {
    const seat: SeatLlmSettings = {
      provider: "llamacpp",
      serverUrl: "http://localhost:33635",
      model: "m",
      thinking: "off",
      systemPrompt: "secret prompt",
    };
    const settings = providerSettingsOf(seat);
    expect(settings).toEqual({
      provider: "llamacpp",
      serverUrl: "http://localhost:33635",
      model: "m",
      thinking: "off",
    });
    expect(seat.systemPrompt).toBe("secret prompt");
  });
});

describe("Anthropic thinking budget", () => {
  const seat = {
    provider: "anthropic",
    model: "claude-test",
    thinking: "default",
    effort: "default",
    systemPrompt: "P",
  } as const;

  it("rejects enabled thinking without a budget", () => {
    expect(validateLlmSettings("Seat 1", { ...seat, thinking: "enabled" })).toEqual([
      "Seat 1 needs a thinking budget (tokens) from 1024 to 64000.",
    ]);
    expect(
      validateLlmSettings("Seat 1", { ...seat, thinking: "enabled", thinkingBudget: 64000 }),
    ).toEqual([]);
  });

  it("saves a missing or undefined hidden budget as null", () => {
    for (const input of [seat, { ...seat, thinkingBudget: undefined }]) {
      expect(validateLlmSettings("Seat 1", input)).toEqual([]);
      const saved = JSON.stringify(cleanLlmSettings(input as SeatLlmSettings));
      expect(JSON.parse(saved)).toStrictEqual({ ...seat, thinkingBudget: null });
    }
  });
});
