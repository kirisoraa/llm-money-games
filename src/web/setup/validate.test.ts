import type { ProviderListing } from "../api.js";
import providerFixture from "./providers.fixture.json";
import { describe, expect, it } from "vitest";
import { DEFAULT_LIMITS } from "../../engine/config.js";
import type { Defaults } from "../api.js";
import { type SetupDraft, createDraft } from "./draft.js";
import { COUNT_MESSAGE, fieldId, isServerUrl, validateDraft } from "./validate.js";

const PROVIDERS = providerFixture as ProviderListing[];

const DEFAULTS: Defaults = { DEFAULT_SYSTEM_PROMPT: "Prompt", DEFAULT_LIMITS };

/** A draft of five LLM seats with a model each, which passes every check. */
function validDraft(): SetupDraft {
  const draft = createDraft(DEFAULTS, "seed-1", PROVIDERS);
  return {
    ...draft,
    seats: draft.seats.map((seat) => ({ ...seat, model: "model-a" })),
  };
}

describe("isServerUrl", () => {
  it("accepts an http or https address, with or without the scheme", () => {
    expect(isServerUrl("http://localhost:33635")).toBe(true);
    expect(isServerUrl("localhost:33635")).toBe(true);
    expect(isServerUrl("https://llm.example.test/")).toBe(true);
    expect(isServerUrl("  http://10.0.0.5:8080  ")).toBe(true);
  });

  it("refuses an empty address, another scheme, and text that is not an address", () => {
    expect(isServerUrl("")).toBe(false);
    expect(isServerUrl("   ")).toBe(false);
    expect(isServerUrl("ftp://localhost")).toBe(false);
    expect(isServerUrl("http://")).toBe(false);
    expect(isServerUrl("not a url")).toBe(false);
  });
});

describe("validateDraft", () => {
  it("passes a draft that can be sent", () => {
    expect(validateDraft(validDraft())).toEqual({ fields: {}, general: [] });
  });

  it("asks for a model id for each LLM seat, and not for the other kinds", () => {
    const draft = validDraft();
    const seats = draft.seats.map((seat, index) =>
      index === 0
        ? { ...seat, model: "  " }
        : index === 1
          ? { ...seat, kind: "human" as const, model: "" }
          : seat,
    );
    const errors = validateDraft({ ...draft, seats });
    expect(errors.fields).toEqual({ [fieldId.model(0)]: "Seat 1 needs a model id." });
  });

  it("checks the server address of an LLM seat with the same rule as the server", () => {
    const draft = validDraft();
    const seats = draft.seats.map((seat, index) =>
      index === 2 ? { ...seat, serverUrl: "ftp://nowhere" } : seat,
    );
    expect(validateDraft({ ...draft, seats }).fields).toEqual({
      [fieldId.serverUrl(2)]: "Seat 3 needs a valid server URL, such as http://localhost:33635.",
    });
  });

  it("asks for a name, and refuses a name that an earlier seat already uses in any case", () => {
    const draft = validDraft();
    const seats = draft.seats.map((seat, index) => {
      if (index === 0) return { ...seat, name: "  " };
      if (index === 1) return { ...seat, name: "ann" };
      if (index === 2) return { ...seat, name: "Ann" };
      return seat;
    });
    expect(validateDraft({ ...draft, seats }).fields).toEqual({
      [fieldId.name(0)]: "Seat 1 has an empty name.",
      [fieldId.name(2)]: 'Seat 3 repeats the name "Ann" of seat 2.',
    });
  });

  it("refuses a count that is not a whole number, and the unlimited box clears it", () => {
    const draft = validDraft();
    const bad = {
      ...draft,
      limits: { ...draft.limits, market: { text: "1.5", unlimited: false } },
      maxRetries: { text: "", unlimited: false },
    };
    const errors = validateDraft(bad).fields;
    expect(errors[fieldId.limit("market")]).toBe(COUNT_MESSAGE);
    expect(errors[fieldId.maxRetries]).toBe(COUNT_MESSAGE);

    const unlimited = {
      ...bad,
      limits: { ...bad.limits, market: { text: "1.5", unlimited: true } },
      maxRetries: { text: "", unlimited: true },
    };
    expect(validateDraft(unlimited).fields).toEqual({});
  });

  it("asks for a seed that is not blank", () => {
    expect(validateDraft({ ...validDraft(), seed: "  " }).fields).toEqual({
      [fieldId.seed]: "The seed must not be empty.",
    });
  });
});
