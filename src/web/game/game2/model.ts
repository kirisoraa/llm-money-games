/**
 * The pure parts of the Game 2 panel (see docs/RULES.md, section 5): what each cell of the grid may show to the viewer,
 * whether each seat has submitted in the open round, and which log entry plays the reveal of each round. Nothing here
 * touches the DOM, so the privacy rules can be tested without the browser. The input is always a projection (RunView),
 * so every value is already what the viewer may see. The access and the cell types are those of the Game 1 model.
 *
 * A submission is public: the log has a `submitted` entry for each seat that has submitted. The pick is secret until the
 * round is resolved (see RULES.md, section 5.2), so a seat's pick is hidden from the other seats until then. The spectator
 * of a run that is not finished sees the picks of the open round, which the players may not see: those carry a mark.
 */

import { DEFAULT_RULES } from "../../../engine/config.js";
import type { Cents } from "../../../engine/money.js";
import { SEATS, type Seat } from "../../../engine/seats.js";
import type { Game2RoundView } from "../../../engine/view.js";
import type { RunView } from "../../../run/projection.js";
import { formatMoney, seatName } from "../../format.js";
import { type Cell, type Game1Access } from "../game1/model.js";

/** The rounds of Game 2 (see RULES.md, section 5.1). */
export const GAME2_ROUNDS = 3;

/** The numbers that a seat may pick, from 1 to the maximum (see RULES.md, section 5.1). */
export const GAME2_NUMBERS: readonly number[] = Array.from(
  { length: DEFAULT_RULES.game2.maxNumber },
  (_, index) => index + 1,
);

/** One seat's submission in one round: whether it has submitted, and its pick where the viewer may see it. */
export interface SubmissionCell {
  seat: Seat;
  submitted: boolean;
  pick: Cell<number>;
}

/** One number of the grid: the seats that picked it, once the round is resolved. */
export interface NumberCell {
  number: number;
  seats: Seat[];
  /** True when two or more seats picked the number. */
  clash: boolean;
  /** True when the number is the winning unique number of the round. */
  winning: boolean;
}

/** One round of the grid, as the viewer may see it. */
export interface Game2Row {
  round: number;
  status: "not-started" | "in-progress" | "not-drawn" | "drawn";
  /** The multiplier of the round. It is public (see DEFAULT_RULES). */
  multiplier: Cents;
  /** The winner, or null when nobody won. Public to every viewer. */
  winner: Seat | null;
  winningNumber: number | null;
  /** The prize of the round, which is 0 when nobody won. Public to every viewer. */
  prize: Cents;
  /** One cell for each number of the grid. The seats are empty until the round is resolved. */
  numbers: NumberCell[];
  /** The submissions of the seats, in seat order. Empty before the round starts. */
  submissions: SubmissionCell[];
}

/** The reveal of one drawn round: the pick of each seat, in seat order, and the result line. */
export interface RevealPlay {
  /** The Reveal id: the run id and the log entry that tells the reveal of the round. */
  id: string;
  items: { seat: Seat; value: string }[];
  result: string;
}

/** The multiplier of a round (see DEFAULT_RULES). A round that has no multiplier is a programming error. */
export function multiplierOf(round: number): Cents {
  const multiplier = DEFAULT_RULES.game2.prizeMultipliers[round - 1];
  if (multiplier === undefined) {
    throw new RangeError(`Game 2 has no prize multiplier for round ${round}.`);
  }
  return multiplier;
}

/** The record of one round, or undefined before the round starts. */
export function game2RecordOf(run: RunView, round: number): Game2RoundView | undefined {
  return run.game.games.game2.find((record) => record.round === round);
}

/** True when the log has the seat's public submission in the round. */
function submittedIn(run: RunView, round: number, seat: Seat): boolean {
  return run.game.log.some(
    (entry) =>
      entry.game === "game2" &&
      entry.round === round &&
      entry.body.type === "submitted" &&
      entry.body.seat === seat,
  );
}

/**
 * The status of a round that has a record. An unresolved round is in progress while the run is at that round of Game 2,
 * and not drawn otherwise.
 */
function statusOf(run: RunView, record: Game2RoundView): Game2Row["status"] {
  if (record.resolved) {
    return "drawn";
  }
  const { game, round } = run.game.phase;
  return game === "game2" && round === record.round ? "in-progress" : "not-drawn";
}

/**
 * A seat's pick in a round. A resolved round shows every pick. Otherwise the viewer sees its own pick, and the spectator
 * sees every pick with the mark. A submitted pick that the viewer may not see is hidden. A seat that has not submitted
 * has no pick.
 */
function pickCell(
  record: Game2RoundView,
  seat: Seat,
  submitted: boolean,
  access: Game1Access,
): Cell<number> {
  const pick = record.numbers[seat] ?? null;
  if (pick !== null) {
    const marked = access.marks && !record.resolved;
    return marked ? { kind: "value", value: pick, marked: true } : { kind: "value", value: pick };
  }
  return submitted ? { kind: "hidden" } : { kind: "empty", label: "—" };
}

/** The grid's cells of a round. Only a resolved round places the seats, since the picks are public only then. */
function numberCells(record: Game2RoundView | undefined): NumberCell[] {
  return GAME2_NUMBERS.map((number) => {
    const seats =
      record !== undefined && record.resolved
        ? SEATS.filter((seat) => record.numbers[seat] === number)
        : [];
    return {
      number,
      seats,
      clash: seats.length > 1,
      winning: record !== undefined && record.resolved && record.winningNumber === number,
    };
  });
}

/** One round of the grid, as the viewer may see it. A round that has not started has no seats and no submissions. */
export function game2Row(run: RunView, round: number, access: Game1Access): Game2Row {
  const multiplier = multiplierOf(round);
  const record = game2RecordOf(run, round);
  if (record === undefined) {
    return {
      round,
      status: "not-started",
      multiplier,
      winner: null,
      winningNumber: null,
      prize: 0,
      numbers: numberCells(undefined),
      submissions: [],
    };
  }
  return {
    round,
    status: statusOf(run, record),
    multiplier,
    winner: record.winner,
    winningNumber: record.winningNumber,
    prize: record.prize,
    numbers: numberCells(record),
    submissions: SEATS.map((seat) => {
      const submitted = submittedIn(run, round, seat);
      return { seat, submitted, pick: pickCell(record, seat, submitted, access) };
    }),
  };
}

/** The result of a round without a unique number, in words. It is the same in the grid and in the reveal. */
export const NO_WINNER_TEXT = "No unique number: nobody wins";

/**
 * The result of a drawn round, as text: the winner with the unique number and the prize, which is the multiplier times
 * the number. Without a unique number nobody wins.
 */
export function outcomeOf(
  round: number,
  winner: Seat | null,
  winningNumber: number | null,
  prize: Cents,
  names: readonly string[],
): string {
  if (winner === null || winningNumber === null) {
    return NO_WINNER_TEXT;
  }
  const multiplier = multiplierOf(round);
  return `${seatName(winner, names)} wins with the unique number ${winningNumber}: ${formatMoney(multiplier)} × ${winningNumber} = ${formatMoney(prize)}.`;
}

/** True when a row shows the hidden mark in some cell: a pick the viewer may not see, or a pick the spectator marks. */
export function rowHasMark(row: Game2Row): boolean {
  return row.submissions.some(({ pick }) => {
    if (pick.kind === "hidden") {
      return true;
    }
    return pick.kind === "value" && pick.marked === true;
  });
}

/**
 * The reveal of a drawn round: the picks of the seats, in seat order, and the result line. Null while the round is not
 * drawn or its reveal is not in the log. The reveal is public, so it is the same for every viewer.
 */
export function revealPlayOf(
  run: RunView,
  round: number,
  names: readonly string[],
): RevealPlay | null {
  const record = game2RecordOf(run, round);
  if (record === undefined || !record.resolved) {
    return null;
  }
  const entry = run.game.log.find(
    (candidate) =>
      candidate.game === "game2" &&
      candidate.round === round &&
      candidate.body.type === "gm" &&
      candidate.body.tag === "reveal",
  );
  if (entry === undefined) {
    return null;
  }
  return {
    id: `${run.id}:${entry.id}`,
    items: SEATS.map((seat) => {
      const pick = record.numbers[seat] ?? null;
      return { seat, value: pick === null ? "No pick" : `Picked ${pick}` };
    }),
    result: outcomeOf(round, record.winner, record.winningNumber, record.prize, names),
  };
}
