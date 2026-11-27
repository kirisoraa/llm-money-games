/**
 * The game flows and their registry (see docs/RULES.md, sections 3 and 4). A flow runs one game:
 * it opens its discussions, resolves its rounds and says which game comes next. A flow changes
 * the draft state it is given. It never returns a new state. Only game.ts uses this module.
 *
 * Each game that is implemented has one flow in FLOWS. A game without a flow leaves the state
 * with no open discussion, so no seat is asked for a reply.
 */

import { isClosed } from "../discussion.js";
import { gmMessage } from "../log.js";
import type { Cents } from "../money.js";
import type { Seat } from "../seats.js";
import type {
  Audience,
  DiscussionState,
  GameId,
  GameState,
  SubmitChoice,
  SubmitSpec,
} from "../types.js";
import { game1Flow } from "./game1.js";
import { game2Flow } from "./game2.js";
import { game3Flow } from "./game3.js";
import { game4Flow } from "./game4.js";
import { finalFlow, game5Flow } from "./game5.js";
import { marketFlow } from "./market.js";

/**
 * The decisions a valid reply may carry besides a submit (see RULES.md, section 9). A null
 * split and a false takeCar mean that the reply does not carry that decision.
 */
export interface SeatDecision {
  draftSplit: Cents[] | null;
  proposal: Cents[] | null;
  takeCar: boolean;
}

/** What one game does. Every method changes the draft state it is given. */
export interface GameFlow {
  readonly game: GameId;
  /** Starts the game. Called after enterGame has set the phase to this game. */
  start(state: GameState): void;
  /** The submit that the seat may make now, or null when the current discussion takes none. */
  submitSpec(state: GameState, seat: Seat): SubmitSpec | null;
  /** The money the seat may give as gifts now. */
  giftPool(state: GameState, seat: Seat): Cents;
  /**
   * Moves one valid money gift that the seat made. When a flow leaves this out, the gift moves
   * banked balances (see ledger.applyGift). Game 3 moves its stacks instead.
   */
  moveGift?(state: GameState, from: Seat, to: Seat, amount: Cents): void;
  /** Who may see the messages and submission notices of the current discussion. */
  discussionAudience(state: GameState): Audience;
  /** Stores a valid submission of the seat in the current round. */
  recordSubmission(state: GameState, seat: Seat, choice: SubmitChoice): void;
  /**
   * Stores the valid decisions of the seat: a draft split, a proposal or taking the car. Only
   * Game 5 takes them. A proposal or the car closes the negotiation, which the flow handles when
   * the discussion closes.
   */
  recordDecision?(state: GameState, seat: Seat, decision: SeatDecision): void;
  /**
   * Handles the close of a discussion. The phase has no discussion when this is called. The
   * flow may open the next discussion. It returns the next game when this game is over, or
   * null when this game goes on.
   */
  onDiscussionClosed(state: GameState, closed: DiscussionState): GameId | null;
}

/** The registered flows. Later games are added here. */
const FLOWS: Partial<Record<GameId, GameFlow>> = {
  game1: game1Flow,
  game2: game2Flow,
  game3: game3Flow,
  game4: game4Flow,
  market: marketFlow,
  game5: game5Flow,
  final: finalFlow,
};

/** Titles used in the phase entries of the log. */
export const GAME_TITLES: Record<GameId, string> = {
  game1: "Game 1: Prize draw",
  game2: "Game 2: Lowest unique bid",
  game3: "Game 3: Magic Money Machine",
  game4: "Game 4: Pick a prize",
  market: "Medal trading window",
  game5: "Game 5: The ultimatum",
  final: "Final discussion",
};

/** The flow of a game, or undefined when the game is not implemented yet. */
export function getFlow(game: GameId): GameFlow | undefined {
  return FLOWS[game];
}

/**
 * Moves the state into a game. It records the balances at the start of the game, posts a
 * public phase entry and starts the game's flow when one is registered.
 */
export function enterGame(state: GameState, game: GameId): void {
  state.phase = { game, round: null, discussion: null };
  state.segmentStartBalances[game] = [...state.balances];
  gmMessage(state, `${GAME_TITLES[game]} begins.`, "phase");
  getFlow(game)?.start(state);
}

/** A bound on automatic transitions in one step. Each real game has far fewer. */
const MAX_TRANSITIONS = 100;

/**
 * Runs every automatic transition: while the open discussion is closed, its flow handles the
 * close, and a flow may hand the state to the next game. It stops when a discussion is open
 * and waits for a reply, or when no discussion is open.
 */
export function advance(state: GameState): void {
  for (let i = 0; i < MAX_TRANSITIONS; i++) {
    const discussion = state.phase.discussion;
    if (state.finished || discussion === null || !isClosed(discussion)) {
      return;
    }
    const flow = getFlow(state.phase.game);
    if (flow === undefined) {
      throw new Error(`A discussion is open in ${state.phase.game}, but no flow runs that game.`);
    }
    state.phase.discussion = null;
    const next = flow.onDiscussionClosed(state, discussion);
    if (next !== null) {
      enterGame(state, next);
    }
  }
  throw new Error("The game made too many automatic transitions in one step.");
}
