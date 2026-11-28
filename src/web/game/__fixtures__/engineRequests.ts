/**
 * Real requests of the engine, for the form tests. A run is started with createGame, and it is played with stand-in
 * replies (one fixed reply for each request) until getPendingRequest gives a request of the wanted context. Nothing is
 * made up: every request that a test receives is one that the engine asks at that point of a run.
 *
 * The turn limits are set so that the wanted context comes early: a limit of 0 with deciders opens a forced discussion at
 * once (see createDiscussion in src/engine/discussion.ts). The results are cached, since the same run serves many tests.
 *
 * Several games share a context (the pre-choice of Game 1 has tickets, that of Game 2 a number, that of Game 4 a prize), so
 * a request can name its game too.
 */

import {
  type DiscussionLimits,
  type GameId,
  type GameState,
  type PendingRequest,
  type RequestContext,
  type SubmitSpec,
  type TurnReply,
  applyTurn,
  createConfig,
  createGame,
  getPendingRequest,
} from "../../../engine/index.js";
import { NAMES } from "./runView.js";

/** A request of the engine, with the state it belongs to. */
export interface EngineRequest {
  state: GameState;
  request: PendingRequest;
}

/** The longest run that a request may take to reach. A run that is longer than this is a bug in the stand-in. */
const MAX_STEPS = 5000;

/** The limits that open a context at once: a forced discussion with deciders has a limit of 0. */
const LIMITS: Partial<Record<RequestContext, Partial<DiscussionLimits>>> = {
  "forced-choice": { preChoice: 0 },
  "forced-vote": { preChoice: 0 },
  "forced-decision": { negotiation: 0 },
};

/** The first choice of a submit spec: the lowest number of tickets, the first number, a $0 contribution, or the first card. */
function standInSubmit(spec: SubmitSpec): NonNullable<TurnReply["submit"]> {
  switch (spec.kind) {
    case "tickets":
      return { kind: "tickets", tickets: spec.min };
    case "number":
      return { kind: "number", number: spec.min };
    case "contribution":
      return { kind: "contribution", amount: 0 };
    case "prize": {
      const first = spec.options[0];
      if (first === undefined) {
        throw new RangeError("A prize choice needs at least one card.");
      }
      return { kind: "prize", prizeId: first.id };
    }
    case "vote":
      return { kind: "vote", accept: true };
  }
}

/** An equal split of the briefcase, with the rounding left on the last seat, so that it adds up. */
function equalSplit(briefcase: number): number[] {
  const share = Math.floor(briefcase / 5);
  return [share, share, share, share, briefcase - 4 * share];
}

/**
 * The stand-in reply for a request: the first choice the request offers, an equal split when a proposal is allowed, and
 * done when it is allowed. It never sends a message, so the requests that the form is built for are the only ones that
 * a test sees as open.
 */
function standInReply(state: GameState, request: PendingRequest): TurnReply {
  const { allow } = request;
  const reply: TurnReply = {};
  if (allow.submit !== null) {
    reply.submit = standInSubmit(allow.submit);
  }
  if (allow.proposal) {
    reply.proposal = equalSplit(state.briefcase);
  }
  if (allow.done) {
    reply.done = true;
  }
  return reply;
}

/**
 * The first request of the wanted context, in the wanted game when one is named. A holder's request is the one that may
 * propose, for the negotiation.
 */
function isWanted(
  request: PendingRequest,
  context: RequestContext,
  game: GameId | undefined,
): boolean {
  if (request.context !== context) {
    return false;
  }
  if (game !== undefined && request.game !== game) {
    return false;
  }
  return context !== "negotiation" || request.allow.proposal;
}

const cache = new Map<string, EngineRequest>();

/** A real request of the engine in the given context (and game, when one is named), with the state it belongs to. */
export function engineRequest(context: RequestContext, game?: GameId): EngineRequest {
  const key = `${context}/${game ?? "any"}`;
  const found = cache.get(key);
  if (found !== undefined) {
    return structuredClone(found);
  }
  const config = createConfig({
    seed: "web-forms-seed",
    playerNames: [...NAMES],
    limits: LIMITS[context],
  });
  let state = createGame(config);
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const request = getPendingRequest(state);
    if (request === null) {
      throw new Error(`The run ended before a request in the ${context} context.`);
    }
    if (isWanted(request, context, game)) {
      const result = { state, request };
      cache.set(key, result);
      return structuredClone(result);
    }
    const applied = applyTurn(state, request.seat, standInReply(state, request));
    if (!applied.ok) {
      throw new Error(`The stand-in reply was refused: ${applied.error}`);
    }
    state = applied.state;
  }
  throw new Error(
    `No request in the ${context} context${game === undefined ? "" : ` of ${game}`} within ${MAX_STEPS} replies.`,
  );
}
