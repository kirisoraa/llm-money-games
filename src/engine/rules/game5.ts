/**
 * Game 5 rules for the briefcase holder and the vote (see docs/RULES.md, sections 8 and 9).
 * This file only works out outcomes: who holds the briefcase, whether a split is valid, and
 * whether a vote passes. It has no game flow, log messages or visibility rules, and it does
 * not move money.
 */

import { SEATS } from "../seats.js";
import { type Cents, formatMoney, isCents } from "../money.js";
import { type RngState, randomInt } from "../rng.js";
import type { BriefcaseAward } from "../types.js";

/** The number of players, and so the number of amounts in a split. */
const PLAYERS = SEATS.length;

/**
 * Picks the briefcase holder from the medal counts (see 8.5 and 8.6). The most medals win,
 * then the most banked money. If seats still tie, a seeded draw over the tied seats decides.
 * `tiedOnMedals` and `tiedOnMoney` list the seats that tied at each stage, and are empty when
 * that stage had no tie. The rng is returned unchanged when no draw happens.
 */
export function awardBriefcase(
  medals: number[],
  balances: Cents[],
  rng: RngState,
): { award: BriefcaseAward; rng: RngState } {
  if (medals.length !== PLAYERS || balances.length !== PLAYERS) {
    throw new RangeError(
      `awardBriefcase needs ${PLAYERS} medal counts and ${PLAYERS} balances, got ${medals.length} and ${balances.length}`,
    );
  }
  // The lengths were checked above, so these lookups always find a value.
  const players = SEATS.map((seat) => ({
    seat,
    medals: medals[seat] ?? 0,
    money: balances[seat] ?? 0,
  }));

  const topMedals = Math.max(...players.map((p) => p.medals));
  const byMedals = players.filter((p) => p.medals === topMedals);
  const topMoney = Math.max(...byMedals.map((p) => p.money));
  const byMoney = byMedals.filter((p) => p.money === topMoney);

  const finalists = byMoney.map((p) => p.seat);
  const tiedOnMedals = byMedals.length > 1 ? byMedals.map((p) => p.seat) : [];
  const tiedOnMoney = finalists.length > 1 ? finalists : [];

  let holder = finalists[0];
  let usedDraw = false;
  let nextRng = rng;
  if (finalists.length > 1) {
    const [index, after] = randomInt(rng, finalists.length);
    holder = finalists[index];
    nextRng = after;
    usedDraw = true;
  }
  if (holder === undefined) {
    throw new RangeError("awardBriefcase found no seat to hold the briefcase");
  }

  return {
    award: {
      holder,
      medals: [...medals],
      tiedOnMedals,
      tiedOnMoney,
      usedDraw,
    },
    rng: nextRng,
  };
}

/**
 * Checks a split of the briefcase (see 9.2). Returns null when `split` is an array of
 * one non-negative whole-cent amount per player that adds up exactly to `total`, and a
 * readable reason otherwise.
 */
export function validateSplit(split: unknown, total: Cents): string | null {
  if (!isCents(total)) {
    throw new RangeError(`validateSplit needs a safe integer total in cents, got ${String(total)}`);
  }
  if (!Array.isArray(split) || split.length !== PLAYERS) {
    return `A split must give an amount to each of the ${PLAYERS} players.`;
  }

  const entries: unknown[] = split;
  const amounts: number[] = [];
  for (const amount of entries) {
    if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0) {
      return "Each amount must be a whole number of cents, zero or more.";
    }
    amounts.push(amount);
  }

  const sum = amounts.reduce((acc, amount) => acc + amount, 0);
  if (sum === total) {
    return null;
  }
  // Every amount is a safe integer, so a sum outside the safe range is always wrong. It is
  // also too large for formatMoney, so it gets its own reason.
  if (!isCents(sum)) {
    return `The split adds up to an amount too large to show but must add up to ${formatMoney(total)}.`;
  }
  return `The split adds up to ${formatMoney(sum)} but must add up to ${formatMoney(total)}.`;
}

/**
 * Counts the accept votes and says whether they reach `required` (see 9.11). Votes are
 * `true` for accept and `false` for reject.
 */
export function tallyVotes(votes: boolean[], required: number): { yes: number; accepted: boolean } {
  const yes = votes.filter((vote) => vote).length;
  return { yes, accepted: yes >= required };
}
