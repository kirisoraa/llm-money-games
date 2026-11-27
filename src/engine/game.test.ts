import { describe, expect, it } from "vitest";
import { createConfig } from "./config.js";
import { applyTurn, createGame, getPendingRequest } from "./game.js";
import { canSee } from "./log.js";
import { SEATS, type Seat } from "./seats.js";
import { validateTickets } from "./rules/game1.js";
import type { DiscussionLimits, GameState, LogEntry, TurnReply } from "./types.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];

function newGame(limits: Partial<DiscussionLimits> = {}, seed = "game-tests"): GameState {
  return createGame(createConfig({ seed, playerNames: NAMES, limits }));
}

/** Applies a reply that must be accepted. */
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

function viewersOf(entry: LogEntry): Seat[] {
  return SEATS.filter((seat) => canSee(entry, seat));
}

describe("createGame", () => {
  it("starts from zero balances and medals, the briefcase and a public rules entry", () => {
    const state = newGame();
    expect(state.version).toBe(1);
    expect(state.step).toBe(0);
    expect(state.balances).toEqual([0, 0, 0, 0, 0]);
    expect(state.medals).toEqual([0, 0, 0, 0, 0]);
    expect(state.briefcase).toBe(500000);
    expect(state.finished).toBe(false);
    expect(state.log[0]?.body).toMatchObject({ type: "gm", tag: "rules" });
    expect(state.log[0]?.audience).toEqual({ kind: "public" });
  });

  it("states the briefcase, the Game 4 raise and the money gift windows in the general rules", () => {
    const first = newGame().log[0]?.body;
    if (first?.type !== "gm") {
      throw new Error("The first log entry is not a gm entry.");
    }
    expect(first.text).toContain("The briefcase holds $5,000.00.");
    expect(first.text).toContain("Game 4 can raise it to $6,000.00");
    expect(first.text).toContain(
      "the player with the most medals after the medal trading window controls it",
    );
    expect(first.text).toContain(
      "Money gifts are allowed only in the post-round discussions, the medal trading window and the final discussion after Game 5.",
    );
    expect(first.text).not.toContain("post-round and final discussions");
  });

  it("opens Game 1 round 1 for seat 1 with the request fields", () => {
    expect(getPendingRequest(newGame())).toEqual({
      seat: 0,
      game: "game1",
      round: 1,
      context: "pre-choice",
      allow: {
        message: true,
        submit: { kind: "tickets", min: 0, max: 20 },
        gifts: false,
        medalGifts: false,
        done: false,
        draftSplit: false,
        proposal: false,
        takeCar: false,
      },
      turnsUsed: 0,
      turnLimit: 10,
    });
  });

  it("throws an Error that lists every setup problem", () => {
    const config = createConfig({ seed: "bad", playerNames: ["Ann", "ann", "Cy", "Dee"] });
    expect(() => createGame(config)).toThrow(/exactly 5 player names/);
    expect(() => createGame(config)).toThrow(/repeats the name "ann"/);
  });

  it("does not share the setup object with the caller", () => {
    const config = createConfig({ seed: "copy", playerNames: NAMES });
    const state = createGame(config);
    config.playerNames[0] = "Changed";
    expect(state.config.playerNames[0]).toBe("Ann");
  });
});

describe("Game 1 acceptance", () => {
  it("pays seat 1 $100, $300 and $500 and one medal for tickets [1,0,0,0,0]", () => {
    let state = newGame();
    state = playRound(state, [1, 0, 0, 0, 0]);
    expect(state.balances[0]).toBe(10000);
    state = playRound(state, [1, 0, 0, 0, 0]);
    expect(state.balances[0]).toBe(40000);
    state = playRound(state, [1, 0, 0, 0, 0]);
    expect(state.balances[0]).toBe(90000);
    expect(state.medals).toEqual([1, 0, 0, 0, 0]);
    expect(state.phase).toMatchObject({ game: "game2", round: 1 });
    expect(getPendingRequest(state)).toMatchObject({ game: "game2", round: 1, seat: 0 });
  });

  it("gives no medal when round 3 has no tickets, and says publicly that nobody won it", () => {
    let state = newGame();
    state = playRound(state, [1, 0, 0, 0, 0]);
    state = playRound(state, [1, 0, 0, 0, 0]);
    state = playRound(state, [0, 0, 0, 0, 0]);
    expect(state.medals).toEqual([0, 0, 0, 0, 0]);
    const result = state.log.find((e) => e.body.type === "gm" && e.body.tag === "result");
    expect(result?.audience).toEqual({ kind: "public" });
    expect(result?.body).toMatchObject({
      text: expect.stringContaining("Nobody won the medal"),
    });
    expect(state.log.some((e) => e.body.type === "medals")).toBe(false);
  });

  it("rejects tickets of 21 with the reason from validateTickets, and leaves the state as it was", () => {
    const state = newGame();
    const before = structuredClone(state);
    const result = applyTurn(state, 0, { submit: { kind: "tickets", tickets: 21 } });
    expect(result).toEqual({ ok: false, error: validateTickets(21, 20) });
    expect(state).toEqual(before);
  });
});

describe("applyTurn", () => {
  it("rejects a gift in a pre-choice context, and the input state equals its copy from before", () => {
    const state = newGame();
    const before = structuredClone(state);
    const result = applyTurn(state, 0, {
      message: "Hello",
      gifts: [{ to: 1, amount: 100 }],
    });
    expect(result).toEqual({
      ok: false,
      error: 'The field "gifts" is not allowed in the pre-choice context.',
    });
    expect(state).toEqual(before);
  });

  it("rejects a reply from a seat that is not the current speaker", () => {
    const state = newGame();
    const result = applyTurn(state, 1, { submit: { kind: "tickets", tickets: 1 } });
    expect(result).toEqual({
      ok: false,
      error: "Seat 2 cannot reply now; Seat 1 is the current speaker.",
    });
  });

  it("rejects a seat value that is not a seat", () => {
    const result = applyTurn(newGame(), 7 as Seat, {});
    expect(result.ok).toBe(false);
  });

  it("does not change the input state on success, and counts one step", () => {
    const state = newGame();
    const before = structuredClone(state);
    const result = applyTurn(state, 0, { message: "Hi", submit: { kind: "tickets", tickets: 2 } });
    expect(state).toEqual(before);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.step).toBe(1);
      expect(result.state.log.length).toBeGreaterThan(state.log.length);
    }
  });

  it("refuses a reply when no seat is waiting", () => {
    const state = { ...newGame(), finished: true };
    expect(applyTurn(state, 0, {})).toEqual({
      ok: false,
      error: "No seat is waiting for a reply.",
    });
  });

  it("asks a forced choice first when preChoice is 0, and rejects a message in it", () => {
    const state = newGame({ preChoice: 0 });
    expect(getPendingRequest(state)).toMatchObject({ seat: 0, context: "forced-choice" });
    const rejected = applyTurn(state, 0, {
      message: "Hello",
      submit: { kind: "tickets", tickets: 1 },
    });
    expect(rejected).toEqual({
      ok: false,
      error: 'The field "message" is not allowed in the forced-choice context.',
    });
    const accepted = applyTurn(state, 0, { submit: { kind: "tickets", tickets: 1 } });
    expect(accepted.ok).toBe(true);
  });

  it("requires a submit in a forced choice", () => {
    const state = newGame({ preChoice: 0 });
    expect(applyTurn(state, 0, {})).toEqual({
      ok: false,
      error: 'The field "submit" is required in the forced-choice context.',
    });
  });
});

describe("post-round gifts", () => {
  /** Round 1 with seat 1 holding the only ticket, so seat 1 is paid $100.00. */
  function afterRoundOne(): GameState {
    return submitAll(newGame(), [1, 0, 0, 0, 0]);
  }

  it("moves $50.00 from the round 1 winner to seat 3, and logs a public gift", () => {
    const state = afterRoundOne();
    const next = must(state, 0, { gifts: [{ to: 2, amount: 5000 }] });
    expect(next.balances).toEqual([5000, 0, 5000, 0, 0]);
    const gift = next.log.find((e) => e.body.type === "money" && e.body.reason === "gift");
    expect(gift?.audience).toEqual({ kind: "public" });
    expect(gift?.body).toEqual({ type: "money", from: 0, to: 2, amount: 5000, reason: "gift" });
  });

  it("rejects a gift larger than the balance", () => {
    const state = afterRoundOne();
    const result = applyTurn(state, 0, { gifts: [{ to: 2, amount: 10001 }] });
    expect(result).toEqual({
      ok: false,
      error: "Gifts total more than the $100.00 the giver holds.",
    });
  });

  it("keeps the gift and the turn in the same reply, and moves to the next speaker", () => {
    const state = afterRoundOne();
    const next = must(state, 0, {
      message: "Thanks all",
      gifts: [{ to: 1, amount: 100 }],
      done: true,
    });
    expect(next.balances[0]).toBe(9900);
    expect(getPendingRequest(next)).toMatchObject({ seat: 1, context: "post-round" });
  });
});

describe("replays", () => {
  /** Plays rounds 1 and 2, and stops when round 3 is open. */
  function playToRoundThree(seed: string): GameState {
    let state = newGame({}, seed);
    state = playRound(state, [3, 5, 0, 2, 7]);
    state = playRound(state, [0, 0, 4, 0, 1]);
    return state;
  }

  it("gives deep-equal states for the same seed and the same replies", () => {
    expect(playToRoundThree("same-seed")).toEqual(playToRoundThree("same-seed"));
    const full = (seed: string) => playRound(playToRoundThree(seed), [2, 2, 2, 2, 2]);
    expect(full("same-seed")).toEqual(full("same-seed"));
  });

  it("uses the seed, so another seed can draw another winner", () => {
    const winners = (seed: string) =>
      playToRoundThree(seed).games.game1.map((round) => round.winner);
    const seeds = ["a", "b", "c", "d", "e", "f"];
    const distinct = new Set(seeds.map((seed) => JSON.stringify(winners(seed))));
    expect(distinct.size).toBeGreaterThan(1);
  });

  it("keeps the random state inside the saved state, so a copy continues the same way", () => {
    const state = playToRoundThree("resume");
    const copy = structuredClone(state);
    const a = submitAll(state, [1, 1, 1, 1, 1]);
    const b = submitAll(copy, [1, 1, 1, 1, 1]);
    expect(a).toEqual(b);
    expect(a.games.game1[2]?.winner).toEqual(b.games.game1[2]?.winner);
  });
});

describe("visibility of the Game 1 result", () => {
  it("lets only the winner see the private result and the prize payment", () => {
    const state = submitAll(newGame(), [2, 0, 1, 0, 0]);
    const winner = state.games.game1[0]?.winner as Seat;
    const payment = state.log.find((e) => e.body.type === "money" && e.body.reason === "prize");
    const result = state.log.find(
      (e) =>
        e.body.type === "gm" && e.body.tag === "private-result" && viewersOf(e).includes(winner),
    );
    expect(viewersOf(payment as LogEntry)).toEqual([winner]);
    expect(viewersOf(result as LogEntry)).toEqual([winner]);
  });
});
