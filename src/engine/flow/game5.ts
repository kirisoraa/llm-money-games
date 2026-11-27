/**
 * The Game 5 flow: the ultimatum (see docs/RULES.md, section 9), and the final discussion after
 * it (see section 10). The holder has up to `maxProposals` attempts. Each attempt opens a
 * negotiation in which the holder may post a draft split, and then the holder proposes a split
 * or takes the car. A proposal opens a private vote of the other four seats. An accepted
 * proposal pays the split. Taking the car pays the whole briefcase at once. After Game 5 the
 * final discussion opens, whatever the outcome, and it ends the run. The final flow is kept in
 * this file because it is the last part of the Game 5 segment (see results.ts).
 */

import { payPrize } from "../ledger.js";
import { appendLog, gmMessage } from "../log.js";
import { createDiscussion } from "../discussion.js";
import { type Cents, formatMoney } from "../money.js";
import { tallyVotes } from "../rules/game5.js";
import { SEATS, seatLabel, type Seat } from "../seats.js";
import type {
  Audience,
  DiscussionState,
  Game5Attempt,
  Game5Record,
  GameId,
  GameState,
  SubmitChoice,
  SubmitSpec,
} from "../types.js";
import type { GameFlow, SeatDecision } from "./flow.js";

const PUBLIC: Audience = { kind: "public" };

function seatAudience(seat: Seat): Audience {
  return { kind: "seats", seats: [seat] };
}

function medalsText(count: number): string {
  return `${count} ${count === 1 ? "medal" : "medals"}`;
}

function rulesText(state: GameState, holder: Seat): string {
  const { game5 } = state.config.rules;
  const { limits } = state.config;
  const negotiationEnd =
    limits.negotiation === null
      ? "The negotiation ends at once when the holder proposes or takes the car."
      : `The negotiation ends at once when the holder proposes or takes the car, or when the limit of ${limits.negotiation} turns is reached. Then the holder must propose or take the car, without a message.`;
  const voteLimit =
    limits.preChoice === null
      ? ""
      : ` When the vote reaches the limit of ${limits.preChoice} turns, the remaining voters must vote without a message.`;
  return [
    "Game 5: The ultimatum.",
    `The briefcase holds ${formatMoney(state.briefcase)}, and ${seatLabel(holder)} holds it.`,
    "The holder proposes a split of the briefcase, which the other four players vote on, or takes the car.",
    "A split gives every seat a whole number of cents, zero or more, and the amounts add up exactly to the briefcase. The holder keeps their own amount in the split.",
    `The holder has up to ${game5.maxProposals} binding proposals. Each attempt starts with a negotiation, in which all five players speak in seat order, starting with Seat 1.`,
    "In a negotiation the holder may send a message and post a public draft split. A draft split is not binding, and it must add up to the briefcase.",
    "The holder then either submits a binding proposal or takes the car.",
    "The other players may send a message or declare done.",
    negotiationEnd,
    "No money gifts are allowed in the negotiation.",
    "A binding proposal is private: each other player sees only their own amount, and the holder sees the whole split.",
    `The four other players then vote in private, accept or reject. A proposal passes with at least ${game5.votesRequired} accept votes.${voteLimit} Only the outcome is announced.`,
    "If a proposal passes, the game pays the split to every seat. If it fails and attempts remain, a new negotiation starts. If the last proposal fails, nobody gets any briefcase money.",
    "If the holder takes the car, the holder receives the whole briefcase, the other players get nothing from it, and Game 5 ends at once.",
    "Every player knows the car rule.",
  ].join(" ");
}

function finalRulesText(state: GameState): string {
  const { postRound } = state.config.limits;
  const ending =
    postRound === null
      ? "The discussion ends when every player is done."
      : `The discussion ends when every player is done or the limit of ${postRound} turns is reached.`;
  return [
    "Final discussion.",
    "On a turn, a player may send one message, give money and declare done. Money gifts are allowed here, and they are public.",
    ending,
    "When it ends, every final balance and medal count is announced, and the run ends.",
  ].join(" ");
}

function gameRecord(state: GameState): Game5Record {
  const record = state.games.game5;
  if (record === null) {
    throw new Error("Game 5 has no record.");
  }
  return record;
}

/** The attempt in progress, which is the last one. */
function currentAttempt(state: GameState): Game5Attempt {
  const attempts = gameRecord(state).attempts;
  const attempt = attempts[attempts.length - 1];
  if (attempt === undefined) {
    throw new Error("Game 5 has no attempt in progress.");
  }
  return attempt;
}

/** Starts the next attempt with a negotiation. The holder is the only decider. */
function openNegotiation(state: GameState): void {
  const record = gameRecord(state);
  const index = record.attempts.length + 1;
  record.attempts.push({
    index,
    proposal: null,
    votes: SEATS.map((): boolean | null => null),
    accepted: null,
  });
  const max = state.config.rules.game5.maxProposals;
  gmMessage(
    state,
    `Attempt ${index} of ${max} begins. ${seatLabel(record.holder)} is the holder.`,
    "phase",
  );
  state.phase.discussion = createDiscussion(
    "negotiation",
    [...SEATS],
    [record.holder],
    state.config.limits.negotiation,
  );
}

/** Opens the vote of the four seats other than the holder. They are the voters and the deciders. */
function openVote(state: GameState): void {
  const record = gameRecord(state);
  const voters = SEATS.filter((seat) => seat !== record.holder);
  state.phase.discussion = createDiscussion("vote", voters, voters, state.config.limits.preChoice);
  gmMessage(
    state,
    `The four other players vote on binding proposal ${currentAttempt(state).index} in private.`,
    "phase",
  );
}

/** Stores a binding proposal and tells each seat its own part of it, privately. */
function recordProposal(state: GameState, split: Cents[]): void {
  const record = gameRecord(state);
  const attempt = currentAttempt(state);
  if (attempt.proposal !== null) {
    throw new Error(`Attempt ${attempt.index} already has a binding proposal.`);
  }
  attempt.proposal = [...split];
  const max = state.config.rules.game5.maxProposals;
  gmMessage(
    state,
    `${seatLabel(record.holder)} submitted binding proposal ${attempt.index} of ${max}.`,
    "result",
  );
  for (const seat of SEATS) {
    if (seat !== record.holder) {
      gmMessage(
        state,
        `Your amount in binding proposal ${attempt.index} is ${formatMoney(split[seat] ?? 0)}.`,
        "private-result",
        seatAudience(seat),
      );
    }
  }
  const lines = SEATS.map((seat) => `${seatLabel(seat)} ${formatMoney(split[seat] ?? 0)}`);
  gmMessage(
    state,
    `The full split of binding proposal ${attempt.index}: ${lines.join(", ")}.`,
    "private-result",
    seatAudience(record.holder),
  );
}

/** The holder takes the car: the whole briefcase is paid and Game 5 ends at once. */
function takeCar(state: GameState): void {
  const record = gameRecord(state);
  record.outcome = "car";
  gmMessage(
    state,
    `${seatLabel(record.holder)} takes the car and receives the whole briefcase, ${formatMoney(record.briefcase)}. The other players get nothing from it, and Game 5 ends.`,
    "result",
  );
  payPrize(state, record.holder, record.briefcase, "briefcase", PUBLIC);
}

/**
 * Tallies the vote on the attempt in progress. An accepted proposal pays the split. A rejected
 * one starts the next attempt, or ends Game 5 with nobody paid when no attempt is left.
 */
function closeVote(state: GameState): GameId | null {
  const record = gameRecord(state);
  const attempt = currentAttempt(state);
  const proposal = attempt.proposal;
  if (proposal === null) {
    throw new Error("The vote closed without a binding proposal.");
  }
  const votes = attempt.votes.filter((vote): vote is boolean => vote !== null);
  const { accepted } = tallyVotes(votes, state.config.rules.game5.votesRequired);
  attempt.accepted = accepted;
  if (accepted) {
    gmMessage(state, `Binding proposal ${attempt.index} is accepted.`, "result");
    for (const seat of SEATS) {
      payPrize(state, seat, proposal[seat] ?? 0, "briefcase", PUBLIC);
    }
    record.outcome = "accepted";
    return "final";
  }
  gmMessage(state, `Binding proposal ${attempt.index} is rejected.`, "result");
  if (attempt.index < state.config.rules.game5.maxProposals) {
    openNegotiation(state);
    return null;
  }
  record.outcome = "rejected";
  gmMessage(
    state,
    "No proposals remain, so nobody gets any briefcase money. Game 5 ends.",
    "result",
  );
  return "final";
}

/** The Game 5 flow, registered in flow.ts. */
export const game5Flow: GameFlow = {
  game: "game5",

  start(state) {
    const award = state.games.briefcaseAward;
    if (award === null) {
      throw new Error(
        "Game 5 starts only after the medal trading window has awarded the briefcase.",
      );
    }
    state.games.game5 = {
      holder: award.holder,
      briefcase: state.briefcase,
      attempts: [],
      drafts: [],
      outcome: null,
    };
    gmMessage(state, rulesText(state, award.holder), "rules");
    openNegotiation(state);
  },

  submitSpec(state): SubmitSpec | null {
    return state.phase.discussion?.kind === "vote" ? { kind: "vote" } : null;
  },

  // No money gift is allowed in Game 5 (see RULES.md, section 9.8).
  giftPool(): Cents {
    return 0;
  },

  discussionAudience(state): Audience {
    const discussion = state.phase.discussion;
    if (discussion?.kind === "vote") {
      return { kind: "seats", seats: [...discussion.participants] };
    }
    return PUBLIC;
  },

  recordSubmission(state, seat, choice: SubmitChoice): void {
    if (choice.kind !== "vote") {
      throw new RangeError(`Game 5 takes a vote submit, got ${choice.kind}.`);
    }
    if (seat === gameRecord(state).holder) {
      throw new RangeError("The holder does not vote.");
    }
    const attempt = currentAttempt(state);
    if (attempt.votes[seat] !== null) {
      throw new Error(`${seatLabel(seat)} has already voted on binding proposal ${attempt.index}.`);
    }
    attempt.votes[seat] = choice.accept;
  },

  recordDecision(state, seat, decision: SeatDecision): void {
    const record = gameRecord(state);
    if (seat !== record.holder) {
      throw new RangeError("Only the holder may propose or take the car.");
    }
    if (decision.draftSplit !== null) {
      const split = [...decision.draftSplit];
      const entry = appendLog(state, {
        game: state.phase.game,
        round: state.phase.round,
        audience: PUBLIC,
        body: { type: "draft-split", seat, split },
      });
      record.drafts.push({ split, logId: entry.id });
    }
    if (decision.proposal !== null) {
      recordProposal(state, decision.proposal);
    }
    if (decision.takeCar) {
      takeCar(state);
    }
  },

  onDiscussionClosed(state, closed: DiscussionState): GameId | null {
    if (closed.kind === "negotiation") {
      // The holder either took the car, which already ended Game 5, or made a proposal.
      if (gameRecord(state).outcome === "car") {
        return "final";
      }
      openVote(state);
      return null;
    }
    if (closed.kind === "vote") {
      return closeVote(state);
    }
    throw new Error(`Game 5 has no ${closed.kind} discussion.`);
  },
};

/**
 * The final discussion after Game 5 (see RULES.md, section 10). It uses the post-round rules
 * and the postRound limit. When it closes, the final balances and medals are announced, and the
 * run ends.
 */
export const finalFlow: GameFlow = {
  game: "final",

  start(state) {
    gmMessage(state, finalRulesText(state), "rules");
    state.phase.discussion = createDiscussion(
      "final",
      [...SEATS],
      [],
      state.config.limits.postRound,
    );
  },

  submitSpec(): SubmitSpec | null {
    return null;
  },

  giftPool(state, seat) {
    return state.balances[seat] ?? 0;
  },

  discussionAudience(): Audience {
    return PUBLIC;
  },

  recordSubmission(): void {
    throw new Error("The final discussion takes no submission.");
  },

  onDiscussionClosed(state, closed: DiscussionState): GameId | null {
    if (closed.kind !== "final") {
      throw new Error(`The final discussion has no ${closed.kind} discussion.`);
    }
    const standings = SEATS.map(
      (seat) =>
        `${seatLabel(seat)} has ${formatMoney(state.balances[seat] ?? 0)} and ${medalsText(state.medals[seat] ?? 0)}`,
    );
    gmMessage(state, `Final results: ${standings.join("; ")}.`, "result");
    state.finished = true;
    return null;
  },
};
