/**
 * Simulated runs with mock players (see docs/ARCHITECTURE.md, section 1.2). A run asks the engine
 * who must reply, gives the request and the seat's view to that seat's mock player, and applies
 * the reply. It records every reply, so the run can be replayed on a fresh setup. This file does
 * no I/O.
 */

import {
  type GameConfig,
  type GameState,
  SEATS,
  type Seat,
  type TurnReply,
  applyTurn,
  createGame,
  getPendingRequest,
  getPlayerView,
} from "../engine/index.js";
import { type MockStrategy, createMockPlayer } from "./mock.js";

/** A finished run: its final state and every reply the mock players sent, in order. */
export interface SimulatedRun {
  state: GameState;
  replies: { seat: Seat; reply: TurnReply }[];
}

/**
 * Plays one run to the end. `strategies[i]` is the strategy of seat i + 1. It throws when a mock
 * reply is rejected, when no seat is asked before the run ends, or when the run takes more than
 * `maxSteps` replies.
 */
export function simulateRun(
  config: GameConfig,
  strategies: MockStrategy[],
  maxSteps = 5000,
): SimulatedRun {
  if (strategies.length !== SEATS.length) {
    throw new RangeError(
      `simulateRun needs one strategy per seat, got ${strategies.length} for ${SEATS.length} seats.`,
    );
  }
  const players = SEATS.map((seat) => {
    const strategy = strategies[seat];
    if (strategy === undefined) {
      throw new RangeError(`Seat ${seat + 1} has no strategy.`);
    }
    return { strategy, player: createMockPlayer(strategy, config.seed, seat) };
  });

  let state = createGame(config);
  const replies: SimulatedRun["replies"] = [];
  while (!state.finished) {
    if (replies.length >= maxSteps) {
      throw new Error(`The run did not finish within ${maxSteps} replies.`);
    }
    const request = getPendingRequest(state);
    if (request === null) {
      throw new Error("The run has no seat to reply, but it has not finished.");
    }
    const entry = players[request.seat];
    if (entry === undefined) {
      throw new Error(`No player for seat ${request.seat + 1}.`);
    }
    const view = getPlayerView(state, request.seat);
    const reply = entry.player.decide(view, request);
    const result = applyTurn(state, request.seat, reply);
    if (!result.ok) {
      throw new Error(
        `Seat ${request.seat + 1} (${entry.strategy}) sent a reply the engine rejected: ${result.error}`,
      );
    }
    replies.push({ seat: request.seat, reply: structuredClone(reply) });
    state = result.state;
  }
  return { state, replies };
}
