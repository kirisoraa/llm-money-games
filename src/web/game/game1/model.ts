/**
 * The pure parts of the Game 1 panel (see docs/RULES.md, section 4): what each cell of the ledger may show to the
 * viewer, and which log entry plays the draw of each round. Nothing here touches the DOM, so the privacy rules can be
 * tested without the browser. The input is always a projection (RunView), so every value is already what the viewer
 * may see. A null value is hidden from the viewer, except where the view shows a label in its place (see ticketsCell).
 * The spectator of a run that is not finished also sees values that the players may not see: those carry a mark (see
 * Game1Access.marks).
 */

import { DEFAULT_RULES } from "../../../engine/config.js";
import type { Cents } from "../../../engine/money.js";
import { SEATS, type Seat } from "../../../engine/seats.js";
import type { LogEntry } from "../../../engine/types.js";
import type { Game1RoundView } from "../../../engine/view.js";
import type { RunView } from "../../../run/projection.js";
import { formatMoney, seatName } from "../../format.js";

/** The rounds of Game 1 (see RULES.md, section 4.1). */
export const GAME1_ROUNDS = 3;

/**
 * One value of the ledger as the viewer may see it: the value, the hidden mark (the viewer may not see it), or a label
 * for a value that is not there yet, such as a box that is not entered. `marked` is set on a value or label that the
 * spectator sees and the players may not: the panel shows the compact mark in front of it (see Game1Access.marks).
 */
export type Cell<T> =
  | { kind: "value"; value: T; marked?: true }
  | { kind: "hidden" }
  | { kind: "empty"; label: string; marked?: true };

/** What the viewer may see of the outcome: everything (the spectator, or a finished run), or the viewer's own seat. */
export interface Game1Access {
  /** True for the spectator and for every viewer of a finished run, who see every round. */
  all: boolean;
  /** The seat of a player view, or null for the spectator. */
  viewer: Seat | null;
  /**
   * True for the spectator of a run that is not finished. The players may not see what the spectator sees, so those
   * values carry the mark. A finished run shows everything to every viewer, so nothing is marked there.
   */
  marks: boolean;
}

/** One seat's cell in one round: its ticket count and its result. */
export interface SeatCell {
  seat: Seat;
  tickets: Cell<number>;
  result: Cell<"won" | "lost">;
}

/** One round of the ledger. */
export interface RoundRow {
  round: number;
  /**
   * not-started: no record yet. in-progress: the open round of the run, whose draw has not been made. not-drawn: an
   * unresolved round that is not the open round of the run. drawn: resolved.
   */
  status: "not-started" | "in-progress" | "not-drawn" | "drawn";
  /** The advertised prize of the round (see RULES.md, section 4.1). It is public, so it is never hidden. */
  prize: Cell<Cents>;
  /** The winner's payout: the prize divided by the total tickets, rounded down (see resolveDraw). */
  payout: Cell<Cents>;
  winner: Cell<Seat>;
  total: Cell<number>;
  seats: SeatCell[];
}

/** The steps of one round's draw as the viewer may see it, with the text of the result line. */
export interface DrawPlay {
  /** The Reveal id: the run id and the log entry that tells the draw to this viewer. */
  id: string;
  /** True when the spectator sees values that the players may not: the items and the result carry the mark. */
  marked: boolean;
  /** The items, one for each seat (the spectator) or one for the viewer, each with the text to show. */
  items: { seat: Seat; value: string }[];
  result: string;
}

/** The access of the viewer of a run. The spectator and a finished run see every round. */
export function accessOf(run: RunView): Game1Access {
  const { viewer, finished } = run.game;
  const spectator = viewer === "spectator";
  return {
    all: spectator || finished,
    viewer: spectator ? null : viewer,
    marks: spectator && !finished,
  };
}

/** The record of one round, or undefined before the round starts. */
export function roundRecord(run: RunView, round: number): Game1RoundView | undefined {
  return run.game.games.game1.find((record) => record.round === round);
}

/**
 * True when the viewer may tell who won the round. The final round's winner is public (see RULES.md, section 4.9),
 * and every round's winner is public to the spectator and to a finished run. Otherwise a seat learns its own win
 * only, so a winner of null means nothing to a seat that did not win.
 */
function winnerKnown(record: Game1RoundView, access: Game1Access): boolean {
  return access.all || record.round === GAME1_ROUNDS || record.winner !== null;
}

/**
 * True when a winner-derived value (the winner, the result of a seat, the payout of a round with no winner) is one that
 * the spectator sees and the players may not: every round but the final one, while the run goes on.
 */
function winnerMarked(record: Game1RoundView, access: Game1Access): boolean {
  return access.marks && record.round !== GAME1_ROUNDS;
}

/** Marks a value or a label when the spectator sees what the players may not. A hidden cell has no mark. */
function marking<T>(cell: Cell<T>, marked: boolean): Cell<T> {
  if (!marked || cell.kind === "hidden") {
    return cell;
  }
  return { ...cell, marked: true };
}

/** The open round's view of one seat's box: whether the seat has submitted in the round (see submittedIn). */
interface OpenBox {
  submitted: boolean;
}

/** True when the log has the seat's public submission in the round. */
function submittedIn(run: RunView, round: number, seat: Seat): boolean {
  return run.game.log.some(
    (entry) =>
      entry.game === "game1" &&
      entry.round === round &&
      entry.body.type === "submitted" &&
      entry.body.seat === seat,
  );
}

/**
 * A seat's ticket count. A count that the view may see is the value, with the spectator's mark where the players may not
 * see it. In the open round, a count that the view does not show reads "Submitted" once the seat has submitted, and
 * "Waiting" before that. The submission is public (the log's submitted entry is for the public discussion), so the
 * "Waiting" label is the same for every viewer and carries no mark. "Submitted" stands in for a count that stays secret,
 * so a viewer who is not that seat sees it with the compact mark; the seat's own box carries none. Outside the open round,
 * a box that is empty reads "Not entered" to a viewer who may see the whole game or owns the box. Any other count is
 * hidden: a player never sees another seat's count before the run ends.
 */
function ticketsCell(
  tickets: number | null,
  seat: Seat,
  access: Game1Access,
  open: OpenBox | null,
): Cell<number> {
  if (tickets !== null) {
    return marking({ kind: "value", value: tickets }, access.marks);
  }
  if (open !== null) {
    if (!open.submitted) {
      return { kind: "empty", label: "Waiting" };
    }
    return access.viewer === seat
      ? { kind: "empty", label: "Submitted" }
      : { kind: "empty", label: "Submitted", marked: true };
  }
  if (access.all || access.viewer === seat) {
    return marking({ kind: "empty", label: "Not entered" }, access.marks);
  }
  return { kind: "hidden" };
}

/** A seat's result in a resolved round. A seat always learns whether it won (see RULES.md, section 4.7). */
function resultCell(record: Game1RoundView, seat: Seat, access: Game1Access): Cell<"won" | "lost"> {
  if (!record.resolved) {
    return { kind: "empty", label: "—" };
  }
  if (access.viewer === seat || winnerKnown(record, access)) {
    return marking(
      { kind: "value", value: record.winner === seat ? "won" : "lost" },
      winnerMarked(record, access),
    );
  }
  return { kind: "hidden" };
}

function winnerCell(record: Game1RoundView, access: Game1Access): Cell<Seat> {
  if (!record.resolved) {
    return { kind: "empty", label: "Not drawn" };
  }
  if (record.winner !== null) {
    return marking({ kind: "value", value: record.winner }, winnerMarked(record, access));
  }
  return winnerKnown(record, access)
    ? marking({ kind: "empty", label: "Nobody" }, winnerMarked(record, access))
    : { kind: "hidden" };
}

function totalCell(record: Game1RoundView, access: Game1Access): Cell<number> {
  if (!record.resolved) {
    return { kind: "empty", label: "—" };
  }
  if (record.total === null) {
    return { kind: "hidden" };
  }
  return marking({ kind: "value", value: record.total }, access.marks);
}

/** The advertised prize of a round. It is public, so it is the same for every viewer (see DEFAULT_RULES). */
function prizeCell(round: number): Cell<Cents> {
  const prize = DEFAULT_RULES.game1.prizes[round - 1];
  return prize === undefined ? { kind: "empty", label: "—" } : { kind: "value", value: prize };
}

/**
 * The payout of a round: what the winner receives. A resolved round with no winner pays nobody, which is a label, not
 * a value. Only the winner learns the payout, so the spectator sees it with the mark.
 */
function payoutCell(record: Game1RoundView, access: Game1Access): Cell<Cents> {
  if (!record.resolved) {
    return { kind: "empty", label: "—" };
  }
  if (record.winner === null && winnerKnown(record, access)) {
    return marking({ kind: "empty", label: "No prize" }, winnerMarked(record, access));
  }
  if (record.prize === null) {
    return { kind: "hidden" };
  }
  return marking({ kind: "value", value: record.prize }, access.marks);
}

/**
 * The status of a round that has a record. An unresolved round is in progress while the run is at that round of Game 1,
 * and not drawn otherwise.
 */
function statusOf(run: RunView, record: Game1RoundView): RoundRow["status"] {
  if (record.resolved) {
    return "drawn";
  }
  const { game, round } = run.game.phase;
  return game === "game1" && round === record.round ? "in-progress" : "not-drawn";
}

/** One round of the ledger, as the viewer may see it. A round that has not started has empty cells. */
export function roundRow(run: RunView, round: number, access: Game1Access): RoundRow {
  const record = roundRecord(run, round);
  const prize = prizeCell(round);
  if (record === undefined) {
    return {
      round,
      status: "not-started",
      prize,
      payout: { kind: "empty", label: "—" },
      winner: { kind: "empty", label: "Not drawn" },
      total: { kind: "empty", label: "—" },
      seats: SEATS.map((seat) => ({
        seat,
        tickets: { kind: "empty", label: "—" },
        result: { kind: "empty", label: "—" },
      })),
    };
  }
  const status = statusOf(run, record);
  const open = status === "in-progress";
  return {
    round,
    status,
    prize,
    payout: payoutCell(record, access),
    winner: winnerCell(record, access),
    total: totalCell(record, access),
    seats: SEATS.map((seat) => ({
      seat,
      tickets: ticketsCell(
        record.tickets[seat] ?? null,
        seat,
        access,
        open ? { submitted: submittedIn(run, round, seat) } : null,
      ),
      result: resultCell(record, seat, access),
    })),
  };
}

/**
 * True when a row shows the hidden mark in some cell: a value the viewer may not see, or a value that the spectator
 * sees and the players may not. The legend under the ledger explains the mark when it is shown.
 */
export function rowHasMark(row: RoundRow): boolean {
  const cells: Cell<unknown>[] = [
    row.prize,
    row.payout,
    row.winner,
    row.total,
    ...row.seats.flatMap((seat) => [seat.tickets, seat.result]),
  ];
  return cells.some((cell) => cell.kind === "hidden" || cell.marked === true);
}

/** The log entry that tells the draw of a round to the viewer: the spectator's reveal, or the viewer's own result. */
export function drawEntryOf(
  run: RunView,
  round: number,
  viewer: Seat | null,
): LogEntry | undefined {
  return run.game.log.find((entry) => {
    if (entry.game !== "game1" || entry.round !== round || entry.body.type !== "gm") {
      return false;
    }
    if (viewer === null) {
      return entry.body.tag === "reveal";
    }
    return (
      entry.body.tag === "private-result" &&
      entry.audience.kind === "seats" &&
      entry.audience.seats.includes(viewer)
    );
  });
}

/**
 * The draw of a round as one viewer may play it, or null while the round is not drawn or its entry is not in the log.
 * The spectator sees every box, the winner and the prize. A seat sees only what it learned: its own box and whether it
 * won (see RULES.md, sections 4.7 and 4.8). The result line of a seat is the text of its own result entry.
 */
export function drawPlayOf(run: RunView, round: number, access: Game1Access): DrawPlay | null {
  const record = roundRecord(run, round);
  if (record === undefined || !record.resolved) {
    return null;
  }
  const entry = drawEntryOf(run, round, access.viewer);
  if (entry === undefined || entry.body.type !== "gm") {
    return null;
  }
  const id = `${run.id}:${entry.id}`;
  const names = run.game.names;

  if (access.viewer === null) {
    const items = SEATS.map((seat) => {
      const count = record.tickets[seat] ?? 0;
      return { seat, value: `${count} ${count === 1 ? "ticket" : "tickets"}` };
    });
    const result =
      record.winner === null || record.prize === null
        ? "Nobody wins: no tickets were entered."
        : `${seatName(record.winner, names)} holds the winning ticket out of ${record.total ?? 0} and wins ${formatMoney(record.prize)}.`;
    return { id, marked: access.marks, items, result };
  }

  // A seat's own box is its item. The result line is the engine's text, which says whether the seat won and its prize.
  const seat = access.viewer;
  const count = record.tickets[seat] ?? 0;
  return {
    id,
    marked: false,
    items: [{ seat, value: `Your tickets: ${count}` }],
    result: entry.body.text,
  };
}
