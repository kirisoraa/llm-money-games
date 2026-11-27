/**
 * The turn-based discussion state machine (see docs/RULES.md, sections 3 and 9). Every
 * function reads a DiscussionState and returns a new one. None of them mutates its input.
 * This module does not validate reply content and does not apply any game action.
 *
 * The caller chooses the deciders for each kind: all participants for "pre-choice" and
 * "vote", only the holder for "negotiation", and none for "post-round", "market" and "final".
 */

import { isSeat, type Seat } from "./seats.js";
import type { DiscussionKind, DiscussionState } from "./types.js";

/**
 * Starts a discussion. `participants` is the speaking order and `deciders` are the seats that
 * must finish before the discussion can close. A limit of 0 with deciders makes the
 * discussion forced at once.
 */
export function createDiscussion(
  kind: DiscussionKind,
  participants: Seat[],
  deciders: Seat[],
  turnLimit: number | null,
): DiscussionState {
  assertSeatList("participants", participants);
  assertSeatList("deciders", deciders);
  if (!deciders.every((seat) => participants.includes(seat))) {
    throw new RangeError("Every decider must also be a participant.");
  }
  if (turnLimit !== null && (!Number.isInteger(turnLimit) || turnLimit < 0)) {
    throw new RangeError(`A turn limit must be null or a whole number from 0, got ${turnLimit}.`);
  }
  return {
    kind,
    participants: [...participants],
    deciders: [...deciders],
    finished: [],
    turnsUsed: 0,
    turnLimit,
    cursor: 0,
    forced: turnLimit === 0 && deciders.length > 0,
  };
}

/**
 * True when the discussion has ended. With deciders, it ends when every decider is finished.
 * Without deciders, it ends when every participant is finished or the turn limit is reached.
 */
export function isClosed(d: DiscussionState): boolean {
  if (d.deciders.length > 0) {
    return d.deciders.every((seat) => isFinished(d, seat));
  }
  return d.participants.every((seat) => isFinished(d, seat)) || limitReached(d);
}

/**
 * The seat that speaks next, or null when the discussion is closed. A forced discussion asks
 * only its unfinished deciders, in participant order. Otherwise the next speaker is the first
 * unfinished participant at or after the cursor, in cyclic order.
 */
export function currentSpeaker(d: DiscussionState): Seat | null {
  if (isClosed(d)) {
    return null;
  }
  if (d.forced) {
    return d.participants.find((seat) => d.deciders.includes(seat) && !isFinished(d, seat)) ?? null;
  }
  const n = d.participants.length;
  for (let i = 0; i < n; i++) {
    const seat = d.participants[(d.cursor + i) % n];
    if (seat !== undefined && !isFinished(d, seat)) {
      return seat;
    }
  }
  return null;
}

/**
 * Records one turn by the current speaker. The turn counts toward `turnsUsed` unless the
 * discussion is forced. Throws if `seat` is not the current speaker.
 */
export function recordTurn(d: DiscussionState, seat: Seat, finishesNow: boolean): DiscussionState {
  const speaker = currentSpeaker(d);
  if (speaker !== seat) {
    throw new RangeError(
      `Seat ${seat + 1} cannot take this turn; the current speaker is ${
        speaker === null ? "nobody" : `seat ${speaker + 1}`
      }.`,
    );
  }
  const next: DiscussionState = {
    ...d,
    finished: finishesNow && !isFinished(d, seat) ? [...d.finished, seat] : [...d.finished],
  };
  if (!d.forced) {
    next.turnsUsed = d.turnsUsed + 1;
    next.cursor = (d.participants.indexOf(seat) + 1) % d.participants.length;
  }
  next.forced = d.forced || (limitReached(next) && unfinishedDeciders(next).length > 0);
  return next;
}

/** Marks a participant finished outside a turn. Throws if the seat is not a participant. */
export function finishSeat(d: DiscussionState, seat: Seat): DiscussionState {
  if (!d.participants.includes(seat)) {
    throw new RangeError(`Seat ${seat + 1} is not a participant in this discussion.`);
  }
  return {
    ...d,
    finished: isFinished(d, seat) ? [...d.finished] : [...d.finished, seat],
  };
}

/** Marks every decider finished, so that the discussion closes. Used for the holder's decisions. */
export function closeDiscussion(d: DiscussionState): DiscussionState {
  const finished = [...d.finished];
  for (const seat of d.deciders) {
    if (!finished.includes(seat)) {
      finished.push(seat);
    }
  }
  return { ...d, finished };
}

function isFinished(d: DiscussionState, seat: Seat): boolean {
  return d.finished.includes(seat);
}

function unfinishedDeciders(d: DiscussionState): Seat[] {
  return d.deciders.filter((seat) => !isFinished(d, seat));
}

function limitReached(d: DiscussionState): boolean {
  return d.turnLimit !== null && d.turnsUsed >= d.turnLimit;
}

function assertSeatList(label: string, seats: readonly Seat[]): void {
  if (!seats.every(isSeat) || new Set(seats).size !== seats.length) {
    throw new RangeError(`${label} must list each seat at most once, using seats 0 to 4.`);
  }
}
