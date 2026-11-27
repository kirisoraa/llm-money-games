/**
 * Game 2 lowest unique bid resolution (see docs/RULES.md, section 5). This file only
 * computes the outcome. It has no game flow, log messages or visibility rules.
 */

import { SEATS, type Seat } from "../seats.js";
import { type Cents, isCents } from "../money.js";

/** The result of one round. `winningNumber` and `winner` are null when no number is unique. */
export interface LowestUniqueResult {
  winner: Seat | null;
  winningNumber: number | null;
  prize: Cents;
}

/**
 * Checks one picked number. Returns null when `n` is an integer from 1 to `max`, and a
 * readable reason otherwise.
 */
export function validateNumber(n: unknown, max: number): string | null {
  if (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= max) {
    return null;
  }
  return `Numbers must be a whole number from 1 to ${max}.`;
}

/**
 * Finds the winner of one round. `numbers[i]` is the number picked by seat i. The winner
 * is the seat that picked the lowest number that exactly one seat picked. The prize is
 * `multiplier * winningNumber` cents. If no number is unique, there is no winner and the
 * prize is 0.
 */
export function resolveLowestUnique(numbers: number[], multiplier: Cents): LowestUniqueResult {
  if (numbers.length !== SEATS.length) {
    throw new RangeError(
      `resolveLowestUnique needs ${SEATS.length} numbers, got ${numbers.length}`,
    );
  }
  for (const n of numbers) {
    if (!Number.isSafeInteger(n) || n < 1) {
      throw new RangeError(`picked numbers must be positive integers, got ${String(n)}`);
    }
  }
  if (!isCents(multiplier)) {
    throw new RangeError(
      `resolveLowestUnique needs a safe integer multiplier in cents, got ${String(multiplier)}`,
    );
  }

  const counts = new Map<number, number>();
  for (const n of numbers) {
    counts.set(n, (counts.get(n) ?? 0) + 1);
  }

  let winningNumber: number | null = null;
  for (const [n, count] of counts) {
    if (count === 1 && (winningNumber === null || n < winningNumber)) {
      winningNumber = n;
    }
  }
  if (winningNumber === null) {
    return { winner: null, winningNumber: null, prize: 0 };
  }

  // `numbers` is in seat order and holds the winning number exactly once, so indexOf
  // gives the seat of its only pick.
  const winner = numbers.indexOf(winningNumber) as Seat;
  const prize = multiplier * winningNumber;
  if (!isCents(prize)) {
    throw new RangeError(`prize ${String(prize)} is not a safe integer number of cents`);
  }
  return { winner, winningNumber, prize };
}
