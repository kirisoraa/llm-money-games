import { describe, expect, it } from "vitest";
import { createConfig } from "../config.js";
import { applyTurn, createGame, getPendingRequest } from "../game.js";
import { canSee } from "../log.js";
import { SEATS, type Seat } from "../seats.js";
import type { DiscussionLimits, GameState, LogEntry, TurnReply } from "../types.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];
const STAKE = 10000;

function newGame(limits: Partial<DiscussionLimits> = {}): GameState {
  return createGame(createConfig({ seed: "game3-tests", playerNames: NAMES, limits }));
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

/** Every seat contributes the given amount of cents. The post-round discussion stays open. */
function submitAll(state: GameState, amounts: readonly number[]): GameState {
  let s = state;
  for (const seat of SEATS) {
    s = must(s, seat, { submit: { kind: "contribution", amount: amounts[seat] ?? 0 } });
  }
  return s;
}

/** Plays one Game 3 round: every seat contributes, then every seat finishes the post-round. */
function playRound(state: GameState, amounts: readonly number[]): GameState {
  return finishPostRound(submitAll(state, amounts));
}

/**
 * Plays Games 1 and 2 to their end, with banked balances that differ from the stacks. Seat 1
 * wins every Game 1 round with one ticket, which pays $900.00. Seats pick 1 to 5 in Game 2, and
 * seat 1 wins with the lowest unique number 1 in every round, which pays $170.00. The banked
 * balances are then $1,070.00 for seat 1 and $0.00 for the others.
 */
function afterGame2(): GameState {
  let state = newGame();
  for (let round = 1; round <= 3; round++) {
    for (const seat of SEATS) {
      state = must(state, seat, { submit: { kind: "tickets", tickets: seat === 0 ? 1 : 0 } });
    }
    state = finishPostRound(state);
  }
  for (let round = 1; round <= 3; round++) {
    for (const seat of SEATS) {
      state = must(state, seat, { submit: { kind: "number", number: seat + 1 } });
    }
    state = finishPostRound(state);
  }
  return state;
}

/** The log entries of Game 3 with a given gm tag. */
function gmEntries(state: GameState, tag: string, round: number | null = null): LogEntry[] {
  return state.log.filter(
    (entry) =>
      entry.game === "game3" &&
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

describe("Game 3 start", () => {
  it("gives every player a $100.00 stack and leaves the banked balances unchanged", () => {
    const state = afterGame2();
    expect(state.phase).toMatchObject({ game: "game3", round: 1 });
    expect(state.games.game3).toMatchObject({
      stacks: [STAKE, STAKE, STAKE, STAKE, STAKE],
      banked: false,
      medalWinner: null,
    });
    expect(state.balances).toEqual([107000, 0, 0, 0, 0]);
    expect(state.segmentStartBalances.game3).toEqual(state.balances);

    const stake = gmEntries(state, "rules").find((e) => e.round === null);
    expect(stake?.audience).toEqual({ kind: "public" });
    expect(textOf(stake)).toContain("Every player receives a $100.00 stack.");
  });

  it("opens round 1 with the rules, the 120% boost and a contribution request for the whole stack", () => {
    const state = afterGame2();
    const rules = gmEntries(state, "rules", 1);
    expect(rules).toHaveLength(1);
    expect(rules[0]?.audience).toEqual({ kind: "public" });
    expect(textOf(rules[0])).toContain("This round's multiplier is 120%.");
    expect(textOf(rules[0])).toContain("round 1 120%, round 2 150%, round 3 200%");
    expect(getPendingRequest(state)).toMatchObject({
      game: "game3",
      round: 1,
      context: "pre-choice",
      seat: 0,
      turnsUsed: 0,
      turnLimit: 10,
    });
    expect(getPendingRequest(state)?.allow).toMatchObject({
      message: true,
      submit: { kind: "contribution", max: STAKE },
      gifts: false,
      medalGifts: false,
      done: false,
    });
  });

  it("posts the multiplier of rounds 2 and 3 when those rounds open", () => {
    let state = afterGame2();
    state = playRound(state, [0, 0, 0, 0, 0]);
    expect(textOf(gmEntries(state, "rules", 2)[0])).toContain("This round's multiplier is 150%.");
    state = playRound(state, [0, 0, 0, 0, 0]);
    expect(textOf(gmEntries(state, "rules", 3)[0])).toContain("This round's multiplier is 200%.");
  });
});

describe("Game 3 contributions", () => {
  it("makes every stack $120.00 when every player contributes $100.00 in round 1", () => {
    let state = afterGame2();
    state = playRound(state, [STAKE, STAKE, STAKE, STAKE, STAKE]);
    expect(state.games.game3?.stacks).toEqual([12000, 12000, 12000, 12000, 12000]);
    expect(state.games.game3?.rounds[0]).toMatchObject({
      round: 1,
      total: 50000,
      payout: 60000,
      share: 12000,
      resolved: true,
    });
    const result = gmEntries(state, "result", 1);
    expect(result).toHaveLength(1);
    expect(result[0]?.audience).toEqual({ kind: "public" });
    expect(textOf(result[0])).toBe("Game 3 round 1 result: the share in each box is $120.00.");
  });

  it("pays a $0.00 share with [$1,0,0,0,0] in round 2, so seat 1 ends $1.00 behind the others", () => {
    let state = afterGame2();
    state = playRound(state, [STAKE, STAKE, STAKE, STAKE, STAKE]);
    state = playRound(state, [100, 0, 0, 0, 0]);
    expect(state.games.game3?.rounds[1]).toMatchObject({ share: 0, payout: 150, total: 100 });
    expect(state.games.game3?.stacks).toEqual([11900, 12000, 12000, 12000, 12000]);
    expect(textOf(gmEntries(state, "result", 2)[0])).toContain("the share in each box is $0.00.");
  });

  it("rejects a contribution above the stack and a contribution with cents, and keeps the state", () => {
    const state = afterGame2();
    const above = applyTurn(state, 0, { submit: { kind: "contribution", amount: 10100 } });
    expect(above.ok).toBe(false);
    if (!above.ok) {
      expect(above.error).toContain(
        "Contributions must be a whole dollar amount from $0.00 to $100.00.",
      );
    }
    const cents = applyTurn(state, 0, { submit: { kind: "contribution", amount: 150 } });
    expect(cents.ok).toBe(false);
    if (!cents.ok) {
      expect(cents.error).toContain("whole dollar amount");
    }
    expect(state.games.game3?.rounds[0]?.contributions).toEqual([null, null, null, null, null]);
    expect(getPendingRequest(state)).toMatchObject({ seat: 0, game: "game3" });
  });

  it("keeps each contribution out of the other seats' view until the spectator reveal", () => {
    let state = afterGame2();
    state = must(state, 0, { submit: { kind: "contribution", amount: 5000 } });
    state = must(state, 1, { submit: { kind: "contribution", amount: 0 } });
    const choice = state.log.find(
      (e) => e.game === "game3" && e.body.type === "choice" && e.body.seat === 0,
    );
    expect(choice?.body).toMatchObject({ choice: { kind: "contribution", amount: 5000 } });
    expect(viewersOf(choice as LogEntry)).toEqual([0, "spectator"]);

    state = must(state, 2, { submit: { kind: "contribution", amount: 0 } });
    state = must(state, 3, { submit: { kind: "contribution", amount: 0 } });
    state = must(state, 4, { submit: { kind: "contribution", amount: 0 } });
    state = finishPostRound(state);

    const reveal = gmEntries(state, "reveal", 1);
    expect(reveal).toHaveLength(1);
    expect(viewersOf(reveal[0] as LogEntry)).toEqual(["spectator"]);
    expect(textOf(reveal[0])).toContain("Seat 1 $50.00");
    expect(textOf(reveal[0])).toContain("Total $50.00. Boosted payout $60.00.");

    // The public result gives only the share, not the total or any contribution.
    const result = textOf(gmEntries(state, "result", 1)[0]);
    expect(result).toBe("Game 3 round 1 result: the share in each box is $12.00.");
  });

  it("tells each seat only its own stack in a private entry", () => {
    let state = afterGame2();
    // Seat 1 puts in $100.00 and the others nothing. The share is $24.00 for every box.
    state = playRound(state, [STAKE, 0, 0, 0, 0]);
    const privateEntries = gmEntries(state, "private-result", 1);
    expect(privateEntries).toHaveLength(5);
    for (const seat of SEATS) {
      const mine = privateEntries.filter((e) => canSee(e, seat));
      expect(mine).toHaveLength(1);
      expect(textOf(mine[0])).toBe(`Your stack is now ${seat === 0 ? "$24.00" : "$124.00"}.`);
    }
  });
});

describe("Game 3 post-round gifts", () => {
  it("does not let a gift exceed the giver's stack, even though the banked balance is larger", () => {
    let state = afterGame2();
    state = submitAll(state, [0, 0, 0, 0, 0]);
    expect(state.phase).toMatchObject({ game: "game3", round: 1 });
    expect(state.balances[0]).toBe(107000);

    const over = applyTurn(state, 0, { gifts: [{ to: 1, amount: 15000 }] });
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.error).toBe("Gifts total more than the $100.00 the giver holds.");
    }
  });

  it("moves stack money, not banked money, and logs a public gift", () => {
    let state = afterGame2();
    state = submitAll(state, [0, 0, 0, 0, 0]);
    const before = state.balances;
    state = must(state, 0, { gifts: [{ to: 1, amount: STAKE }] });
    expect(state.games.game3?.stacks).toEqual([0, 20000, 10000, 10000, 10000]);
    expect(state.balances).toEqual(before);

    const gift = state.log.find(
      (e) => e.game === "game3" && e.body.type === "money" && e.body.reason === "gift",
    );
    expect(gift?.audience).toEqual({ kind: "public" });
    expect(gift?.body).toMatchObject({ from: 0, to: 1, amount: STAKE });
  });
});

describe("Game 3 medals and handover", () => {
  it("awards no medals and says so when every stack is tied for the largest", () => {
    let state = afterGame2();
    const medalsBefore = state.medals;
    for (let round = 1; round <= 3; round++) {
      state = playRound(state, [0, 0, 0, 0, 0]);
    }
    expect(state.games.game3?.tiedSeats).toEqual([0, 1, 2, 3, 4]);
    expect(state.games.game3?.medalWinner).toBeNull();
    expect(state.medals).toEqual(medalsBefore);
    const result = gmEntries(state, "result").at(-1);
    expect(result?.audience).toEqual({ kind: "public" });
    expect(textOf(result)).toBe(
      "Seat 1, Seat 2, Seat 3, Seat 4, Seat 5 tie for the largest stack, so no medals are awarded. The game awarded $500.00 in total.",
    );
  });

  it("awards 2 medals publicly to the largest stack and banks each stack", () => {
    let state = afterGame2();
    state = playRound(state, [0, STAKE, STAKE, STAKE, STAKE]);
    expect(state.games.game3?.stacks).toEqual([19600, 9600, 9600, 9600, 9600]);
    state = playRound(state, [0, 0, 0, 0, 0]);
    state = playRound(state, [0, 0, 0, 0, 0]);

    const finalStacks = [19600, 9600, 9600, 9600, 9600];
    const before = [107000, 0, 0, 0, 0];
    const medalsBefore = [3, 0, 0, 0, 0];
    const result = gmEntries(state, "result").at(-1);
    expect(textOf(result)).toBe(
      "Seat 1 has the largest stack and wins 2 medals. The game awarded $580.00 in total.",
    );
    expect(state.medals).toEqual([5, 0, 0, 0, 0]);
    expect(state.medals).toEqual(medalsBefore.map((count, seat) => count + (seat === 0 ? 2 : 0)));
    const medalEntry = state.log.find((e) => e.game === "game3" && e.body.type === "medals");
    expect(medalEntry?.audience).toEqual({ kind: "public" });

    expect(state.balances).toEqual(before.map((amount, seat) => amount + (finalStacks[seat] ?? 0)));
    const bank = state.log.filter(
      (e) => e.game === "game3" && e.body.type === "money" && e.body.reason === "bank",
    );
    expect(bank).toHaveLength(5);
    for (const entry of bank) {
      expect(entry.body).toMatchObject({ type: "money", from: "game" });
      expect(entry.audience.kind).toBe("seats");
      const [seat] = entry.audience.kind === "seats" ? entry.audience.seats : [];
      expect(viewersOf(entry)).toEqual([seat, "spectator"]);
    }

    expect(state.games.game3).toMatchObject({ banked: true, medalWinner: 0, tiedSeats: [] });
    expect(state.phase).toMatchObject({ game: "game4", round: 1 });
    expect(getPendingRequest(state)).toMatchObject({
      game: "game4",
      round: 1,
      seat: 0,
      context: "pre-choice",
    });
    expect(state.segmentStartBalances.game4).toEqual(state.balances);
  });
});
