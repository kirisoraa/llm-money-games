/**
 * The pure parts of the medal market panel (see docs/RULES.md, section 8): whether the window has started, its state and
 * the turns left, the seats that are done, the transfers of the window in log order, and the briefcase tie-break. Nothing
 * here touches the DOM. The input is always a projection (RunView), so every value is already what the viewer may see.
 * The window is public (see flow/market.ts), so the panel has no marks: every transfer, done status and standing is shown
 * to every viewer.
 */

import type { Cents } from "../../../engine/money.js";
import { SEATS, type Seat } from "../../../engine/seats.js";
import type { MoneyReason } from "../../../engine/types.js";
import type { BriefcaseAwardView } from "../../../engine/view.js";
import type { RunView } from "../../../run/projection.js";
import { GAME_ORDER } from "../model.js";

/** One transfer of the window, as the log has it: money or medals, from one party to another. */
export type MarketTransfer =
  | {
      kind: "money";
      id: number;
      from: Seat | "game";
      to: Seat | "game";
      amount: Cents;
      reason: MoneyReason;
    }
  | {
      kind: "medals";
      id: number;
      from: Seat | "game";
      to: Seat | "removed";
      count: number;
      reason: "prize" | "gift" | "unclaimed";
    };

/**
 * The state of the window. An open window has a turn limit, or none. `turnsLeft` is null when the window has no limit.
 * The window is closed before the market has started, after it has closed, and once the run has moved past it.
 */
export type MarketWindow = { state: "open"; turnsLeft: number | null } | { state: "closed" };

/** The tie-break of the briefcase: the stage that decided the holder, and the seats that tied at each stage. */
export interface TieBreak {
  /** "money" when the banked money decided among the seats tied on medals, "draw" when a seeded random draw decided. */
  stage: "money" | "draw";
  /** The seats tied on medals, in seat order. */
  medalTied: Seat[];
  /** The seats tied on banked money, in seat order. Empty unless the draw decided. */
  moneyTied: Seat[];
}

/** True when the market window has started: the run has reached the market, or a later game (see GAME_ORDER). */
export function marketStarted(run: RunView): boolean {
  if (run.status === "idle") {
    return false;
  }
  return GAME_ORDER.indexOf(run.game.phase.game) >= GAME_ORDER.indexOf("market");
}

/** The state of the window: open while the market discussion is open, with the turns left of its limit. */
export function marketWindowOf(run: RunView): MarketWindow {
  const { phase } = run.game;
  const discussion = phase.discussion;
  if (phase.game !== "market" || discussion === null) {
    return { state: "closed" };
  }
  const turnsLeft =
    discussion.turnLimit === null ? null : Math.max(discussion.turnLimit - discussion.turnsUsed, 0);
  return { state: "open", turnsLeft };
}

/**
 * The money and medal transfers of the window, in log order. The projection has already removed the entries the viewer may
 * not see, and every market transfer is public.
 */
export function marketTransfersOf(run: RunView): MarketTransfer[] {
  const transfers: MarketTransfer[] = [];
  for (const entry of run.game.log) {
    if (entry.game !== "market") {
      continue;
    }
    const { body } = entry;
    if (body.type === "money") {
      transfers.push({
        kind: "money",
        id: entry.id,
        from: body.from,
        to: body.to,
        amount: body.amount,
        reason: body.reason,
      });
    } else if (body.type === "medals") {
      transfers.push({
        kind: "medals",
        id: entry.id,
        from: body.from,
        to: body.to,
        count: body.count,
        reason: body.reason,
      });
    }
  }
  return transfers;
}

/**
 * The seats that are done with the window, in seat order. A seat is done when the log has its done entry in the market. While
 * the window is open, a seat the discussion lists as finished is done too, so the two sources agree on an open window.
 */
export function marketDoneSeats(run: RunView): Seat[] {
  const done = new Set<Seat>();
  for (const entry of run.game.log) {
    if (entry.game === "market" && entry.body.type === "done") {
      done.add(entry.body.seat);
    }
  }
  const { phase } = run.game;
  if (phase.game === "market" && phase.discussion !== null) {
    for (const seat of phase.discussion.finished) {
      done.add(seat);
    }
  }
  return SEATS.filter((seat) => done.has(seat));
}

/**
 * The tie-break of the briefcase, or null when the medals did not tie. The engine (see rules/game5.ts) names the seats tied
 * on medals and, when the banked money tied as well, the seats tied on money. The draw decided exactly when `usedDraw` is set.
 */
export function tieBreakOf(award: BriefcaseAwardView): TieBreak | null {
  if (award.tiedOnMedals.length === 0) {
    return null;
  }
  return {
    stage: award.usedDraw ? "draw" : "money",
    medalTied: [...award.tiedOnMedals],
    moneyTied: award.usedDraw ? [...award.tiedOnMoney] : [],
  };
}
