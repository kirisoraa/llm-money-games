/**
 * The Game 2 flow: lowest unique bid (see docs/RULES.md, sections 3.12 and 5). Each round opens
 * a pre-choice discussion, resolves the secret picks when every seat has submitted, reveals
 * every pick publicly, pays the winner publicly and opens a post-round discussion. Round 3 also
 * awards medals to its winner.
 */

import { createDiscussion } from "../discussion.js";
import { awardMedals, payPrize } from "../ledger.js";
import { gmMessage } from "../log.js";
import { type Cents, formatMoney } from "../money.js";
import { resolveLowestUnique } from "../rules/game2.js";
import { SEATS, seatLabel, type Seat } from "../seats.js";
import type {
  Audience,
  DiscussionState,
  Game2Round,
  GameId,
  GameState,
  SubmitChoice,
  SubmitSpec,
} from "../types.js";
import type { GameFlow } from "./flow.js";

const PUBLIC: Audience = { kind: "public" };
const ROUNDS = 3;

function multiplierFor(state: GameState, round: number): Cents {
  const multiplier = state.config.rules.game2.prizeMultipliers[round - 1];
  if (multiplier === undefined) {
    throw new RangeError(`Game 2 has no prize multiplier for round ${round}.`);
  }
  return multiplier;
}

function currentRound(state: GameState): Game2Round {
  const record = state.games.game2.find((round) => round.round === state.phase.round);
  if (record === undefined) {
    throw new Error(`Game 2 round ${state.phase.round} has no record.`);
  }
  return record;
}

function medalsText(count: number): string {
  return `${count} ${count === 1 ? "medal" : "medals"}`;
}

function rulesText(state: GameState, round: number): string {
  const { game2 } = state.config.rules;
  const multipliers = game2.prizeMultipliers.map((m, i) => `round ${i + 1} ${formatMoney(m)}`);
  return [
    `Game 2: Lowest unique bid, round ${round} of ${ROUNDS}.`,
    `Each player secretly picks a whole number from 1 to ${game2.maxNumber}.`,
    "All picks are then revealed publicly.",
    "The winner is the player with the lowest number that no other player picked.",
    `The prizes are the winning number times the round's multiplier. The multipliers are ${multipliers.join(", ")}.`,
    `This round's multiplier is ${formatMoney(multiplierFor(state, round))}.`,
    `The round ${ROUNDS} winner also gets ${medalsText(game2.finalRoundMedals)}.`,
    "If no number is unique, nobody wins.",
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
  state.games.game2.push({
    round,
    numbers: SEATS.map((): number | null => null),
    winner: null,
    winningNumber: null,
    prize: 0,
    resolved: false,
  });
  gmMessage(state, rulesText(state, round), "rules");
  openPreChoice(state);
}

function revealText(round: number, numbers: number[]): string {
  const picks = SEATS.map((seat) => `${seatLabel(seat)} picked ${numbers[seat] ?? 0}`);
  return `Game 2 round ${round} picks: ${picks.join(", ")}.`;
}

/** Finds the winner, reveals every pick, pays the winner and posts the results. */
function resolveRound(state: GameState): void {
  const record = currentRound(state);
  const numbers = record.numbers.map((number, seat) => {
    if (number === null) {
      throw new Error(
        `${seatLabel(seat as Seat)} has not picked a number in round ${record.round}.`,
      );
    }
    return number;
  });
  const result = resolveLowestUnique(numbers, multiplierFor(state, record.round));
  record.winner = result.winner;
  record.winningNumber = result.winningNumber;
  record.prize = result.prize;
  record.resolved = true;

  gmMessage(state, revealText(record.round, numbers), "reveal");

  if (result.winner === null || result.winningNumber === null) {
    const medals =
      record.round === ROUNDS
        ? ` Nobody wins the ${medalsText(state.config.rules.game2.finalRoundMedals)}.`
        : "";
    gmMessage(state, `Nobody won round ${record.round}: no number was unique.${medals}`, "result");
    return;
  }

  const medals =
    record.round === ROUNDS
      ? ` The round ${ROUNDS} winner also gets ${medalsText(state.config.rules.game2.finalRoundMedals)}.`
      : "";
  gmMessage(
    state,
    `${seatLabel(result.winner)} wins round ${record.round} with the lowest unique number ${result.winningNumber} and the prize ${formatMoney(result.prize)}.${medals}`,
    "result",
  );
  payPrize(state, result.winner, result.prize, "prize", PUBLIC);
  if (record.round === ROUNDS) {
    awardMedals(state, result.winner, state.config.rules.game2.finalRoundMedals);
  }
}

/** The Game 2 flow, registered in flow.ts. */
export const game2Flow: GameFlow = {
  game: "game2",

  start(state) {
    startRound(state, 1);
  },

  submitSpec(state): SubmitSpec | null {
    if (state.phase.discussion?.kind !== "pre-choice") {
      return null;
    }
    return { kind: "number", min: 1, max: state.config.rules.game2.maxNumber };
  },

  giftPool(state, seat) {
    return state.balances[seat] ?? 0;
  },

  discussionAudience(): Audience {
    return PUBLIC;
  },

  recordSubmission(state, seat, choice: SubmitChoice) {
    if (choice.kind !== "number") {
      throw new RangeError(`Game 2 takes a number submit, got ${choice.kind}.`);
    }
    const record = currentRound(state);
    if (record.numbers[seat] !== null) {
      throw new Error(`${seatLabel(seat)} has already submitted in round ${record.round}.`);
    }
    record.numbers[seat] = choice.number;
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
      // Game 2 is over. Record the balances at the start of Game 3, then hand over (see flow.ts).
      state.segmentStartBalances.game3 = [...state.balances];
      return "game3";
    }
    throw new Error(`Game 2 has no ${closed.kind} discussion.`);
  },
};
