/**
 * A Game 4 run of three rounds, as the spectator and as seat 2 see it (see the rules in src/engine/view.ts). Round 1 is a
 * clean sweep, so round 2 is boosted: its $100 card is $250. Round 2 is a clean sweep too, and its minus card is claimed by
 * seat 3, so round 3 is boosted: its $500 card is $1,000. Round 3 is open: seats 1, 2 and 3 have submitted, with the picks
 * A, B and C. The values are written out by hand, so the tests check the panel against what the view promises.
 *
 * A second run has a resolved round with a clash and unclaimed cards, which the first run does not have.
 */

import type { Cents } from "../../../../engine/money.js";
import type { Seat } from "../../../../engine/seats.js";
import type { Audience, Game4Prize, LogBody, LogEntry, Phase } from "../../../../engine/types.js";
import type { Game4RoundView } from "../../../../engine/view.js";
import type { RunView } from "../../../../run/projection.js";
import { discussion, entry, runOf } from "../../__fixtures__/runView.js";

function card(id: string, label: string, cash: number, medals = 0): Game4Prize {
  return { id, label, cash, medals };
}

/** The normal cards of round 1. A clean sweep in round 1 boosts round 2 only, so round 1 has no boosted cards. */
const ROUND_1_CARDS: Game4Prize[] = [
  card("A", "$250", 25000),
  card("B", "$100", 10000),
  card("C", "$50", 5000),
  card("D", "$0", 0),
  card("E", "1 medal", 0, 1),
];

/** Round 2, boosted: the $100 card is $250. */
const ROUND_2_CARDS: Game4Prize[] = [
  card("A", "$500", 50000),
  card("B", "$250", 25000),
  card("C", "$0", 0),
  card("D", "-$100", -10000),
  card("E", "1 medal", 0, 1),
];

/** Round 3, boosted: the $500 card is $1,000. */
const ROUND_3_CARDS: Game4Prize[] = [
  card("A", "$1,000", 100000),
  card("B", "$250", 25000),
  card("C", "$0", 0),
  card("D", "1 medal", 0, 1),
  card("E", "1 medal", 0, 1),
];

export const ROUND_1: Game4RoundView = {
  round: 1,
  prizes: ROUND_1_CARDS,
  boosted: false,
  picks: ["A", "B", "C", "D", "E"],
  awards: [
    { prizeId: "A", seat: 0, status: "claimed", paid: 25000 },
    { prizeId: "B", seat: 1, status: "claimed", paid: 10000 },
    { prizeId: "C", seat: 2, status: "claimed", paid: 5000 },
    { prizeId: "D", seat: 3, status: "claimed", paid: 0 },
    { prizeId: "E", seat: 4, status: "claimed", paid: 0 },
  ],
  cleanSweep: true,
  resolved: true,
};

/** Round 2: seat 3 claims the minus card and pays the game $100.00. Every pick is different. */
export const ROUND_2: Game4RoundView = {
  round: 2,
  prizes: ROUND_2_CARDS,
  boosted: true,
  picks: ["A", "B", "D", "C", "E"],
  awards: [
    { prizeId: "A", seat: 0, status: "claimed", paid: 50000 },
    { prizeId: "B", seat: 1, status: "claimed", paid: 25000 },
    { prizeId: "C", seat: 3, status: "claimed", paid: 0 },
    { prizeId: "D", seat: 2, status: "claimed", paid: 10000 },
    { prizeId: "E", seat: 4, status: "claimed", paid: 0 },
  ],
  cleanSweep: true,
  resolved: true,
};

/** Round 3, open. The picks are the spectator's view, so the picks of the three submitted seats are there. */
export const ROUND_3: Game4RoundView = {
  round: 3,
  prizes: ROUND_3_CARDS,
  boosted: true,
  picks: ["A", "B", "C", null, null],
  awards: [],
  cleanSweep: false,
  resolved: false,
};

/** Round 1 with a clash on A and D, and an unclaimed B and E. Seat 3 claims C. */
export const CLASH_ROUND_1: Game4RoundView = {
  round: 1,
  prizes: ROUND_1_CARDS,
  boosted: false,
  picks: ["A", "A", "C", "D", "D"],
  awards: [
    { prizeId: "A", seat: null, status: "clash", paid: 0 },
    { prizeId: "B", seat: null, status: "unpicked", paid: 0 },
    { prizeId: "C", seat: 2, status: "claimed", paid: 5000 },
    { prizeId: "D", seat: null, status: "clash", paid: 0 },
    { prizeId: "E", seat: null, status: "unpicked", paid: 0 },
  ],
  cleanSweep: false,
  resolved: true,
};

/** Round 3 resolved as a clean sweep: every seat picked a different card, which adds to the briefcase. */
export const ROUND_3_SWEPT: Game4RoundView = {
  ...ROUND_3,
  picks: ["A", "B", "C", "D", "E"],
  awards: [
    { prizeId: "A", seat: 0, status: "claimed", paid: 100000 },
    { prizeId: "B", seat: 1, status: "claimed", paid: 25000 },
    { prizeId: "C", seat: 2, status: "claimed", paid: 0 },
    { prizeId: "D", seat: 3, status: "claimed", paid: 0 },
    { prizeId: "E", seat: 4, status: "claimed", paid: 0 },
  ],
  cleanSweep: true,
  resolved: true,
};

/**
 * Round 3 as seat 2 (index 1) sees it: its own pick, and the other picks hidden. Seats 1 and 3 have submitted, so the seat
 * sees them as Submitted with no pick (see engine/view.ts).
 */
export const ROUND_3_FOR_SEAT_2: Game4RoundView = {
  ...ROUND_3,
  picks: [null, "B", null, null, null],
};

/**
 * Round 2 as a seat that did not pay the minus card sees it: the payment is hidden, and the claim is public. The payer
 * (index 2) and the spectator see ROUND_2 as it is.
 */
export const ROUND_2_NOT_PAYER: Game4RoundView = {
  ...ROUND_2,
  awards: ROUND_2.awards.map((award) => (award.prizeId === "D" ? { ...award, paid: null } : award)),
};

/** The phase of the open round 3, with its pre-choice discussion. */
const ROUND_3_PHASE: Phase = { game: "game4", round: 3, discussion: discussion() };

/** The phase after round 2 is resolved: its post-round discussion is over, and round 3 has not started. */
export const ROUND_2_DONE_PHASE: Phase = { game: "game4", round: 2, discussion: null };

/** The public log of the three rounds: the rules, the submissions, and the reveal and the result of each resolved round. */
export const LOG: LogEntry[] = buildLog([ROUND_1, ROUND_2, ROUND_3]);

/** The public log of the clash round only. */
export const CLASH_LOG: LogEntry[] = buildLog([CLASH_ROUND_1]);

/** The log of the rounds, from their records: each round has its rules and its submissions, and a resolved round its reveal. */
function buildLog(rounds: Game4RoundView[]): LogEntry[] {
  const log: LogEntry[] = [];
  const add = (body: LogBody, round: number, audience?: Audience) => {
    log.push(entry(log.length, "game4", body, { round, audience }));
  };
  for (const record of rounds) {
    add({ type: "gm", text: `Game 4 round ${record.round} rules.`, tag: "rules" }, record.round);
    const submitted = record.picks.flatMap((pick, seat) => (pick === null ? [] : [seat]));
    for (const seat of submitted) {
      add({ type: "submitted", seat: seat as Seat }, record.round);
    }
    if (record.resolved) {
      add(
        {
          type: "gm",
          text: `Game 4 round ${record.round} picks: ${record.picks.map((pick, seat) => `Seat ${seat + 1} ${pick}`).join(", ")}.`,
          tag: "reveal",
        },
        record.round,
      );
      add(
        {
          type: "gm",
          text: `Game 4 round ${record.round} ${record.cleanSweep ? "is a clean sweep" : "is not a clean sweep"}.`,
          tag: "result",
        },
        record.round,
      );
    }
  }
  return log;
}

/** The run's rounds for the spectator and for seat 2 (index 1), and its log. */
export function game4Run(options: {
  view: RunView["view"];
  rounds: Game4RoundView[];
  log?: LogEntry[];
  phase?: Phase;
  finished?: boolean;
  balances?: (Cents | null)[];
  status?: RunView["status"];
}): RunView {
  const run = runOf({
    view: options.view,
    log: options.log ?? LOG,
    phase: options.phase ?? ROUND_3_PHASE,
    finished: options.finished ?? false,
    status: options.status ?? "running",
    balances: options.balances,
  });
  return {
    ...run,
    game: {
      ...run.game,
      games: { ...run.game.games, game4: options.rounds },
    },
  };
}

/** Seat 2's rounds: round 3 is open, and seat 2 sees only its own pick in it. */
export const SEAT_2_ROUNDS: Game4RoundView[] = [ROUND_1, ROUND_2_NOT_PAYER, ROUND_3_FOR_SEAT_2];

/** The three rounds of the run, with round 3 open. */
export const ALL_ROUNDS: Game4RoundView[] = [ROUND_1, ROUND_2, ROUND_3];

/** The two resolved rounds of the run, with no open round: the table shows round 2. */
export const RESOLVED_ROUNDS: Game4RoundView[] = [ROUND_1, ROUND_2];

/** The two resolved rounds as seat 2 (index 1) sees them: the payment of the minus card is hidden from it. */
export const RESOLVED_FOR_SEAT_2: Game4RoundView[] = [ROUND_1, ROUND_2_NOT_PAYER];
