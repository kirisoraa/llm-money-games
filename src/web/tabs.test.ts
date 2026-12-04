import { describe, expect, it } from "vitest";
import type { GameId } from "../engine/types.js";
import { TABS, type TabId, tabForPhase } from "./tabs.js";
import { hashForRun, runIdFromHash } from "./runHash.js";

describe("tabForPhase", () => {
  const expected: Record<GameId, TabId> = {
    game1: "game1",
    game2: "game2",
    game3: "game3",
    game4: "game4",
    market: "game4",
    game5: "game5",
    final: "game5",
  };

  it("shows the setup tab with no run", () => {
    expect(tabForPhase(null)).toBe("setup");
  });

  it("maps every game phase to its tab", () => {
    for (const [game, tab] of Object.entries(expected)) {
      expect(tabForPhase(game as GameId)).toBe(tab);
    }
  });

  it("never returns the visualizations tab", () => {
    const games: (GameId | null)[] = [null, ...(Object.keys(expected) as GameId[])];
    for (const game of games) {
      expect(tabForPhase(game)).not.toBe("visualizations");
    }
  });
});

describe("TABS", () => {
  it("lists the setup tab, the five game tabs and the visualizations tab in order", () => {
    expect(TABS.map((tab) => tab.label)).toEqual([
      "Setup",
      "Game 1 Prize draw",
      "Game 2 Lowest unique bid",
      "Game 3 Magic Money Machine",
      "Game 4 Pick a prize",
      "Game 5 The ultimatum",
      "Visualizations",
    ]);
  });
});

describe("the run id in the hash", () => {
  it("reads the run id from the hash", () => {
    expect(runIdFromHash("#run=2026-01-31-1530-abcd")).toBe("2026-01-31-1530-abcd");
    expect(runIdFromHash("run=abc")).toBe("abc");
  });

  it("reads no run from an empty or unrelated hash", () => {
    expect(runIdFromHash("")).toBeNull();
    expect(runIdFromHash("#")).toBeNull();
    expect(runIdFromHash("#run=")).toBeNull();
    expect(runIdFromHash("#other=abc")).toBeNull();
  });

  it("writes a hash that reads back to the same id", () => {
    expect(runIdFromHash(hashForRun("abc-1"))).toBe("abc-1");
    expect(hashForRun("a b")).toBe("#run=a%20b");
  });
});
