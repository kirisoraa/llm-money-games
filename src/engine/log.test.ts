import { describe, expect, it } from "vitest";
import { createConfig } from "./config.js";
import { appendLog, canSee, gmMessage } from "./log.js";
import { seedRng } from "./rng.js";
import type { GameState, LogEntry } from "./types.js";

function makeState(): GameState {
  const config = createConfig({ seed: "log", playerNames: ["A", "B", "C", "D", "E"] });
  return {
    version: 1,
    config,
    rng: seedRng(config.seed),
    step: 0,
    balances: [0, 0, 0, 0, 0],
    medals: [0, 0, 0, 0, 0],
    briefcase: config.rules.briefcase,
    log: [],
    phase: { game: "game2", round: 3, discussion: null },
    games: { game1: [], game2: [], game3: null, game4: [], briefcaseAward: null, game5: null },
    segmentStartBalances: {},
    finished: false,
  };
}

function entry(audience: LogEntry["audience"]): Omit<LogEntry, "id"> {
  return {
    game: "game1",
    round: 1,
    audience,
    body: { type: "submitted", seat: 0 },
  };
}

describe("appendLog", () => {
  it("numbers entries from 0 in the order they are added", () => {
    const state = makeState();
    const first = appendLog(state, entry({ kind: "public" }));
    const second = appendLog(state, entry({ kind: "public" }));
    expect(first.id).toBe(0);
    expect(second.id).toBe(1);
    expect(state.log.map((e) => e.id)).toEqual([0, 1]);
  });

  it("keeps the id even when a caller passes one", () => {
    const state = makeState();
    const withId = { ...entry({ kind: "public" }), id: 99 } as Omit<LogEntry, "id">;
    expect(appendLog(state, withId).id).toBe(0);
  });
});

describe("gmMessage", () => {
  it("takes the game and round from the phase and is public by default", () => {
    const state = makeState();
    const message = gmMessage(state, "Game 2 round 3 is open.", "phase");
    expect(message).toMatchObject({
      id: 0,
      game: "game2",
      round: 3,
      audience: { kind: "public" },
      body: { type: "gm", text: "Game 2 round 3 is open.", tag: "phase" },
    });
    expect(state.log).toHaveLength(1);
  });

  it("uses the audience it is given", () => {
    const state = makeState();
    const message = gmMessage(state, "Only you.", "private-result", { kind: "seats", seats: [4] });
    expect(message.audience).toEqual({ kind: "seats", seats: [4] });
  });
});

describe("canSee", () => {
  it("shows public entries to every seat and to the spectator", () => {
    const e = appendLog(makeState(), entry({ kind: "public" }));
    for (const viewer of [0, 1, 2, 3, 4] as const) {
      expect(canSee(e, viewer)).toBe(true);
    }
    expect(canSee(e, "spectator")).toBe(true);
  });

  it("shows seat entries only to the listed seats", () => {
    const e = appendLog(makeState(), entry({ kind: "seats", seats: [1, 3] }));
    expect(canSee(e, 1)).toBe(true);
    expect(canSee(e, 3)).toBe(true);
    expect(canSee(e, 0)).toBe(false);
    expect(canSee(e, 2)).toBe(false);
    expect(canSee(e, 4)).toBe(false);
  });

  it("never shows spectator entries to a seat, but always shows them to the spectator", () => {
    const e = appendLog(makeState(), entry({ kind: "spectator" }));
    for (const viewer of [0, 1, 2, 3, 4] as const) {
      expect(canSee(e, viewer)).toBe(false);
    }
    expect(canSee(e, "spectator")).toBe(true);
  });

  it("does not show a seat entry that lists no seats", () => {
    const e = appendLog(makeState(), entry({ kind: "seats", seats: [] }));
    expect(canSee(e, 0)).toBe(false);
    expect(canSee(e, "spectator")).toBe(true);
  });
});
