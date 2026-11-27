/**
 * The Game 4 flow: pick a prize (see docs/RULES.md, sections 3.12 and 7). Each round opens a
 * pre-choice discussion, resolves the secret picks when every seat has submitted, pays the
 * claimed cards and announces a clean sweep. Then a post-round discussion opens. A clean sweep
 * in round 1 or 2 boosts the cards of the next round. A clean sweep in round 3 adds to the
 * briefcase. After round 3 the medal trading window is next.
 */

import { createDiscussion } from "../discussion.js";
import { awardMedals, chargePenalty, payPrize } from "../ledger.js";
import { appendLog, gmMessage } from "../log.js";
import { type Cents, formatMoney } from "../money.js";
import { prizesForRound, resolvePicks, validatePick } from "../rules/game4.js";
import { SEATS, seatLabel, type Seat } from "../seats.js";
import type {
  Audience,
  DiscussionState,
  Game4Award,
  Game4Prize,
  Game4Round,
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

/** The value of one card: its cash, its medals, or both, such as $250.00, 1 medal or -$100.00. */
function cardValue(card: Game4Prize): string {
  const parts: string[] = [];
  if (card.cash !== 0) {
    parts.push(formatMoney(card.cash));
  }
  if (card.medals > 0) {
    parts.push(medalsText(card.medals));
  }
  return parts.length > 0 ? parts.join(" and ") : formatMoney(0);
}

/** The cards of a round as text, such as "A $250.00, B $100.00". */
function cardsText(prizes: Game4Prize[]): string {
  return prizes.map((card) => `${card.id} ${cardValue(card)}`).join(", ");
}

function gameRecords(state: GameState): Game4Round[] {
  return state.games.game4;
}

function currentRound(state: GameState): Game4Round {
  const record = gameRecords(state).find((round) => round.round === state.phase.round);
  if (record === undefined) {
    throw new Error(`Game 4 round ${state.phase.round} has no record.`);
  }
  return record;
}

/** True when the previous round was a clean sweep. Round 1 has no previous round. */
function previousCleanSweep(state: GameState, round: number): boolean {
  if (round === 1) {
    return false;
  }
  const previous = gameRecords(state).find((record) => record.round === round - 1);
  if (previous === undefined || !previous.resolved) {
    throw new Error(`Game 4 round ${round - 1} must be resolved before round ${round}.`);
  }
  return previous.cleanSweep;
}

function rulesText(
  state: GameState,
  round: number,
  prizes: Game4Prize[],
  boosted: boolean,
): string {
  const { rules } = state.config;
  const bonus = rules.game4.finalCleanSweepBriefcaseBonus;
  const roundLines = rules.game4.rounds.map((_, index) => {
    const normal = prizesForRound(rules, index, false).prizes;
    const next = prizesForRound(rules, index, true);
    const lines = [`Round ${index + 1} cards: ${cardsText(normal)}.`];
    if (next.boosted) {
      lines.push(
        `If round ${index} was a clean sweep, round ${index + 1} has these cards instead: ${cardsText(next.prizes)}.`,
      );
    }
    return lines.join(" ");
  });
  return [
    `Game 4: Pick a prize, round ${round} of ${ROUNDS}.`,
    "Each round shows five cards. Each player secretly picks one card, and all picks are revealed together.",
    "A card picked by exactly one player goes to that player. A card picked by two or more players goes to nobody. An unpicked card goes to nobody.",
    "A cash card pays its holder. A minus card makes its holder pay the game, but the payment is capped at the holder's banked balance, so no balance goes negative.",
    "Unclaimed cash is not paid, and unclaimed medals leave the game.",
    "A clean sweep means that all five players picked different cards.",
    "A clean sweep in round 1 or 2 boosts the cards of the next round, as shown below.",
    `A clean sweep in round ${ROUNDS} adds ${formatMoney(bonus)} to the briefcase.`,
    ...roundLines,
    `This is round ${round}, and it is ${boosted ? "boosted, because the round before was a clean sweep" : "not boosted"}.`,
    `The five cards of this round are: ${cardsText(prizes)}.`,
    "After the round, a post-round discussion lets players give banked money.",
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
  const { prizes, boosted } = prizesForRound(
    state.config.rules,
    round - 1,
    previousCleanSweep(state, round),
  );
  gameRecords(state).push({
    round,
    prizes,
    boosted,
    picks: SEATS.map((): string | null => null),
    awards: [],
    cleanSweep: false,
    resolved: false,
  });
  gmMessage(state, rulesText(state, round, prizes, boosted), "rules");
  openPreChoice(state);
}

/**
 * Applies one claimed card to its seat and returns the cash the seat actually paid, as a
 * positive amount. A minus card is capped at the seat's banked balance. Its public entry does
 * not show the paid amount, and the payment itself is seen only by the seat.
 */
function applyClaim(state: GameState, seat: Seat, card: Game4Prize): Cents {
  let paid = 0;
  if (card.cash > 0) {
    payPrize(state, seat, card.cash, "prize", PUBLIC);
    paid = card.cash;
  } else if (card.cash < 0) {
    paid = chargePenalty(state, seat, -card.cash, seatAudience(seat));
    gmMessage(
      state,
      `${seatLabel(seat)} claimed card ${card.id}, a minus card worth ${formatMoney(card.cash)}.`,
      "result",
    );
  }
  if (card.medals > 0) {
    awardMedals(state, seat, card.medals);
  }
  return paid;
}

/** Works out the round, pays the claimed cards and announces the clean sweep result. */
function resolveRound(state: GameState): void {
  const record = currentRound(state);
  const picks = record.picks.map((id, seat) => {
    if (id === null) {
      throw new Error(`${seatLabel(seat as Seat)} has not picked in round ${record.round}.`);
    }
    return id;
  });
  const result = resolvePicks(record.prizes, picks);
  record.cleanSweep = result.cleanSweep;
  record.resolved = true;

  const shown = SEATS.map((seat) => {
    const card = record.prizes.find((prize) => prize.id === picks[seat]);
    return `${seatLabel(seat)} picked ${picks[seat]} (${card === undefined ? "" : cardValue(card)})`;
  });
  gmMessage(state, `Game 4 round ${record.round} picks: ${shown.join(", ")}.`, "reveal");

  const awards: Game4Award[] = result.awards.map((award) => {
    const card = record.prizes.find((prize) => prize.id === award.prizeId);
    if (card === undefined) {
      throw new Error(`Game 4 round ${record.round} has no card ${award.prizeId}.`);
    }
    let paid = 0;
    if (award.status === "claimed" && award.seat !== null) {
      paid = applyClaim(state, award.seat, card);
    } else if (card.medals > 0) {
      appendLog(state, {
        game: state.phase.game,
        round: state.phase.round,
        audience: PUBLIC,
        body: {
          type: "medals",
          from: "game",
          to: "removed",
          count: card.medals,
          reason: "unclaimed",
        },
      });
    }
    return { ...award, paid };
  });
  record.awards = awards;

  if (result.cleanSweep) {
    gmMessage(
      state,
      `Game 4 round ${record.round} is a clean sweep: every player picked a different card.`,
      "result",
    );
    if (record.round < ROUNDS && prizesForRound(state.config.rules, record.round, true).boosted) {
      gmMessage(
        state,
        `Round ${record.round + 1} is boosted, so its cards are the boosted cards.`,
        "result",
      );
    }
    if (record.round === ROUNDS) {
      const bonus = state.config.rules.game4.finalCleanSweepBriefcaseBonus;
      state.briefcase += bonus;
      gmMessage(
        state,
        `The clean sweep adds ${formatMoney(bonus)} to the briefcase, which now holds ${formatMoney(state.briefcase)}.`,
        "result",
      );
    }
  } else {
    gmMessage(state, `Game 4 round ${record.round} is not a clean sweep.`, "result");
  }
}

/** The Game 4 flow, registered in flow.ts. */
export const game4Flow: GameFlow = {
  game: "game4",

  start(state) {
    startRound(state, 1);
  },

  submitSpec(state): SubmitSpec | null {
    if (state.phase.discussion?.kind !== "pre-choice") {
      return null;
    }
    const options = currentRound(state).prizes.map((card) => ({ id: card.id, label: card.label }));
    return { kind: "prize", options };
  },

  giftPool(state, seat) {
    return state.balances[seat] ?? 0;
  },

  discussionAudience(): Audience {
    return PUBLIC;
  },

  recordSubmission(state, seat, choice: SubmitChoice) {
    if (choice.kind !== "prize") {
      throw new RangeError(`Game 4 takes a prize submit, got ${choice.kind}.`);
    }
    const record = currentRound(state);
    if (record.picks[seat] !== null) {
      throw new Error(`${seatLabel(seat)} has already picked in round ${record.round}.`);
    }
    const reason = validatePick(choice.prizeId, record.prizes);
    if (reason !== null) {
      throw new RangeError(reason);
    }
    record.picks[seat] = choice.prizeId;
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
      // Game 4 is over. Record the balances at the start of the market, then hand over (see flow.ts).
      state.segmentStartBalances.market = [...state.balances];
      return "market";
    }
    throw new Error(`Game 4 has no ${closed.kind} discussion.`);
  },
};
