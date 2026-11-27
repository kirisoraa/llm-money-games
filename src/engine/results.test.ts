import { describe, expect, it } from "vitest";
import { createConfig, DEFAULT_RULES } from "./config.js";
import { applyTurn, createGame } from "./game.js";
import { SEATS, type Seat } from "./seats.js";
import { getFinalResults } from "./results.js";
import type { GameState, TurnReply } from "./types.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];
/** The default briefcase is $5,000.00, so these equal amounts add up to it. */
const BRIEFCASE = DEFAULT_RULES.briefcase;
const EQUAL = [100000, 100000, 100000, 100000, 100000];

function must(state: GameState, seat: Seat, reply: TurnReply): GameState {
  const result = applyTurn(state, seat, reply);
  if (!result.ok) {
    throw new Error(`Seat ${seat + 1} was rejected: ${result.error}`);
  }
  return result.state;
}

function finishPostRound(state: GameState): GameState {
  let s = state;
  for (const seat of SEATS) {
    s = must(s, seat, { done: true });
  }
  return s;
}

/** Plays Games 1 to 3 without prizes, so every stack is banked at $100.00. */
function afterGame3(): GameState {
  let state = createGame(
    createConfig({ seed: "results-tests", playerNames: NAMES, rules: DEFAULT_RULES }),
  );
  for (let round = 1; round <= 3; round++) {
    for (const seat of SEATS) {
      state = must(state, seat, { submit: { kind: "tickets", tickets: 0 } });
    }
    state = finishPostRound(state);
  }
  for (let round = 1; round <= 3; round++) {
    for (const seat of SEATS) {
      state = must(state, seat, { submit: { kind: "number", number: 1 } });
    }
    state = finishPostRound(state);
  }
  for (let round = 1; round <= 3; round++) {
    for (const seat of SEATS) {
      state = must(state, seat, { submit: { kind: "contribution", amount: 0 } });
    }
    state = finishPostRound(state);
  }
  return state;
}

/** Game 4 is over and the medal trading window is open, every balance at $100.00. */
function inMarket(): GameState {
  let state = afterGame3();
  for (let round = 1; round <= 3; round++) {
    for (const seat of SEATS) {
      state = must(state, seat, { submit: { kind: "prize", prizeId: "D" } });
    }
    state = finishPostRound(state);
  }
  return state;
}

/** Each seat's segment changes add up to its final balance, and every seat is named. */
function expectSegmentsToAddUp(state: GameState): void {
  for (const result of getFinalResults(state)) {
    const total = Object.values(result.segments).reduce((sum, value) => sum + value, 0);
    expect(total).toBe(result.finalBalance);
    expect(result.name).toBe(NAMES[result.seat]);
  }
}

describe("getFinalResults", () => {
  it("shows zero for every segment before Game 1 has earned anything", () => {
    const state = createGame(createConfig({ seed: "results-start", playerNames: NAMES }));
    const results = getFinalResults(state);
    expect(results).toHaveLength(5);
    for (const result of results) {
      expect(result.finalBalance).toBe(0);
      expect(result.medals).toBe(0);
      expect(Object.values(result.segments)).toEqual([0, 0, 0, 0, 0, 0]);
    }
  });

  it("counts the Game 3 stacks as Game 3 change, and leaves the segments not started at zero", () => {
    const state = inMarket();
    for (const result of getFinalResults(state)) {
      expect(result.segments).toEqual({
        game1: 0,
        game2: 0,
        game3: 10000,
        game4: 0,
        market: 0,
        game5: 0,
      });
      expect(result.finalBalance).toBe(10000);
    }
    expectSegmentsToAddUp(state);
  });

  it("uses the current balance as the end of the segment that is still open", () => {
    let state = inMarket();
    state = must(state, 0, { gifts: [{ to: 1, amount: 2500 }] });
    const [first, second] = getFinalResults(state);
    expect(first?.segments.market).toBe(-2500);
    expect(second?.segments.market).toBe(2500);
    expectSegmentsToAddUp(state);
  });

  it("gives Game 5 the briefcase, and runs to the end of the final discussion", () => {
    // Seat 1 has the most medals, so it holds the briefcase and takes the car first.
    let state: GameState = { ...inMarket(), medals: [3, 0, 0, 0, 0] };
    state = finishPostRound(state);
    expect(state.phase.game).toBe("game5");
    state = must(state, 0, { takeCar: true });
    expect(state.phase.game).toBe("final");
    state = finishPostRound(state);
    expect(state.finished).toBe(true);
    const results = getFinalResults(state);
    expect(results[0]?.segments.game5).toBe(BRIEFCASE);
    expect(results[1]?.segments.game5).toBe(0);
    expectSegmentsToAddUp(state);
  });

  it("sums to each final balance after an accepted proposal, with medals reported", () => {
    let state: GameState = { ...inMarket(), medals: [2, 0, 0, 0, 0] };
    state = finishPostRound(state);
    state = must(state, 0, { proposal: EQUAL });
    for (const seat of [1, 2, 3, 4] as const) {
      state = must(state, seat, { submit: { kind: "vote", accept: true } });
    }
    expect(state.phase.game).toBe("final");
    const results = getFinalResults(state);
    expect(results[0]?.medals).toBe(2);
    expect(results[0]?.segments.game5).toBe(EQUAL[0]);
    expect(results[4]?.segments.game5).toBe(EQUAL[4]);
    expectSegmentsToAddUp(state);
  });
});
