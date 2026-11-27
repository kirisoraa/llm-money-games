/**
 * Money and medal movement (see docs/RULES.md, sections 2.7 to 2.10 and 7.10). Every
 * function here changes a draft state and writes the matching log entry. The caller
 * passes a draft copy. Balances never go negative.
 */

import { type Cents, formatMoney, isCents } from "./money.js";
import { isSeat, seatLabel, type Seat } from "./seats.js";
import { appendLog } from "./log.js";
import type { Audience, GameState, MoneyReason } from "./types.js";

const PUBLIC: Audience = { kind: "public" };

/** One money gift or medal gift as the reply carries it. */
interface GiftLike {
  to: unknown;
  amount?: unknown;
  count?: unknown;
}

function assertSeat(seat: unknown, what: string): asserts seat is Seat {
  // The raw value is not printed: it may be any value at all, and only seats 1 to 5 are shown.
  if (!isSeat(seat)) {
    throw new RangeError(`${what} is an invalid seat; it must be from seat 1 to 5.`);
  }
}

function isPositiveCents(n: unknown): n is Cents {
  return isCents(n) && n > 0;
}

function isPositiveWhole(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

/**
 * Pays a prize from the game to a seat. A zero amount changes nothing and logs nothing.
 * The caller must choose the audience, which says who may see the payment.
 */
export function payPrize(
  state: GameState,
  seat: Seat,
  amount: Cents,
  reason: MoneyReason,
  audience: Audience,
): void {
  assertSeat(seat, "payPrize seat");
  if (!isCents(amount) || amount < 0) {
    throw new RangeError(
      `payPrize needs a non-negative whole number of cents, got ${String(amount)}`,
    );
  }
  if (amount === 0) {
    return;
  }
  state.balances[seat] = (state.balances[seat] ?? 0) + amount;
  appendLog(state, {
    game: state.phase.game,
    round: state.phase.round,
    audience,
    body: { type: "money", from: "game", to: seat, amount, reason },
  });
}

/**
 * Takes up to `amount` from a seat's banked balance and returns what was actually paid. The
 * balance never goes below zero. The caller chooses the audience, which says who may see the
 * payment. Nothing is logged when nothing is paid.
 */
export function chargePenalty(
  state: GameState,
  seat: Seat,
  amount: Cents,
  audience: Audience,
): Cents {
  assertSeat(seat, "chargePenalty seat");
  if (!isCents(amount) || amount < 0) {
    throw new RangeError(
      `chargePenalty needs a non-negative whole number of cents, got ${String(amount)}`,
    );
  }
  const balance = state.balances[seat] ?? 0;
  const paid = Math.min(amount, Math.max(balance, 0));
  if (paid === 0) {
    return 0;
  }
  state.balances[seat] = balance - paid;
  appendLog(state, {
    game: state.phase.game,
    round: state.phase.round,
    audience,
    body: { type: "money", from: seat, to: "game", amount: paid, reason: "penalty" },
  });
  return paid;
}

/**
 * Checks money gifts from one seat. Every gift needs a valid seat other than the giver and a
 * positive whole number of cents. The total must not exceed `available`. Returns an error
 * message, or null when the gifts are valid.
 */
export function validateGifts(
  available: Cents,
  from: Seat,
  gifts: readonly GiftLike[],
): string | null {
  let total = 0;
  for (const gift of gifts) {
    if (!isSeat(gift.to)) {
      return "A gift needs a receiver from seat 1 to 5, but the receiver is an invalid seat.";
    }
    if (gift.to === from) {
      return "A gift cannot go to the giver's own seat.";
    }
    if (!isPositiveCents(gift.amount)) {
      return `A gift needs a positive whole number of cents, got ${String(gift.amount)}.`;
    }
    // Compare against what is left, not the sum, so that the running total can never overflow.
    if (gift.amount > available - total) {
      return `Gifts total more than the ${formatMoney(available)} the giver holds.`;
    }
    total += gift.amount;
  }
  return null;
}

/**
 * Moves banked money from one seat to another and logs a public gift. It throws a RangeError
 * if the gift is not valid. Use validateGifts first when a reply comes from a player.
 */
export function applyGift(state: GameState, from: Seat, to: Seat, amount: Cents): void {
  assertSeat(from, "gift giver");
  assertSeat(to, "gift receiver");
  if (from === to) {
    throw new RangeError("A gift cannot go to the giver's own seat.");
  }
  if (!isPositiveCents(amount)) {
    throw new RangeError(`A gift needs a positive whole number of cents, got ${String(amount)}`);
  }
  const balance = state.balances[from] ?? 0;
  if (amount > balance) {
    throw new RangeError(`${seatLabel(from)} cannot give more than its balance.`);
  }
  state.balances[from] = balance - amount;
  state.balances[to] = (state.balances[to] ?? 0) + amount;
  appendLog(state, {
    game: state.phase.game,
    round: state.phase.round,
    audience: PUBLIC,
    body: { type: "money", from, to, amount, reason: "gift" },
  });
}

/**
 * Checks medal gifts from one seat. Every gift needs a valid seat other than the giver and a
 * positive whole number of medals. The total must not exceed the giver's medals. Returns an
 * error message, or null when the gifts are valid.
 */
export function validateMedalGifts(
  state: GameState,
  from: Seat,
  gifts: readonly GiftLike[],
): string | null {
  const held = state.medals[from] ?? 0;
  let total = 0;
  for (const gift of gifts) {
    if (!isSeat(gift.to)) {
      return "A medal gift needs a receiver from seat 1 to 5, but the receiver is an invalid seat.";
    }
    if (gift.to === from) {
      return "A medal gift cannot go to the giver's own seat.";
    }
    if (!isPositiveWhole(gift.count)) {
      return `A medal gift needs a positive whole number of medals, got ${String(gift.count)}.`;
    }
    if (gift.count > held - total) {
      return `Medal gifts total more than the ${held} medals the giver holds.`;
    }
    total += gift.count;
  }
  return null;
}

/**
 * Moves medals from one seat to another and logs a public gift. It throws a RangeError if the
 * move is not valid. Use validateMedalGifts first when a reply comes from a player.
 */
export function applyMedalGift(state: GameState, from: Seat, to: Seat, count: number): void {
  assertSeat(from, "medal giver");
  assertSeat(to, "medal receiver");
  if (from === to) {
    throw new RangeError("A medal gift cannot go to the giver's own seat.");
  }
  if (!isPositiveWhole(count)) {
    throw new RangeError(
      `A medal gift needs a positive whole number of medals, got ${String(count)}`,
    );
  }
  const held = state.medals[from] ?? 0;
  if (count > held) {
    throw new RangeError(`${seatLabel(from)} cannot give more medals than it holds.`);
  }
  state.medals[from] = held - count;
  state.medals[to] = (state.medals[to] ?? 0) + count;
  appendLog(state, {
    game: state.phase.game,
    round: state.phase.round,
    audience: PUBLIC,
    body: { type: "medals", from, to, count, reason: "gift" },
  });
}

/**
 * Gives medals from the game to a seat and logs a public entry. A count of zero changes
 * nothing and logs nothing.
 */
export function awardMedals(state: GameState, seat: Seat, count: number): void {
  assertSeat(seat, "medal winner");
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new RangeError(`awardMedals needs a non-negative whole number, got ${String(count)}`);
  }
  if (count === 0) {
    return;
  }
  state.medals[seat] = (state.medals[seat] ?? 0) + count;
  appendLog(state, {
    game: state.phase.game,
    round: state.phase.round,
    audience: PUBLIC,
    body: { type: "medals", from: "game", to: seat, count, reason: "prize" },
  });
}
