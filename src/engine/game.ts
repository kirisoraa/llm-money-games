/**
 * The public engine API (see docs/RULES.md, sections 2, 3 and 11, and docs/ARCHITECTURE.md,
 * sections 2 and 3). `createGame` starts a run, `getPendingRequest` says which seat must
 * reply, and `applyTurn` checks and applies one reply. No call changes the state it receives.
 */

import { validateConfig } from "./config.js";
import { currentSpeaker, recordTurn } from "./discussion.js";
import { type GameFlow, advance, enterGame, getFlow } from "./flow/flow.js";
import { type CleanReply, allowFor, requestContext, validateReply } from "./flow/reply.js";
import { applyGift, applyMedalGift } from "./ledger.js";
import { appendLog, gmMessage } from "./log.js";
import { formatMoney } from "./money.js";
import { seedRng } from "./rng.js";
import { SEATS, isSeat, seatLabel, type Seat } from "./seats.js";
import type { DiscussionState, GameConfig, GameState, PendingRequest, TurnReply } from "./types.js";

/** The result of applying a reply. A rejected reply leaves the caller's state as it was. */
export type ApplyResult = { ok: true; state: GameState } | { ok: false; error: string };

/** The general rules posted at the start of a run, with the briefcase amounts of the setup. */
function generalRules(state: GameState): string {
  const { briefcase, game4 } = state.config.rules;
  const raised = briefcase + game4.finalCleanSweepBriefcaseBonus;
  return (
    "Five seats play in order, Seat 1 to Seat 5. Everyone starts with $0.00 and 0 medals. " +
    "Messages are public and at most 2000 characters, and a player may send no message. " +
    "Finished players are skipped. Money gifts are allowed only in the post-round discussions, " +
    "the medal trading window and the final discussion after Game 5. Medals change hands only " +
    "in the medal trading window. Gifts are public. " +
    `The briefcase holds ${formatMoney(briefcase)}. Game 4 can raise it to ${formatMoney(raised)}, ` +
    "and the player with the most medals after the medal trading window controls it. " +
    "Nothing outside the game counts, and the game enforces no deal except an accepted Game 5 " +
    "proposal. The game never chooses for a player."
  );
}

/**
 * Starts a run from a setup. It throws an Error that lists the setup problems when the setup
 * is invalid. Game 1 round 1 is open when this returns.
 */
export function createGame(config: GameConfig): GameState {
  const errors = validateConfig(config);
  if (errors.length > 0) {
    throw new Error(`The game setup is invalid:\n- ${errors.join("\n- ")}`);
  }
  const state: GameState = {
    version: 1,
    config: structuredClone(config),
    rng: seedRng(config.seed),
    step: 0,
    balances: SEATS.map(() => 0),
    medals: SEATS.map(() => 0),
    briefcase: config.rules.briefcase,
    log: [],
    phase: { game: "game1", round: null, discussion: null },
    games: { game1: [], game2: [], game3: null, game4: [], briefcaseAward: null, game5: null },
    segmentStartBalances: {},
    finished: false,
  };
  gmMessage(state, generalRules(state), "rules");
  enterGame(state, "game1");
  advance(state);
  return state;
}

interface CurrentStep {
  request: PendingRequest;
  flow: GameFlow;
  discussion: DiscussionState;
}

/** The request of the current speaker with the flow that owns it, or null when nobody is asked. */
function currentStep(state: GameState): CurrentStep | null {
  if (state.finished) {
    return null;
  }
  const discussion = state.phase.discussion;
  if (discussion === null) {
    return null;
  }
  const flow = getFlow(state.phase.game);
  const seat = currentSpeaker(discussion);
  if (flow === undefined || seat === null) {
    return null;
  }
  const context = requestContext(discussion);
  const request: PendingRequest = {
    seat,
    game: state.phase.game,
    round: state.phase.round,
    context,
    allow: allowFor(context, flow.submitSpec(state, seat), discussion.deciders.includes(seat)),
    turnsUsed: discussion.turnsUsed,
    turnLimit: discussion.turnLimit,
  };
  return { request, flow, discussion };
}

/**
 * The request for the current speaker, or null when the run is finished or waits on a game
 * that is not implemented yet.
 */
export function getPendingRequest(state: GameState): PendingRequest | null {
  return currentStep(state)?.request ?? null;
}

/**
 * Checks and applies one reply from a seat. The reply is accepted whole or rejected whole.
 * The input state is never changed: the work is done on a copy. After a valid reply the
 * game advances through every automatic step until the next request.
 */
export function applyTurn(state: GameState, seat: Seat, reply: TurnReply): ApplyResult {
  const fail = (error: string): ApplyResult => ({ ok: false, error });
  if (!isSeat(seat)) {
    return fail("The seat must be from seat 1 to 5.");
  }
  const draft = structuredClone(state);
  const step = currentStep(draft);
  if (step === null) {
    return fail("No seat is waiting for a reply.");
  }
  if (step.request.seat !== seat) {
    return fail(
      `${seatLabel(seat)} cannot reply now; ${seatLabel(step.request.seat)} is the current speaker.`,
    );
  }
  const giftPool = step.flow.giftPool(draft, seat);
  const checked = validateReply(draft, step.request, reply, giftPool);
  if (!checked.ok) {
    return fail(checked.error);
  }
  applyReply(draft, step.flow, seat, checked.reply, step.discussion);
  draft.step += 1;
  advance(draft);
  return { ok: true, state: draft };
}

/**
 * Applies a valid reply to the draft in this order: message, gifts, medal gifts, submission,
 * decisions, done. Then the turn is recorded. A proposal or the car finishes the seat's turn at
 * once. Logs go to the discussion audience, except the submission itself, which goes to the seat
 * only.
 */
function applyReply(
  state: GameState,
  flow: GameFlow,
  seat: Seat,
  reply: CleanReply,
  discussion: DiscussionState,
): void {
  const { game, round } = state.phase;
  const audience = flow.discussionAudience(state);
  if (reply.message !== null) {
    appendLog(state, {
      game,
      round,
      audience,
      body: { type: "message", seat, text: reply.message },
    });
  }
  for (const gift of reply.gifts) {
    if (flow.moveGift !== undefined) {
      flow.moveGift(state, seat, gift.to, gift.amount);
    } else {
      applyGift(state, seat, gift.to, gift.amount);
    }
  }
  for (const gift of reply.medalGifts) {
    applyMedalGift(state, seat, gift.to, gift.count);
  }
  if (reply.submit !== null) {
    flow.recordSubmission(state, seat, reply.submit);
    appendLog(state, {
      game,
      round,
      audience: { kind: "seats", seats: [seat] },
      body: { type: "choice", seat, choice: reply.submit },
    });
    appendLog(state, { game, round, audience, body: { type: "submitted", seat } });
  }
  if (reply.draftSplit !== null || reply.proposal !== null || reply.takeCar) {
    if (flow.recordDecision === undefined) {
      throw new Error(`${game} takes no decision from a seat.`);
    }
    flow.recordDecision(state, seat, {
      draftSplit: reply.draftSplit,
      proposal: reply.proposal,
      takeCar: reply.takeCar,
    });
  }
  if (reply.done) {
    appendLog(state, { game, round, audience, body: { type: "done", seat } });
  }
  const finishes = reply.submit !== null || reply.done || reply.proposal !== null || reply.takeCar;
  state.phase.discussion = recordTurn(discussion, seat, finishes);
}
