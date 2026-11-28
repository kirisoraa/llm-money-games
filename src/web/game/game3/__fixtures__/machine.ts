/**
 * A Game 3 run, as the spectator, as seat 1 and as seat 2 see it (see the rules in src/engine/view.ts). Round 1 and round 2
 * are resolved: round 1 puts in $70.00 at 120%, and round 2 puts in $35.00 at 150%. Round 3 is open, and seats 1 and 3 have
 * submitted. The finished run of the same game has three resolved rounds, and a tie for the largest stack in the tie
 * variant. The values are written out by hand, so the tests check the panel against what the view promises. The shares
 * follow the rounding of RULES.md, section 6.3: $84.00 over five is $16.80, which is $17.00, and $52.50 over five is
 * $10.50, which is $11.00.
 */

import { SEATS, type Seat, seatNumber } from "../../../../engine/seats.js";
import type { Cents } from "../../../../engine/money.js";
import type { Audience, LogBody, LogEntry, Phase } from "../../../../engine/types.js";
import type { Game3RecordView, Game3RoundView } from "../../../../engine/view.js";
import type { RunView } from "../../../../run/projection.js";
import { formatMoney } from "../../../format.js";
import { discussion, entry, runOf } from "../../__fixtures__/runView.js";

const ROUND_1: Game3RoundView = {
  round: 1,
  multiplierPercent: 120,
  contributions: [2000, 1000, 0, 3000, 1000],
  total: 7000,
  payout: 8400,
  share: 1700,
  resolved: true,
};

const ROUND_2: Game3RoundView = {
  round: 2,
  multiplierPercent: 150,
  contributions: [1000, 0, 2000, 0, 500],
  total: 3500,
  payout: 5250,
  share: 1100,
  resolved: true,
};

/** Round 3 is open: the spectator sees the contributions that were submitted, and no total or payout yet. */
const ROUND_3_OPEN: Game3RoundView = {
  round: 3,
  multiplierPercent: 200,
  contributions: [3000, null, 1000, null, null],
  total: 0,
  payout: 0,
  share: 0,
  resolved: false,
};

/** Round 3 of the finished run: $35.00 at 200% is $70.00 out, and each box gets $14.00. */
const ROUND_3_FINAL: Game3RoundView = {
  round: 3,
  multiplierPercent: 200,
  contributions: [1000, 0, 0, 2000, 500],
  total: 3500,
  payout: 7000,
  share: 1400,
  resolved: true,
};

/** The stacks after round 2, which are the live stacks while round 3 is open. */
export const OPEN_STACKS: Cents[] = [9800, 11800, 10800, 9800, 11300];

/** The stacks of the finished run: seat 2 holds the largest stack alone. */
const FINAL_STACKS: Cents[] = [10200, 13200, 12200, 9200, 12200];

/** The spectator's rounds of the open run. */
export const SPECTATOR_ROUNDS: Game3RoundView[] = [ROUND_1, ROUND_2, ROUND_3_OPEN];

/** The rounds of the finished run. */
const FINISHED_ROUNDS: Game3RoundView[] = [ROUND_1, ROUND_2, ROUND_3_FINAL];

/** The view of one seat of a round: its own contribution, and no total or payout while the run goes on. */
function seatRound(round: Game3RoundView, seat: Seat): Game3RoundView {
  return {
    ...round,
    contributions: round.contributions.map((amount, index) => (index === seat ? amount : null)),
    total: null,
    payout: null,
  };
}

/** The record of the open run, as the spectator sees it. */
export const SPECTATOR_RECORD: Game3RecordView = {
  stacks: OPEN_STACKS,
  rounds: SPECTATOR_ROUNDS,
  medalWinner: null,
  tiedSeats: [],
  banked: false,
};

/** The record of the open run, as seat 1 sees it: its own stack, and its own contributions. */
export const SEAT1_RECORD: Game3RecordView = {
  stacks: OPEN_STACKS.map((stack, index) => (index === 0 ? stack : null)),
  rounds: SPECTATOR_ROUNDS.map((round) => seatRound(round, 0)),
  medalWinner: null,
  tiedSeats: [],
  banked: false,
};

/** The record of the open run, as seat 2 sees it. Seat 2 has not submitted in round 3. */
export const SEAT2_RECORD: Game3RecordView = {
  stacks: OPEN_STACKS.map((stack, index) => (index === 1 ? stack : null)),
  rounds: SPECTATOR_ROUNDS.map((round) => seatRound(round, 1)),
  medalWinner: null,
  tiedSeats: [],
  banked: false,
};

/** The record of the finished run: the medal goes to seat 2, and the stacks are banked. */
export const FINISHED_RECORD: Game3RecordView = {
  stacks: FINAL_STACKS,
  rounds: FINISHED_ROUNDS,
  medalWinner: 1,
  tiedSeats: [],
  banked: true,
};

/** The finished run in which seats 2 and 4 tie for the largest stack, so nobody gets medals. Written out by hand. */
export const TIE_RECORD: Game3RecordView = {
  stacks: [10200, 13200, 9200, 13200, 12200],
  rounds: FINISHED_ROUNDS,
  medalWinner: null,
  tiedSeats: [1, 3],
  banked: true,
};

/** The log of the rounds, with the submissions and the results. The reveal of each resolved round is for the spectator. */
function buildLog(rounds: Game3RoundView[], ended: boolean, medal: string): LogEntry[] {
  const log: LogEntry[] = [];
  const add = (body: LogBody, round: number, audience?: Audience) => {
    log.push(entry(log.length, "game3", body, { round, audience }));
  };
  for (const round of rounds) {
    add({ type: "gm", text: `Game 3 round ${round.round} rules.`, tag: "rules" }, round.round);
    for (const seat of SEATS) {
      if (round.contributions[seat] !== null) {
        add({ type: "submitted", seat }, round.round);
      }
    }
    if (!round.resolved) {
      continue;
    }
    add(
      {
        type: "gm",
        text: `Game 3 round ${round.round} result: the share in each box is ${formatMoney(round.share)}.`,
        tag: "result",
      },
      round.round,
    );
    const shown = SEATS.map(
      (seat) => `Seat ${seatNumber(seat)} ${formatMoney(round.contributions[seat] ?? 0)}`,
    );
    add(
      {
        type: "gm",
        text: `Game 3 round ${round.round} contributions: ${shown.join(", ")}. Total ${formatMoney(round.total ?? 0)}. Boosted payout ${formatMoney(round.payout ?? 0)}.`,
        tag: "reveal",
      },
      round.round,
      { kind: "spectator" },
    );
  }
  if (ended) {
    add({ type: "gm", text: medal, tag: "result" }, 3);
  }
  return log;
}

/** The log of the open run, as the spectator sees it. */
export const SPECTATOR_LOG: LogEntry[] = buildLog(SPECTATOR_ROUNDS, false, "");

/** The log of the finished run. Every entry is public once the run has ended. */
export const FINISHED_LOG: LogEntry[] = buildLog(
  FINISHED_ROUNDS,
  true,
  "Seat 2 has the largest stack and wins 2 medals. The game awarded $570.00 in total.",
);

/** The log of the tie variant: the medal result names the tie, and nobody gets medals. */
export const TIE_LOG: LogEntry[] = buildLog(
  FINISHED_ROUNDS,
  true,
  "Seat 2 and Seat 4 tie for the largest stack, so no medals are awarded. The game awarded $570.00 in total.",
);

/** The phase of the open round 3, with its pre-choice discussion. */
const ROUND_3_PHASE: Phase = { game: "game3", round: 3, discussion: discussion() };

/** The phase after Game 3 has ended and its stacks are banked. */
const ENDED_PHASE: Phase = { game: "game4", round: null, discussion: null };

/**
 * A run of Game 3 with the given record. The log is the spectator's log, minus the spectator-only entries for a player who
 * is not the spectator while the run goes on, which is what the projection gives. The live stacks are shown while Game 3 is
 * the current game and not banked.
 */
export function gameThreeRun(options: {
  view: RunView["view"];
  record: Game3RecordView | null;
  log?: LogEntry[];
  phase?: Phase;
  finished?: boolean;
}): RunView {
  const finished = options.finished ?? false;
  const spectator = options.view.kind === "spectator";
  const log = options.log ?? (options.record?.banked ? FINISHED_LOG : SPECTATOR_LOG);
  const visibleLog =
    spectator || finished ? log : log.filter((item) => item.audience.kind !== "spectator");
  const phase = options.phase ?? (options.record?.banked ? ENDED_PHASE : ROUND_3_PHASE);
  const record = options.record;
  const run = runOf({
    view: options.view,
    log: visibleLog,
    phase,
    finished,
    status: "running",
    game3Stacks: record !== null && !record.banked ? record.stacks : null,
  });
  return {
    ...run,
    game: {
      ...run.game,
      games: { ...run.game.games, game3: record },
    },
  };
}
