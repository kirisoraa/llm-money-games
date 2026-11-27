import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, createConfig } from "../config.js";
import { applyTurn, createGame, getPendingRequest } from "../game.js";
import { canSee } from "../log.js";
import { type Cents, formatMoney } from "../money.js";
import { validateSplit } from "../rules/game5.js";
import { SEATS, type Seat } from "../seats.js";
import type { DiscussionLimits, GameConfig, GameState, LogEntry, TurnReply } from "../types.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];
/** The briefcase of these tests: $6,000.00, as after a Game 4 clean sweep. */
const BRIEFCASE = 600000;
/** Five equal amounts that add up to the briefcase. */
const EQUAL = [120000, 120000, 120000, 120000, 120000];

interface SetupOptions {
  holder?: Seat;
  limits?: Partial<DiscussionLimits>;
}

function newGame(limits: Partial<DiscussionLimits> = {}): GameState {
  const config: GameConfig = createConfig({
    seed: "game5-tests",
    playerNames: NAMES,
    limits,
    rules: { ...DEFAULT_RULES, briefcase: BRIEFCASE },
  });
  return createGame(config);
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

/** Plays Games 1 to 3 so that every seat starts Game 4 with $100.00 and no medals. */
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

/** Every seat picks the same card, so nobody is paid, and the post-round discussion closes. */
function playClashRound(state: GameState): GameState {
  let s = state;
  for (const seat of SEATS) {
    s = must(s, seat, { submit: { kind: "prize", prizeId: "D" } });
  }
  return finishPostRound(s);
}

/** Game 4 is over and the medal trading window is open, with every balance at $100.00. */
function inMarket(options: SetupOptions = {}): GameState {
  let state = afterGame3(options.limits);
  for (let round = 1; round <= 3; round++) {
    state = playClashRound(state);
  }
  return state;
}

/** Whoever is asked declares done, until nobody is asked. Used for the final discussion. */
function doneUntilNobodyIsAsked(state: GameState): GameState {
  let s = state;
  let pending = getPendingRequest(s);
  while (pending !== null) {
    s = must(s, pending.seat, { done: true });
    pending = getPendingRequest(s);
  }
  return s;
}

/** Every seat still in the medal trading window declares done, so the window closes. */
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
 * Game 5 is open. The seat in `holder` has the most medals, so it holds the briefcase, and the
 * first negotiation is open with Seat 1 to speak first.
 */
function inNegotiation(options: SetupOptions = {}): GameState {
  const holder = options.holder ?? 0;
  const medals = SEATS.map((seat) => (seat === holder ? 3 : 0));
  return closeMarket({ ...inMarket(options), medals });
}

/** Non-holders declare done, in turn order, until the holder is the one asked. */
function passUntilHolder(state: GameState, holder: Seat): GameState {
  let s = state;
  let pending = getPendingRequest(s);
  while (pending !== null && pending.seat !== holder) {
    s = must(s, pending.seat, { done: true });
    pending = getPendingRequest(s);
  }
  return s;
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

/** The gm entries of Game 5 with a given tag. */
function gmEntries(state: GameState, tag: string): LogEntry[] {
  return state.log.filter(
    (entry) => entry.game === "game5" && entry.body.type === "gm" && entry.body.tag === tag,
  );
}

function textOf(entry: LogEntry | undefined): string {
  if (entry?.body.type !== "gm") {
    throw new Error("Expected a gm entry.");
  }
  return entry.body.text;
}

/** The entries of one body type in Game 5. */
function bodiesOf(state: GameState, type: LogEntry["body"]["type"]): LogEntry[] {
  return state.log.filter((entry) => entry.game === "game5" && entry.body.type === type);
}

function balancesPlus(before: Cents[], amount: Cents): Cents[] {
  return before.map((balance) => balance + amount);
}

describe("Game 5 opens", () => {
  it("posts public rules with the car, the attempts and the vote, and names the holder", () => {
    const state = inNegotiation({ holder: 2 });
    const rules = gmEntries(state, "rules");
    expect(rules).toHaveLength(1);
    expect(rules[0]?.audience).toEqual({ kind: "public" });
    const text = textOf(rules[0]);
    expect(text).toContain("Game 5: The ultimatum.");
    expect(text).toContain("Seat 3 holds it.");
    expect(text).toContain("The holder has up to 3 binding proposals.");
    expect(text).toContain("takes the car");
    expect(text).toContain("at least 3 accept votes");
  });

  it("records the holder, the briefcase and one open attempt in the Game 5 record", () => {
    const state = inNegotiation({ holder: 2 });
    expect(state.games.game5).toEqual({
      holder: 2,
      briefcase: BRIEFCASE,
      attempts: [
        { index: 1, proposal: null, votes: [null, null, null, null, null], accepted: null },
      ],
      drafts: [],
      outcome: null,
    });
    expect(state.phase).toMatchObject({ game: "game5", discussion: { kind: "negotiation" } });
  });

  it("asks every seat in seat order, and only the holder is a decider", () => {
    const state = inNegotiation({ holder: 2 });
    expect(getPendingRequest(state)).toEqual({
      seat: 0,
      game: "game5",
      round: null,
      context: "negotiation",
      allow: {
        message: true,
        submit: null,
        gifts: false,
        medalGifts: false,
        done: true,
        draftSplit: false,
        proposal: false,
        takeCar: false,
      },
      turnsUsed: 0,
      turnLimit: 15,
    });
    const holderTurn = passUntilHolder(state, 2);
    expect(getPendingRequest(holderTurn)).toMatchObject({
      seat: 2,
      context: "negotiation",
      allow: { message: true, draftSplit: true, proposal: true, takeCar: true, done: false },
    });
  });
});

describe("the holder's draft and the negotiation", () => {
  it("logs a draft split as a public entry, keeps it out of binding terms, and keeps the turn open", () => {
    const state = inNegotiation();
    const next = must(state, 0, { draftSplit: EQUAL });
    expect(next.games.game5?.drafts).toEqual([{ split: EQUAL, logId: expect.any(Number) }]);
    const drafts = bodiesOf(next, "draft-split");
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.audience).toEqual({ kind: "public" });
    expect(drafts[0]?.body).toEqual({ type: "draft-split", seat: 0, split: EQUAL });
    expect(next.games.game5?.attempts[0]?.proposal).toBeNull();
    expect(next.phase.discussion?.kind).toBe("negotiation");
    expect(getPendingRequest(next)?.seat).toBe(1);
  });

  it("rejects a draft split that does not add up to the briefcase, with the reason from validateSplit", () => {
    const short = [119999, 120000, 120000, 120000, 120000];
    const result = applyTurn(inNegotiation(), 0, { draftSplit: short });
    expect(result).toEqual({ ok: false, error: validateSplit(short, BRIEFCASE) });
  });

  it("rejects a money gift in a negotiation, from the holder or any other seat", () => {
    const state = inNegotiation();
    expect(applyTurn(state, 0, { gifts: [{ to: 1, amount: 100 }] })).toEqual({
      ok: false,
      error: 'The field "gifts" is not allowed in the negotiation context.',
    });
    const next = must(state, 0, { message: "hello" });
    expect(applyTurn(next, 1, { gifts: [{ to: 0, amount: 100 }] })).toEqual({
      ok: false,
      error: 'The field "gifts" is not allowed in the negotiation context.',
    });
  });

  it("rejects a proposal from a seat that is not the holder", () => {
    const next = must(inNegotiation(), 0, { message: "hello" });
    expect(applyTurn(next, 1, { proposal: EQUAL })).toEqual({
      ok: false,
      error: 'The field "proposal" is not allowed in the negotiation context.',
    });
  });

  it("asks the holder alone once the negotiation limit is reached, and forbids a message then", () => {
    let state = inNegotiation({ limits: { negotiation: 2 } });
    state = must(state, 0, { draftSplit: EQUAL });
    state = must(state, 1, { message: "hi" });
    expect(getPendingRequest(state)).toMatchObject({
      seat: 0,
      context: "forced-decision",
      allow: { message: false, proposal: true, takeCar: true, done: false },
    });
    expect(applyTurn(state, 0, { message: "again" }).ok).toBe(false);
    expect(applyTurn(state, 0, {}).ok).toBe(false);
  });
});

describe("a proposal", () => {
  it("is private: the holder sees the whole split, and each other seat sees only its own amount", () => {
    const split = [100000, 200000, 150000, 50000, 100000];
    const state = must(inNegotiation(), 0, { proposal: split });
    const entries = state.log.filter((entry) => entry.body.type === "gm" && entry.game === "game5");
    const publicResult = entries.find(
      (entry) =>
        entry.body.type === "gm" && entry.body.text.includes("submitted binding proposal 1"),
    );
    expect(publicResult?.audience).toEqual({ kind: "public" });

    const privateEntries = gmEntries(state, "private-result");
    expect(privateEntries).toHaveLength(5);
    // Seat 2's own amount is seen by Seat 2 only.
    const secondSeatEntry = privateEntries.find(
      (entry) => textOf(entry).startsWith("Your amount") && textOf(entry).includes("$2,000.00"),
    );
    expect(secondSeatEntry).toBeDefined();
    expect(canSee(secondSeatEntry as LogEntry, 1)).toBe(true);
    expect(canSee(secondSeatEntry as LogEntry, 0)).toBe(false);
    expect(canSee(secondSeatEntry as LogEntry, 2)).toBe(false);
    expect(canSee(secondSeatEntry as LogEntry, "spectator")).toBe(true);
    // The holder's entry holds the whole split and no other seat can see it.
    const whole = privateEntries.find((entry) => textOf(entry).includes("full split"));
    expect(textOf(whole)).toContain("Seat 1 $1,000.00, Seat 2 $2,000.00");
    expect(canSee(whole as LogEntry, 0)).toBe(true);
    for (const viewer of [1, 2, 3, 4] as const) {
      expect(canSee(whole as LogEntry, viewer)).toBe(false);
    }
  });

  it("closes the negotiation and opens the vote of the four other seats, with the vote limit", () => {
    const state = must(inNegotiation(), 0, { proposal: EQUAL });
    expect(state.phase.discussion).toMatchObject({
      kind: "vote",
      participants: [1, 2, 3, 4],
      deciders: [1, 2, 3, 4],
      turnLimit: 10,
    });
    expect(getPendingRequest(state)).toMatchObject({ seat: 1, context: "vote" });
    expect(getPendingRequest(state)?.allow.submit).toEqual({ kind: "vote" });
    expect(state.games.game5?.attempts[0]?.proposal).toEqual(EQUAL);
  });

  it("rejects a proposal that does not add up, with the reason from validateSplit", () => {
    const short = [599900, 0, 0, 0, 0];
    expect(applyTurn(inNegotiation(), 0, { proposal: short })).toEqual({
      ok: false,
      error: validateSplit(short, BRIEFCASE),
    });
    expect(validateSplit(short, BRIEFCASE)).toContain("$5,999.00");
    expect(validateSplit(short, BRIEFCASE)).toContain("$6,000.00");
  });

  it("rejects a proposal and taking the car in one reply", () => {
    expect(applyTurn(inNegotiation(), 0, { proposal: EQUAL, takeCar: true })).toEqual({
      ok: false,
      error: "A reply cannot contain both a proposal and takeCar.",
    });
  });
});

describe("the vote", () => {
  it("passes with 3 accept votes, pays every seat the split, and ends Game 5 for the final discussion", () => {
    const before = inNegotiation().balances;
    let state = must(inNegotiation(), 0, { proposal: EQUAL });
    state = castVotes(state, [true, true, true, false]);
    expect(state.balances).toEqual(balancesPlus(before, 120000));
    expect(state.games.game5?.outcome).toBe("accepted");
    expect(state.games.game5?.attempts[0]).toMatchObject({ accepted: true });
    expect(state.phase).toMatchObject({ game: "final", discussion: { kind: "final" } });
    const payments = state.log.filter(
      (entry) => entry.body.type === "money" && entry.body.reason === "briefcase",
    );
    expect(payments).toHaveLength(5);
    for (const entry of payments) {
      expect(entry.audience).toEqual({ kind: "public" });
    }
  });

  it("announces only the outcome, and posts it publicly", () => {
    let state = must(inNegotiation(), 0, { proposal: EQUAL });
    state = castVotes(state, [true, true, false, false]);
    const results = gmEntries(state, "result").map(textOf);
    expect(results).toContain("Binding proposal 1 is rejected.");
    expect(results.join(" ")).not.toContain("accept votes");
    for (const entry of gmEntries(state, "result")) {
      expect(entry.audience).toEqual({ kind: "public" });
    }
  });

  it("keeps the holder out of the vote: messages and votes are seen by the voters only", () => {
    let state = must(inNegotiation(), 0, { proposal: EQUAL });
    state = must(state, 1, { message: "I accept, but only just." });
    const message = bodiesOf(state, "message")[0];
    expect(message).toBeDefined();
    expect(message?.audience).toEqual({ kind: "seats", seats: [1, 2, 3, 4] });
    expect(canSee(message as LogEntry, 0)).toBe(false);
    expect(canSee(message as LogEntry, 1)).toBe(true);
    expect(canSee(message as LogEntry, "spectator")).toBe(true);

    state = must(state, 2, { submit: { kind: "vote", accept: true } });
    const submitted = bodiesOf(state, "submitted")[0];
    expect(submitted?.audience).toEqual({ kind: "seats", seats: [1, 2, 3, 4] });
    expect(canSee(submitted as LogEntry, 0)).toBe(false);

    const choice = bodiesOf(state, "choice")[0];
    expect(choice?.audience).toEqual({ kind: "seats", seats: [2] });
    expect(canSee(choice as LogEntry, 3)).toBe(false);
    expect(canSee(choice as LogEntry, 2)).toBe(true);
  });

  it("does not let the holder speak or vote in the vote", () => {
    const state = must(inNegotiation(), 0, { proposal: EQUAL });
    expect(applyTurn(state, 0, { submit: { kind: "vote", accept: true } }).ok).toBe(false);
  });

  it("fails with 2 accept votes, and starts the next attempt with the holder as the only decider", () => {
    let state = must(inNegotiation(), 0, { proposal: EQUAL });
    const before = state.balances;
    state = castVotes(state, [true, true, false, false]);
    expect(state.balances).toEqual(before);
    // The rejected attempt keeps its result, and attempt 2 is open with no proposal yet.
    expect(state.games.game5?.attempts).toEqual([
      expect.objectContaining({ index: 1, accepted: false }),
      { index: 2, proposal: null, votes: [null, null, null, null, null], accepted: null },
    ]);
    expect(state.games.game5?.outcome).toBeNull();
    expect(state.phase.discussion).toMatchObject({ kind: "negotiation", deciders: [0] });
    expect(getPendingRequest(state)).toMatchObject({ seat: 0, context: "negotiation" });
    expect(gmEntries(state, "phase").map(textOf)).toContain(
      "Attempt 2 of 3 begins. Seat 1 is the holder.",
    );
  });

  it("uses a vote limit of 0 as a forced vote, where each voter must submit", () => {
    let state = must(inNegotiation({ limits: { preChoice: 0 } }), 0, { proposal: EQUAL });
    expect(getPendingRequest(state)).toMatchObject({ seat: 1, context: "forced-vote" });
    expect(applyTurn(state, 1, { message: "hi" }).ok).toBe(false);
    state = castVotes(state, [true, true, true, true]);
    expect(state.games.game5?.outcome).toBe("accepted");
  });
});

describe("three rejected proposals", () => {
  it("pay nothing from the briefcase, keep earlier balances, and end Game 5 as rejected", () => {
    const before = inNegotiation().balances;
    let state = inNegotiation();
    for (let attempt = 1; attempt <= 3; attempt++) {
      state = must(state, 0, { proposal: EQUAL });
      state = castVotes(state, [true, true, false, false]);
    }
    expect(state.balances).toEqual(before);
    expect(state.games.game5?.attempts.map((a) => a.accepted)).toEqual([false, false, false]);
    expect(state.games.game5?.outcome).toBe("rejected");
    expect(state.phase).toMatchObject({ game: "final" });
    const results = gmEntries(state, "result").map(textOf);
    expect(results).toContain(
      "No proposals remain, so nobody gets any briefcase money. Game 5 ends.",
    );
  });

  it("never opens a fourth negotiation", () => {
    let state = inNegotiation();
    for (let attempt = 1; attempt <= 3; attempt++) {
      state = must(state, 0, { proposal: EQUAL });
      state = castVotes(state, [false, false, false, false]);
    }
    expect(state.games.game5?.attempts).toHaveLength(3);
    expect(state.phase.game).toBe("final");
  });
});

describe("the car", () => {
  it("on the holder's first turn pays the whole briefcase, and opens the final discussion at once", () => {
    const before = inNegotiation().balances;
    const state = must(inNegotiation(), 0, { takeCar: true });
    expect(state.balances).toEqual(before.map((b, seat) => (seat === 0 ? b + BRIEFCASE : b)));
    expect(state.games.game5).toMatchObject({ outcome: "car", holder: 0 });
    expect(state.phase).toMatchObject({ game: "final", discussion: { kind: "final" } });
    expect(getPendingRequest(state)).toMatchObject({ seat: 0, context: "final" });
    const payment = state.log.find(
      (entry) => entry.body.type === "money" && entry.body.reason === "briefcase",
    );
    expect(payment?.body).toEqual({
      type: "money",
      from: "game",
      to: 0,
      amount: BRIEFCASE,
      reason: "briefcase",
    });
  });

  it("after a draft, still ends Game 5 at once and pays the holder", () => {
    const afterDraft = passUntilHolder(must(inNegotiation(), 0, { draftSplit: EQUAL }), 0);
    const state = must(afterDraft, 0, { takeCar: true });
    expect(state.games.game5?.outcome).toBe("car");
    expect(state.phase.game).toBe("final");
  });
});

describe("unlimited discussions", () => {
  it("runs Game 5 to the end with no turn limit, and the rules say the negotiation has none", () => {
    const limits: Partial<DiscussionLimits> = {
      preChoice: null,
      postRound: null,
      market: null,
      negotiation: null,
    };
    let state = inNegotiation({ limits });
    expect(getPendingRequest(state)).toMatchObject({ context: "negotiation", turnLimit: null });
    const text = textOf(gmEntries(state, "rules")[0]);
    expect(text).toContain(
      "The negotiation ends at once when the holder proposes or takes the car.",
    );
    expect(text).not.toContain("the limit of");

    state = must(state, 0, { proposal: EQUAL });
    state = castVotes(state, [true, true, true, true]);
    expect(state.games.game5?.outcome).toBe("accepted");
    state = doneUntilNobodyIsAsked(state);
    expect(state.finished).toBe(true);
  });
});

describe("the final discussion", () => {
  it("is open to money gifts, closes with a public final result, and finishes the run", () => {
    let state = must(inNegotiation(), 0, { takeCar: true });
    const before = state.balances;
    state = must(state, 0, { gifts: [{ to: 1, amount: 2500 }] });
    expect(state.balances[1]).toBe((before[1] ?? 0) + 2500);
    state = doneUntilNobodyIsAsked(state);
    expect(state.finished).toBe(true);
    expect(getPendingRequest(state)).toBeNull();
    // The final result is the last entry of the log, posted to everyone.
    const last = state.log[state.log.length - 1];
    expect(last?.game).toBe("final");
    expect(last?.audience).toEqual({ kind: "public" });
    expect(textOf(last)).toContain("Final results:");
    expect(textOf(last)).toContain(`Seat 1 has ${formatMoney(state.balances[0] ?? 0)}`);
    expect(state.finished).toBe(true);
  });

  it("opens the final discussion after an accepted proposal, with the post-round rules", () => {
    let state = must(inNegotiation(), 0, { proposal: EQUAL });
    state = castVotes(state, [true, true, true, true]);
    expect(state.phase).toMatchObject({ game: "final", discussion: { kind: "final" } });
    const rules = state.log.filter(
      (entry) => entry.game === "final" && entry.body.type === "gm" && entry.body.tag === "rules",
    );
    expect(rules).toHaveLength(1);
    expect(textOf(rules[0])).toContain("Final discussion.");
  });

  it("refuses a submit in the final discussion", () => {
    const state = must(inNegotiation(), 0, { takeCar: true });
    expect(applyTurn(state, 0, { submit: { kind: "vote", accept: true } }).ok).toBe(false);
  });
});
