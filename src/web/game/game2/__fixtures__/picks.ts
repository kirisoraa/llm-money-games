/**
 * A Game 2 run of three rounds, as the spectator and as seat 2 see it (see the rules in src/engine/view.ts). Round 1 is
 * resolved: seats 1 and 2 clash on 3, and seat 5 wins with the unique 1. Round 2 is resolved without a unique number, so
 * nobody wins. Round 3 is open: seats 1, 2 and 3 have submitted, with the picks 1, 2 and 4. The values are written out by hand,
 * so the tests check the panel against what the view promises.
 */

import type { Audience, LogBody, LogEntry, Phase } from "../../../../engine/types.js";
import type { Game2RoundView } from "../../../../engine/view.js";
import type { RunView } from "../../../../run/projection.js";
import { SEATS } from "../../../../engine/seats.js";
import { discussion, entry, runOf } from "../../__fixtures__/runView.js";

const ROUND_1: Game2RoundView = {
  round: 1,
  numbers: [3, 3, 2, 5, 1],
  winner: 4,
  winningNumber: 1,
  prize: 2000,
  resolved: true,
};

const ROUND_2: Game2RoundView = {
  round: 2,
  numbers: [2, 2, 4, 4, 4],
  winner: null,
  winningNumber: null,
  prize: 0,
  resolved: true,
};

/** The spectator's rounds: every pick of the open round, which the players do not see yet. */
export const SPECTATOR_ROUNDS: Game2RoundView[] = [
  ROUND_1,
  ROUND_2,
  {
    round: 3,
    numbers: [1, 2, 4, null, null],
    winner: null,
    winningNumber: null,
    prize: 0,
    resolved: false,
  },
];

/** Seat 2's rounds (index 1): its own pick in the open round, and the other picks of that round hidden. */
export const SEAT2_ROUNDS: Game2RoundView[] = [
  ROUND_1,
  ROUND_2,
  {
    round: 3,
    numbers: [null, 2, null, null, null],
    winner: null,
    winningNumber: null,
    prize: 0,
    resolved: false,
  },
];

/** The public log: the submissions of each seat, and the reveal and the result of each resolved round. */
export const LOG: LogEntry[] = buildLog();

function buildLog(): LogEntry[] {
  const log: LogEntry[] = [];
  const add = (body: LogBody, round: number, audience?: Audience) => {
    log.push(entry(log.length, "game2", body, { round, audience }));
  };
  add({ type: "gm", text: "Game 2 round 1 rules.", tag: "rules" }, 1);
  for (const seat of SEATS) {
    add({ type: "submitted", seat }, 1);
  }
  add(
    {
      type: "gm",
      text: "Game 2 round 1 picks: Seat 1 3, Seat 2 3, Seat 3 2, Seat 4 5, Seat 5 1.",
      tag: "reveal",
    },
    1,
  );
  add({ type: "gm", text: "Seat 5 wins round 1.", tag: "result" }, 1);
  add({ type: "gm", text: "Game 2 round 2 rules.", tag: "rules" }, 2);
  for (const seat of SEATS) {
    add({ type: "submitted", seat }, 2);
  }
  add({ type: "gm", text: "Game 2 round 2 picks: Seat 1 2.", tag: "reveal" }, 2);
  add({ type: "gm", text: "Nobody won round 2: no number was unique.", tag: "result" }, 2);
  add({ type: "gm", text: "Game 2 round 3 rules.", tag: "rules" }, 3);
  for (const seat of [0, 1, 2] as const) {
    add({ type: "submitted", seat }, 3);
  }
  return log;
}

/** The phase of the open round 3, with its pre-choice discussion. */
const ROUND_3_PHASE: Phase = { game: "game2", round: 3, discussion: discussion() };

/** A run of Game 2 with the given rounds and log, as the view of the viewer. */
export function gameTwoRun(options: {
  view: RunView["view"];
  rounds: Game2RoundView[];
  log?: LogEntry[];
  phase?: Phase;
  finished?: boolean;
  status?: RunView["status"];
}): RunView {
  const run = runOf({
    view: options.view,
    log: options.log ?? LOG,
    phase: options.phase ?? ROUND_3_PHASE,
    finished: options.finished ?? false,
    status: options.status ?? "running",
  });
  return {
    ...run,
    game: {
      ...run.game,
      games: { ...run.game.games, game2: options.rounds },
    },
  };
}
