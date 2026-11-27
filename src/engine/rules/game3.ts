/**
 * Game 3 Magic Money Machine calculations (see docs/RULES.md, section 6). This file only
 * computes amounts. It has no stacks bookkeeping, game flow or log messages.
 */

import { SEATS, type Seat } from "../seats.js";
import { type Cents, formatMoney, isCents } from "../money.js";

/** The machine's result for one round. All amounts are in cents. */
export interface MachineRoundResult {
  /** The sum of all contributions. */
  total: Cents;
  /** The boosted total, `total * multiplierPercent / 100`. */
  payout: Cents;
  /** The amount each player receives, `payout / 5` rounded to a whole dollar with halves up. */
  share: Cents;
}

/** The medal outcome. `winner` is null when two or more seats tie for the largest stack. */
export interface MedalResult {
  winner: Seat | null;
  tiedSeats: Seat[];
}

/**
 * Checks one contribution to the machine. Returns null when `amount` is a whole-dollar
 * amount from $0.00 up to the whole-dollar part of `stack`, and a readable reason otherwise.
 */
export function validateContribution(amount: unknown, stack: Cents): string | null {
  if (!isCents(stack) || stack < 0) {
    throw new RangeError(
      `a stack must be a non-negative safe integer number of cents, got ${String(stack)}`,
    );
  }
  // Whole dollars only: subtracting the remainder keeps this exact in integer arithmetic.
  const maxAmount = stack - (stack % 100);
  if (
    typeof amount === "number" &&
    Number.isSafeInteger(amount) &&
    amount >= 0 &&
    amount <= maxAmount &&
    amount % 100 === 0
  ) {
    return null;
  }
  return `Contributions must be a whole dollar amount from $0.00 to ${formatMoney(maxAmount)}.`;
}

/**
 * Resolves one machine round. `contributions[i]` is the amount put in by seat i, and
 * `multiplierPercent` is the round's boost, for example 120 for 120%. The share is the
 * payout divided by 5 and rounded to the nearest whole dollar, with halves up. Rounding
 * differences are not handled here: the game absorbs them (see section 6.4).
 */
export function resolveMachineRound(
  contributions: Cents[],
  multiplierPercent: number,
): MachineRoundResult {
  if (contributions.length !== SEATS.length) {
    throw new RangeError(
      `resolveMachineRound needs ${SEATS.length} contributions, got ${contributions.length}`,
    );
  }
  for (const c of contributions) {
    if (!isCents(c) || c < 0) {
      throw new RangeError(
        `contributions must be non-negative safe integer cents, got ${String(c)}`,
      );
    }
  }
  if (!Number.isSafeInteger(multiplierPercent) || multiplierPercent < 0) {
    throw new RangeError(
      `multiplierPercent must be a non-negative safe integer, got ${String(multiplierPercent)}`,
    );
  }

  const total = contributions.reduce((sum, c) => sum + c, 0);
  if (!isCents(total)) {
    throw new RangeError(
      `the machine total ${String(total)} is not a safe integer number of cents`,
    );
  }
  const boosted = total * multiplierPercent;
  if (!isCents(boosted)) {
    throw new RangeError(
      `the boosted total ${String(boosted)} is not a safe integer number of cents`,
    );
  }
  // Whole-dollar contributions always give a whole-cent payout. Anything else is a caller error.
  if (boosted % 100 !== 0) {
    throw new RangeError(`the payout ${String(boosted)} / 100 is not a whole number of cents`);
  }
  const payout = boosted / 100;

  // payout / 5 in dollars is payout / 500 cents. Adding 250 before the whole-dollar cut
  // rounds halves up. The remainder is taken out first so the division is exact.
  const shifted = payout + 250;
  const wholeDollars = (shifted - (shifted % 500)) / 500;
  const share = wholeDollars * 100;

  return { total, payout, share };
}

/**
 * Finds the medal winner from the five final stacks. The winner is the seat with the
 * largest stack. If two or more seats share the largest stack, nobody wins and the tied
 * seats are returned in seat order.
 */
export function game3MedalResult(stacks: Cents[]): MedalResult {
  if (stacks.length !== SEATS.length) {
    throw new RangeError(`game3MedalResult needs ${SEATS.length} stacks, got ${stacks.length}`);
  }
  for (const s of stacks) {
    if (!isCents(s) || s < 0) {
      throw new RangeError(`stacks must be non-negative safe integer cents, got ${String(s)}`);
    }
  }

  const largest = Math.max(...stacks);
  const tiedSeats = SEATS.filter((seat) => stacks[seat] === largest);
  if (tiedSeats.length > 1) {
    return { winner: null, tiedSeats };
  }
  return { winner: tiedSeats[0] ?? null, tiedSeats: [] };
}
