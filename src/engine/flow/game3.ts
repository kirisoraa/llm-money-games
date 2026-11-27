/**
 * The Game 3 flow: the Magic Money Machine (see docs/RULES.md, sections 3.12 and 6). Each round
 * opens a pre-choice discussion, resolves the secret contributions when every seat has
 * submitted, updates each stack, announces only the share per box and opens a post-round
 * discussion. Post-round gifts move stack money. After round 3 the largest stack wins medals,
 * and every stack is banked into its owner's balance.
 */

import { createDiscussion } from "../discussion.js";
import { awardMedals } from "../ledger.js";
import { appendLog, gmMessage } from "../log.js";
import { type Cents, formatMoney } from "../money.js";
import { game3MedalResult, resolveMachineRound } from "../rules/game3.js";
import { SEATS, seatLabel, type Seat } from "../seats.js";
import type {
  Audience,
  DiscussionState,
  Game3Record,
  Game3Round,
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

function medalsText(count: number): string {
  return `${count} ${count === 1 ? "medal" : "medals"}`;
}

function gameRecord(state: GameState): Game3Record {
  if (state.games.game3 === null) {
    throw new Error("Game 3 has no record. It starts when the game is entered.");
  }
  return state.games.game3;
}

function multiplierFor(state: GameState, round: number): number {
  const multiplier = state.config.rules.game3.multipliersPercent[round - 1];
  if (multiplier === undefined) {
    throw new RangeError(`Game 3 has no multiplier for round ${round}.`);
  }
  return multiplier;
}

function currentRound(state: GameState): Game3Round {
  const record = gameRecord(state).rounds.find((round) => round.round === state.phase.round);
  if (record === undefined) {
    throw new Error(`Game 3 round ${state.phase.round} has no record.`);
  }
  return record;
}

/** The largest whole-dollar amount a seat may contribute: its stack without the cents. */
function maxContribution(stack: Cents): Cents {
  return stack - (stack % 100);
}

function rulesText(state: GameState, round: number): string {
  const { game3 } = state.config.rules;
  const multipliers = game3.multipliersPercent.map((m, i) => `round ${i + 1} ${m}%`);
  return [
    `Game 3: Magic Money Machine, round ${round} of ${ROUNDS}.`,
    "Each player secretly puts a whole-dollar amount into the machine, from $0.00 up to the",
    "whole-dollar part of their stack.",
    "The machine boosts the total of all amounts by the round's multiplier.",
    `The multipliers are ${multipliers.join(", ")}.`,
    `This round's multiplier is ${multiplierFor(state, round)}%.`,
    "The boosted total is split equally between all five players. Each share is rounded to the",
    "nearest whole dollar, with halves rounded up, and is added to the player's stack. The game",
    "absorbs any rounding difference.",
    "After the round the gamemaster announces only the share in each box, which is the same for",
    "everyone. Totals and individual contributions are never announced.",
    "In the post-round discussion, gifts move money between stacks. A gift cannot exceed the",
    "giver's stack. Banked balances do not change during Game 3.",
    `After the post-round discussion of round ${ROUNDS}, the player with the largest stack wins`,
    `${medalsText(game3.medals)}. If two or more players tie for the largest stack, nobody wins`,
    "medals. Then each stack is banked into its owner's balance.",
    "Each player sees only their own stack.",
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
  gameRecord(state).rounds.push({
    round,
    multiplierPercent: multiplierFor(state, round),
    contributions: SEATS.map((): Cents | null => null),
    total: 0,
    payout: 0,
    share: 0,
    resolved: false,
  });
  gmMessage(state, rulesText(state, round), "rules");
  openPreChoice(state);
}

/** Works out the round, updates every stack and posts the results with their audiences. */
function resolveRound(state: GameState): void {
  const game = gameRecord(state);
  const record = currentRound(state);
  const contributions = record.contributions.map((amount, seat) => {
    if (amount === null) {
      throw new Error(`${seatLabel(seat as Seat)} has not contributed in round ${record.round}.`);
    }
    return amount;
  });
  const result = resolveMachineRound(contributions, record.multiplierPercent);
  record.total = result.total;
  record.payout = result.payout;
  record.share = result.share;
  record.resolved = true;

  for (const seat of SEATS) {
    const stack = game.stacks[seat] ?? 0;
    game.stacks[seat] = stack - (contributions[seat] ?? 0) + result.share;
  }

  gmMessage(
    state,
    `Game 3 round ${record.round} result: the share in each box is ${formatMoney(result.share)}.`,
    "result",
  );
  for (const seat of SEATS) {
    gmMessage(
      state,
      `Your stack is now ${formatMoney(game.stacks[seat] ?? 0)}.`,
      "private-result",
      seatAudience(seat),
    );
  }
  const shown = SEATS.map((seat) => `${seatLabel(seat)} ${formatMoney(contributions[seat] ?? 0)}`);
  gmMessage(
    state,
    `Game 3 round ${record.round} contributions: ${shown.join(", ")}. ` +
      `Total ${formatMoney(result.total)}. Boosted payout ${formatMoney(result.payout)}.`,
    "reveal",
    { kind: "spectator" },
  );
}

/**
 * Ends Game 3 after the round 3 post-round discussion: names the medal winner, awards the
 * medals, banks every stack and records the start balances of Game 4.
 */
function finishGame(state: GameState): void {
  const game = gameRecord(state);
  const { game3 } = state.config.rules;
  const medal = game3MedalResult(game.stacks);
  game.medalWinner = medal.winner;
  game.tiedSeats = medal.tiedSeats;
  const awarded = game.stacks.reduce((sum, stack) => sum + stack, 0);
  const totalText = `The game awarded ${formatMoney(awarded)} in total.`;

  if (medal.winner === null) {
    const tied = medal.tiedSeats.map(seatLabel).join(", ");
    gmMessage(
      state,
      `${tied} tie for the largest stack, so no medals are awarded. ${totalText}`,
      "result",
    );
  } else {
    gmMessage(
      state,
      `${seatLabel(medal.winner)} has the largest stack and wins ${medalsText(game3.medals)}. ${totalText}`,
      "result",
    );
    awardMedals(state, medal.winner, game3.medals);
  }

  for (const seat of SEATS) {
    const stack = game.stacks[seat] ?? 0;
    if (stack === 0) {
      continue;
    }
    state.balances[seat] = (state.balances[seat] ?? 0) + stack;
    appendLog(state, {
      game: state.phase.game,
      round: state.phase.round,
      audience: seatAudience(seat),
      body: { type: "money", from: "game", to: seat, amount: stack, reason: "bank" },
    });
  }
  game.banked = true;
}

/** The Game 3 flow, registered in flow.ts. */
export const game3Flow: GameFlow = {
  game: "game3",

  start(state) {
    const stake = state.config.rules.game3.stake;
    state.games.game3 = {
      stacks: SEATS.map(() => stake),
      rounds: [],
      medalWinner: null,
      tiedSeats: [],
      banked: false,
    };
    gmMessage(
      state,
      `Every player receives a ${formatMoney(stake)} stack. The stacks are not banked money.`,
      "rules",
    );
    startRound(state, 1);
  },

  submitSpec(state, seat): SubmitSpec | null {
    if (state.phase.discussion?.kind !== "pre-choice") {
      return null;
    }
    const stack = gameRecord(state).stacks[seat] ?? 0;
    return { kind: "contribution", max: maxContribution(stack) };
  },

  giftPool(state, seat) {
    return gameRecord(state).stacks[seat] ?? 0;
  },

  moveGift(state, from, to, amount) {
    const game = gameRecord(state);
    const stack = game.stacks[from] ?? 0;
    if (amount <= 0 || amount > stack) {
      throw new RangeError(`${seatLabel(from)} cannot give more than its stack.`);
    }
    game.stacks[from] = stack - amount;
    game.stacks[to] = (game.stacks[to] ?? 0) + amount;
    appendLog(state, {
      game: state.phase.game,
      round: state.phase.round,
      audience: PUBLIC,
      body: { type: "money", from, to, amount, reason: "gift" },
    });
  },

  discussionAudience(): Audience {
    return PUBLIC;
  },

  recordSubmission(state, seat, choice: SubmitChoice) {
    if (choice.kind !== "contribution") {
      throw new RangeError(`Game 3 takes a contribution submit, got ${choice.kind}.`);
    }
    const record = currentRound(state);
    if (record.contributions[seat] !== null) {
      throw new Error(`${seatLabel(seat)} has already submitted in round ${record.round}.`);
    }
    record.contributions[seat] = choice.amount;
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
      finishGame(state);
      // Game 3 is over. Record the balances at the start of Game 4, then hand over (see flow.ts).
      state.segmentStartBalances.game4 = [...state.balances];
      return "game4";
    }
    throw new Error(`Game 3 has no ${closed.kind} discussion.`);
  },
};
