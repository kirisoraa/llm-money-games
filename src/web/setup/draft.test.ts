import type { ProviderListing } from "../api.js";
import providerFixture from "./providers.fixture.json";
import { describe, expect, it } from "vitest";
import { DEFAULT_LIMITS, DEFAULT_RULES, validateConfig } from "../../engine/config.js";
import type { Defaults } from "../api.js";
import {
  type CountDraft,
  buildSetup,
  countValue,
  createDraft,
  newSeed,
  seatOfNumberText,
} from "./draft.js";

const PROVIDERS = providerFixture as ProviderListing[];

const DEFAULTS: Defaults = { DEFAULT_SYSTEM_PROMPT: "Prompt {{name}}", DEFAULT_LIMITS };

/** A draft with five mock players, which passes every check. */
function mockDraft() {
  const draft = createDraft(DEFAULTS, "seed-1", PROVIDERS);
  return {
    ...draft,
    seats: draft.seats.map((seat) => ({ ...seat, kind: "mock" as const })),
  };
}

describe("createDraft", () => {
  it("starts from five LLM seats, the default limits and the default prompt", () => {
    const draft = createDraft(DEFAULTS, "seed-1", PROVIDERS);
    expect(draft.seats.map((seat) => seat.kind)).toEqual(["llm", "llm", "llm", "llm", "llm"]);
    expect(draft.seats[0]?.systemPrompt).toBe("Prompt {{name}}");
    expect(draft.limits.preChoice).toEqual({ text: "10", unlimited: false });
    expect(draft.maxRetries).toEqual({ text: "3", unlimited: false });
    expect(draft.viewKind).toBe("spectator");
    expect(draft.balanceVisibility).toBe("private");
    expect(draft.seed).toBe("seed-1");
  });

  it("starts an unlimited limit as unlimited", () => {
    const draft = createDraft(
      { ...DEFAULTS, DEFAULT_LIMITS: { ...DEFAULT_LIMITS, market: null } },
      "s",
      PROVIDERS,
    );
    expect(draft.limits.market).toEqual({ text: "", unlimited: true });
  });
});

describe("countValue", () => {
  it("reads whole numbers of 0 or more, and null for unlimited", () => {
    expect(countValue({ text: "0", unlimited: false })).toEqual({ ok: true, value: 0 });
    expect(countValue({ text: " 12 ", unlimited: false })).toEqual({ ok: true, value: 12 });
    expect(countValue({ text: "", unlimited: true })).toEqual({ ok: true, value: null });
    expect(countValue({ text: "abc", unlimited: true })).toEqual({ ok: true, value: null });
  });

  it("refuses text that is not a whole number of 0 or more", () => {
    for (const text of ["", " ", "-1", "1.5", "1e3", "x", "99999999999999999999"]) {
      expect(countValue({ text, unlimited: false } as CountDraft)).toEqual({ ok: false });
    }
  });
});

describe("buildSetup", () => {
  it("sends five mock players that the server's check accepts", () => {
    const setup = buildSetup(mockDraft());
    expect(setup.players.map((player) => player.kind)).toEqual([
      "mock",
      "mock",
      "mock",
      "mock",
      "mock",
    ]);
    expect(setup.players[0]).toEqual({ kind: "mock", name: "Ann", strategy: "random" });
    expect(setup.limits).toEqual(DEFAULT_LIMITS);
    expect(setup.maxRetries).toBe(3);
    expect(setup.viewMode).toEqual({ kind: "spectator" });
    // The engine check of the names and limits, which the server runs too (see validate.ts).
    expect(
      validateConfig({
        seed: setup.seed,
        playerNames: setup.players.map((player) => player.name),
        limits: setup.limits,
        balanceVisibility: setup.balanceVisibility,
        rules: DEFAULT_RULES,
      }),
    ).toEqual([]);
  });

  it("sends null for an unlimited turn limit and for unlimited retries", () => {
    const draft = mockDraft();
    const setup = buildSetup({
      ...draft,
      limits: { ...draft.limits, preChoice: { text: "7", unlimited: true } },
      maxRetries: { text: "", unlimited: true },
    });
    expect(setup.limits.preChoice).toBeNull();
    expect(setup.limits.postRound).toBe(10);
    expect(setup.maxRetries).toBeNull();
  });

  it("trims the names, the seed and the server address, and keeps the LLM settings", () => {
    const draft = createDraft(DEFAULTS, "  seed-2  ", PROVIDERS);
    const seats = draft.seats.map((seat, index) =>
      index === 0
        ? {
            ...seat,
            name: "  Zoe ",
            serverUrl: " http://10.0.0.5:8080/ ",
            model: " m-1 ",
            settings: { thinking: "high" },
          }
        : seat,
    );
    const setup = buildSetup({ ...draft, seats });
    expect(setup.seed).toBe("seed-2");
    expect(setup.players[0]).toEqual({
      kind: "llm",
      name: "Zoe",
      llm: {
        provider: "llamacpp",
        serverUrl: "http://10.0.0.5:8080/",
        model: "m-1",
        thinking: "high",
        systemPrompt: "Prompt {{name}}",
      },
    });
  });

  it("sends a player view with the seat that was chosen", () => {
    const setup = buildSetup({ ...mockDraft(), viewKind: "player", viewSeat: 3 });
    expect(setup.viewMode).toEqual({ kind: "player", seat: 3 });
  });

  it("refuses to build from a draft with an invalid count", () => {
    const draft = mockDraft();
    expect(() => buildSetup({ ...draft, maxRetries: { text: "two", unlimited: false } })).toThrow(
      /maximum retries/,
    );
  });
});

describe("newSeed and seatOfNumberText", () => {
  it("makes a new seed each time, in base 36", () => {
    const first = newSeed();
    expect(first).toMatch(/^[0-9a-z]+-[0-9a-z]+$/);
    expect(newSeed()).not.toBe(first);
  });

  it("reads a 1-based seat number, and nothing else", () => {
    expect(seatOfNumberText("1")).toBe(0);
    expect(seatOfNumberText("5")).toBe(4);
    expect(seatOfNumberText("6")).toBeNull();
    expect(seatOfNumberText("x")).toBeNull();
  });
});
