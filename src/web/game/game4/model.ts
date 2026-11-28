/**
 * The pure parts of the Game 4 panel (see docs/RULES.md, section 7): what each card and each seat may show to the viewer,
 * the outcome of each card of a resolved round, the clean sweep state, and which log entry plays the reveal of each round.
 * Nothing here touches the DOM, so the privacy rules can be tested without the browser. The input is always a projection
 * (RunView), so every value is already what the viewer may see. The access and the cell types are those of the Game 1
 * model, and the round helpers are shared with the other round-based panels (see rounds.ts).
 *
 * The cards of a round are public. The picks are secret until the round is resolved (see RULES.md, section 7.7), and then
 * every pick is public, so the claims, the clashes and the unclaimed cards are shown to every viewer. The spectator of a
 * run that is not finished sees the picks of the open round, which the players may not see: those carry a mark. A minus
 * card makes its holder pay the game (see RULES.md, section 7.10), so the amount paid is shown to the paying seat only, and
 * the spectator sees it with the mark while the run goes on.
 */

import { DEFAULT_RULES } from "../../../engine/config.js";
import type { Cents } from "../../../engine/money.js";
import { SEATS, type Seat } from "../../../engine/seats.js";
import type { Game4AwardView, Game4RoundView } from "../../../engine/view.js";
import type { Game4Prize } from "../../../engine/types.js";
import type { RunView } from "../../../run/projection.js";
import { seatName } from "../../format.js";
import { type Cell, type Game1Access } from "../game1/model.js";
import { type RoundStatus, cellHasMark, marking, revealEntryOf, roundStatusOf } from "../rounds.js";

/** The rounds of Game 4 (see RULES.md, section 7.1). */
export const GAME4_ROUNDS = 3;

/**
 * The state of one card. An open card belongs to a round that is not resolved. A claimed card went to one seat. A clash
 * (two or more seats picked it) and an unclaimed card (nobody picked it) go to nobody.
 */
export type CardStatus = "open" | "claimed" | "clash" | "unclaimed";

/** One card of a round, as the viewer may see it. */
export interface CardCell {
  id: string;
  /** The label of the card, as the rules name it, for example "$250", "-$100" or "1 medal". */
  label: string;
  /** True when the round is boosted and this card is one of the boosted cards (see DEFAULT_RULES). */
  boosted: boolean;
  status: CardStatus;
  /** The seat that claimed the card, or null. Only a resolved round has one. */
  seat: Seat | null;
  /** The seats that picked the card, in seat order. Only a resolved round lists them. */
  pickers: Seat[];
  /**
   * The amount that the claimant paid to the game, for a claimed minus card only. Null when the card has no payment to show.
   * It is hidden from every viewer but the paying seat, and the spectator sees it with the mark while the run goes on.
   */
  paid: Cell<Cents> | null;
}

/** One seat of the round: whether it has submitted, and its pick where the viewer may see it. */
export interface SeatRow {
  seat: Seat;
  submitted: boolean;
  /** The pick as the card's id, for example "D". A seat that has not submitted has no pick. */
  pick: Cell<string>;
}

/** One round of the panel, as the viewer may see it. A round that has not started has no cards and no seats. */
export interface Game4Row {
  round: number;
  status: RoundStatus;
  /** True when the cards of the round are the boosted cards (see RULES.md, section 7.3 and 7.4). */
  boosted: boolean;
  /** True when every seat picked a different card. Only a resolved round can be a clean sweep. */
  cleanSweep: boolean;
  cards: CardCell[];
  seats: SeatRow[];
}

/** The reveal of one resolved round: the pick of each seat, in seat order, and the outcome of every card. */
export interface Game4Reveal {
  /** The Reveal id: the run id and the log entry that tells the reveal of the round. */
  id: string;
  items: { seat: Seat; value: string }[];
  result: string;
}

/** The record of one round, or undefined before the round starts. */
export function game4RecordOf(run: RunView, round: number): Game4RoundView | undefined {
  return run.game.games.game4.find((record) => record.round === round);
}

/** True when the log has the seat's public submission in the round. */
function submittedIn(run: RunView, round: number, seat: Seat): boolean {
  return run.game.log.some(
    (entry) =>
      entry.game === "game4" &&
      entry.round === round &&
      entry.body.type === "submitted" &&
      entry.body.seat === seat,
  );
}

/**
 * True when a card of a boosted round differs from the normal card with the same id (see DEFAULT_RULES). A card that the
 * normal round does not have is boosted.
 */
function isBoostedCard(round: number, card: Game4Prize): boolean {
  const normal = DEFAULT_RULES.game4.rounds[round - 1]?.prizes.find(
    (candidate) => candidate.id === card.id,
  );
  return (
    normal === undefined ||
    normal.cash !== card.cash ||
    normal.medals !== card.medals ||
    normal.label !== card.label
  );
}

/** The payment of a claimed minus card, or null for a card with no payment to show. */
function paidCell(
  card: Game4Prize,
  award: Game4AwardView | undefined,
  access: Game1Access,
): Cell<Cents> | null {
  if (award === undefined || award.status !== "claimed" || card.cash >= 0) {
    return null;
  }
  if (award.paid === null) {
    return { kind: "hidden" };
  }
  return marking({ kind: "value", value: award.paid }, access.marks);
}

/** One card of a round, as the viewer may see it. Before the round is resolved every card is open. */
function cardCell(
  round: number,
  record: Game4RoundView,
  card: Game4Prize,
  access: Game1Access,
): CardCell {
  const boosted = record.boosted && isBoostedCard(round, card);
  const label = card.label;
  if (!record.resolved) {
    return { id: card.id, label, boosted, status: "open", seat: null, pickers: [], paid: null };
  }
  const award = record.awards.find((candidate) => candidate.prizeId === card.id);
  const status: CardStatus =
    award?.status === "claimed" ? "claimed" : award?.status === "clash" ? "clash" : "unclaimed";
  return {
    id: card.id,
    label,
    boosted,
    status,
    seat: award?.status === "claimed" ? award.seat : null,
    pickers: SEATS.filter((seat) => record.picks[seat] === card.id),
    paid: paidCell(card, award, access),
  };
}

/**
 * A seat's pick, as the card's id. A resolved round shows every pick. Otherwise the viewer sees its own pick, and the
 * spectator sees every pick with the mark. A submitted pick that the viewer may not see is hidden. A seat that has not
 * submitted has no pick.
 */
function pickCell(
  record: Game4RoundView,
  seat: Seat,
  submitted: boolean,
  access: Game1Access,
): Cell<string> {
  const id = record.picks[seat] ?? null;
  if (id !== null) {
    return marking({ kind: "value", value: id }, access.marks && !record.resolved);
  }
  return submitted ? { kind: "hidden" } : { kind: "empty", label: "—" };
}

/** One round of the panel, as the viewer may see it. A round that has not started has no cards and no seats. */
export function game4Row(run: RunView, round: number, access: Game1Access): Game4Row {
  const record = game4RecordOf(run, round);
  if (record === undefined) {
    return {
      round,
      status: "not-started",
      boosted: false,
      cleanSweep: false,
      cards: [],
      seats: [],
    };
  }
  return {
    round,
    status: roundStatusOf(run, "game4", round, record.resolved),
    boosted: record.boosted,
    cleanSweep: record.resolved && record.cleanSweep,
    cards: record.prizes.map((card) => cardCell(round, record, card, access)),
    seats: SEATS.map((seat) => {
      const submitted = submittedIn(run, round, seat);
      return { seat, submitted, pick: pickCell(record, seat, submitted, access) };
    }),
  };
}

/**
 * The round whose cards the table shows: the open round, or else the latest resolved round. Undefined before any round
 * has started.
 */
export function tableRowOf(rows: readonly Game4Row[]): Game4Row | undefined {
  return (
    rows.find((row) => row.status === "in-progress") ??
    rows.filter((row) => row.status === "drawn").at(-1)
  );
}

/**
 * The clean sweep state, in words. A clean sweep in round 1 or 2 boosts the cards of the next round, and a clean sweep in
 * round 3 adds to the briefcase (see RULES.md, sections 7.3 to 7.6).
 */
export function cleanSweepText(rows: readonly Game4Row[]): string {
  const resolved = rows.filter((row) => row.status === "drawn");
  if (resolved.length === 0) {
    return "No round is resolved yet.";
  }
  const sweeps = resolved.filter((row) => row.cleanSweep);
  if (sweeps.length === 0) {
    return "No clean sweep so far.";
  }
  return sweeps
    .map((row) => {
      if (row.round === GAME4_ROUNDS) {
        return `Round ${row.round} was a clean sweep, so the briefcase gets its bonus.`;
      }
      const next = rows.find((candidate) => candidate.round === row.round + 1);
      if (next === undefined || next.status === "not-started") {
        return `Round ${row.round} was a clean sweep.`;
      }
      return next.boosted
        ? `Round ${row.round} was a clean sweep, so round ${next.round} is boosted.`
        : `Round ${row.round} was a clean sweep.`;
    })
    .join(" ");
}

/** The outcome of one card of a resolved round, in words. It names the claimant and never the amount it paid. */
function cardOutcome(record: Game4RoundView, card: Game4Prize, names: readonly string[]): string {
  const award = record.awards.find((candidate) => candidate.prizeId === card.id);
  const label = `${card.id} (${card.label})`;
  if (award?.status === "claimed" && award.seat !== null) {
    return `${label} goes to ${seatName(award.seat, names)}.`;
  }
  if (award?.status === "clash") {
    return `${label} clashes: nobody gets it.`;
  }
  return `${label} is unclaimed.`;
}

/**
 * The reveal of a resolved round: the pick of each seat, in seat order, and the outcome of each card. Null while the round
 * is not resolved or its reveal entry is not in the log. The picks are public once the round is resolved, so the reveal is
 * the same for every viewer.
 */
export function revealPlayOf(
  run: RunView,
  round: number,
  names: readonly string[],
): Game4Reveal | null {
  const record = game4RecordOf(run, round);
  if (record === undefined || !record.resolved) {
    return null;
  }
  const entry = revealEntryOf(run, "game4", round);
  if (entry === undefined) {
    return null;
  }
  const items = SEATS.map((seat) => {
    const id = record.picks[seat] ?? null;
    const card = record.prizes.find((prize) => prize.id === id);
    return {
      seat,
      value: id === null || card === undefined ? "No pick" : `Picked ${id} (${card.label})`,
    };
  });
  const outcomes = record.prizes.map((card) => cardOutcome(record, card, names));
  const sweep = record.cleanSweep
    ? "Every seat picked a different card: a clean sweep."
    : "Not a clean sweep.";
  return {
    id: `${run.id}:${entry.id}`,
    items,
    result: [...outcomes, sweep].join(" "),
  };
}

/** True when a row shows the hidden mark in some cell: a value the viewer may not see, or a value the spectator marks. */
export function rowHasMark(row: Game4Row): boolean {
  return (
    row.seats.some((seat) => cellHasMark(seat.pick)) ||
    row.cards.some((card) => card.paid !== null && cellHasMark(card.paid))
  );
}
