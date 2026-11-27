/**
 * The final results (see docs/RULES.md, section 10.3). Each segment's change for a seat is the
 * balance at the start of the next segment minus the balance at the start of this one. The last
 * segment, Game 5, runs to the end of the final discussion. A segment that has not finished ends
 * at the current balance, and a segment that has not started is 0. Nothing here changes state.
 */

import type { Cents } from "./money.js";
import { SEATS, seatLabel, type Seat } from "./seats.js";
import type { GameState } from "./types.js";

/** The segments of the final results, in the order they are played. */
const SEGMENTS = ["game1", "game2", "game3", "game4", "market", "game5"] as const;

export type SegmentId = (typeof SEGMENTS)[number];

/** One seat's final results. */
export interface FinalResult {
  seat: Seat;
  name: string;
  segments: Record<SegmentId, Cents>;
  finalBalance: Cents;
  medals: number;
}

/** The segment after this one, or undefined for the last segment. */
function nextSegment(id: SegmentId): SegmentId | undefined {
  return SEGMENTS[SEGMENTS.indexOf(id) + 1];
}

/** The change of one seat's banked balance during one segment (see RULES.md, section 10.3). */
function segmentChange(state: GameState, id: SegmentId, seat: Seat): Cents {
  const start = state.segmentStartBalances[id];
  if (start === undefined) {
    return 0;
  }
  const next = nextSegment(id);
  const nextStart = next === undefined ? undefined : state.segmentStartBalances[next];
  const end = nextStart ?? state.balances;
  return (end[seat] ?? 0) - (start[seat] ?? 0);
}

/**
 * The results of every seat, in seat order. For each seat the segment changes add up to the
 * final balance, as the balance started at $0.00.
 */
export function getFinalResults(state: GameState): FinalResult[] {
  return SEATS.map((seat) => ({
    seat,
    name: state.config.playerNames[seat] ?? seatLabel(seat),
    segments: {
      game1: segmentChange(state, "game1", seat),
      game2: segmentChange(state, "game2", seat),
      game3: segmentChange(state, "game3", seat),
      game4: segmentChange(state, "game4", seat),
      market: segmentChange(state, "market", seat),
      game5: segmentChange(state, "game5", seat),
    },
    finalBalance: state.balances[seat] ?? 0,
    medals: state.medals[seat] ?? 0,
  }));
}
