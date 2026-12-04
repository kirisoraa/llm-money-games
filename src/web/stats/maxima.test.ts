import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, resolveMachineRound } from "../../engine/index.js";
import type { RulesConfig } from "../../engine/index.js";
import { MAXIMUM_NOTES, cumulativeMaxima, runMaximum, segmentMaxima } from "./maxima.js";

describe("segmentMaxima with DEFAULT_RULES", () => {
  it("gives the most one seat can win in each segment", () => {
    expect(segmentMaxima(DEFAULT_RULES)).toEqual({
      game1: 90000,
      game2: 85000,
      game3: 49500,
      game4: 175000,
      market: null,
      game5: 600000,
    });
  });
});

describe("runMaximum and cumulativeMaxima with DEFAULT_RULES", () => {
  it("sums the non-null segment maxima", () => {
    expect(runMaximum(DEFAULT_RULES)).toBe(999500);
  });

  it("adds the maxima up segment by segment", () => {
    expect(cumulativeMaxima(DEFAULT_RULES)).toEqual({
      game1: 90000,
      game2: 175000,
      game3: 224500,
      game4: 399500,
      market: 399500,
      game5: 999500,
    });
  });
});

describe("the Game 3 simulation", () => {
  it("gives the shares 9600, 11500 and 18400 in the three default rounds", () => {
    // The maximum seat never contributes, so all four other stacks are equal. They put in
    // the whole-dollar part of their stacks, which are the shares they received before.
    const stake = DEFAULT_RULES.game3.stake;
    const shares: number[] = [];
    let otherStack = stake;
    for (const multiplierPercent of DEFAULT_RULES.game3.multipliersPercent) {
      const contributions = [0, otherStack, otherStack, otherStack, otherStack];
      const { share } = resolveMachineRound(contributions, multiplierPercent);
      shares.push(share);
      otherStack = share;
    }
    expect(shares).toEqual([9600, 11500, 18400]);
  });
});

describe("with changed rules", () => {
  const changed: RulesConfig = {
    ...DEFAULT_RULES,
    briefcase: 400000,
    game1: { ...DEFAULT_RULES.game1, prizes: [5000, 15000] },
    game2: { ...DEFAULT_RULES.game2, prizeMultipliers: [1000, 4000], maxNumber: 3 },
    game3: { ...DEFAULT_RULES.game3, stake: 20000, multipliersPercent: [110, 160] },
    game4: {
      rounds: [
        {
          prizes: [
            { id: "A", label: "$300", cash: 30000, medals: 0 },
            { id: "B", label: "$50", cash: 5000, medals: 0 },
          ],
          boostedPrizes: [
            { id: "A", label: "$700", cash: 70000, medals: 0 },
            { id: "B", label: "$10", cash: 1000, medals: 0 },
          ],
        },
      ],
      finalCleanSweepBriefcaseBonus: 50000,
    },
  };

  it("follows the changed numbers", () => {
    expect(segmentMaxima(changed)).toEqual({
      game1: 20000,
      game2: 15000,
      game3: 60100,
      game4: 70000,
      market: null,
      game5: 450000,
    });
    expect(runMaximum(changed)).toBe(615100);
    expect(cumulativeMaxima(changed)).toEqual({
      game1: 20000,
      game2: 35000,
      game3: 95100,
      game4: 165100,
      market: 165100,
      game5: 615100,
    });
  });
});

describe("MAXIMUM_NOTES", () => {
  it("has one plain sentence per segment and says the market pays nothing", () => {
    for (const note of Object.values(MAXIMUM_NOTES)) {
      expect(note.endsWith(".")).toBe(true);
    }
    expect(MAXIMUM_NOTES.market).toBe("The game pays nothing in the medal trading window.");
  });
});
