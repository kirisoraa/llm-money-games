import { describe, expect, it } from "vitest";
import { createConfig } from "../config.js";
import { applyTurn, createGame, getPendingRequest } from "../game.js";
import { canSee } from "../log.js";
import type { Cents } from "../money.js";
import { SEATS, type Seat } from "../seats.js";
import type { DiscussionLimits, GameState, LogEntry, TurnReply } from "../types.js";
import { allowFor } from "./reply.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];
const STAKE = 10000;

function newGame(limits: Partial<DiscussionLimits> = {}): GameState {
  return createGame(createConfig({ seed: "market-tests", playerNames: NAMES, limits }));
}

/** Applies a reply that must be accepted. */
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

/**
 * Plays Games 1 to 3 so that Game 4 round 1 is open. Nobody wins a prize or a medal in them,
 * and every stack is banked at $100.00, so every seat starts Game 4 with $100.00.
 */
function afterGame3(limits: Partial<DiscussionLimits> = {}): GameState {
  let state = newGame(limits);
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

/** Every seat picks the same card, which is a clash, so nobody is paid. Then post-round closes. */
function playClashRound(state: GameState): GameState {
  let s = state;
  for (const seat of SEATS) {
    s = must(s, seat, { submit: { kind: "prize", prizeId: "D" } });
  }
  return finishPostRound(s);
}

/** Game 4 is over and the medal trading window is open with every balance at $100.00. */
function inMarket(limits: Partial<DiscussionLimits> = {}): GameState {
  let state = afterGame3(limits);
  for (let round = 1; round <= 3; round++) {
    state = playClashRound(state);
  }
  return state;
}

function withBalances(state: GameState, balances: Cents[]): GameState {
  return { ...state, balances };
}

function withMedals(state: GameState, medals: number[]): GameState {
  return { ...state, medals };
}

/** The gm entries of one game with a given tag. */
function gmEntries(state: GameState, game: string, tag: string): LogEntry[] {
  return state.log.filter(
    (entry) => entry.game === game && entry.body.type === "gm" && entry.body.tag === tag,
  );
}

function textOf(entry: LogEntry | undefined): string {
  if (entry?.body.type !== "gm") {
    throw new Error("Expected a gm entry.");
  }
  return entry.body.text;
}

/**
 * Every seat still to speak declares done, in turn order, so the window closes. It stops when
 * the window is over, so Game 5 is left as it opened.
 */
function closeWindow(state: GameState): GameState {
  let s = state;
  let pending = getPendingRequest(s);
  while (pending !== null && pending.game === "market") {
    s = must(s, pending.seat, { done: true });
    pending = getPendingRequest(s);
  }
  return s;
}

describe("the medal trading window opens", () => {
  it("posts public market rules and asks seat 1 for a reply in the market context", () => {
    const state = inMarket();
    expect(state.phase).toMatchObject({
      game: "market",
      round: null,
      discussion: { kind: "market" },
    });
    const rules = gmEntries(state, "market", "rules");
    expect(rules).toHaveLength(1);
    expect(rules[0]?.audience).toEqual({ kind: "public" });
    expect(textOf(rules[0])).toContain("Medal trading window.");
    expect(textOf(rules[0])).toContain(
      "The window ends when every player is done or the limit of 15 turns is reached.",
    );
    expect(getPendingRequest(state)).toEqual({
      seat: 0,
      game: "market",
      round: null,
      context: "market",
      allow: {
        message: true,
        submit: null,
        gifts: true,
        medalGifts: true,
        done: true,
        draftSplit: false,
        proposal: false,
        takeCar: false,
      },
      turnsUsed: 0,
      turnLimit: 15,
    });
  });

  it("records the balances at the start of the window", () => {
    const state = inMarket();
    expect(state.segmentStartBalances.market).toEqual(state.balances);
  });

  it("allows medal gifts in the market context only", () => {
    expect(allowFor("market", null).medalGifts).toBe(true);
    expect(allowFor("post-round", null).medalGifts).toBe(false);
    expect(allowFor("final", null).medalGifts).toBe(false);
  });
});

describe("medal gifts in the window", () => {
  it("moves one medal from a seat with 2 medals and logs a public medals entry with reason gift", () => {
    const state = withMedals(inMarket(), [2, 0, 0, 0, 0]);
    const next = must(state, 0, { medalGifts: [{ to: 1, count: 1 }] });
    expect(next.medals).toEqual([1, 1, 0, 0, 0]);
    const entry = next.log[next.log.length - 1];
    expect(entry?.audience).toEqual({ kind: "public" });
    expect(entry?.body).toEqual({ type: "medals", from: 0, to: 1, count: 1, reason: "gift" });
    expect(getPendingRequest(next)?.seat).toBe(1);
  });

  it("rejects a medal gift above the medals the giver holds, and leaves the state as it was", () => {
    const state = withMedals(inMarket(), [1, 0, 0, 0, 0]);
    const result = applyTurn(state, 0, { medalGifts: [{ to: 1, count: 2 }] });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Medal gifts total more than");
    }
    expect(state.medals).toEqual([1, 0, 0, 0, 0]);
  });

  it("rejects a medal gift to the giver's own seat and a medal gift with a zero count", () => {
    const state = withMedals(inMarket(), [2, 0, 0, 0, 0]);
    expect(applyTurn(state, 0, { medalGifts: [{ to: 0, count: 1 }] }).ok).toBe(false);
    expect(applyTurn(state, 0, { medalGifts: [{ to: 1, count: 0 }] }).ok).toBe(false);
  });

  it("rejects a medal gift in a Game 4 post-round discussion, and names the context", () => {
    let state = afterGame3();
    for (const seat of SEATS) {
      state = must(state, seat, { submit: { kind: "prize", prizeId: "D" } });
    }
    expect(state.phase).toMatchObject({ game: "game4", discussion: { kind: "post-round" } });
    state = withMedals(state, [2, 0, 0, 0, 0]);
    const result = applyTurn(state, 0, { medalGifts: [{ to: 1, count: 1 }] });
    expect(result).toEqual({
      ok: false,
      error: 'The field "medalGifts" is not allowed in the post-round context.',
    });
  });

  it("checks money and medal gifts as one reply, so one bad part rejects the whole reply", () => {
    const state = withMedals(inMarket(), [2, 0, 0, 0, 0]);
    const result = applyTurn(state, 0, {
      gifts: [{ to: 1, amount: STAKE * 3 }],
      medalGifts: [{ to: 1, count: 1 }],
    });
    expect(result.ok).toBe(false);
    expect(state.medals).toEqual([2, 0, 0, 0, 0]);
    expect(state.balances).toEqual([STAKE, STAKE, STAKE, STAKE, STAKE]);
  });

  it("accepts money and medal gifts in the same reply and logs both as public gifts", () => {
    const state = withMedals(inMarket(), [2, 0, 0, 0, 0]);
    const next = must(state, 0, {
      gifts: [{ to: 1, amount: 2000 }],
      medalGifts: [{ to: 1, count: 1 }],
    });
    expect(next.balances).toEqual([8000, 12000, STAKE, STAKE, STAKE]);
    expect(next.medals).toEqual([1, 1, 0, 0, 0]);
    const added = next.log.slice(state.log.length);
    const gifts = added.filter(
      (entry) => entry.body.type === "money" || entry.body.type === "medals",
    );
    expect(gifts.map((entry) => entry.body)).toEqual([
      { type: "money", from: 0, to: 1, amount: 2000, reason: "gift" },
      { type: "medals", from: 0, to: 1, count: 1, reason: "gift" },
    ]);
    for (const entry of gifts) {
      expect(canSee(entry, "spectator")).toBe(true);
      expect(entry.audience).toEqual({ kind: "public" });
    }
  });

  it("rejects a submit in the window, because it takes none", () => {
    const state = inMarket();
    expect(applyTurn(state, 0, { submit: { kind: "prize", prizeId: "A" } })).toEqual({
      ok: false,
      error: 'The field "submit" is not allowed in the market context.',
    });
  });
});

describe("closing the window", () => {
  it("closes when all five players declare done before the limit, then hands over to Game 5", () => {
    const state = closeWindow(inMarket());
    expect(state.phase).toMatchObject({
      game: "game5",
      round: null,
      discussion: { kind: "negotiation" },
    });
    expect(getPendingRequest(state)).toMatchObject({
      seat: 0,
      game: "game5",
      context: "negotiation",
    });
    expect(state.segmentStartBalances.game5).toEqual(state.balances);
    expect(state.games.briefcaseAward).not.toBeNull();
  });

  it("closes at the market limit even when players are not done, and Game 5 opens", () => {
    let state = inMarket({ market: 2 });
    state = must(state, 0, { message: "hello" });
    expect(state.phase.game).toBe("market");
    state = must(state, 1, { message: "hi" });
    expect(state.phase.game).toBe("game5");
    expect(getPendingRequest(state)).toMatchObject({ seat: 0, context: "negotiation" });
  });

  it("closes at once with a market limit of 0, and Game 5 opens its first negotiation", () => {
    const state = inMarket({ market: 0 });
    expect(state.phase).toMatchObject({ game: "game5", discussion: { kind: "negotiation" } });
    expect(getPendingRequest(state)).toMatchObject({ seat: 0, context: "negotiation" });
    expect(state.games.briefcaseAward).not.toBeNull();
  });
});

describe("the briefcase award", () => {
  it("makes seat 2 the holder for medals [2,2,1,0,0] and balances [$100,$300,$0,$0,$0], with an adaptation entry", () => {
    const state = withBalances(withMedals(inMarket(), [2, 2, 1, 0, 0]), [10000, 30000, 0, 0, 0]);
    const rngBefore = [...state.rng];
    const closed = closeWindow(state);
    const award = closed.games.briefcaseAward;
    expect(award).toMatchObject({
      holder: 1,
      medals: [2, 2, 1, 0, 0],
      tiedOnMedals: [0, 1],
      tiedOnMoney: [],
      usedDraw: false,
    });
    expect(closed.rng).toEqual(rngBefore);
    const adaptations = gmEntries(closed, "market", "adaptation");
    expect(adaptations).toHaveLength(1);
    expect(adaptations[0]?.audience).toEqual({ kind: "public" });
    expect(textOf(adaptations[0])).toContain("Adaptation");
    expect(textOf(adaptations[0])).toContain("Seat 1 and Seat 2 tied on medals");
    expect(textOf(adaptations[0])).not.toContain("random draw");
    const results = gmEntries(closed, "market", "result");
    expect(textOf(results[0])).toContain("Seat 2 holds the briefcase.");
    expect(textOf(results[0])).toContain(
      "Seat 1 has 2 medals, Seat 2 has 2 medals, Seat 3 has 1 medal",
    );
  });

  it("posts no adaptation entry when the medals alone decide the holder", () => {
    const closed = closeWindow(
      withBalances(withMedals(inMarket(), [3, 1, 0, 0, 0]), [0, 0, 0, 0, 0]),
    );
    expect(closed.games.briefcaseAward).toMatchObject({
      holder: 0,
      tiedOnMedals: [],
      usedDraw: false,
    });
    expect(gmEntries(closed, "market", "adaptation")).toHaveLength(0);
  });

  it("uses the seeded draw when medals and banked money both tie, and says so in an adaptation entry", () => {
    const state = withBalances(withMedals(inMarket(), [2, 2, 0, 0, 0]), [5000, 5000, 0, 0, 0]);
    const closed = closeWindow(state);
    const award = closed.games.briefcaseAward;
    expect(award?.usedDraw).toBe(true);
    expect([0, 1]).toContain(award?.holder);
    expect(award?.tiedOnMoney).toEqual([0, 1]);
    expect(closed.rng).not.toEqual(state.rng);
    const adaptations = gmEntries(closed, "market", "adaptation");
    expect(adaptations).toHaveLength(1);
    expect(textOf(adaptations[0])).toContain("seeded random draw");
  });

  it("names only the money-tied seats as tied on banked money when money is a subset of the medal tie", () => {
    // Seats 1, 2 and 3 tie on medals. Seats 2 and 3 tie on the highest banked money, so seat 1 is out.
    const state = withBalances(withMedals(inMarket(), [1, 1, 1, 0, 0]), [5000, 8000, 8000, 0, 0]);
    const closed = closeWindow(state);
    const award = closed.games.briefcaseAward;
    expect(award).toMatchObject({
      medals: [1, 1, 1, 0, 0],
      tiedOnMedals: [0, 1, 2],
      tiedOnMoney: [1, 2],
      usedDraw: true,
    });
    expect([1, 2]).toContain(award?.holder);
    const adaptations = gmEntries(closed, "market", "adaptation");
    expect(adaptations).toHaveLength(1);
    expect(adaptations[0]?.audience).toEqual({ kind: "public" });
    const text = textOf(adaptations[0]);
    expect(text).toBe(
      "Adaptation: Seat 1, Seat 2 and Seat 3 tied on medals. Seat 2 and Seat 3 tied on banked money, so a seeded random draw between them decided the holder of the briefcase.",
    );
    expect(text).not.toContain("Seat 1 and");
    expect(text).not.toContain("$");
  });

  it("says the holder had the most banked money among the medal-tied seats when money decides alone", () => {
    // Seats 1, 2 and 3 tie on medals. Seat 2 has the most banked money of them, so money decides.
    const state = withBalances(withMedals(inMarket(), [1, 1, 1, 0, 0]), [5000, 9000, 8000, 0, 0]);
    const closed = closeWindow(state);
    expect(closed.games.briefcaseAward).toMatchObject({
      holder: 1,
      tiedOnMedals: [0, 1, 2],
      tiedOnMoney: [],
      usedDraw: false,
    });
    const adaptations = gmEntries(closed, "market", "adaptation");
    expect(adaptations).toHaveLength(1);
    const text = textOf(adaptations[0]);
    expect(text).toBe(
      "Adaptation: Seat 1, Seat 2 and Seat 3 tied on medals, and Seat 2 had the most banked money among them, so Seat 2 holds the briefcase.",
    );
    expect(text).not.toContain("random draw");
    expect(text).not.toContain("$");
  });

  it("awards the briefcase on the medals held when the window closes, after medal gifts", () => {
    const state = withBalances(withMedals(inMarket(), [2, 1, 0, 0, 0]), [0, 0, 0, 0, 0]);
    const moved = must(state, 0, { medalGifts: [{ to: 1, count: 1 }] });
    const closed = closeWindow(moved);
    expect(closed.medals).toEqual([1, 2, 0, 0, 0]);
    expect(closed.games.briefcaseAward?.holder).toBe(1);
  });
});
