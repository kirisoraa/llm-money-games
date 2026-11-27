import { describe, expect, it } from "vitest";
import { createConfig } from "../config.js";
import { applyTurn, createGame, getPendingRequest } from "../game.js";
import { canSee } from "../log.js";
import type { Cents } from "../money.js";
import { SEATS, type Seat } from "../seats.js";
import type { DiscussionLimits, GameState, LogEntry, TurnReply } from "../types.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];
const STAKE = 10000;
const BRIEFCASE = 500000;

function newGame(limits: Partial<DiscussionLimits> = {}): GameState {
  return createGame(createConfig({ seed: "game4-tests", playerNames: NAMES, limits }));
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
function afterGame3(): GameState {
  let state = newGame();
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

/** Every seat picks the card id at its index, and the post-round discussion stays open. */
function pickAll(state: GameState, picks: readonly string[]): GameState {
  let s = state;
  for (const seat of SEATS) {
    s = must(s, seat, { submit: { kind: "prize", prizeId: picks[seat] ?? "" } });
  }
  return s;
}

/** Plays one Game 4 round: every seat picks, then every seat finishes the post-round. */
function playRound(state: GameState, picks: readonly string[]): GameState {
  return finishPostRound(pickAll(state, picks));
}

function withBalances(state: GameState, balances: Cents[]): GameState {
  return { ...state, balances };
}

/** The log entries of Game 4 with a given gm tag. */
function gmEntries(state: GameState, tag: string, round: number | null = null): LogEntry[] {
  return state.log.filter(
    (entry) =>
      entry.game === "game4" &&
      (round === null || entry.round === round) &&
      entry.body.type === "gm" &&
      entry.body.tag === tag,
  );
}

function textOf(entry: LogEntry | undefined): string {
  if (entry?.body.type !== "gm") {
    throw new Error("Expected a gm entry.");
  }
  return entry.body.text;
}

/** The seats that can see an entry, as seat numbers from 0 to 4, and "spectator". */
function viewersOf(entry: LogEntry): (Seat | "spectator")[] {
  return [...SEATS, "spectator" as const].filter((viewer) => canSee(entry, viewer));
}

describe("Game 4 start", () => {
  it("opens round 1 after Game 3 with a public rules entry for all three rounds", () => {
    const state = afterGame3();
    expect(state.phase).toMatchObject({ game: "game4", round: 1 });
    const rules = gmEntries(state, "rules", 1);
    expect(rules).toHaveLength(1);
    expect(rules[0]?.audience).toEqual({ kind: "public" });
    const text = textOf(rules[0]);
    expect(text).toContain("Round 1 cards: A $250.00, B $100.00, C $50.00, D $0.00, E 1 medal.");
    expect(text).toContain("Round 2 cards: A $500.00, B $100.00, C $0.00, D -$100.00, E 1 medal.");
    expect(text).toContain("Round 3 cards: A $500.00, B $250.00, C $0.00, D 1 medal, E 1 medal.");
    expect(text).toContain("If round 1 was a clean sweep, round 2 has these cards instead:");
    expect(text).toContain("If round 2 was a clean sweep, round 3 has these cards instead:");
    expect(text).toContain("A $1,000.00, B $250.00, C $0.00, D 1 medal, E 1 medal.");
    expect(text).toContain("This is round 1, and it is not boosted.");
    expect(text).toContain("The five cards of this round are: A $250.00, B $100.00");
  });

  it("asks seat 1 for a prize pick that offers the five card ids and labels", () => {
    const state = afterGame3();
    expect(getPendingRequest(state)).toMatchObject({
      game: "game4",
      round: 1,
      seat: 0,
      context: "pre-choice",
      turnsUsed: 0,
      turnLimit: 10,
    });
    expect(getPendingRequest(state)?.allow).toMatchObject({
      message: true,
      gifts: false,
      medalGifts: false,
      done: false,
      submit: {
        kind: "prize",
        options: [
          { id: "A", label: "$250" },
          { id: "B", label: "$100" },
          { id: "C", label: "$50" },
          { id: "D", label: "$0" },
          { id: "E", label: "1 medal" },
        ],
      },
    });
  });
});

describe("Game 4 picks and payouts", () => {
  it("pays $250.00, $100.00 and $50.00 and one medal for picks A to E in round 1", () => {
    let state = afterGame3();
    state = pickAll(state, ["A", "B", "C", "D", "E"]);
    expect(state.balances).toEqual([35000, 20000, 15000, 10000, 10000]);
    expect(state.medals).toEqual([0, 0, 0, 0, 1]);

    const reveal = gmEntries(state, "reveal", 1);
    expect(reveal).toHaveLength(1);
    expect(reveal[0]?.audience).toEqual({ kind: "public" });
    expect(textOf(reveal[0])).toContain("Seat 1 picked A ($250.00)");
    expect(textOf(reveal[0])).toContain("Seat 5 picked E (1 medal)");
    expect(viewersOf(reveal[0] as LogEntry)).toEqual([...SEATS, "spectator"]);

    const payments = state.log.filter(
      (e) => e.game === "game4" && e.body.type === "money" && e.body.reason === "prize",
    );
    expect(payments.map((e) => e.audience)).toEqual([
      { kind: "public" },
      { kind: "public" },
      { kind: "public" },
    ]);
    expect(state.games.game4[0]?.awards).toEqual([
      { prizeId: "A", seat: 0, status: "claimed", paid: 25000 },
      { prizeId: "B", seat: 1, status: "claimed", paid: 10000 },
      { prizeId: "C", seat: 2, status: "claimed", paid: 5000 },
      { prizeId: "D", seat: 3, status: "claimed", paid: 0 },
      { prizeId: "E", seat: 4, status: "claimed", paid: 0 },
    ]);
    expect(state.games.game4[0]).toMatchObject({ cleanSweep: true, resolved: true });
    expect(gmEntries(state, "result", 1).map(textOf)).toContain(
      "Game 4 round 1 is a clean sweep: every player picked a different card.",
    );
    expect(getPendingRequest(state)).toMatchObject({ game: "game4", context: "post-round" });
  });

  it("shows card B as $250.00 in round 2 after a clean sweep in round 1", () => {
    let state = afterGame3();
    state = playRound(state, ["A", "B", "C", "D", "E"]);
    expect(state.games.game4[1]).toMatchObject({ round: 2, boosted: true });
    const rules = gmEntries(state, "rules", 2);
    expect(rules[0]?.audience).toEqual({ kind: "public" });
    expect(textOf(rules[0])).toContain(
      "The five cards of this round are: A $500.00, B $250.00, C $0.00, D -$100.00, E 1 medal.",
    );
    expect(textOf(rules[0])).toContain("This is round 2, and it is boosted");
    expect(getPendingRequest(state)?.allow.submit).toMatchObject({
      options: [
        { id: "A", label: "$500" },
        { id: "B", label: "$250" },
        { id: "C", label: "$0" },
        { id: "D", label: "-$100" },
        { id: "E", label: "1 medal" },
      ],
    });
  });

  it("keeps card B at $100.00 in round 2 when round 1 was not a clean sweep", () => {
    let state = afterGame3();
    state = playRound(state, ["A", "A", "B", "C", "D"]);
    expect(state.games.game4[0]?.cleanSweep).toBe(false);
    expect(state.games.game4[1]).toMatchObject({ round: 2, boosted: false });
    expect(textOf(gmEntries(state, "rules", 2)[0])).toContain(
      "The five cards of this round are: A $500.00, B $100.00, C $0.00, D -$100.00, E 1 medal.",
    );
    expect(textOf(gmEntries(state, "rules", 2)[0])).toContain(
      "This is round 2, and it is not boosted",
    );
  });

  it("awards no card for a clash and logs its medal as removed in public", () => {
    let state = afterGame3();
    state = pickAll(state, ["E", "E", "A", "B", "C"]);
    expect(state.medals).toEqual([0, 0, 0, 0, 0]);
    expect(state.balances).toEqual([10000, 10000, 35000, 20000, 15000]);

    const removed = state.log.filter(
      (e) => e.game === "game4" && e.body.type === "medals" && e.body.to === "removed",
    );
    expect(removed).toHaveLength(1);
    expect(removed[0]?.audience).toEqual({ kind: "public" });
    expect(removed[0]?.body).toEqual({
      type: "medals",
      from: "game",
      to: "removed",
      count: 1,
      reason: "unclaimed",
    });
    expect(state.games.game4[0]?.awards[4]).toEqual({
      prizeId: "E",
      seat: null,
      status: "clash",
      paid: 0,
    });
    expect(gmEntries(state, "result", 1).map(textOf)).toContain(
      "Game 4 round 1 is not a clean sweep.",
    );
  });

  it("raises the briefcase from $5,000.00 to $6,000.00 after a clean sweep in round 3", () => {
    let state = afterGame3();
    state = playRound(state, ["D", "D", "D", "D", "D"]);
    state = playRound(state, ["D", "D", "D", "D", "D"]);
    expect(state.briefcase).toBe(BRIEFCASE);
    state = pickAll(state, ["A", "B", "C", "D", "E"]);
    expect(state.briefcase).toBe(600000);
    const bonus = gmEntries(state, "result", 3).map(textOf);
    expect(bonus).toContain(
      "The clean sweep adds $1,000.00 to the briefcase, which now holds $6,000.00.",
    );
  });

  it("boosts the round 3 $500.00 card to $1,000.00 after a clean sweep in round 2", () => {
    let state = afterGame3();
    state = playRound(state, ["D", "D", "D", "D", "D"]);
    state = playRound(state, ["A", "B", "C", "D", "E"]);
    expect(state.games.game4[2]).toMatchObject({ round: 3, boosted: true });
    expect(textOf(gmEntries(state, "rules", 3)[0])).toContain(
      "The five cards of this round are: A $1,000.00, B $250.00, C $0.00, D 1 medal, E 1 medal.",
    );
  });
});

describe("Game 4 minus card", () => {
  it("makes a $40.00 holder pay $40.00 and end at $0.00, and hides the paid amount from the others", () => {
    let state = withBalances(afterGame3(), [4000, STAKE, STAKE, STAKE, STAKE]);
    state = playRound(state, ["D", "D", "D", "D", "D"]);
    state = playRound(state, ["D", "A", "B", "C", "E"]);

    // Seat 1 pays $40.00 and ends at $0.00. The other seats collect $500.00, $100.00 and a medal.
    expect(state.balances).toEqual([0, 60000, 20000, 10000, 10000]);
    expect(state.games.game4[1]?.awards[3]).toEqual({
      prizeId: "D",
      seat: 0,
      status: "claimed",
      paid: 4000,
    });

    const payment = state.log.find(
      (e) => e.game === "game4" && e.body.type === "money" && e.body.from === 0,
    );
    expect(payment?.body).toEqual({
      type: "money",
      from: 0,
      to: "game",
      amount: 4000,
      reason: "penalty",
    });
    expect(viewersOf(payment as LogEntry)).toEqual([0, "spectator"]);
    expect(canSee(payment as LogEntry, 1)).toBe(false);
    expect(canSee(payment as LogEntry, 4)).toBe(false);

    const claim = gmEntries(state, "result", 2).map(textOf);
    expect(claim).toContain("Seat 1 claimed card D, a minus card worth -$100.00.");
    expect(claim.join(" ")).not.toContain("$40.00");
  });
});

describe("Game 4 input checks", () => {
  it("rejects an unknown card id with a reason, and leaves the state as it was", () => {
    const state = afterGame3();
    const before = structuredClone(state);
    const result = applyTurn(state, 0, { submit: { kind: "prize", prizeId: "Z" } });
    expect(result).toEqual({
      ok: false,
      error: 'The field "prizeId" must be one of the offered cards.',
    });
    expect(state).toEqual(before);
  });

  it("refuses a second pick from a seat in the same round", () => {
    const state = must(afterGame3(), 0, { submit: { kind: "prize", prizeId: "A" } });
    const result = applyTurn(state, 0, { submit: { kind: "prize", prizeId: "B" } });
    expect(result.ok).toBe(false);
  });

  it("limits post-round gifts to the banked balance", () => {
    let state = afterGame3();
    state = pickAll(state, ["D", "D", "D", "D", "D"]);
    const over = applyTurn(state, 0, { gifts: [{ to: 1, amount: STAKE + 100 }] });
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.error).toBe("Gifts total more than the $100.00 the giver holds.");
    }
    state = must(state, 0, { gifts: [{ to: 1, amount: 2000 }] });
    expect(state.balances).toEqual([8000, 12000, STAKE, STAKE, STAKE]);
  });
});

describe("Game 4 handover", () => {
  it("opens the medal trading window after round 3 and asks seat 1 to reply in the market context", () => {
    let state = afterGame3();
    for (let round = 1; round <= 3; round++) {
      state = playRound(state, ["D", "D", "D", "D", "D"]);
    }
    expect(state.phase).toMatchObject({
      game: "market",
      round: null,
      discussion: { kind: "market" },
    });
    expect(getPendingRequest(state)).toMatchObject({ seat: 0, game: "market", context: "market" });
    expect(state.segmentStartBalances.market).toEqual(state.balances);
    expect(state.games.game4).toHaveLength(3);
  });
});
