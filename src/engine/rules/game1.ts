/**
 * Game 1 prize draw resolution (see docs/RULES.md, section 4). This file only computes
 * the outcome. It has no game flow, log messages or visibility rules.
 */

import { randomInt, type RngState } from "../rng.js";
import { SEATS, type Seat } from "../seats.js";
import { type Cents, isCents } from "../money.js";

/** The result of one prize draw. `rng` is the state to keep using after the draw. */
export interface DrawResult {
  total: number;
  winner: Seat | null;
  prize: Cents;
  rng: RngState;
}

/**
 * Checks one ticket entry. Returns null when `n` is an integer from 0 to `max`, and a
 * readable reason otherwise.
 */
export function validateTickets(n: unknown, max: number): string | null {
  if (typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max) {
    return null;
  }
  return `Tickets must be a whole number from 0 to ${max}.`;
}

/**
 * Draws one winner for a prize. `tickets[i]` is the ticket count of seat i, so the
 * tickets are laid out in seat order. If nobody entered, there is no winner and the
 * rng is returned unchanged. Otherwise exactly one uniform draw is made from the rng.
 * The prize is floor(prize / total) cents.
 */
export function resolveDraw(tickets: number[], prize: Cents, rng: RngState): DrawResult {
  if (tickets.length !== SEATS.length) {
    throw new RangeError(`resolveDraw needs ${SEATS.length} ticket counts, got ${tickets.length}`);
  }
  for (const count of tickets) {
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new RangeError(`ticket counts must be non-negative integers, got ${String(count)}`);
    }
  }
  if (!isCents(prize)) {
    throw new RangeError(`resolveDraw needs a safe integer prize in cents, got ${String(prize)}`);
  }

  const total = tickets.reduce((sum, count) => sum + count, 0);
  if (total === 0) {
    return { total: 0, winner: null, prize: 0, rng };
  }

  const [index, next] = randomInt(rng, total);
  // Ticket index 0 is the first ticket of seat 0. Each seat owns a block of
  // consecutive indexes as long as its ticket count.
  let winner: Seat | null = null;
  let blockStart = 0;
  for (const seat of SEATS) {
    const count = tickets[seat] ?? 0;
    if (index < blockStart + count) {
      winner = seat;
      break;
    }
    blockStart += count;
  }
  if (winner === null) {
    // Unreachable: index is below total, and the blocks cover every index below total.
    throw new Error(`draw index ${index} is outside the ${total} tickets`);
  }

  return { total, winner, prize: Math.floor(prize / total), rng: next };
}
