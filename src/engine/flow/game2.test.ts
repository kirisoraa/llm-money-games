import { describe, expect, it } from "vitest";
import { createConfig } from "../config.js";
import { applyTurn, createGame, getPendingRequest } from "../game.js";
import { canSee } from "../log.js";
import { SEATS, type Seat } from "../seats.js";
import { validateNumber } from "../rules/game2.js";
import type { DiscussionLimits, GameState, LogEntry, TurnReply } from "../types.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];

function newGame(limits: Partial<DiscussionLimits> = {}): GameState {
  return createGame(createConfig({ seed: "game2-tests", playerNames: NAMES, limits }));
}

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

function submitNumbers(state: GameState, numbers: readonly number[]): GameState {
  let s = state;
  for (const seat of SEATS) {
    s = must(s, seat, { submit: { kind: "number", number: numbers[seat] ?? 1 } });
  }
  return s;
}

/** Plays one Game 2 round: every seat picks, then every seat finishes the post-round. */
function playRound(state: GameState, numbers: readonly number[]): GameState {
  return finishPostRound(submitNumbers(state, numbers));
}

/**
 * Plays Game 1 to its end. Seat 1 enters one ticket each round and the others enter none, so
 * seat 1 wins every round and gets one medal in round 3.
 */
function afterGame1(): GameState {
  let state = newGame();
  for (let round = 1; round <= 3; round++) {
    for (const seat of SEATS) {
      state = must(state, seat, { submit: { kind: "tickets", tickets: seat === 0 ? 1 : 0 } });
    }
    state = finishPostRound(state);
  }
  return state;
}

/** The log entries of one game and round with a given gm tag. */
function gmEntries(state: GameState, round: number, tag: string): LogEntry[] {
  return state.log.filter(
    (entry) =>
      entry.game === "game2" &&
      entry.round === round &&
      entry.body.type === "gm" &&
      entry.body.tag === tag,
  );
}

/** The seats that can see an entry, as seat numbers from 0 to 4. */
function viewersOf(entry: LogEntry): (Seat | "spectator")[] {
  return [...SEATS, "spectator" as const].filter((viewer) => canSee(entry, viewer));
}

describe("Game 2 start", () => {
  it("opens round 1 with the full rules for all three rounds and the current multiplier", () => {
    const state = afterGame1();
    const rules = gmEntries(state, 1, "rules");
    expect(rules).toHaveLength(1);
    expect(rules[0]?.audience).toEqual({ kind: "public" });
    expect(rules[0]?.body).toMatchObject({
      text: expect.stringContaining("round 1 $20.00, round 2 $50.00, round 3 $100.00"),
    });
    expect(rules[0]?.body).toMatchObject({
      text: expect.stringContaining("This round's multiplier is $20.00."),
    });
    expect(rules[0]?.body).toMatchObject({
      text: expect.stringContaining("from 1 to 5"),
    });
    expect(getPendingRequest(state)).toMatchObject({
      game: "game2",
      round: 1,
      context: "pre-choice",
      seat: 0,
      turnsUsed: 0,
      turnLimit: 10,
    });
    expect(getPendingRequest(state)?.allow).toMatchObject({
      message: true,
      submit: { kind: "number", min: 1, max: 5 },
      gifts: false,
      done: false,
    });
    expect(state.segmentStartBalances.game2).toEqual(state.balances);
  });

  it("posts the current multiplier of rounds 2 and 3 when those rounds open", () => {
    let state = afterGame1();
    state = playRound(state, [3, 3, 3, 3, 3]);
    expect(gmEntries(state, 2, "rules")[0]?.body).toMatchObject({
      text: expect.stringContaining("This round's multiplier is $50.00."),
    });
    state = playRound(state, [3, 3, 3, 3, 3]);
    expect(gmEntries(state, 3, "rules")[0]?.body).toMatchObject({
      text: expect.stringContaining("This round's multiplier is $100.00."),
    });
  });
});

describe("Game 2 submissions and privacy", () => {
  it("keeps each pick out of the view of the other seats until the reveal", () => {
    let state = afterGame1();
    state = must(state, 0, { submit: { kind: "number", number: 1 } });
    state = must(state, 1, { submit: { kind: "number", number: 1 } });
    state = must(state, 2, { submit: { kind: "number", number: 2 } });
    expect(getPendingRequest(state)).toMatchObject({ seat: 3, context: "pre-choice" });

    const choice = state.log.find(
      (e) => e.game === "game2" && e.body.type === "choice" && e.body.seat === 2,
    );
    expect(choice?.body).toMatchObject({ choice: { kind: "number", number: 2 } });
    expect(canSee(choice as LogEntry, 1)).toBe(false);
    expect(canSee(choice as LogEntry, 2)).toBe(true);
    expect(canSee(choice as LogEntry, "spectator")).toBe(true);
    expect(viewersOf(choice as LogEntry)).toEqual([2, "spectator"]);

    const submitted = state.log.find(
      (e) => e.game === "game2" && e.body.type === "submitted" && e.body.seat === 2,
    );
    expect(submitted?.audience).toEqual({ kind: "public" });
    expect(gmEntries(state, 1, "reveal")).toHaveLength(0);
    expect(state.games.game2[0]).toMatchObject({ resolved: false });
  });

  it("rejects the number 6 with the reason from validateNumber, and leaves the state as it was", () => {
    const state = afterGame1();
    const before = structuredClone(state);
    const result = applyTurn(state, 0, { submit: { kind: "number", number: 6 } });
    expect(result).toEqual({ ok: false, error: validateNumber(6, 5) });
    expect(state).toEqual(before);
  });

  it("rejects a pick below 1 or a fraction with the same reason", () => {
    const state = afterGame1();
    for (const number of [0, 2.5]) {
      const result = applyTurn(state, 0, { submit: { kind: "number", number } });
      expect(result).toEqual({ ok: false, error: validateNumber(number, 5) });
    }
  });

  it("accepts a pick of 5 from seat 1", () => {
    const state = must(afterGame1(), 0, { submit: { kind: "number", number: 5 } });
    expect(state.games.game2[0]?.numbers).toEqual([5, null, null, null, null]);
  });
});

describe("Game 2 rounds and resolution", () => {
  it("pays seat 3 $40.00 publicly for numbers [1,1,2,3,3] in round 1", () => {
    const before = afterGame1();
    const state = playRound(before, [1, 1, 2, 3, 3]);
    expect(state.games.game2[0]).toMatchObject({
      round: 1,
      numbers: [1, 1, 2, 3, 3],
      winner: 2,
      winningNumber: 2,
      prize: 4000,
      resolved: true,
    });
    expect(state.balances[2]).toBe((before.balances[2] ?? 0) + 4000);

    const payment = state.log.find(
      (e) => e.game === "game2" && e.body.type === "money" && e.body.reason === "prize",
    );
    expect(payment?.audience).toEqual({ kind: "public" });
    expect(payment?.body).toMatchObject({ from: "game", to: 2, amount: 4000 });
    expect(viewersOf(payment as LogEntry)).toContain(0);
  });

  it("reveals every pick publicly, with a public result that names the winner and the prize", () => {
    const state = playRound(afterGame1(), [1, 1, 2, 3, 3]);
    const reveal = gmEntries(state, 1, "reveal");
    expect(reveal).toHaveLength(1);
    expect(reveal[0]?.audience).toEqual({ kind: "public" });
    expect(reveal[0]?.body).toMatchObject({
      text: expect.stringContaining(
        "Seat 1 picked 1, Seat 2 picked 1, Seat 3 picked 2, Seat 4 picked 3, Seat 5 picked 3",
      ),
    });
    const result = gmEntries(state, 1, "result");
    expect(result).toHaveLength(1);
    expect(result[0]?.audience).toEqual({ kind: "public" });
    expect(result[0]?.body).toMatchObject({
      text: expect.stringContaining(
        "Seat 3 wins round 1 with the lowest unique number 2 and the prize $40.00.",
      ),
    });
  });

  it("pays nobody and awards no medals when round 3 numbers are all 3, and says no number was unique", () => {
    let state = afterGame1();
    state = playRound(state, [3, 3, 3, 3, 3]);
    state = playRound(state, [3, 3, 3, 3, 3]);
    const beforeRound3 = structuredClone(state);
    state = playRound(state, [3, 3, 3, 3, 3]);

    expect(state.games.game2[2]).toMatchObject({
      winner: null,
      winningNumber: null,
      prize: 0,
      resolved: true,
    });
    const result = gmEntries(state, 3, "result");
    expect(result).toHaveLength(1);
    expect(result[0]?.audience).toEqual({ kind: "public" });
    expect(result[0]?.body).toMatchObject({
      text: expect.stringContaining("no number was unique"),
    });
    expect(state.balances).toEqual(beforeRound3.balances);
    expect(state.medals).toEqual(beforeRound3.medals);
    expect(state.log.slice(beforeRound3.log.length).some((e) => e.body.type === "money")).toBe(
      false,
    );
    expect(state.log.slice(beforeRound3.log.length).some((e) => e.body.type === "medals")).toBe(
      false,
    );
  });

  it("pays seat 1 $500 and two medals publicly in round 3 for numbers [5,4,4,1,1]", () => {
    let state = afterGame1();
    state = playRound(state, [3, 3, 3, 3, 3]);
    state = playRound(state, [3, 3, 3, 3, 3]);
    const beforeRound3 = structuredClone(state);
    state = playRound(state, [5, 4, 4, 1, 1]);

    expect(state.games.game2[2]).toMatchObject({
      numbers: [5, 4, 4, 1, 1],
      winner: 0,
      winningNumber: 5,
      prize: 50000,
      resolved: true,
    });
    expect(state.balances[0]).toBe((beforeRound3.balances[0] ?? 0) + 50000);
    expect(state.medals[0]).toBe((beforeRound3.medals[0] ?? 0) + 2);

    const medal = state.log.find(
      (e) => e.game === "game2" && e.body.type === "medals" && e.body.to === 0,
    );
    expect(medal?.audience).toEqual({ kind: "public" });
    expect(medal?.body).toMatchObject({ from: "game", to: 0, count: 2, reason: "prize" });

    const result = gmEntries(state, 3, "result");
    expect(result[0]?.body).toMatchObject({
      text: expect.stringContaining(
        "Seat 1 wins round 3 with the lowest unique number 5 and the prize $500.00.",
      ),
    });
  });

  it("awards no medal to a round 1 or round 2 winner", () => {
    const state = playRound(afterGame1(), [1, 1, 2, 3, 3]);
    const medalEntries = state.log.filter((e) => e.game === "game2" && e.body.type === "medals");
    expect(medalEntries).toHaveLength(0);
    expect(state.medals).toEqual([1, 0, 0, 0, 0]);
  });
});

describe("Game 2 discussions and handover", () => {
  it("opens the post-round discussion after a resolved round, with gifts and done allowed", () => {
    const state = submitNumbers(afterGame1(), [1, 1, 2, 3, 3]);
    expect(getPendingRequest(state)).toMatchObject({
      seat: 0,
      round: 1,
      context: "post-round",
      turnLimit: 10,
    });
    expect(getPendingRequest(state)?.allow).toMatchObject({
      message: true,
      submit: null,
      gifts: true,
      done: true,
      medalGifts: false,
    });
  });

  it("hands over to Game 3 after round 3, which opens its round 1 with the start balances", () => {
    let state = afterGame1();
    state = playRound(state, [3, 3, 3, 3, 3]);
    state = playRound(state, [3, 3, 3, 3, 3]);
    state = playRound(state, [3, 3, 3, 3, 3]);
    expect(state.games.game2.map((round) => round.resolved)).toEqual([true, true, true]);
    expect(state.phase).toMatchObject({ game: "game3", round: 1 });
    expect(getPendingRequest(state)).toMatchObject({
      game: "game3",
      seat: 0,
      context: "pre-choice",
    });
    expect(state.segmentStartBalances.game3).toEqual(state.balances);
    const phase = state.log.find(
      (e) => e.body.type === "gm" && e.body.tag === "phase" && e.game === "game3",
    );
    expect(phase?.body).toMatchObject({ text: expect.stringContaining("begins") });
  });
});
