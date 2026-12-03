import { describe, expect, it } from "vitest";
import { DEFAULT_LIMITS, getPendingRequest } from "../engine/index.js";
import {
  type PlayerSetup,
  type RunSetup,
  createRunRecord,
  isRunId,
  validateRunSetup,
} from "./types.js";

const NAMES = ["Ann", "Ben", "Cid", "Dee", "Eve"];

function mockPlayers(): PlayerSetup[] {
  return NAMES.map((name) => ({ kind: "mock", name, strategy: "greedy" }));
}

function llmPlayer(llm: Record<string, unknown> = {}): PlayerSetup {
  return {
    kind: "llm",
    name: "Llm",
    llm: {
      provider: "llamacpp",
      serverUrl: "http://localhost:33635",
      model: "test-model",
      thinking: "off",
      systemPrompt: "You play the game.",
      ...llm,
    },
  } as PlayerSetup;
}

function setup(overrides: Partial<RunSetup> = {}): RunSetup {
  return {
    players: mockPlayers(),
    limits: { ...DEFAULT_LIMITS },
    maxRetries: null,
    seed: "seed-1",
    viewMode: { kind: "spectator" },
    balanceVisibility: "private",
    ...overrides,
  };
}

const NOW = new Date("2026-01-31T15:30:00.000Z");

describe("validateRunSetup", () => {
  it("accepts the defaults with five mock players", () => {
    expect(validateRunSetup(setup())).toEqual([]);
  });

  it("rejects an LLM player without a model", () => {
    const players = mockPlayers();
    players[0] = llmPlayer({ model: undefined });
    const errors = validateRunSetup(setup({ players }));
    expect(errors).toEqual(["Seat 1 needs a model id."]);
  });

  it("rejects a blank model id", () => {
    const players = mockPlayers();
    players[1] = llmPlayer({ model: "   " });
    expect(validateRunSetup(setup({ players }))).toEqual(["Seat 2 needs a model id."]);
  });

  it("accepts a server address without a scheme", () => {
    const players = mockPlayers();
    players[0] = llmPlayer({ serverUrl: "localhost:33635/" });
    expect(validateRunSetup(setup({ players }))).toEqual([]);
  });

  it("rejects a server URL that cannot be used", () => {
    for (const serverUrl of ["", "   ", "ftp://example.com", "http://a b"]) {
      const players = mockPlayers();
      players[0] = llmPlayer({ serverUrl });
      expect(validateRunSetup(setup({ players }))).toEqual([
        "Seat 1 needs a valid server URL, such as http://localhost:33635.",
      ]);
    }
  });

  it("rejects an LLM player with an unknown provider", () => {
    const players = mockPlayers();
    players[0] = llmPlayer({ provider: "claude-subscription" });
    // The catalog fields belong to the provider, so none of them is checked for an unknown provider.
    expect(validateRunSetup(setup({ players }))).toEqual(["Seat 1 has an unknown LLM provider."]);
  });

  it("rejects an LLM player with an unknown thinking level", () => {
    const players = mockPlayers();
    players[0] = llmPlayer({ thinking: "maximum" });
    expect(validateRunSetup(setup({ players }))).toEqual(["Seat 1 has an unknown thinking level."]);
  });

  it("drops the extra keys of an LLM seat when it is saved, and does not reject them", () => {
    const players = mockPlayers();
    players[0] = llmPlayer({ apiKey: "secret-key" });
    expect(validateRunSetup(setup({ players }))).toEqual([]);
  });

  it("rejects a player with an unknown kind or mock strategy", () => {
    const players = mockPlayers();
    players[0] = { kind: "robot", name: "Ann" } as unknown as PlayerSetup;
    players[1] = { kind: "mock", name: "Ben", strategy: "clever" } as unknown as PlayerSetup;
    expect(validateRunSetup(setup({ players }))).toEqual([
      "Seat 1 has an unknown player kind.",
      "Seat 2 has an unknown mock strategy.",
    ]);
  });

  it("rejects a player without a text name", () => {
    const players = mockPlayers();
    players[2] = { kind: "human", name: 42 } as unknown as PlayerSetup;
    expect(validateRunSetup(setup({ players }))).toEqual([
      "Seat 3 needs a text name.",
      "Seat 3 has an empty name.",
    ]);
  });

  it("uses the engine checks for the number of players, names and visibility", () => {
    expect(validateRunSetup(setup({ players: mockPlayers().slice(0, 4) }))).toEqual([
      "There must be exactly 5 player names, got 4.",
    ]);
    const repeated = mockPlayers();
    repeated[4] = { kind: "human", name: "ann" };
    expect(validateRunSetup(setup({ players: repeated }))).toEqual([
      'Seat 5 repeats the name "ann" of seat 1.',
    ]);
    expect(
      validateRunSetup(setup({ balanceVisibility: "secret" as unknown as "private" })),
    ).toEqual(['balanceVisibility must be "private" or "public".']);
  });

  it("rejects an empty or blank seed", () => {
    expect(validateRunSetup(setup({ seed: "" }))).toEqual(["The seed must not be empty."]);
    expect(validateRunSetup(setup({ seed: "   " }))).toEqual(["The seed must not be empty."]);
  });

  it("accepts maxRetries as null or a non-negative whole number only", () => {
    expect(validateRunSetup(setup({ maxRetries: null }))).toEqual([]);
    expect(validateRunSetup(setup({ maxRetries: 0 }))).toEqual([]);
    for (const maxRetries of [-1, 1.5, Number.NaN]) {
      expect(validateRunSetup(setup({ maxRetries }))).toEqual([
        "maxRetries must be null (no limit) or a non-negative whole number.",
      ]);
    }
  });

  it("checks the view mode", () => {
    expect(validateRunSetup(setup({ viewMode: { kind: "player", seat: 2 } }))).toEqual([]);
    expect(
      validateRunSetup(setup({ viewMode: { kind: "player", seat: 7 } as unknown as never })),
    ).toEqual(["A player view must name a seat from 1 to 5."]);
    expect(validateRunSetup(setup({ viewMode: { kind: "god" } as unknown as never }))).toEqual([
      'viewMode must be "spectator" or a player view.',
    ]);
  });

  it("reports missing limits without failing", () => {
    const errors = validateRunSetup(setup({ limits: undefined as unknown as never }));
    expect(errors).toEqual(["The limits must be an object."]);
  });

  it("returns a readable error instead of throwing when the setup is not an object", () => {
    for (const value of [null, undefined, "setup", 42, [], true]) {
      expect(validateRunSetup(value as unknown as RunSetup)).toEqual([
        "The run setup must be an object.",
      ]);
    }
  });

  it("reports players that are not a list", () => {
    expect(validateRunSetup(setup({ players: "Ann" as unknown as never }))).toEqual([
      "The players must be a list.",
    ]);
  });
});

describe("createRunRecord", () => {
  it("creates an idle record that holds the new game", () => {
    const record = createRunRecord(setup(), "2026-01-31-1530-ab12", NOW);
    expect(record).toMatchObject({
      formatVersion: 1,
      id: "2026-01-31-1530-ab12",
      createdAt: "2026-01-31T15:30:00.000Z",
      updatedAt: "2026-01-31T15:30:00.000Z",
      status: "idle",
      error: null,
      revision: 0,
      turns: [],
    });
    expect(record.state.config.playerNames).toEqual(NAMES);
    expect(record.state.phase.game).toBe("game1");
    expect(getPendingRequest(record.state)).not.toBeNull();
  });

  it("keeps its own copy of the setup", () => {
    const input = setup();
    const record = createRunRecord(input, "run-1", NOW);
    input.players[0] = { kind: "human", name: "Changed" };
    input.limits.preChoice = 99;
    expect(record.setup.players[0]).toEqual({ kind: "mock", name: "Ann", strategy: "greedy" });
    expect(record.setup.limits.preChoice).toBe(DEFAULT_LIMITS.preChoice);
  });

  it("throws with the setup problems when the setup is invalid", () => {
    expect(() =>
      createRunRecord(setup({ players: mockPlayers().slice(0, 2) }), "run-1", NOW),
    ).toThrow(/The run setup is invalid:\n- There must be exactly 5 player names, got 2\./);
  });

  it("throws a readable error when the setup is null", () => {
    expect(() => createRunRecord(null as unknown as RunSetup, "run-1", NOW)).toThrow(
      /The run setup is invalid:\n- The run setup must be an object\./,
    );
  });

  it("throws when the id is not a valid run id", () => {
    expect(() => createRunRecord(setup(), "../etc", NOW)).toThrow(/Invalid run id/);
  });
});

describe("isRunId", () => {
  it("accepts ids of lowercase letters, digits and hyphens up to 64 characters", () => {
    expect(isRunId("2026-01-31-1530-ab12")).toBe(true);
    expect(isRunId("a".repeat(64))).toBe(true);
  });

  it("rejects paths, upper case, empty and long ids, and values that are not text", () => {
    for (const id of ["", "../etc", "a/b", "Run", "a b", "a".repeat(65), "a\n", 7, null]) {
      expect(isRunId(id)).toBe(false);
    }
  });
});
