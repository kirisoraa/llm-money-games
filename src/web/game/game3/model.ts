/**
 * The pure parts of the Game 3 panel (see docs/RULES.md, section 6): what each cell of the machine may show to the viewer,
 * the medal result, and which log entry plays the reveal of each round. Nothing here touches the DOM, so the privacy rules
 * can be tested without the browser. The stacks are not here: the scoreboard shows them while Game 3 is open. The input
 * is always a projection (RunView), so every value is already what the viewer may see. The access, the cell types and the
 * round helpers are shared with Game 1 and Game 2 (see game1/model.ts and rounds.ts).
 *
 * The machine's total and payout are secret until the round is resolved, and the players never see them: only the share
 * in each box is announced (see RULES.md, section 6.5). The spectator sees them with the mark while the run goes on. The
 * contributions are secret too, so the table of contributions opens only once Game 3 has ended, and players see it only
 * when the run has ended.
 */

import type { Cents } from "../../../engine/money.js";
import { SEATS, type Seat } from "../../../engine/seats.js";
import type { Game3RecordView, Game3RoundView } from "../../../engine/view.js";
import type { RunView } from "../../../run/projection.js";
import { formatMoney } from "../../format.js";
import type { Cell, Game1Access } from "../game1/model.js";
import { type RoundStatus, marking, revealEntryOf, roundStatusOf } from "../rounds.js";

/** The rounds of Game 3 (see RULES.md, section 6.2). */
export const GAME3_ROUNDS = 3;

/** The label of a value that the view does not show to a player (the total and the payout, before the run ends). */
export const NOT_SHOWN_TEXT = "Not shown";

/** A cell that is empty, because the round is not resolved yet or the round has not started. */
const DASH: Cell<Cents> = { kind: "empty", label: "—" };

/** One round of the machine as the viewer may see it. */
export interface MachineRow {
  round: number;
  status: RoundStatus;
  /** The boost of the round in percent (see RULES.md, section 6.2). It is public, so it is never hidden. */
  boost: number | null;
  /** The total put into the machine. Only the spectator sees it, and only once the round is resolved. */
  total: Cell<Cents>;
  /** The boosted amount out. Only the spectator sees it, and only once the round is resolved. */
  payout: Cell<Cents>;
  /** The equal share per box. It is announced to everyone once the round is resolved (see RULES.md, section 6.5). */
  share: Cell<Cents>;
  /** The contribution of each seat, in seat order. The panel shows them only once Game 3 has ended. */
  contributions: Cell<Cents>[];
}

/** The medal result of Game 3 (see RULES.md, section 6.7). It is public once Game 3 has ended. */
export type MedalResult =
  { kind: "pending" } | { kind: "winner"; seat: Seat } | { kind: "tie"; seats: Seat[] };

/** The reveal of one resolved round: the contribution of each seat, the result line, and whether it carries the mark. */
export interface Game3Reveal {
  /** The Reveal id: the run id and the log entry that tells the reveal of the round. */
  id: string;
  /** True when the spectator sees values that the players may not: the items and the result carry the mark. */
  marked: boolean;
  items: { seat: Seat; amount: Cents }[];
  result: string;
}

/**
 * The Game 3 record of the run, or null before Game 3 starts. A projection without the field reads as no record, so the
 * panel never throws on a partial projection.
 */
export function game3RecordOf(run: RunView): Game3RecordView | null {
  return run.game.games.game3 ?? null;
}

/** The round of the record, or undefined before the round starts. */
function roundViewOf(record: Game3RecordView | null, round: number): Game3RoundView | undefined {
  return record?.rounds.find((view) => view.round === round);
}

/** Marks the value of a cell when the spectator sees what the players may not (see Game1Access.marks). */
function valueCell(value: Cents, access: Game1Access): Cell<Cents> {
  return marking({ kind: "value", value }, access.marks);
}

/**
 * The total or the payout of a round. It is empty until the round is resolved. A resolved round that the view does not
 * show (a player's view while the run goes on) reads as not shown, which is a label, not a hidden value.
 */
function machineAmount(
  view: Game3RoundView,
  value: Cents | null,
  access: Game1Access,
): Cell<Cents> {
  if (!view.resolved) {
    return DASH;
  }
  return value === null ? { kind: "empty", label: NOT_SHOWN_TEXT } : valueCell(value, access);
}

/** The contribution of one seat. It is empty until the round is resolved, and hidden where the view does not show it. */
function contributionCell(view: Game3RoundView, seat: Seat, access: Game1Access): Cell<Cents> {
  if (!view.resolved) {
    return DASH;
  }
  const amount = view.contributions[seat] ?? null;
  return amount === null ? { kind: "hidden" } : valueCell(amount, access);
}

/** One round of the machine, as the viewer may see it. A round that has not started has empty cells. */
export function machineRow(run: RunView, round: number, access: Game1Access): MachineRow {
  const record = game3RecordOf(run);
  const view = roundViewOf(record, round);
  if (view === undefined) {
    return {
      round,
      status: "not-started",
      boost: null,
      total: DASH,
      payout: DASH,
      share: DASH,
      contributions: SEATS.map(() => DASH),
    };
  }
  return {
    round,
    status: roundStatusOf(run, "game3", round, view.resolved),
    boost: view.multiplierPercent,
    total: machineAmount(view, view.total, access),
    payout: machineAmount(view, view.payout, access),
    share: view.resolved ? { kind: "value", value: view.share } : DASH,
    contributions: SEATS.map((seat) => contributionCell(view, seat, access)),
  };
}

/** The medal result. It is pending until the stacks are banked, then a winner, or a tie that awards nobody medals. */
export function medalResultOf(record: Game3RecordView | null): MedalResult {
  if (record === null || !record.banked) {
    return { kind: "pending" };
  }
  if (record.medalWinner !== null) {
    return { kind: "winner", seat: record.medalWinner };
  }
  return { kind: "tie", seats: [...record.tiedSeats] };
}

/**
 * True when the table of contributions is shown: Game 3 has ended, and the viewer may see the contributions. The spectator
 * sees them once Game 3 has ended, and a player only when the run has ended (see RULES.md, section 6.5).
 */
export function contributionsShown(run: RunView, access: Game1Access): boolean {
  const record = game3RecordOf(run);
  return record !== null && record.banked && (access.viewer === null || run.game.finished);
}

/**
 * The reveal of a resolved round: the contribution of each seat, and the result line. Null while the round is not
 * resolved, its entry is not in the log, or the view does not show every contribution and the total. The entry is
 * spectator-only while the run goes on, so a player gets a reveal only once the run has ended.
 */
export function revealPlayOf(run: RunView, round: number, access: Game1Access): Game3Reveal | null {
  const view = roundViewOf(game3RecordOf(run), round);
  if (view === undefined || !view.resolved) {
    return null;
  }
  const entry = revealEntryOf(run, "game3", round);
  if (entry === undefined) {
    return null;
  }
  const { total, payout, share } = view;
  if (total === null || payout === null) {
    return null;
  }
  const items: { seat: Seat; amount: Cents }[] = [];
  for (const seat of SEATS) {
    const amount = view.contributions[seat] ?? null;
    if (amount === null) {
      return null;
    }
    items.push({ seat, amount });
  }
  return {
    id: `${run.id}:${entry.id}`,
    marked: access.marks,
    items,
    result: `The total of ${formatMoney(total)} is boosted to ${formatMoney(payout)}. Each box gets ${formatMoney(share)}.`,
  };
}
