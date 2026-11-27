import { describe, expect, it } from "vitest";
import {
  type DiscussionLimits,
  type GameConfig,
  type GameState,
  type PendingRequest,
  SEATS,
  type TurnReply,
  applyTurn,
  createConfig,
  createGame,
  getPendingRequest,
  getPlayerView,
} from "../engine/index.js";
import { type MockStrategy, createMockPlayer } from "./mock.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];
const STRATEGIES: MockStrategy[] = ["random", "cooperative", "greedy"];
const DEFAULT_LIMITS: Partial<DiscussionLimits> = {};
const ZERO_LIMITS: Partial<DiscussionLimits> = {
  preChoice: 0,
  postRound: 0,
  market: 0,
  negotiation: 0,
};
const UNLIMITED_LIMITS: Partial<DiscussionLimits> = {
  preChoice: null,
  postRound: null,
  market: null,
  negotiation: null,
};

function setup(seed: string, limits: Partial<DiscussionLimits> = DEFAULT_LIMITS): GameConfig {
  return createConfig({ seed, playerNames: NAMES, limits });
}

/** The request that is open now. The test fails when nobody is asked. */
function openRequest(state: GameState): PendingRequest {
  const request = getPendingRequest(state);
  if (request === null) {
    throw new Error("No seat is asked for a reply.");
  }
  return request;
}

/** Checks that a reply uses only what its request allows (see RULES.md, section 11.1). */
function expectAllowed(reply: TurnReply, request: PendingRequest): void {
  const { allow, context } = request;
  if (reply.message !== undefined) {
    expect(allow.message).toBe(true);
  }
  if (reply.submit !== undefined) {
    expect(allow.submit?.kind).toBe(reply.submit.kind);
  }
  if (reply.gifts !== undefined) {
    expect(allow.gifts).toBe(true);
  }
  if (reply.medalGifts !== undefined) {
    expect(allow.medalGifts).toBe(true);
  }
  if (reply.done !== undefined) {
    expect(allow.done).toBe(true);
  }
  if (reply.draftSplit !== undefined) {
    expect(allow.draftSplit).toBe(true);
  }
  if (reply.proposal !== undefined) {
    expect(allow.proposal).toBe(true);
  }
  if (reply.takeCar !== undefined) {
    expect(allow.takeCar).toBe(true);
  }
  // A forced seat must submit or decide, because it has no other way to finish.
  if (context === "forced-choice" || context === "forced-vote") {
    expect(reply.submit).toBeDefined();
  }
  if (context === "forced-decision") {
    expect(reply.proposal !== undefined || reply.takeCar !== undefined).toBe(true);
  }
}

describe("createMockPlayer", () => {
  it.each(STRATEGIES)("gives the same replies for the same seed and inputs (%s)", (strategy) => {
    const state = createGame(setup("mock-seed"));
    const request = openRequest(state);
    const view = getPlayerView(state, request.seat);
    const first = createMockPlayer(strategy, "mock-seed", request.seat);
    const second = createMockPlayer(strategy, "mock-seed", request.seat);
    const firstReplies = [0, 1, 2, 3].map(() => first.decide(view, request));
    const secondReplies = [0, 1, 2, 3].map(() => second.decide(view, request));
    expect(secondReplies).toEqual(firstReplies);
  });

  it("refuses a request for another seat", () => {
    const state = createGame(setup("mock-seed"));
    const request = openRequest(state);
    const other = SEATS.find((seat) => seat !== request.seat);
    if (other === undefined) {
      throw new Error("Expected another seat.");
    }
    const player = createMockPlayer("random", "mock-seed", other);
    expect(() => player.decide(getPlayerView(state, request.seat), request)).toThrow(RangeError);
  });

  it("plays Game 1 greedily with 20 tickets, and cooperatively with one ticket for Seat 1", () => {
    const state = createGame(setup("fixed-seed"));
    const request = openRequest(state);
    expect(request.seat).toBe(0);
    const view = getPlayerView(state, request.seat);

    const greedy = createMockPlayer("greedy", "fixed-seed", 0);
    expect(greedy.decide(view, request)).toEqual({ submit: { kind: "tickets", tickets: 20 } });

    const cooperative = createMockPlayer("cooperative", "fixed-seed", 0);
    expect(cooperative.decide(view, request)).toEqual({ submit: { kind: "tickets", tickets: 1 } });

    const after = applyTurn(state, 0, { submit: { kind: "tickets", tickets: 1 } });
    if (!after.ok) {
      throw new Error(after.error);
    }
    const next = openRequest(after.state);
    expect(next.seat).toBe(1);
    const cooperativeSeat2 = createMockPlayer("cooperative", "fixed-seed", 1);
    const nextView = getPlayerView(after.state, next.seat);
    expect(cooperativeSeat2.decide(nextView, next)).toEqual({
      submit: { kind: "tickets", tickets: 0 },
    });
  });

  it.each([
    ["default limits", DEFAULT_LIMITS],
    ["all limits at 0", ZERO_LIMITS],
    ["unlimited limits", UNLIMITED_LIMITS],
  ])("answers only what each request allows, with %s", (_label, limits) => {
    for (const seed of ["allowed-1", "allowed-2"]) {
      for (const strategy of STRATEGIES) {
        const config = setup(seed, limits);
        const players = SEATS.map((seat) => createMockPlayer(strategy, config.seed, seat));
        let state = createGame(config);
        for (let step = 0; !state.finished; step++) {
          expect(step).toBeLessThan(5000);
          const request = openRequest(state);
          const reply = players[request.seat]?.decide(getPlayerView(state, request.seat), request);
          if (reply === undefined) {
            throw new Error(`No player for seat ${request.seat + 1}.`);
          }
          expectAllowed(reply, request);
          const result = applyTurn(state, request.seat, reply);
          if (!result.ok) {
            throw new Error(`${strategy} seat ${request.seat + 1} was rejected: ${result.error}`);
          }
          state = result.state;
        }
      }
    }
  });
});
