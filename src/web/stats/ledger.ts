/**
 * Per-seat money, medal and gift series derived from a run projection (see docs/RULES.md,
 * sections 2.11 and 10.3). Everything here is pure: it reads one RunView and the engine, and
 * does no I/O. The web layer may not import the run layer at runtime, so the projection is
 * read through `import type` only, which is erased at build time.
 *
 * A value series starts at 0 for every seat and holds each seat's total after one event. A
 * value is null when the viewer does not know the seat's balance: in a player view of an
 * unfinished run only the viewer's own balance is known, because the other seats' prizes are
 * private (RULES.md, section 2.15). Medals and gifts are public, so their series are always
 * known.
 */

import type { Cents } from "../../engine/money.js";
import type { SegmentId } from "../../engine/results.js";
import { SEATS, type Seat } from "../../engine/seats.js";
import type { GameId, LogEntry } from "../../engine/types.js";
import type { RunView } from "../../run/projection.js";

/** The segments of a run, in the order they are played (as in the final results, RULES.md, section 10.3). */
export const SEGMENTS: readonly SegmentId[] = [
  "game1",
  "game2",
  "game3",
  "game4",
  "market",
  "game5",
];

/** The name of each segment, as the game names it. */
export const SEGMENT_LABELS: Record<SegmentId, string> = {
  game1: "Game 1 Prize draw",
  game2: "Game 2 Lowest unique bid",
  game3: "Game 3 Magic Money Machine",
  game4: "Game 4 Pick a prize",
  market: "Medal trading",
  game5: "Game 5 The ultimatum",
};

/** The short name of each segment, for axes and legends. */
export const SEGMENT_SHORT_LABELS: Record<SegmentId, string> = {
  game1: "Game 1",
  game2: "Game 2",
  game3: "Game 3",
  game4: "Game 4",
  market: "Market",
  game5: "Game 5",
};

/** The segment one game belongs to. The final phase belongs to Game 5, every other game its own segment. */
export function segmentOf(game: GameId): SegmentId {
  return game === "final" ? "game5" : game;
}

/**
 * Whether the viewer knows each seat's balance, in seat order. The spectator and every viewer of
 * a finished run know every balance. In a player view of an unfinished run only the viewer's own
 * seat is known, because the other seats' prizes are private.
 */
export function moneyKnown(run: RunView): boolean[] {
  const { viewer, finished } = run.game;
  return SEATS.map((seat) => viewer === "spectator" || finished || viewer === seat);
}

/**
 * The segments a run has reached: from Game 1 up to the segment of the current phase, or all six
 * when the run is finished.
 */
export function reachedSegments(run: RunView): SegmentId[] {
  if (run.game.finished) {
    return [...SEGMENTS];
  }
  const current = segmentOf(run.game.phase.game);
  return SEGMENTS.slice(0, SEGMENTS.indexOf(current) + 1);
}

/** One point of a value series: the totals of every seat after one log entry. */
export interface TimelineEvent {
  logId: number;
  segment: SegmentId;
  values: (number | null)[];
}

/** A value series over the log: one event per log entry that moves the values. */
export interface Timeline {
  events: TimelineEvent[];
}

/** A record with one value per seat, all set to the same start. */
function zeroPerSeat<T>(start: () => T): Record<Seat, T> {
  const record = {} as Record<Seat, T>;
  for (const seat of SEATS) {
    record[seat] = start();
  }
  return record;
}

/**
 * One money entry that moves banked balances. A gift in Game 3 moves money between Game 3 stacks,
 * not balances (RULES.md, section 6); the stacks reach the balances later through the bank
 * entries. An entry between the game and the game moves no balance.
 */
type BalanceEvent = { entry: LogEntry; delta: Record<Seat, Cents> };

/** The balance events of one run, in log order, with the change each event makes per seat. */
function balanceEvents(run: RunView): BalanceEvent[] {
  const events: BalanceEvent[] = [];
  for (const entry of run.game.log) {
    const { body } = entry;
    if (body.type !== "money") {
      continue;
    }
    if (entry.game === "game3" && body.reason === "gift") {
      // A Game 3 stack gift, not a banked balance (see the BalanceEvent type above).
      continue;
    }
    if (body.from === "game" && body.to === "game") {
      continue;
    }
    const delta = zeroPerSeat<Cents>(() => 0);
    for (const seat of SEATS) {
      if (body.to === seat) {
        delta[seat] += body.amount;
      }
      if (body.from === seat) {
        delta[seat] -= body.amount;
      }
    }
    events.push({ entry, delta });
  }
  return events;
}

/**
 * The banked balance of every seat over the log: one event for each money entry that changes a
 * banked balance. `amount` joins a seat in `to` and leaves a seat in `from`. A value is null for
 * a seat whose balance the viewer does not know.
 */
export function balanceTimeline(run: RunView): Timeline {
  const known = moneyKnown(run);
  const totals = zeroPerSeat<Cents>(() => 0);
  const events: TimelineEvent[] = [];
  for (const { entry, delta } of balanceEvents(run)) {
    for (const seat of SEATS) {
      totals[seat] += delta[seat];
    }
    events.push({
      logId: entry.id,
      segment: segmentOf(entry.game),
      values: SEATS.map((seat) => (known[seat] ? totals[seat] : null)),
    });
  }
  return { events };
}

/**
 * The medals of every seat over the log: one event for each medals entry. Medals are public, so
 * every seat is known. A count to `removed` changes no seat.
 */
export function medalTimeline(run: RunView): Timeline {
  const totals = zeroPerSeat<number>(() => 0);
  const events: TimelineEvent[] = [];
  for (const entry of run.game.log) {
    const { body } = entry;
    if (body.type !== "medals") {
      continue;
    }
    for (const seat of SEATS) {
      if (body.to === seat) {
        totals[seat] += body.count;
      }
      if (body.from === seat) {
        totals[seat] -= body.count;
      }
    }
    events.push({
      logId: entry.id,
      segment: segmentOf(entry.game),
      values: SEATS.map((seat) => totals[seat]),
    });
  }
  return { events };
}

/**
 * The net balance change of each seat in each segment, from the same events as
 * `balanceTimeline`. A segment without events is 0 for the known seats. Unknown seats are null.
 */
export function segmentEarnings(run: RunView): Record<SegmentId, (Cents | null)[]> {
  const known = moneyKnown(run);
  const earnings = {} as Record<SegmentId, Record<Seat, Cents>>;
  for (const id of SEGMENTS) {
    earnings[id] = zeroPerSeat<Cents>(() => 0);
  }
  for (const { entry, delta } of balanceEvents(run)) {
    const perSeat = earnings[segmentOf(entry.game)];
    for (const seat of SEATS) {
      perSeat[seat] += delta[seat];
    }
  }
  const result = {} as Record<SegmentId, (Cents | null)[]>;
  for (const id of SEGMENTS) {
    result[id] = SEATS.map((seat) => (known[seat] ? earnings[id][seat] : null));
  }
  return result;
}

/** What one seat gave and received as gifts, in money and medals. */
export interface GiftTotals {
  moneyGiven: Cents;
  moneyReceived: Cents;
  medalsGiven: number;
  medalsReceived: number;
}

/**
 * The gifts of every seat, in seat order: every money and medals entry with `reason: "gift"`
 * between two seats, including the Game 3 stack gifts. Gifts are public, so every seat is known.
 */
export function giftTotals(run: RunView): GiftTotals[] {
  const totals = zeroPerSeat<GiftTotals>(() => ({
    moneyGiven: 0,
    moneyReceived: 0,
    medalsGiven: 0,
    medalsReceived: 0,
  }));
  for (const entry of run.game.log) {
    const { body } = entry;
    if (body.type === "money" && body.reason === "gift") {
      if (body.from === "game" || body.to === "game") {
        continue;
      }
      totals[body.from].moneyGiven += body.amount;
      totals[body.to].moneyReceived += body.amount;
    } else if (body.type === "medals" && body.reason === "gift") {
      if (body.from === "game" || body.to === "removed") {
        continue;
      }
      totals[body.from].medalsGiven += body.count;
      totals[body.to].medalsReceived += body.count;
    }
  }
  return SEATS.map((seat) => totals[seat]);
}
