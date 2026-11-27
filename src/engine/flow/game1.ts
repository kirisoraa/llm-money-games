/**
 * The Game 1 flow: the prize draw (see docs/RULES.md, sections 3.12 and 4). Each round opens a
 * pre-choice discussion, resolves the secret draw when every seat has submitted, reveals it
 * to the spectator, tells each seat its own result and opens a post-round discussion.
 */

import { createDiscussion } from "../discussion.js";
import { awardMedals, payPrize } from "../ledger.js";
import { gmMessage } from "../log.js";
import { type Cents, formatMoney } from "../money.js";
import { resolveDraw } from "../rules/game1.js";
import { SEATS, seatLabel, type Seat } from "../seats.js";
import type {
  Audience,
  DiscussionState,
  Game1Round,
  GameId,
  GameState,
  SubmitChoice,
  SubmitSpec,
} from "../types.js";
import type { GameFlow } from "./flow.js";

const PUBLIC: Audience = { kind: "public" };
const ROUNDS = 3;

function seatAudience(seat: Seat): Audience {
  return { kind: "seats", seats: [seat] };
}

function prizeFor(state: GameState, round: number): Cents {
  const prize = state.config.rules.game1.prizes[round - 1];
  if (prize === undefined) {
    throw new RangeError(`Game 1 has no prize for round ${round}.`);
  }
  return prize;
}

function currentRound(state: GameState): Game1Round {
  const record = state.games.game1.find((round) => round.round === state.phase.round);
  if (record === undefined) {
    throw new Error(`Game 1 round ${state.phase.round} has no record.`);
  }
  return record;
}

function rulesText(state: GameState, round: number): string {
  const { game1 } = state.config.rules;
  const prizes = game1.prizes.map((prize, i) => `round ${i + 1} ${formatMoney(prize)}`);
  return [
    `Game 1: Prize draw, round ${round} of ${ROUNDS}. The prizes are ${prizes.join(", ")}.`,
    `This round's prize is ${formatMoney(prizeFor(state, round))}.`,
    `Each player secretly enters from 0 to ${game1.maxTickets} tickets.`,
    "Let T be the total of all tickets. If T is 0, nobody wins.",
    "Otherwise one ticket is drawn at random. Tickets are laid out in seat order, so each seat owns",
    "a block of tickets equal to its count. The winner receives the prize divided by T, rounded down",
    "to a whole cent.",
    "The draw is secret: each player learns only whether they won. The winner learns T and their",
    "prize. Ticket counts are never revealed to players.",
    `The round ${ROUNDS} winner also gets ${game1.finalRoundMedals} medal. In round ${ROUNDS} the`,
    "gamemaster names the medal winner publicly, but not the amount. If nobody enters tickets in",
    `round ${ROUNDS}, the gamemaster announces that nobody won the medal.`,
  ].join(" ");
}

function openPreChoice(state: GameState): void {
  state.phase.discussion = createDiscussion(
    "pre-choice",
    [...SEATS],
    [...SEATS],
    state.config.limits.preChoice,
  );
}

function openPostRound(state: GameState): void {
  state.phase.discussion = createDiscussion(
    "post-round",
    [...SEATS],
    [],
    state.config.limits.postRound,
  );
}

function startRound(state: GameState, round: number): void {
  state.phase.round = round;
  state.phase.discussion = null;
  state.games.game1.push({
    round,
    tickets: SEATS.map((): number | null => null),
    total: 0,
    winner: null,
    prize: 0,
    resolved: false,
  });
  gmMessage(state, rulesText(state, round), "rules");
  openPreChoice(state);
}

function revealText(round: number, tickets: number[], winner: Seat | null): string {
  const counts = SEATS.map((seat) => `${seatLabel(seat)} ${tickets[seat] ?? 0}`);
  const outcome = winner === null ? "Nobody won." : `The winner is ${seatLabel(winner)}.`;
  return `Game 1 round ${round} draw. Tickets: ${counts.join(", ")}. ${outcome}`;
}

/** Draws the round, pays the winner and posts the results with their audiences. */
function resolveRound(state: GameState): void {
  const record = currentRound(state);
  const tickets = record.tickets.map((count, seat) => {
    if (count === null) {
      throw new Error(
        `${seatLabel(seat as Seat)} has not entered tickets in round ${record.round}.`,
      );
    }
    return count;
  });
  const draw = resolveDraw(tickets, prizeFor(state, record.round), state.rng);
  state.rng = draw.rng;
  record.total = draw.total;
  record.winner = draw.winner;
  record.prize = draw.prize;
  record.resolved = true;

  gmMessage(state, revealText(record.round, tickets, draw.winner), "reveal", { kind: "spectator" });

  for (const seat of SEATS) {
    if (seat === draw.winner) {
      gmMessage(
        state,
        `You won round ${record.round}. The total of all tickets T is ${draw.total}, and your prize is ${formatMoney(draw.prize)}.`,
        "private-result",
        seatAudience(seat),
      );
      payPrize(state, seat, draw.prize, "prize", seatAudience(seat));
    } else {
      // Every non-winning seat gets the same text, whether T is 0 or another seat won, so the
      // text cannot reveal whether anybody entered tickets.
      gmMessage(
        state,
        `Your box is empty. You did not win round ${record.round}.`,
        "private-result",
        seatAudience(seat),
      );
    }
  }

  if (record.round === ROUNDS) {
    if (draw.winner === null) {
      gmMessage(state, "Nobody won the medal: nobody entered tickets in this round.", "result");
    } else {
      gmMessage(state, `${seatLabel(draw.winner)} wins the medal.`, "result");
      awardMedals(state, draw.winner, state.config.rules.game1.finalRoundMedals);
    }
  }
}

/** The Game 1 flow, registered in flow.ts. */
export const game1Flow: GameFlow = {
  game: "game1",

  start(state) {
    startRound(state, 1);
  },

  submitSpec(state): SubmitSpec | null {
    if (state.phase.discussion?.kind !== "pre-choice") {
      return null;
    }
    return { kind: "tickets", min: 0, max: state.config.rules.game1.maxTickets };
  },

  giftPool(state, seat) {
    return state.balances[seat] ?? 0;
  },

  discussionAudience(): Audience {
    return PUBLIC;
  },

  recordSubmission(state, seat, choice: SubmitChoice) {
    if (choice.kind !== "tickets") {
      throw new RangeError(`Game 1 takes a tickets submit, got ${choice.kind}.`);
    }
    const record = currentRound(state);
    if (record.tickets[seat] !== null) {
      throw new Error(`${seatLabel(seat)} has already submitted in round ${record.round}.`);
    }
    record.tickets[seat] = choice.tickets;
  },

  onDiscussionClosed(state, closed: DiscussionState): GameId | null {
    if (closed.kind === "pre-choice") {
      resolveRound(state);
      openPostRound(state);
      return null;
    }
    if (closed.kind === "post-round") {
      const round = currentRound(state).round;
      if (round < ROUNDS) {
        startRound(state, round + 1);
        return null;
      }
      // Game 1 is over. The next game is entered by the caller (see flow.ts).
      return "game2";
    }
    throw new Error(`Game 1 has no ${closed.kind} discussion.`);
  },
};
