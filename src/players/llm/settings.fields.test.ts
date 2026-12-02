/**
 * The generic checks of settings.ts for catalog fields that no provider uses yet: an integer field with a
 * `shownWhen`, and a provider that needs no server address. The catalog is replaced by a fake one here, so
 * the real catalog stays the llama.cpp list that the other tests check.
 */

import { describe, expect, it, vi } from "vitest";
import {
  type ProviderCatalogEntry,
  type SeatLlmSettings,
  cleanLlmSettings,
  validateLlmSettings,
} from "./settings.js";

const { FAKE } = vi.hoisted(() => {
  const fake: ProviderCatalogEntry = {
    id: "anthropic",
    label: "Fake",
    group: "api",
    credential: { kind: "env", envVar: "FAKE_KEY" },
    needsServerUrl: false,
    modelsHaveFreeFlag: false,
    settings: [
      {
        type: "select",
        key: "thinking",
        label: "Thinking",
        help: "",
        options: [
          { value: "enabled", label: "On" },
          { value: "disabled", label: "Off" },
        ],
        defaultValue: "disabled",
      },
      {
        type: "integer",
        key: "thinkingBudget",
        label: "Thinking budget",
        help: "",
        min: 1024,
        max: 8192,
        defaultValue: null,
        shownWhen: { key: "thinking", equals: "enabled" },
      },
    ],
  };
  return { FAKE: fake };
});

vi.mock("./catalog.js", () => ({
  catalogEntry: (id: string) => (id === FAKE.id ? FAKE : null),
}));

const SEAT = "Seat 2";

function seat(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    provider: "anthropic",
    model: "claude-test",
    thinking: "enabled",
    thinkingBudget: 2048,
    systemPrompt: "P",
    ...overrides,
  };
}

describe("validateLlmSettings with an integer field", () => {
  it("accepts a whole number in range when the field is shown", () => {
    expect(validateLlmSettings(SEAT, seat())).toEqual([]);
    expect(validateLlmSettings(SEAT, seat({ thinkingBudget: 1024 }))).toEqual([]);
    expect(validateLlmSettings(SEAT, seat({ thinkingBudget: 8192 }))).toEqual([]);
  });

  it("rejects a shown number that is not a whole number in range", () => {
    for (const thinkingBudget of [1023, 8193, 2048.5, "2048", null, undefined, Number.NaN]) {
      expect(validateLlmSettings(SEAT, seat({ thinkingBudget }))).toEqual([
        "Seat 2 needs a thinking budget from 1024 to 8192.",
      ]);
    }
  });

  it("accepts a field that is not shown when it holds null or nothing", () => {
    expect(validateLlmSettings(SEAT, seat({ thinking: "disabled", thinkingBudget: null }))).toEqual(
      [],
    );
    expect(
      validateLlmSettings(SEAT, seat({ thinking: "disabled", thinkingBudget: undefined })),
    ).toEqual([]);
  });

  it("rejects a number in a field that is not shown", () => {
    expect(validateLlmSettings(SEAT, seat({ thinking: "disabled", thinkingBudget: 2048 }))).toEqual(
      ["Seat 2 sets thinking budget where it does not apply."],
    );
  });

  it("does not need a server address for a provider that needs none", () => {
    expect(validateLlmSettings(SEAT, seat({ serverUrl: "not a url" }))).toEqual([]);
  });
});

describe("cleanLlmSettings with an integer field", () => {
  it("keeps the catalog fields, and drops the server address of a provider that needs none", () => {
    const dirty = {
      provider: "anthropic" as const,
      model: "claude-test",
      thinking: "enabled" as const,
      thinkingBudget: 2048,
      effort: "default" as const,
      systemPrompt: "P",
      serverUrl: "http://localhost:1",
    };
    expect(cleanLlmSettings(dirty)).toEqual({
      provider: "anthropic",
      model: "claude-test",
      thinking: "enabled",
      thinkingBudget: 2048,
      systemPrompt: "P",
    });
  });

  it("keeps the fields that the catalog names and no others", () => {
    const seatLlm = seat({ apiKey: "sk-secret" }) as unknown as SeatLlmSettings;
    expect(JSON.stringify(cleanLlmSettings(seatLlm))).not.toContain("sk-secret");
  });
});
