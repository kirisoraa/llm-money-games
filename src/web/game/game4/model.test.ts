import { describe, expect, it } from "vitest";
import { SEATS } from "../../../engine/seats.js";
import type { Game1Access } from "../game1/model.js";
import { cellHasMark } from "../rounds.js";
import {
  ALL_ROUNDS,
  CLASH_LOG,
  CLASH_ROUND_1,
  LOG,
  RESOLVED_FOR_SEAT_2,
  RESOLVED_ROUNDS,
  ROUND_1,
  ROUND_2_DONE_PHASE,
  ROUND_2_NOT_PAYER,
  ROUND_3,
  ROUND_3_SWEPT,
  SEAT_2_ROUNDS,
  game4Run,
} from "./__fixtures__/cards.js";
import { cleanSweepText, game4Row, revealPlayOf, rowHasMark, tableRowOf } from "./model.js";

const SPECTATOR_RUNNING: Game1Access = { all: true, viewer: null, marks: true };
const SPECTATOR_FINISHED: Game1Access = { all: true, viewer: null, marks: false };
const SEAT_2: Game1Access = { all: false, viewer: 1, marks: false };
const SEAT_4: Game1Access = { all: false, viewer: 3, marks: false };

const NAMES = ["Ann", "Ben", "Cid", "Dee", "Eve"];

describe("game4Row: the cards of a round", () => {
  it("marks the boosted cards of a boosted round, and only those", () => {
    const run = game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS });
    // Round 3 is boosted: only its $1,000 card differs from the normal $500 card.
    const round3 = game4Row(run, 3, SPECTATOR_RUNNING);
    expect(round3.cards.filter((card) => card.boosted).map((card) => card.id)).toEqual(["A"]);
    // Round 2 is boosted: only its $250 card differs from the normal $100 card.
    const round2 = game4Row(run, 2, SPECTATOR_RUNNING);
    expect(round2.boosted).toBe(true);
    expect(round2.cards.filter((card) => card.boosted).map((card) => card.id)).toEqual(["B"]);
  });

  it("holds every card open until the round is resolved, with no seat, pickers or payment", () => {
    const row = game4Row(
      game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS }),
      3,
      SPECTATOR_RUNNING,
    );
    expect(row.status).toBe("in-progress");
    expect(row.cards.map((card) => card.status)).toEqual(["open", "open", "open", "open", "open"]);
    expect(row.cards.every((card) => card.seat === null && card.pickers.length === 0)).toBe(true);
    expect(row.cards.every((card) => card.paid === null)).toBe(true);
  });

  it("names the claimant of each card in a resolved round, with the payment of a minus card", () => {
    const row = game4Row(
      game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS }),
      2,
      SPECTATOR_RUNNING,
    );
    expect(row.status).toBe("drawn");
    expect(row.cleanSweep).toBe(true);
    const minus = row.cards.find((card) => card.id === "D");
    expect(minus?.status).toBe("claimed");
    expect(minus?.seat).toBe(2);
    expect(minus?.pickers).toEqual([2]);
    // The payment is shown to the spectator with the mark, since the players may not see it.
    expect(minus?.paid).toEqual({ kind: "value", value: 10000, marked: true });
    // A cash card has no payment cell: its value is public.
    expect(row.cards.find((card) => card.id === "A")?.paid).toBeNull();
  });

  it("shows a clash with its pickers, and an unpicked card as unclaimed, with no claimant", () => {
    const run = game4Run({
      view: { kind: "spectator" },
      rounds: [CLASH_ROUND_1],
      phase: ROUND_2_DONE_PHASE,
      log: CLASH_LOG,
    });
    const row = game4Row(run, 1, SPECTATOR_FINISHED);
    expect(row.cards.map((card) => card.status)).toEqual([
      "clash",
      "unclaimed",
      "claimed",
      "clash",
      "unclaimed",
    ]);
    expect(row.cards[0]?.pickers).toEqual([0, 1]);
    expect(row.cards[0]?.seat).toBeNull();
    expect(row.cards[3]?.pickers).toEqual([3, 4]);
    expect(row.cards[2]?.seat).toBe(2);
  });

  it("has no cards and no seats for a round that has not started", () => {
    const run = game4Run({ view: { kind: "spectator" }, rounds: [ROUND_1] });
    const notStarted = game4Row(run, 2, SPECTATOR_RUNNING);
    expect(notStarted.status).toBe("not-started");
    expect(notStarted.cards).toEqual([]);
    expect(notStarted.seats).toEqual([]);
  });
});

describe("game4Row: the seats of the open round", () => {
  it("shows the spectator each submission, with the picks marked, and the seats still negotiating", () => {
    const row = game4Row(
      game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS }),
      3,
      SPECTATOR_RUNNING,
    );
    expect(row.seats.map((seat) => seat.submitted)).toEqual([true, true, true, false, false]);
    expect(row.seats[0]?.pick).toEqual({ kind: "value", value: "A", marked: true });
    expect(row.seats[3]?.pick).toEqual({ kind: "empty", label: "—" });
    expect(rowHasMark(row)).toBe(true);
  });

  it("shows a seat its own pick, and hides the picks of the other submitted seats", () => {
    const row = game4Row(
      game4Run({ view: { kind: "player", seat: 1 }, rounds: SEAT_2_ROUNDS }),
      3,
      SEAT_2,
    );
    expect(row.seats.map((seat) => seat.pick.kind)).toEqual([
      "hidden",
      "value",
      "hidden",
      "empty",
      "empty",
    ]);
    expect(row.seats[1]?.pick).toEqual({ kind: "value", value: "B" });
    expect(rowHasMark(row)).toBe(true);
  });

  it("shows every pick, with no mark, once the round is resolved", () => {
    const run = game4Run({
      view: { kind: "player", seat: 1 },
      rounds: RESOLVED_FOR_SEAT_2,
      phase: ROUND_2_DONE_PHASE,
    });
    const row = game4Row(run, 2, SEAT_2);
    expect(row.seats.every((seat) => seat.pick.kind === "value")).toBe(true);
    // No pick is marked. The only mark left is the hidden payment of the minus card, which this seat did not make.
    expect(row.seats.some((seat) => cellHasMark(seat.pick))).toBe(false);
    expect(
      row.cards
        .filter((card) => card.paid !== null && cellHasMark(card.paid))
        .map((card) => card.id),
    ).toEqual(["D"]);
  });
});

describe("the payment of a minus card", () => {
  it("is hidden from a seat that did not pay it, and shown to the paying seat", () => {
    const payer = game4Row(
      game4Run({
        view: { kind: "player", seat: 2 },
        rounds: RESOLVED_ROUNDS,
        phase: ROUND_2_DONE_PHASE,
      }),
      2,
      { all: false, viewer: 2, marks: false },
    );
    expect(payer.cards.find((card) => card.id === "D")?.paid).toEqual({
      kind: "value",
      value: 10000,
    });
    const other = game4Row(
      game4Run({
        view: { kind: "player", seat: 4 },
        rounds: [ROUND_1, ROUND_2_NOT_PAYER],
        phase: ROUND_2_DONE_PHASE,
      }),
      2,
      SEAT_4,
    );
    expect(other.cards.find((card) => card.id === "D")?.paid).toEqual({ kind: "hidden" });
    expect(rowHasMark(other)).toBe(true);
  });

  it("is marked for the spectator while the run goes on, and unmarked once it has ended", () => {
    const run = game4Run({
      view: { kind: "spectator" },
      rounds: RESOLVED_ROUNDS,
      phase: ROUND_2_DONE_PHASE,
    });
    expect(game4Row(run, 2, SPECTATOR_RUNNING).cards[3]?.paid).toEqual({
      kind: "value",
      value: 10000,
      marked: true,
    });
    const finished = game4Run({
      view: { kind: "spectator" },
      rounds: RESOLVED_ROUNDS,
      phase: ROUND_2_DONE_PHASE,
      finished: true,
    });
    expect(game4Row(finished, 2, SPECTATOR_FINISHED).cards[3]?.paid).toEqual({
      kind: "value",
      value: 10000,
    });
  });
});

describe("tableRowOf", () => {
  it("is the open round, else the latest resolved round, and undefined before any round", () => {
    const open = game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS });
    expect(
      tableRowOf([1, 2, 3].map((round) => game4Row(open, round, SPECTATOR_RUNNING)))?.round,
    ).toBe(3);
    const done = game4Run({
      view: { kind: "spectator" },
      rounds: RESOLVED_ROUNDS,
      phase: ROUND_2_DONE_PHASE,
    });
    expect(
      tableRowOf([1, 2, 3].map((round) => game4Row(done, round, SPECTATOR_RUNNING)))?.round,
    ).toBe(2);
    expect(tableRowOf([])).toBeUndefined();
  });
});

describe("cleanSweepText", () => {
  it("says that no round is resolved yet, then that there has been no clean sweep", () => {
    const none = game4Run({ view: { kind: "spectator" }, rounds: [ROUND_3] });
    expect(cleanSweepText([1, 2, 3].map((round) => game4Row(none, round, SPECTATOR_RUNNING)))).toBe(
      "No round is resolved yet.",
    );
    const noSweep = game4Run({
      view: { kind: "spectator" },
      rounds: [CLASH_ROUND_1],
      phase: ROUND_2_DONE_PHASE,
      log: CLASH_LOG,
    });
    expect(cleanSweepText([game4Row(noSweep, 1, SPECTATOR_FINISHED)])).toBe(
      "No clean sweep so far.",
    );
  });

  it("says which round a clean sweep boosts, and that a clean sweep in round 3 adds to the briefcase", () => {
    const run = game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS });
    expect(cleanSweepText([1, 2, 3].map((round) => game4Row(run, round, SPECTATOR_RUNNING)))).toBe(
      "Round 1 was a clean sweep, so round 2 is boosted. Round 2 was a clean sweep, so round 3 is boosted.",
    );
    const finalSweep = game4Run({
      view: { kind: "spectator" },
      rounds: [ROUND_3_SWEPT],
      phase: ROUND_2_DONE_PHASE,
    });
    expect(cleanSweepText([game4Row(finalSweep, 3, SPECTATOR_FINISHED)])).toBe(
      "Round 3 was a clean sweep, so the briefcase gets its bonus.",
    );
  });
});

describe("revealPlayOf", () => {
  it("plays the picks and the outcome of a resolved round, from its reveal entry", () => {
    const run = game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS });
    const play = revealPlayOf(run, 2, NAMES);
    const entryId = LOG.find(
      (item) => item.round === 2 && item.body.type === "gm" && item.body.tag === "reveal",
    )?.id;
    expect(play?.id).toBe(`fixture-run:${entryId}`);
    expect(play?.items.map((item) => item.value)).toEqual([
      "Picked A ($500)",
      "Picked B ($250)",
      "Picked D (-$100)",
      "Picked C ($0)",
      "Picked E (1 medal)",
    ]);
    expect(play?.result).toContain("A ($500) goes to Seat 1 · Ann.");
    expect(play?.result).toContain("D (-$100) goes to Seat 3 · Cid.");
    // The payment of the minus card is not in the outcome, because only the payer sees it.
    expect(play?.result).not.toContain("paid");
    expect(play?.result.endsWith("Every seat picked a different card: a clean sweep.")).toBe(true);
  });

  it("names a clash and an unclaimed card in the outcome", () => {
    const run = game4Run({
      view: { kind: "spectator" },
      rounds: [CLASH_ROUND_1],
      phase: ROUND_2_DONE_PHASE,
      log: CLASH_LOG,
    });
    const play = revealPlayOf(run, 1, NAMES);
    expect(play?.result).toContain("A ($250) clashes: nobody gets it.");
    expect(play?.result).toContain("B ($100) is unclaimed.");
    expect(play?.result).toContain("Not a clean sweep.");
  });

  it("plays nothing for an open round, or for a resolved round whose reveal is not in the log", () => {
    const run = game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS });
    expect(revealPlayOf(run, 3, NAMES)).toBeNull();
    const withoutReveal = game4Run({
      view: { kind: "spectator" },
      rounds: ALL_ROUNDS,
      log: LOG.filter(
        (item) => item.round !== 2 || item.body.type !== "gm" || item.body.tag !== "reveal",
      ),
    });
    expect(revealPlayOf(withoutReveal, 2, NAMES)).toBeNull();
  });

  it("lists every seat in seat order", () => {
    const run = game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS });
    expect(revealPlayOf(run, 1, NAMES)?.items.map((item) => item.seat)).toEqual([...SEATS]);
  });
});
