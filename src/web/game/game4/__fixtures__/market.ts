/**
 * A medal market window, as the spectator and seat 2 see it (see flow/market.ts). The log holds the window's transfers and
 * done entries, with a gamemaster entry and a Game 4 transfer that the market must leave out. The values are written out by
 * hand, so the tests check the panel against what the log says.
 */

import type { Seat } from "../../../../engine/seats.js";
import type { LogEntry, Phase } from "../../../../engine/types.js";
import type { BriefcaseAwardView } from "../../../../engine/view.js";
import type { RunView } from "../../../../run/projection.js";
import { discussion, entry, runOf } from "../../__fixtures__/runView.js";

/** The window's log, in order. Seat 1 (index 0) pays seat 2 $50.00 and seat 3 gives seat 1 two medals. */
export const MARKET_LOG: LogEntry[] = [
  // Game 4's own transfer: it is not part of the market and must not be listed in the window.
  entry(
    0,
    "game4",
    { type: "money", from: "game", to: 0, amount: 2500, reason: "prize" },
    { round: 3 },
  ),
  entry(1, "market", { type: "gm", text: "Medal trading window.", tag: "rules" }, { round: null }),
  entry(2, "market", { type: "message", seat: 0, text: "Shall we trade?" }, { round: null }),
  entry(
    3,
    "market",
    { type: "money", from: 0, to: 1, amount: 5000, reason: "gift" },
    { round: null },
  ),
  entry(4, "market", { type: "medals", from: 2, to: 0, count: 2, reason: "gift" }, { round: null }),
  entry(5, "market", { type: "done", seat: 1 }, { round: null }),
  entry(6, "market", { type: "medals", from: 0, to: 4, count: 1, reason: "gift" }, { round: null }),
  entry(
    7,
    "market",
    { type: "money", from: 4, to: 2, amount: 1000, reason: "gift" },
    { round: null },
  ),
  entry(8, "market", { type: "done", seat: 3 }, { round: null }),
];

/** The transfers of MARKET_LOG, in log order: the four market transfers, as the panel names them. */
export const MARKET_TRANSFER_AMOUNTS: readonly string[] = [
  "$50.00",
  "2 medals",
  "1 medal",
  "$10.00",
];

/** The briefcase after a medal tie that the banked money decided: seats 2 and 3 tie on two medals, and seat 3 has more money. */
export const MONEY_TIE_AWARD: BriefcaseAwardView = {
  holder: 2,
  medals: [1, 2, 2, 0, 0],
  tiedOnMedals: [1, 2],
  tiedOnMoney: [],
  usedDraw: false,
};

/** The briefcase after a medal tie that a seeded random draw decided: seats 2, 3 and 4 tie on medals, and seats 3 and 4 on money. */
export const DRAW_TIE_AWARD: BriefcaseAwardView = {
  holder: 3,
  medals: [0, 2, 2, 2, 0],
  tiedOnMedals: [1, 2, 3],
  tiedOnMoney: [2, 3],
  usedDraw: true,
};

/** The briefcase with no tie on medals: seat 1 has the most. */
export const NO_TIE_AWARD: BriefcaseAwardView = {
  holder: 0,
  medals: [3, 1, 0, 0, 2],
  tiedOnMedals: [],
  tiedOnMoney: [],
  usedDraw: false,
};

/**
 * A run in the market. An open window has the market discussion with `turnsUsed` of `turnLimit` turns spent and the seats in
 * `finished`. A closed window is the phase after the market (Game 5), with the briefcase award and no discussion.
 */
export function marketRun(options: {
  view?: RunView["view"];
  log?: LogEntry[];
  open?: boolean;
  turnLimit?: number | null;
  turnsUsed?: number;
  finished?: Seat[];
  award?: BriefcaseAwardView | null;
}): RunView {
  const open = options.open ?? true;
  const phase: Phase = open
    ? {
        game: "market",
        round: null,
        discussion: discussion({
          kind: "market",
          deciders: [],
          turnLimit: options.turnLimit === undefined ? 15 : options.turnLimit,
          turnsUsed: options.turnsUsed ?? 4,
          finished: options.finished ?? [],
        }),
      }
    : { game: "game5", round: null, discussion: null };
  const run = runOf({
    view: options.view,
    phase,
    log: options.log ?? MARKET_LOG,
    status: "running",
  });
  return {
    ...run,
    game: {
      ...run.game,
      games: { ...run.game.games, briefcaseAward: options.award ?? null },
    },
  };
}
