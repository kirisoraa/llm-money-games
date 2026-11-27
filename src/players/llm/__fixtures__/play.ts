/**
 * Shared test fixtures for the LLM protocol: a seeded run that is played with mock players until a
 * chosen request is open. Only the tests import this file. It does no I/O.
 */

import {
  type BalanceVisibility,
  type DiscussionLimits,
  type GameConfig,
  type GameState,
  type PendingRequest,
  type RequestContext,
  SEATS,
  type Seat,
  type TurnReply,
  applyTurn,
  createConfig,
  createGame,
  getPendingRequest,
  getPlayerView,
} from "../../../engine/index.js";
import { type MockStrategy, createMockPlayer } from "../../mock.js";

export const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];
const STRATEGIES: MockStrategy[] = ["random", "cooperative", "greedy"];

export function configFor(
  seed: string,
  limits: Partial<DiscussionLimits> = {},
  balanceVisibility: BalanceVisibility = "private",
): GameConfig {
  return createConfig({ seed, playerNames: NAMES, limits, balanceVisibility });
}

export interface Stop {
  state: GameState;
  request: PendingRequest;
}

/**
 * Plays the run with mock players, one reply at a time, until the open request satisfies `stop`.
 * It throws when the run ends or takes too long first.
 */
export function playUntil(
  config: GameConfig,
  stop: (state: GameState, request: PendingRequest) => boolean,
  maxSteps = 5000,
): Stop {
  const players = SEATS.map((seat) =>
    createMockPlayer(STRATEGIES[seat % STRATEGIES.length] ?? "random", config.seed, seat),
  );
  let state = createGame(config);
  for (let step = 0; step < maxSteps; step += 1) {
    const request = getPendingRequest(state);
    if (request === null) {
      throw new Error("The run has no seat to reply before the stop point.");
    }
    if (stop(state, request)) {
      return { state, request };
    }
    const player = players[request.seat];
    if (player === undefined) {
      throw new Error(`No player for seat ${request.seat + 1}.`);
    }
    const view = getPlayerView(state, request.seat);
    const reply: TurnReply = player.decide(view, request);
    const result = applyTurn(state, request.seat, reply);
    if (!result.ok) {
      throw new Error(`A mock reply was rejected: ${result.error}`);
    }
    state = result.state;
  }
  throw new Error("The stop point was not reached within the step limit.");
}

/** The request of Game 2, round 2, before the choices, for the first seat asked. */
export function midGame2(seed = "llm-game2"): Stop {
  return playUntil(
    configFor(seed),
    (state, request) =>
      state.phase.game === "game2" &&
      state.phase.round === 2 &&
      request.context === "pre-choice" &&
      state.games.game2[0]?.resolved === true,
  );
}

/** Every allowance off. A test turns on the ones it needs. */
export const NO_ALLOW: PendingRequest["allow"] = {
  message: false,
  submit: null,
  gifts: false,
  medalGifts: false,
  done: false,
  draftSplit: false,
  proposal: false,
  takeCar: false,
};

/** A request built by hand, for tests that need only its shape. */
export function handRequest(
  context: RequestContext,
  allow: Partial<PendingRequest["allow"]>,
  seat: Seat = 0,
): PendingRequest {
  return {
    seat,
    game: "game1",
    round: 1,
    context,
    allow: { ...NO_ALLOW, ...allow },
    turnsUsed: 0,
    turnLimit: null,
  };
}

/**
 * The first open request of one context, from a seeded run with the given limits. A mock holder may
 * take the car and end Game 5 early, so the first few seeds are tried in turn.
 */
export function atContext(
  context: RequestContext,
  limits: Partial<DiscussionLimits> = {},
  extra: (request: PendingRequest) => boolean = () => true,
): Stop {
  const stop = (_state: GameState, request: PendingRequest): boolean =>
    request.context === context && extra(request);
  let lastError: unknown = new Error(`No seed reached ${context}.`);
  for (let index = 1; index <= 20; index += 1) {
    try {
      return playUntil(configFor(`context-${context}-${index}`, limits), stop);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
