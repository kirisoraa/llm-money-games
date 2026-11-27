import { describe, expect, it } from "vitest";
import { createConfig } from "../config.js";
import { applyTurn, createGame, getPendingRequest } from "../game.js";
import { canSee } from "../log.js";
import { SEATS, type Seat } from "../seats.js";
import type { DiscussionLimits, GameState, LogEntry, TurnReply } from "../types.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];

function newGame(limits: Partial<DiscussionLimits> = {}): GameState {
  return createGame(createConfig({ seed: "game1-tests", playerNames: NAMES, limits }));
}

function must(state: GameState, seat: Seat, reply: TurnReply): GameState {
  const result = applyTurn(state, seat, reply);
  if (!result.ok) {
    throw new Error(`Seat ${seat + 1} was rejected: ${result.error}`);
  }
  return result.state;
}

function submitAll(state: GameState, tickets: readonly number[]): GameState {
  let s = state;
  for (const seat of SEATS) {
    s = must(s, seat, { submit: { kind: "tickets", tickets: tickets[seat] ?? 0 } });
  }
  return s;
}

function finishPostRound(state: GameState): GameState {
  let s = state;
  for (const seat of SEATS) {
    s = must(s, seat, { done: true });
  }
  return s;
}

function playRound(state: GameState, tickets: readonly number[]): GameState {
  return finishPostRound(submitAll(state, tickets));
}

/** The log entries of one game and round with a given gm tag. */
function gmEntries(state: GameState, round: number, tag: string): LogEntry[] {
  return state.log.filter(
    (entry) => entry.round === round && entry.body.type === "gm" && entry.body.tag === tag,
  );
}

/** The seats that can see an entry, as seat numbers from 0 to 4. */
function viewersOf(entry: LogEntry): Seat[] {
  return SEATS.filter((seat) => canSee(entry, seat));
}

describe("Game 1 rounds and the draw", () => {
  it("opens round 1 with a rules entry and a pre-choice discussion for all five seats", () => {
    const state = newGame();
    const rules = gmEntries(state, 1, "rules");
    expect(rules).toHaveLength(1);
    expect(rules[0]?.audience).toEqual({ kind: "public" });
    expect(getPendingRequest(state)).toMatchObject({
      game: "game1",
      round: 1,
      context: "pre-choice",
      seat: 0,
      turnsUsed: 0,
      turnLimit: 10,
    });
    expect(state.segmentStartBalances.game1).toEqual([0, 0, 0, 0, 0]);
  });

  it("keeps a seat that has submitted out of the pre-choice queue", () => {
    let state = newGame();
    state = must(state, 0, { submit: { kind: "tickets", tickets: 3 } });
    expect(getPendingRequest(state)).toMatchObject({ seat: 1, context: "pre-choice" });
    expect(state.games.game1[0]?.tickets).toEqual([3, null, null, null, null]);
    expect(state.games.game1[0]?.resolved).toBe(false);
  });

  it("does not resolve the draw until every seat has submitted", () => {
    let state = newGame();
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      state = must(state, seat, { submit: { kind: "tickets", tickets: 1 } });
    }
    expect(getPendingRequest(state)).toMatchObject({ seat: 4, context: "pre-choice" });
    expect(state.games.game1[0]?.resolved).toBe(false);
    expect(gmEntries(state, 1, "reveal")).toHaveLength(0);
  });

  it("records the round with the draw and the floor of the prize divided by T", () => {
    const state = submitAll(newGame(), [2, 0, 1, 0, 0]);
    const round = state.games.game1[0];
    expect(round).toMatchObject({ round: 1, tickets: [2, 0, 1, 0, 0], total: 3, resolved: true });
    expect(round?.winner).not.toBeNull();
    // $100.00 is 10000 cents, and 10000 / 3 rounds down to 3333.
    expect(round?.prize).toBe(3333);
    expect(state.rng).not.toEqual(newGame().rng);
  });

  it("reveals the tickets to the spectator only", () => {
    const state = submitAll(newGame(), [2, 0, 1, 0, 0]);
    const reveal = gmEntries(state, 1, "reveal");
    expect(reveal).toHaveLength(1);
    expect(reveal[0]?.audience).toEqual({ kind: "spectator" });
    expect(reveal[0]?.body).toMatchObject({
      type: "gm",
      text: expect.stringContaining("Seat 1 2, Seat 2 0, Seat 3 1"),
    });
    expect(viewersOf(reveal[0] as LogEntry)).toEqual([]);
  });

  it("tells only the winner the total and the prize, and pays only the winner", () => {
    const state = submitAll(newGame(), [2, 0, 1, 0, 0]);
    const winner = state.games.game1[0]?.winner as Seat;
    const privateResults = gmEntries(state, 1, "private-result");
    expect(privateResults).toHaveLength(5);
    for (const seat of SEATS) {
      const entry = privateResults.find(
        (e) => e.audience.kind === "seats" && e.audience.seats[0] === seat,
      );
      expect(entry).toBeDefined();
      expect(viewersOf(entry as LogEntry)).toEqual([seat]);
    }
    const winnerEntry = privateResults.find((e) => viewersOf(e).includes(winner));
    expect(winnerEntry?.body).toMatchObject({
      text: expect.stringContaining("T is 3, and your prize is $33.33"),
    });
    const payment = state.log.find((e) => e.body.type === "money" && e.body.reason === "prize");
    expect(payment?.body).toMatchObject({ from: "game", to: winner, amount: 3333 });
    expect(viewersOf(payment as LogEntry)).toEqual([winner]);
  });

  it("tells every seat that its box is empty when nobody entered tickets", () => {
    const state = submitAll(newGame(), [0, 0, 0, 0, 0]);
    expect(state.games.game1[0]).toMatchObject({
      total: 0,
      winner: null,
      prize: 0,
      resolved: true,
    });
    const privateResults = gmEntries(state, 1, "private-result");
    expect(privateResults).toHaveLength(5);
    for (const entry of privateResults) {
      expect(entry.body).toMatchObject({ text: expect.stringContaining("box is empty") });
      expect(viewersOf(entry)).toHaveLength(1);
    }
    expect(state.log.some((e) => e.body.type === "money")).toBe(false);
  });

  it("gives a losing seat the same private text whether T is 0 or another seat won", () => {
    const nobodyEntered = submitAll(newGame(), [0, 0, 0, 0, 0]);
    const seatOneWon = submitAll(newGame(), [1, 0, 0, 0, 0]);
    expect(nobodyEntered.games.game1[0]?.winner).toBeNull();
    expect(seatOneWon.games.game1[0]?.winner).toBe(0);

    /** The private result text that one seat sees in round 1. */
    const privateTextOf = (state: GameState, seat: Seat): string => {
      const entry = gmEntries(state, 1, "private-result").find((e) => viewersOf(e).includes(seat));
      if (entry === undefined || entry.body.type !== "gm") {
        throw new Error(`Seat ${seat + 1} has no private result in round 1.`);
      }
      return entry.body.text;
    };

    for (const seat of [1, 2, 3, 4] as const) {
      const text = privateTextOf(seatOneWon, seat);
      expect(text).toBe("Your box is empty. You did not win round 1.");
      expect(privateTextOf(nobodyEntered, seat)).toBe(text);
    }
  });
});

describe("Game 1 round 3 medal", () => {
  it("names the medal winner in public and awards the medal publicly", () => {
    let state = newGame();
    state = playRound(state, [0, 0, 0, 0, 0]);
    state = playRound(state, [0, 0, 0, 0, 0]);
    state = submitAll(state, [0, 0, 0, 0, 5]);
    const results = gmEntries(state, 3, "result");
    expect(results).toHaveLength(1);
    expect(results[0]?.audience).toEqual({ kind: "public" });
    expect(results[0]?.body).toMatchObject({ text: "Seat 5 wins the medal." });
    const medal = state.log.find((e) => e.body.type === "medals");
    expect(medal?.audience).toEqual({ kind: "public" });
    expect(medal?.body).toMatchObject({ from: "game", to: 4, count: 1, reason: "prize" });
    expect(state.medals).toEqual([0, 0, 0, 0, 1]);
  });

  it("posts no result for rounds 1 and 2, so their winners stay secret", () => {
    const state = playRound(newGame(), [1, 0, 0, 0, 0]);
    expect(gmEntries(state, 1, "result")).toHaveLength(0);
  });
});

describe("Game 1 discussions", () => {
  it("opens the post-round discussion after the result, with done and gifts allowed", () => {
    const state = submitAll(newGame(), [1, 0, 0, 0, 0]);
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

  it("logs the submission privately and the submitted notice publicly", () => {
    const state = must(newGame(), 0, { submit: { kind: "tickets", tickets: 4 } });
    const choice = state.log.find((e) => e.body.type === "choice");
    expect(choice?.body).toMatchObject({ seat: 0, choice: { kind: "tickets", tickets: 4 } });
    expect(viewersOf(choice as LogEntry)).toEqual([0]);
    const notice = state.log.find((e) => e.body.type === "submitted");
    expect(notice?.body).toEqual({ type: "submitted", seat: 0 });
    expect(notice?.audience).toEqual({ kind: "public" });
  });

  it("makes a message public in the pre-choice discussion", () => {
    const state = must(newGame(), 0, { message: "I will play 1 ticket." });
    const message = state.log.find((e) => e.body.type === "message");
    expect(message?.body).toEqual({ type: "message", seat: 0, text: "I will play 1 ticket." });
    expect(message?.audience).toEqual({ kind: "public" });
    expect(getPendingRequest(state)?.seat).toBe(1);
  });

  it("forces the choice of the unfinished seats once the preChoice limit is reached", () => {
    let state = newGame({ preChoice: 2 });
    state = must(state, 0, {});
    state = must(state, 1, {});
    expect(getPendingRequest(state)).toMatchObject({
      seat: 0,
      context: "forced-choice",
      turnsUsed: 2,
      turnLimit: 2,
    });
    state = submitAll(state, [1, 1, 1, 1, 1]);
    expect(state.games.game1[0]).toMatchObject({ tickets: [1, 1, 1, 1, 1], resolved: true });
    expect(getPendingRequest(state)?.context).toBe("post-round");
  });

  it("moves straight on to the next round when postRound is 0", () => {
    const state = submitAll(newGame({ postRound: 0 }), [1, 0, 0, 0, 0]);
    expect(getPendingRequest(state)).toMatchObject({ round: 2, context: "pre-choice", seat: 0 });
    expect(gmEntries(state, 2, "rules")).toHaveLength(1);
  });

  it("posts the rules of each round with that round's prize", () => {
    let state = playRound(newGame(), [0, 0, 0, 0, 0]);
    state = playRound(state, [0, 0, 0, 0, 0]);
    const rules = [1, 2, 3].map((round) => gmEntries(state, round, "rules")[0]?.body);
    expect(rules).toEqual([
      expect.objectContaining({ text: expect.stringContaining("This round's prize is $100.00.") }),
      expect.objectContaining({ text: expect.stringContaining("This round's prize is $300.00.") }),
      expect.objectContaining({ text: expect.stringContaining("This round's prize is $500.00.") }),
    ]);
  });

  it("hands over to Game 2 round 1 after round 3, with its pre-choice open and the start balances", () => {
    let state = newGame();
    state = playRound(state, [1, 0, 0, 0, 0]);
    state = playRound(state, [1, 0, 0, 0, 0]);
    state = playRound(state, [1, 0, 0, 0, 0]);
    expect(state.games.game1.map((round) => round.resolved)).toEqual([true, true, true]);
    expect(state.phase).toMatchObject({ game: "game2", round: 1 });
    expect(getPendingRequest(state)).toMatchObject({
      game: "game2",
      round: 1,
      context: "pre-choice",
      seat: 0,
    });
    expect(state.segmentStartBalances.game2).toEqual(state.balances);
    const phase = state.log.find(
      (e) => e.body.type === "gm" && e.body.tag === "phase" && e.game === "game2",
    );
    expect(phase?.audience).toEqual({ kind: "public" });
    expect(phase?.body).toMatchObject({ text: expect.stringContaining("begins") });
  });
});
