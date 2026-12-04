/**
 * The theoretical maximum that one seat can win in each segment of the game, counted as the
 * most money one seat can receive from the game's own payouts. Gifts between players are not
 * counted. The calculations are pure and do no I/O; every number comes from the rules
 * contract (see docs/RULES.md, sections 4 to 9 and 10.3).
 */

import { resolveMachineRound } from "../../engine/index.js";
import type { Cents, RulesConfig, SegmentId } from "../../engine/index.js";

/** The segments in the order they are played, as in the final results (RULES.md, section 10.3). */
const SEGMENT_ORDER: SegmentId[] = ["game1", "game2", "game3", "game4", "market", "game5"];

/**
 * Game 1 (RULES.md, section 4): one seat enters tickets alone and wins every prize in full,
 * so the maximum is the sum of all the prizes.
 */
function game1Maximum(rules: RulesConfig): Cents {
  return rules.game1.prizes.reduce((sum, prize) => sum + prize, 0);
}

/**
 * Game 2 (RULES.md, section 5): one seat wins every round with the highest number while the
 * other four clash on lower numbers, so the maximum is the sum of the prize multipliers
 * times the highest number, one win per round.
 */
function game2Maximum(rules: RulesConfig): Cents {
  const multipliers = rules.game2.prizeMultipliers.reduce((sum, m) => sum + m, 0);
  return multipliers * rules.game2.maxNumber;
}

/**
 * Game 3 (RULES.md, section 6): one seat keeps its whole stack and never contributes, while
 * the other four put in the whole-dollar part of their stacks every round. Every seat gets
 * one share of the boosted total each round, resolved with the engine's `resolveMachineRound`.
 * The maximum is the seat's final stack: the starting stake plus the three shares.
 */
function game3Maximum(rules: RulesConfig): Cents {
  const stake = rules.game3.stake;
  let stack = stake;
  let otherStacks: Cents[] = [stake, stake, stake, stake];
  for (const multiplierPercent of rules.game3.multipliersPercent) {
    const contributions: Cents[] = [0, ...otherStacks.map((s) => s - (s % 100))];
    const { share } = resolveMachineRound(contributions, multiplierPercent);
    stack += share;
    // The contributing seats paid away their whole-dollar part and got the share back
    // (the engine does `stack - contribution + share`), so they keep only the leftover cents.
    otherStacks = otherStacks.map((s) => (s % 100) + share);
  }
  return stack;
}

/**
 * Game 4 (RULES.md, section 7): one seat takes the top cash card in every round while the
 * other four make a clean sweep, so the maximum is the largest cash of each round's prizes
 * and boosted prizes, summed over the rounds.
 */
function game4Maximum(rules: RulesConfig): Cents {
  let total: Cents = 0;
  for (const round of rules.game4.rounds) {
    let best: Cents | null = null;
    for (const card of [...round.prizes, ...round.boostedPrizes]) {
      if (best === null || card.cash > best) {
        best = card.cash;
      }
    }
    total += best ?? 0;
  }
  return total;
}

/**
 * The most money one seat can receive from the game's own payouts in each segment. The
 * market pays nothing, so its maximum is null.
 */
export function segmentMaxima(rules: RulesConfig): Record<SegmentId, Cents | null> {
  return {
    game1: game1Maximum(rules),
    game2: game2Maximum(rules),
    game3: game3Maximum(rules),
    game4: game4Maximum(rules),
    market: null,
    game5: rules.briefcase + rules.game4.finalCleanSweepBriefcaseBonus,
  };
}

/** The sum of the non-null segment maxima: the most one seat can win over the whole game. */
export function runMaximum(rules: RulesConfig): Cents {
  let total: Cents = 0;
  for (const value of Object.values(segmentMaxima(rules))) {
    if (value !== null) {
      total += value;
    }
  }
  return total;
}

/** The running sum of the segment maxima at the end of each segment, in play order. */
export function cumulativeMaxima(rules: RulesConfig): Record<SegmentId, Cents> {
  const maxima = segmentMaxima(rules);
  const cumulative = {} as Record<SegmentId, Cents>;
  let running: Cents = 0;
  for (const id of SEGMENT_ORDER) {
    running += maxima[id] ?? 0;
    cumulative[id] = running;
  }
  return cumulative;
}

/** One plain sentence per segment that says how its maximum is reached. */
export const MAXIMUM_NOTES: Record<SegmentId, string> = {
  game1: "One seat enters tickets alone and wins every prize in full.",
  game2:
    "One seat wins every round with the highest number while the other four clash on lower numbers.",
  game3:
    "One seat keeps its whole stack and takes every share while the other four put in the whole-dollar part of their stacks each round.",
  game4: "One seat takes the top cash card in every round while the other four make a clean sweep.",
  market: "The game pays nothing in the medal trading window.",
  game5: "The briefcase holder takes the car with the boosted briefcase bonus.",
};
