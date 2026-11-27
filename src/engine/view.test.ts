import { describe, expect, it } from "vitest";
import { createConfig } from "./config.js";
import { applyTurn, createGame, getPendingRequest } from "./game.js";
import { SEATS, type Seat } from "./seats.js";
import type { BalanceVisibility, DiscussionLimits, GameState, TurnReply } from "./types.js";
import { getPlayerView, type Viewer } from "./view.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];
/** Five equal amounts that add up to the default briefcase of $5,000.00. */
const EQUAL = [100000, 100000, 100000, 100000, 100000];
/** A split of the default briefcase in which every seat gets a different amount. */
const SPLIT = [100000, 200000, 100000, 50000, 50000];

interface SetupOptions {
  visibility?: BalanceVisibility;
  limits?: Partial<DiscussionLimits>;
}

function newGame(options: SetupOptions = {}): GameState {
  return createGame(
    createConfig({
      seed: "view-tests",
      playerNames: NAMES,
      limits: options.limits,
      balanceVisibility: options.visibility,
    }),
  );
}

/** Applies a reply that must be accepted. */
function must(state: GameState, seat: Seat, reply: TurnReply): GameState {
  const result = applyTurn(state, seat, reply);
  if (!result.ok) {
    throw new Error(`Seat ${seat + 1} was rejected: ${result.error}`);
  }
  return result.state;
}

/** Every seat replies in seat order, with the reply that `reply` gives for that seat. */
function everySeat(state: GameState, reply: (seat: Seat) => TurnReply): GameState {
  let s = state;
  for (const seat of SEATS) {
    s = must(s, seat, reply(seat));
  }
  return s;
}

function finishPostRound(state: GameState): GameState {
  return everySeat(state, () => ({ done: true }));
}

/** Plays one Game 1 round: every seat enters tickets, then every seat finishes the post-round. */
function playGame1Round(state: GameState, tickets: readonly number[]): GameState {
  return finishPostRound(
    everySeat(state, (seat) => ({ submit: { kind: "tickets", tickets: tickets[seat] ?? 0 } })),
  );
}

/** Plays Game 1 to its end with nobody holding tickets, so nobody wins. Game 2 round 1 is open. */
function afterGame1(options: SetupOptions = {}): GameState {
  let state = newGame(options);
  for (let round = 1; round <= 3; round++) {
    state = playGame1Round(state, [0, 0, 0, 0, 0]);
  }
  return state;
}

/**
 * Plays Games 1 and 2. Seat 1 holds one ticket in every Game 1 round, and picks number 1 in every
 * Game 2 round, so it wins every round. Game 3 round 1 is open.
 */
function afterGame2(options: SetupOptions = {}): GameState {
  let state = newGame(options);
  for (let round = 1; round <= 3; round++) {
    state = playGame1Round(state, [1, 0, 0, 0, 0]);
  }
  for (let round = 1; round <= 3; round++) {
    state = finishPostRound(
      everySeat(state, (seat) => ({ submit: { kind: "number", number: seat + 1 } })),
    );
  }
  return state;
}

/**
 * Plays Games 1 to 3 with no winners and no contributions, so that every seat has $100.00 banked
 * and Game 4 round 1 is open.
 */
function afterGame3(options: SetupOptions = {}): GameState {
  let state = afterGame1(options);
  for (let round = 1; round <= 3; round++) {
    state = finishPostRound(everySeat(state, () => ({ submit: { kind: "number", number: 1 } })));
  }
  for (let round = 1; round <= 3; round++) {
    state = finishPostRound(
      everySeat(state, () => ({ submit: { kind: "contribution", amount: 0 } })),
    );
  }
  return state;
}

/** Game 4 is over and the medal trading window is open. Every round picks the clashing card D. */
function inMarket(options: SetupOptions = {}): GameState {
  let state = afterGame3(options);
  for (let round = 1; round <= 3; round++) {
    state = finishPostRound(everySeat(state, () => ({ submit: { kind: "prize", prizeId: "D" } })));
  }
  return state;
}

/** Whoever is asked declares done until the medal trading window closes. */
function closeMarket(state: GameState): GameState {
  let s = state;
  let pending = getPendingRequest(s);
  while (pending !== null && pending.game === "market") {
    s = must(s, pending.seat, { done: true });
    pending = getPendingRequest(s);
  }
  return s;
}

/**
 * Game 5 is open with the holder set by medals. The holder has the most medals, so it holds the
 * briefcase, and the first negotiation is open.
 */
function inNegotiation(options: SetupOptions = {}, holder: Seat = 0): GameState {
  const medals = SEATS.map((seat) => (seat === holder ? 3 : 0));
  return closeMarket({ ...inMarket(options), medals });
}

/** The voters, in seat order, each give one vote. */
function castVotes(state: GameState, votes: boolean[]): GameState {
  let s = state;
  for (const accept of votes) {
    const pending = getPendingRequest(s);
    if (pending === null) {
      throw new Error("No seat is waiting to vote.");
    }
    s = must(s, pending.seat, { submit: { kind: "vote", accept } });
  }
  return s;
}

/** Whoever is asked declares done until nobody is asked. Used for the final discussion. */
function doneUntilNobodyIsAsked(state: GameState): GameState {
  let s = state;
  let pending = getPendingRequest(s);
  while (pending !== null) {
    s = must(s, pending.seat, { done: true });
    pending = getPendingRequest(s);
  }
  return s;
}

/** An element of a list that the test expects to exist. */
function at<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) {
    throw new Error(`No item at index ${index}.`);
  }
  return item;
}

describe("Game 1 redaction", () => {
  it("hides the winner, total and prize of round 2 from a non-winner, and shows all three to the winner", () => {
    let state = playGame1Round(newGame(), [1, 0, 0, 0, 0]);
    state = everySeat(state, (seat) => ({
      submit: { kind: "tickets", tickets: seat === 1 ? 5 : 0 },
    }));
    const record = at(state.games.game1, 1);
    expect(record.winner).toBe(1);

    expect(getPlayerView(state, 0).games.game1[1]).toEqual({
      round: 2,
      tickets: [0, null, null, null, null],
      total: null,
      winner: null,
      prize: null,
      resolved: true,
    });
    expect(getPlayerView(state, 1).games.game1[1]).toEqual({
      round: 2,
      tickets: [null, 5, null, null, null],
      total: 5,
      winner: 1,
      prize: record.prize,
      resolved: true,
    });
  });

  it("shows the round 3 winner to every viewer, but the total and prize only to that winner", () => {
    let state = playGame1Round(newGame(), [0, 0, 0, 0, 0]);
    state = playGame1Round(state, [0, 0, 0, 0, 0]);
    state = everySeat(state, (seat) => ({
      submit: { kind: "tickets", tickets: seat === 4 ? 7 : 0 },
    }));
    const record = at(state.games.game1, 2);
    expect(record.winner).toBe(4);

    for (const seat of SEATS) {
      expect(getPlayerView(state, seat).games.game1[2]?.winner).toBe(4);
    }
    expect(getPlayerView(state, 0).games.game1[2]?.total).toBeNull();
    expect(getPlayerView(state, 0).games.game1[2]?.prize).toBeNull();
    expect(getPlayerView(state, 4).games.game1[2]?.total).toBe(7);
    expect(getPlayerView(state, 4).games.game1[2]?.prize).toBe(record.prize);
  });

  it("hides every seat's tickets except the viewer's own", () => {
    const state = must(newGame(), 0, { submit: { kind: "tickets", tickets: 3 } });
    expect(getPlayerView(state, 0).games.game1[0]?.tickets).toEqual([3, null, null, null, null]);
    expect(getPlayerView(state, 1).games.game1[0]?.tickets).toEqual([null, null, null, null, null]);
    expect(getPlayerView(state, "spectator").games.game1[0]?.tickets).toEqual([
      3,
      null,
      null,
      null,
      null,
    ]);
  });

  it("shows the spectator every field of the round, including the total", () => {
    const state = playGame1Round(newGame(), [1, 0, 0, 0, 0]);
    expect(getPlayerView(state, "spectator").games.game1[0]).toEqual(state.games.game1[0]);
  });
});

describe("balance visibility", () => {
  it("under private, each seat sees its own balance and null for the others, and the spectator sees all", () => {
    const state = playGame1Round(newGame({ visibility: "private" }), [1, 0, 0, 0, 0]);
    expect(getPlayerView(state, 0).balances).toEqual([10000, null, null, null, null]);
    expect(getPlayerView(state, 1).balances).toEqual([null, 0, null, null, null]);
    expect(getPlayerView(state, "spectator").balances).toEqual([10000, 0, 0, 0, 0]);
  });

  it("under public, every seat sees every banked balance", () => {
    const state = playGame1Round(newGame({ visibility: "public" }), [1, 0, 0, 0, 0]);
    expect(getPlayerView(state, 1).balances).toEqual([10000, 0, 0, 0, 0]);
  });
});

describe("Game 2 and Game 4 picks", () => {
  it("hides the Game 2 picks except the viewer's own until the round is resolved", () => {
    let state = must(afterGame1(), 0, { submit: { kind: "number", number: 1 } });
    expect(getPlayerView(state, 0).games.game2[0]?.numbers).toEqual([1, null, null, null, null]);
    expect(getPlayerView(state, 1).games.game2[0]?.numbers).toEqual([null, null, null, null, null]);
    expect(getPlayerView(state, 1).games.game2[0]?.resolved).toBe(false);

    for (const seat of SEATS.slice(1)) {
      state = must(state, seat, { submit: { kind: "number", number: seat + 1 } });
    }
    expect(getPlayerView(state, 1).games.game2[0]).toMatchObject({
      numbers: [1, 2, 3, 4, 5],
      winner: 0,
      resolved: true,
    });
  });

  it("hides the Game 4 picks except the viewer's own until the round is resolved", () => {
    let state = must(afterGame3(), 0, { submit: { kind: "prize", prizeId: "A" } });
    expect(getPlayerView(state, 0).games.game4[0]?.picks).toEqual(["A", null, null, null, null]);
    expect(getPlayerView(state, 1).games.game4[0]?.picks).toEqual([null, null, null, null, null]);

    const picks = ["A", "B", "C", "D", "E"];
    for (const seat of SEATS.slice(1)) {
      state = must(state, seat, { submit: { kind: "prize", prizeId: picks[seat] ?? "" } });
    }
    expect(getPlayerView(state, 1).games.game4[0]?.picks).toEqual(picks);
  });

  it("shows a minus card's payment only to the paying seat", () => {
    let state = finishPostRound(
      everySeat(afterGame3(), () => ({ submit: { kind: "prize", prizeId: "D" } })),
    );
    const picks = ["D", "A", "B", "C", "E"];
    state = everySeat(state, (seat) => ({ submit: { kind: "prize", prizeId: picks[seat] ?? "" } }));
    const awards = at(state.games.game4, 1).awards;
    const minus = awards.find((award) => award.prizeId === "D");
    expect(minus).toMatchObject({ seat: 0, status: "claimed", paid: 10000 });

    const paidOf = (viewer: Viewer) =>
      getPlayerView(state, viewer).games.game4[1]?.awards.find((award) => award.prizeId === "D")
        ?.paid;
    expect(paidOf(0)).toBe(10000);
    expect(paidOf(1)).toBeNull();
    expect(paidOf("spectator")).toBe(10000);

    // A card with cash that is not negative is paid publicly, so every seat sees the amount.
    const cash = getPlayerView(state, 1).games.game4[1]?.awards.find(
      (award) => award.prizeId === "A",
    );
    expect(cash).toMatchObject({ seat: 1, paid: 50000 });
  });
});

describe("Game 3 redaction", () => {
  const AMOUNTS = [1000, 2000, 0, 0, 0];

  it("hides contributions except the viewer's own, and hides totals while the shares stay public", () => {
    const state = everySeat(afterGame2(), (seat) => ({
      submit: { kind: "contribution", amount: AMOUNTS[seat] ?? 0 },
    }));
    const record = at(state.games.game3?.rounds ?? [], 0);
    expect(record.total).toBe(3000);

    const seatView = getPlayerView(state, 1).games.game3?.rounds[0];
    expect(seatView).toEqual({
      round: 1,
      multiplierPercent: 120,
      contributions: [null, 2000, null, null, null],
      total: null,
      payout: null,
      share: record.share,
      resolved: true,
    });

    const spectator = getPlayerView(state, "spectator").games.game3?.rounds[0];
    expect(spectator).toMatchObject({ contributions: [1000, 2000, 0, 0, 0], total: 3000 });
    expect(spectator?.payout).toBe(record.payout);
  });

  it("shows each seat only its own stack while Game 3 is open, in both balance modes", () => {
    for (const visibility of ["private", "public"] as const) {
      const state = afterGame2({ visibility });
      expect(getPlayerView(state, 0).game3Stacks).toEqual([10000, null, null, null, null]);
      expect(getPlayerView(state, "spectator").game3Stacks).toEqual([
        10000, 10000, 10000, 10000, 10000,
      ]);
    }
    expect(getPlayerView(afterGame2({ visibility: "public" }), 0).balances).toEqual([
      107000, 0, 0, 0, 0,
    ]);
  });

  it("gives no live stacks outside Game 3 or after banking, and keeps the banked record", () => {
    const state = afterGame3();
    expect(state.phase.game).toBe("game4");
    expect(getPlayerView(state, 0).game3Stacks).toBeNull();
    expect(getPlayerView(state, "spectator").game3Stacks).toBeNull();
    expect(getPlayerView(state, 2).games.game3).toMatchObject({
      banked: true,
      stacks: [null, null, 10000, null, null],
    });
    expect(getPlayerView(state, "spectator").games.game3?.stacks).toEqual([
      10000, 10000, 10000, 10000, 10000,
    ]);
    expect(getPlayerView(state, "spectator").games.game3?.stacks).toEqual(
      state.games.game3?.stacks,
    );
  });

  it("gives no live stacks in Game 1 or Game 2", () => {
    expect(getPlayerView(newGame(), 0).game3Stacks).toBeNull();
    expect(getPlayerView(afterGame1(), "spectator").game3Stacks).toBeNull();
  });
});

describe("Game 5 redaction", () => {
  /** Seat 1, the holder, proposes SPLIT, which opens the vote of the other four seats. */
  function proposed(options: SetupOptions = {}): GameState {
    return must(inNegotiation(options), 0, { proposal: SPLIT });
  }

  it("shows the holder the whole proposal, each voter only its own amount, and the spectator all", () => {
    const state = proposed();
    expect(getPlayerView(state, 0).games.game5?.attempts[0]?.proposal).toEqual(SPLIT);
    expect(getPlayerView(state, 1).games.game5?.attempts[0]?.proposal).toEqual([
      null,
      200000,
      null,
      null,
      null,
    ]);
    expect(getPlayerView(state, "spectator").games.game5?.attempts[0]?.proposal).toEqual(SPLIT);
  });

  it("hides every vote except the viewer's own", () => {
    let state = proposed();
    state = must(state, 1, { submit: { kind: "vote", accept: true } });
    state = must(state, 2, { submit: { kind: "vote", accept: false } });

    expect(getPlayerView(state, 1).games.game5?.attempts[0]?.votes).toEqual([
      null,
      true,
      null,
      null,
      null,
    ]);
    expect(getPlayerView(state, 3).games.game5?.attempts[0]?.votes).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(getPlayerView(state, 0).games.game5?.attempts[0]?.votes).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(getPlayerView(state, "spectator").games.game5?.attempts[0]?.votes).toEqual([
      null,
      true,
      false,
      null,
      null,
    ]);
  });

  it("shows the public draft splits to every viewer, with the id of their log entry", () => {
    const state = must(inNegotiation(), 0, { draftSplit: SPLIT });
    const draft = state.log.find((entry) => entry.body.type === "draft-split");
    expect(draft?.id).toBeDefined();
    for (const viewer of [0, 3, "spectator"] as const) {
      expect(getPlayerView(state, viewer).games.game5?.drafts).toEqual([
        { split: SPLIT, logId: draft?.id },
      ]);
    }
  });

  it("keeps the vote discussion out of the holder's log", () => {
    const state = must(proposed(), 1, { message: "for the four voters only" });
    const texts = (viewer: Viewer) =>
      getPlayerView(state, viewer).log.flatMap((entry) =>
        entry.body.type === "message" ? [entry.body.text] : [],
      );
    expect(texts(0)).not.toContain("for the four voters only");
    expect(texts(2)).toContain("for the four voters only");
    expect(texts("spectator")).toContain("for the four voters only");
  });

  it("shows the money tie in the briefcase award to every viewer, under private and under public", () => {
    // Every seat has no medals and the same banked money, so the award ties on money and draws.
    for (const visibility of ["private", "public"] as const) {
      const state = closeMarket(inMarket({ visibility }));
      for (const viewer of [0, 3, "spectator"] as const) {
        expect(getPlayerView(state, viewer).games.briefcaseAward).toMatchObject({
          tiedOnMoney: [0, 1, 2, 3, 4],
          usedDraw: true,
        });
      }
    }
  });
});

describe("a finished run", () => {
  /** A run in which the proposal passes and the final discussion ends. */
  function finished(): GameState {
    let state = must(inNegotiation(), 0, { proposal: EQUAL });
    state = castVotes(state, [true, true, true, false]);
    return doneUntilNobodyIsAsked(state);
  }

  it("shows every field to every viewer", () => {
    const state = finished();
    expect(state.finished).toBe(true);
    for (const viewer of [0, 1, 2, "spectator"] as const) {
      const view = getPlayerView(state, viewer);
      expect(view.finished).toBe(true);
      expect(view.balances).toEqual(state.balances);
      expect(view.log).toEqual(state.log);
      expect(view.pending).toBeNull();
      expect(view.pendingSeat).toBeNull();
      expect(view.games.game5?.attempts[0]).toMatchObject({
        proposal: EQUAL,
        votes: [null, true, true, true, false],
        accepted: true,
      });
      expect(view.games.game3?.stacks).toEqual([10000, 10000, 10000, 10000, 10000]);
    }
  });
});

describe("the log, the pending request and the other fields", () => {
  it("gives each seat the entries it may see, and the spectator the whole log", () => {
    const state = playGame1Round(newGame(), [1, 0, 0, 0, 0]);
    const spectatorView = getPlayerView(state, "spectator");
    expect(spectatorView.log).toHaveLength(state.log.length);
    expect(spectatorView.log).toEqual(state.log);

    const seatZero = getPlayerView(state, 0).log;
    const seatOne = getPlayerView(state, 1).log;
    expect(seatZero.some((entry) => entry.audience.kind === "spectator")).toBe(false);
    expect(seatOne.some((entry) => entry.audience.kind === "spectator")).toBe(false);

    // The prize is paid to seat 1 only. The private result goes to that seat too.
    const prize = state.log.find(
      (entry) => entry.body.type === "money" && entry.body.reason === "prize",
    );
    expect(prize?.audience).toEqual({ kind: "seats", seats: [0] });
    expect(seatZero).toContainEqual(prize);
    expect(seatOne).not.toContainEqual(prize);
  });

  it("sets pending for the seat that is asked and for the spectator, and sets pendingSeat for everyone", () => {
    const state = newGame();
    const request = getPendingRequest(state);
    expect(request?.seat).toBe(0);
    expect(getPlayerView(state, 0).pending).toEqual(request);
    expect(getPlayerView(state, 1).pending).toBeNull();
    expect(getPlayerView(state, "spectator").pending).toEqual(request);
    for (const viewer of [0, 1, "spectator"] as const) {
      expect(getPlayerView(state, viewer).pendingSeat).toBe(0);
    }
  });

  it("shows the names, the medals, the briefcase and the phase to every viewer", () => {
    const state = afterGame2();
    const view = getPlayerView(state, 3);
    expect(view.viewer).toBe(3);
    expect(view.names).toEqual(NAMES);
    expect(view.medals).toEqual(state.medals);
    expect(view.briefcase).toBe(state.briefcase);
    expect(view.phase).toEqual(state.phase);
  });

  it("returns a copy, so changing the view never changes the state", () => {
    const state = playGame1Round(newGame(), [1, 0, 0, 0, 0]);
    const view = getPlayerView(state, "spectator");
    view.balances[0] = 1;
    view.log.pop();
    view.games.game1[0]?.tickets.splice(0);
    expect(state.balances[0]).toBe(10000);
    expect(state.log.length).toBeGreaterThan(0);
    expect(state.games.game1[0]?.tickets).toEqual([1, 0, 0, 0, 0]);
  });

  it("rejects a viewer that is neither a seat from 1 to 5 nor the spectator", () => {
    const state = newGame();
    expect(() => getPlayerView(state, 5 as unknown as Viewer)).toThrow(RangeError);
    expect(() => getPlayerView(state, "player" as unknown as Viewer)).toThrow(RangeError);
  });
});
