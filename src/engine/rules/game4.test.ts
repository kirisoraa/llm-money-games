import { describe, expect, it } from "vitest";
import { DEFAULT_RULES } from "../config.js";
import type { Game4RoundConfig, RulesConfig } from "../types.js";
import { prizesForRound, resolvePicks, validatePick } from "./game4.js";

/** The configured round at `index`. Throws if it is missing, so the tests fail clearly. */
function roundAt(rules: RulesConfig, index: number): Game4RoundConfig {
  const round = rules.game4.rounds[index];
  if (round === undefined) {
    throw new Error(`no Game 4 round ${index}`);
  }
  return round;
}

const ROUND_1 = roundAt(DEFAULT_RULES, 0).prizes;

describe("prizesForRound", () => {
  it("gives the normal cards of round 1 when there was no previous clean sweep", () => {
    const { prizes, boosted } = prizesForRound(DEFAULT_RULES, 0, false);
    expect(prizes).toEqual(ROUND_1);
    expect(boosted).toBe(false);
  });

  it("gives card B with cash 25000 and boosted true in round 2 after a clean sweep", () => {
    const { prizes, boosted } = prizesForRound(DEFAULT_RULES, 1, true);
    expect(prizes.find((card) => card.id === "B")).toEqual({
      id: "B",
      label: "$250",
      cash: 25000,
      medals: 0,
    });
    expect(boosted).toBe(true);
  });

  it("gives card B with cash 10000 and boosted false in round 2 without a clean sweep", () => {
    const { prizes, boosted } = prizesForRound(DEFAULT_RULES, 1, false);
    expect(prizes.find((card) => card.id === "B")?.cash).toBe(10000);
    expect(boosted).toBe(false);
  });

  it("gives the normal list and boosted false in round 1 even after a clean sweep", () => {
    const { prizes, boosted } = prizesForRound(DEFAULT_RULES, 0, true);
    expect(prizes).toEqual(ROUND_1);
    expect(boosted).toBe(false);
  });

  it("gives card A with cash 100000 in round 3 after a round 2 clean sweep", () => {
    const { prizes, boosted } = prizesForRound(DEFAULT_RULES, 2, true);
    expect(prizes.find((card) => card.id === "A")?.cash).toBe(100000);
    expect(boosted).toBe(true);
  });

  it("reports boosted false when the boosted cards are the same as the normal cards", () => {
    const rules: RulesConfig = structuredClone(DEFAULT_RULES);
    const round = roundAt(rules, 1);
    round.boostedPrizes = structuredClone(round.prizes);
    const { prizes, boosted } = prizesForRound(rules, 1, true);
    expect(prizes).toEqual(round.prizes);
    expect(boosted).toBe(false);
  });

  it("returns copies, so changing them does not change the rules", () => {
    const { prizes } = prizesForRound(DEFAULT_RULES, 0, false);
    prizes.forEach((card) => {
      card.cash = -1;
    });
    expect(roundAt(DEFAULT_RULES, 0).prizes.map((card) => card.cash)).toEqual([
      25000, 10000, 5000, 0, 0,
    ]);
  });

  it("throws a RangeError for a round index that does not exist", () => {
    expect(() => prizesForRound(DEFAULT_RULES, 3, false)).toThrow(RangeError);
    expect(() => prizesForRound(DEFAULT_RULES, -1, false)).toThrow(RangeError);
    expect(() => prizesForRound(DEFAULT_RULES, 0.5, false)).toThrow(RangeError);
  });
});

describe("validatePick", () => {
  it("accepts the id of a card that is shown", () => {
    expect(validatePick("C", ROUND_1)).toBeNull();
  });

  it("returns a readable reason for an id that is not shown", () => {
    expect(validatePick("Z", ROUND_1)).toBe("Pick one of the cards shown: A, B, C, D, E.");
  });

  it("returns a reason for a value that is not a string", () => {
    for (const value of [null, undefined, 1, ["A"], { id: "A" }]) {
      expect(validatePick(value, ROUND_1)).toBe("Pick one of the cards shown: A, B, C, D, E.");
    }
  });
});

describe("resolvePicks", () => {
  it("gives every card to its picker and is a clean sweep when all picks differ", () => {
    const result = resolvePicks(ROUND_1, ["A", "B", "C", "D", "E"]);
    expect(result.cleanSweep).toBe(true);
    expect(result.awards).toEqual([
      { prizeId: "A", seat: 0, status: "claimed" },
      { prizeId: "B", seat: 1, status: "claimed" },
      { prizeId: "C", seat: 2, status: "claimed" },
      { prizeId: "D", seat: 3, status: "claimed" },
      { prizeId: "E", seat: 4, status: "claimed" },
    ]);
  });

  it("marks a double pick as a clash and an untouched card as unpicked", () => {
    const result = resolvePicks(ROUND_1, ["E", "E", "A", "B", "C"]);
    expect(result.cleanSweep).toBe(false);
    expect(result.awards).toEqual([
      { prizeId: "A", seat: 2, status: "claimed" },
      { prizeId: "B", seat: 3, status: "claimed" },
      { prizeId: "C", seat: 4, status: "claimed" },
      { prizeId: "D", seat: null, status: "unpicked" },
      { prizeId: "E", seat: null, status: "clash" },
    ]);
  });

  it("lists awards in prize order, whatever the order of the picks", () => {
    const result = resolvePicks(ROUND_1, ["D", "C", "B", "A", "E"]);
    expect(result.awards.map((award) => award.prizeId)).toEqual(["A", "B", "C", "D", "E"]);
    expect(result.awards[0]).toEqual({ prizeId: "A", seat: 3, status: "claimed" });
  });

  it("is not a clean sweep when every seat picks the same card", () => {
    const result = resolvePicks(ROUND_1, ["A", "A", "A", "A", "A"]);
    expect(result.cleanSweep).toBe(false);
    expect(result.awards.map((award) => award.status)).toEqual([
      "clash",
      "unpicked",
      "unpicked",
      "unpicked",
      "unpicked",
    ]);
  });

  it("throws a RangeError for the wrong number of picks", () => {
    expect(() => resolvePicks(ROUND_1, ["A", "B", "C", "D"])).toThrow(RangeError);
  });

  it("throws a RangeError for a pick that is not a shown card", () => {
    expect(() => resolvePicks(ROUND_1, ["A", "B", "C", "D", "Z"])).toThrow(RangeError);
  });

  it("does not change the input array", () => {
    const picks = ["E", "E", "A", "B", "C"];
    resolvePicks(ROUND_1, picks);
    expect(picks).toEqual(["E", "E", "A", "B", "C"]);
  });
});

describe("a round after a clean sweep", () => {
  it("uses the boosted round 2 card and pays it when the picks are a clean sweep", () => {
    const { prizes } = prizesForRound(DEFAULT_RULES, 1, true);
    const result = resolvePicks(prizes, ["B", "A", "C", "D", "E"]);
    expect(result.cleanSweep).toBe(true);
    expect(result.awards[1]).toEqual({ prizeId: "B", seat: 0, status: "claimed" });
    expect(prizes.find((card) => card.id === "B")?.cash).toBe(25000);
  });
});
