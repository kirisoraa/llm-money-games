import { describe, expect, it } from "vitest";
import { entry, runOf } from "../__fixtures__/runView.js";
import {
  PRIVATE_LOG,
  SEAT1_ROUNDS,
  SEAT2_ROUNDS,
  SPECTATOR_LOG,
  SPECTATOR_ROUNDS,
  gameOneRun,
} from "./__fixtures__/draw.js";
import {
  type Game1Access,
  GAME1_ROUNDS,
  accessOf,
  drawEntryOf,
  drawPlayOf,
  roundRow,
  rowHasMark,
} from "./model.js";

/** The spectator of a run that goes on: sees everything, and the players may not, so the values carry the mark. */
const SPECTATOR: Game1Access = { all: true, viewer: null, marks: true };
const SEAT2: Game1Access = { all: false, viewer: 1, marks: false };
const SEAT1: Game1Access = { all: false, viewer: 0, marks: false };

/** The rules text of the public log, and seat 2's private results, as the view of seat 2 has them. */
const SEAT2_LOG = [
  entry(0, "game1", { type: "gm", text: "Game 1 rules.", tag: "rules" }, { round: 1 }),
  ...PRIVATE_LOG.slice(1),
];

describe("accessOf", () => {
  it("gives the spectator of a run that goes on the whole game, with the marks", () => {
    expect(accessOf(runOf())).toEqual({ all: true, viewer: null, marks: true });
    expect(accessOf(runOf({ view: { kind: "player", seat: 2 } }))).toEqual({
      all: false,
      viewer: 2,
      marks: false,
    });
  });

  it("gives a finished run the whole game to every viewer, and no marks", () => {
    expect(accessOf(runOf({ finished: true }))).toEqual({ all: true, viewer: null, marks: false });
    expect(accessOf(runOf({ view: { kind: "player", seat: 2 }, finished: true }))).toEqual({
      all: true,
      viewer: 2,
      marks: false,
    });
  });
});

describe("the spectator's ledger", () => {
  it("shows every box, the total, the winner and the payout of each resolved round, with the marks", () => {
    const first = roundRow(
      gameOneRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS, log: [] }),
      1,
      SPECTATOR,
    );
    expect(first.status).toBe("drawn");
    expect(first.winner).toEqual({ kind: "value", value: 0, marked: true });
    expect(first.total).toEqual({ kind: "value", value: 20, marked: true });
    expect(first.payout).toEqual({ kind: "value", value: 500, marked: true });
    expect(first.seats.map((cell) => cell.tickets)).toEqual([
      { kind: "value", value: 13, marked: true },
      { kind: "value", value: 2, marked: true },
      { kind: "value", value: 0, marked: true },
      { kind: "value", value: 5, marked: true },
      { kind: "value", value: 0, marked: true },
    ]);
    expect(first.seats.map((cell) => cell.result.kind === "value" && cell.result.value)).toEqual([
      "won",
      "lost",
      "lost",
      "lost",
      "lost",
    ]);
    // The result of each seat reveals the winner of a round that the players do not know, so it is marked too.
    expect(first.seats.every((cell) => cell.result.kind === "value" && cell.result.marked)).toBe(
      true,
    );
  });

  it("shows the advertised prize of each round, public and unmarked", () => {
    const run = gameOneRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS, log: [] });
    expect([1, 2, 3].map((round) => roundRow(run, round, SPECTATOR).prize)).toEqual([
      { kind: "value", value: 10000 },
      { kind: "value", value: 30000 },
      { kind: "value", value: 50000 },
    ]);
  });

  it("says that nobody won the final round, which is public, so it is not marked", () => {
    const last = roundRow(
      gameOneRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS, log: [] }),
      GAME1_ROUNDS,
      SPECTATOR,
    );
    expect(last.winner).toEqual({ kind: "empty", label: "Nobody" });
    expect(last.payout).toEqual({ kind: "empty", label: "No prize" });
    expect(last.total).toEqual({ kind: "value", value: 0, marked: true });
  });

  it("marks that nobody won a round before the final one, because the players do not know it", () => {
    const run = gameOneRun({
      view: { kind: "spectator" },
      rounds: [
        {
          round: 1,
          tickets: [0, 0, 0, 0, 0],
          total: 0,
          winner: null,
          prize: 0,
          resolved: true,
        },
      ],
      log: [],
    });
    const row = roundRow(run, 1, SPECTATOR);
    expect(row.winner).toEqual({ kind: "empty", label: "Nobody", marked: true });
    expect(row.payout).toEqual({ kind: "empty", label: "No prize", marked: true });
  });

  it("shows a round that has not started with empty cells, and a box that is not entered as such", () => {
    const run = gameOneRun({
      view: { kind: "spectator" },
      rounds: [
        {
          round: 1,
          tickets: [3, null, null, null, null],
          total: 0,
          winner: null,
          prize: 0,
          resolved: false,
        },
      ],
      log: [],
    });
    const notStarted = roundRow(run, 2, SPECTATOR);
    expect(notStarted.status).toBe("not-started");
    expect(notStarted.prize).toEqual({ kind: "value", value: 30000 });
    expect(notStarted.winner).toEqual({ kind: "empty", label: "Not drawn" });
    expect(notStarted.seats.every((cell) => cell.tickets.kind === "empty")).toBe(true);

    const open = roundRow(run, 1, SPECTATOR);
    expect(open.status).toBe("in-progress");
    expect(open.total).toEqual({ kind: "empty", label: "—" });
    // A seat that has not submitted reads Waiting. The submission is public, so the label carries no mark.
    expect(open.seats[1]?.tickets).toEqual({ kind: "empty", label: "Waiting" });
    expect(open.seats[1]?.result).toEqual({ kind: "empty", label: "—" });
  });

  it("reads Submitted for a seat that has submitted in the open round, and its count where the spectator sees it", () => {
    const run = gameOneRun({
      view: { kind: "spectator" },
      rounds: [
        {
          round: 1,
          tickets: [4, null, null, null, null],
          total: 0,
          winner: null,
          prize: 0,
          resolved: false,
        },
      ],
      log: [
        entry(1, "game1", { type: "submitted", seat: 0 }),
        // A submission in another round does not count for this round.
        entry(2, "game1", { type: "submitted", seat: 1 }, { round: 2 }),
      ],
    });
    const row = roundRow(run, 1, SPECTATOR);
    expect(row.seats[0]?.tickets).toEqual({ kind: "value", value: 4, marked: true });
    expect(row.seats[1]?.tickets).toEqual({ kind: "empty", label: "Waiting" });
  });
});

describe("a seat's ledger, while the run goes on", () => {
  const run = gameOneRun({
    view: { kind: "player", seat: 1 },
    rounds: SEAT2_ROUNDS,
    log: SEAT2_LOG,
  });

  it("shows its own boxes and its own result, and hides every other box, with no marks", () => {
    for (const round of [1, 2]) {
      const row = roundRow(run, round, SEAT2);
      // Seat 2 has 2 tickets in round 1 and none in round 2 (see the fixtures), and it lost both rounds.
      expect(row.seats[1]?.tickets).toEqual({ kind: "value", value: round === 1 ? 2 : 0 });
      expect(row.seats[1]?.result).toEqual({ kind: "value", value: "lost" });
      for (const seat of [0, 2, 3, 4]) {
        expect(row.seats[seat]?.tickets).toEqual({ kind: "hidden" });
        expect(row.seats[seat]?.result).toEqual({ kind: "hidden" });
      }
    }
  });

  it("hides the winner, the total and the payout of a round that another seat won, and shows the public prize", () => {
    const row = roundRow(run, 1, SEAT2);
    expect(row.winner).toEqual({ kind: "hidden" });
    expect(row.total).toEqual({ kind: "hidden" });
    expect(row.payout).toEqual({ kind: "hidden" });
    expect(row.prize).toEqual({ kind: "value", value: 10000 });
    expect(row.status).toBe("drawn");
  });

  it("shows the final round's winner to everyone, so that nobody winning it reads as public", () => {
    const row = roundRow(run, GAME1_ROUNDS, SEAT2);
    expect(row.winner).toEqual({ kind: "empty", label: "Nobody" });
    expect(row.payout).toEqual({ kind: "empty", label: "No prize" });
    expect(row.prize).toEqual({ kind: "value", value: 50000 });
    expect(row.total).toEqual({ kind: "hidden" });
    expect(row.seats[0]?.result).toEqual({ kind: "value", value: "lost" });
  });

  it("shows its own box as waiting when the round is open and the seat has not submitted", () => {
    const open = gameOneRun({
      view: { kind: "player", seat: 1 },
      rounds: [
        {
          round: 1,
          tickets: [null, null, null, null, null],
          total: 0,
          winner: null,
          prize: 0,
          resolved: false,
        },
      ],
      log: [],
    });
    const row = roundRow(open, 1, SEAT2);
    expect(row.seats[1]?.tickets).toEqual({ kind: "empty", label: "Waiting" });
    // Another seat that has not submitted is Waiting to every viewer, and its count is not in the view either.
    expect(row.seats[0]?.tickets).toEqual({ kind: "empty", label: "Waiting" });
  });

  it("shows another seat that has submitted as Submitted with the mark, since its count stays secret", () => {
    const open = gameOneRun({
      view: { kind: "player", seat: 1 },
      rounds: [
        {
          round: 1,
          tickets: [null, 2, null, null, null],
          total: 0,
          winner: null,
          prize: 0,
          resolved: false,
        },
      ],
      log: [entry(1, "game1", { type: "submitted", seat: 0 })],
    });
    const row = roundRow(open, 1, SEAT2);
    expect(row.seats[0]?.tickets).toEqual({ kind: "empty", label: "Submitted", marked: true });
    expect(row.seats[1]?.tickets).toEqual({ kind: "value", value: 2 });
    expect(row.seats[2]?.tickets).toEqual({ kind: "empty", label: "Waiting" });
    expect(rowHasMark(row)).toBe(true);
  });

  it("shows the seat's own Submitted without a mark, since its own count is its own", () => {
    const open = gameOneRun({
      view: { kind: "player", seat: 1 },
      rounds: [
        {
          round: 1,
          tickets: [null, null, null, null, null],
          total: 0,
          winner: null,
          prize: 0,
          resolved: false,
        },
      ],
      log: [entry(1, "game1", { type: "submitted", seat: 1 })],
    });
    const row = roundRow(open, 1, SEAT2);
    expect(row.seats[1]?.tickets).toEqual({ kind: "empty", label: "Submitted" });
    expect(rowHasMark(row)).toBe(false);
  });

  it("shows the winner's own total and payout to the winner, with no marks", () => {
    const winnerRun = gameOneRun({
      view: { kind: "player", seat: 0 },
      rounds: SEAT1_ROUNDS,
      log: [],
    });
    const row = roundRow(winnerRun, 1, SEAT1);
    expect(row.winner).toEqual({ kind: "value", value: 0 });
    expect(row.total).toEqual({ kind: "value", value: 20 });
    expect(row.payout).toEqual({ kind: "value", value: 500 });
    expect(row.seats[0]?.result).toEqual({ kind: "value", value: "won" });
    expect(row.seats[1]?.tickets).toEqual({ kind: "hidden" });
  });
});

describe("a finished run", () => {
  it("shows a seat every box, winner, total and payout, as the spectator sees them, with no marks", () => {
    const finished = gameOneRun({
      view: { kind: "player", seat: 1 },
      rounds: SPECTATOR_ROUNDS,
      log: [],
      finished: true,
    });
    const row = roundRow(finished, 1, { all: true, viewer: 1, marks: false });
    expect(row.seats[0]?.tickets).toEqual({ kind: "value", value: 13 });
    expect(row.winner).toEqual({ kind: "value", value: 0 });
    expect(row.payout).toEqual({ kind: "value", value: 500 });
    expect(row.total).toEqual({ kind: "value", value: 20 });
    expect(rowHasMark(row)).toBe(false);
  });

  it("reads a seat's box that was never entered as not entered, not as hidden", () => {
    const finished = gameOneRun({
      view: { kind: "player", seat: 1 },
      rounds: [
        {
          round: 1,
          tickets: [null, null, null, null, null],
          total: 0,
          winner: null,
          prize: null,
          resolved: true,
        },
      ],
      log: [],
      finished: true,
    });
    const row = roundRow(finished, 1, { all: true, viewer: 1, marks: false });
    expect(row.seats[0]?.tickets).toEqual({ kind: "empty", label: "Not entered" });
  });
});

describe("rowHasMark", () => {
  it("is true for the spectator's round, where the players do not know the values", () => {
    const run = gameOneRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS, log: [] });
    expect(rowHasMark(roundRow(run, 1, SPECTATOR))).toBe(true);
  });

  it("is true for a hidden value in a player view, and false for a round where a seat sees everything", () => {
    const run = gameOneRun({ view: { kind: "player", seat: 1 }, rounds: SEAT2_ROUNDS, log: [] });
    expect(rowHasMark(roundRow(run, 1, SEAT2))).toBe(true);
    // A finished run shows every value to every viewer, so no cell is hidden or marked.
    const onlyOwn = gameOneRun({
      view: { kind: "player", seat: 1 },
      rounds: [
        {
          round: 1,
          tickets: [null, 2, null, null, null],
          total: 2,
          winner: 1,
          prize: 5000,
          resolved: true,
        },
      ],
      log: [],
      finished: true,
    });
    expect(rowHasMark(roundRow(onlyOwn, 1, { all: true, viewer: 1, marks: false }))).toBe(false);
  });
});

describe("drawEntryOf", () => {
  it("finds the spectator's reveal for the spectator, and the seat's own result for a seat", () => {
    const spectatorRun = gameOneRun({
      view: { kind: "spectator" },
      rounds: SPECTATOR_ROUNDS,
      log: SPECTATOR_LOG,
    });
    expect(drawEntryOf(spectatorRun, 1, null)?.id).toBe(1);
    expect(drawEntryOf(spectatorRun, 3, null)?.id).toBe(3);

    // The full log holds seat 1's result too, but seat 2 sees only its own entry.
    const seatRun = gameOneRun({
      view: { kind: "player", seat: 1 },
      rounds: SEAT2_ROUNDS,
      log: [...SPECTATOR_LOG, ...PRIVATE_LOG],
    });
    expect(drawEntryOf(seatRun, 1, 1)?.id).toBe(5);
    expect(drawEntryOf(seatRun, 1, 0)?.id).toBe(4);
  });

  it("never returns the spectator's reveal to a seat, and finds nothing where the entry is missing", () => {
    const seatRun = gameOneRun({
      view: { kind: "player", seat: 1 },
      rounds: SEAT2_ROUNDS,
      log: SEAT2_LOG,
    });
    expect(drawEntryOf(seatRun, 1, null)).toBeUndefined();
    expect(drawEntryOf(seatRun, 2, 1)?.id).toBe(6);
    expect(drawEntryOf(seatRun, 1, 2)).toBeUndefined();
  });
});

describe("drawPlayOf", () => {
  it("plays the spectator's draw with each seat's box, the winning seat and the prize, marked", () => {
    const run = gameOneRun({
      view: { kind: "spectator" },
      rounds: SPECTATOR_ROUNDS,
      log: SPECTATOR_LOG,
    });
    const play = drawPlayOf(run, 1, SPECTATOR);
    expect(play?.id).toBe("fixture-run:1");
    expect(play?.marked).toBe(true);
    expect(play?.items.map((item) => item.value)).toEqual([
      "13 tickets",
      "2 tickets",
      "0 tickets",
      "5 tickets",
      "0 tickets",
    ]);
    expect(play?.result).toBe("Seat 1 · Ann holds the winning ticket out of 20 and wins $5.00.");
  });

  it("says that nobody wins a draw with no tickets", () => {
    const run = gameOneRun({
      view: { kind: "spectator" },
      rounds: SPECTATOR_ROUNDS,
      log: SPECTATOR_LOG,
    });
    expect(drawPlayOf(run, 3, SPECTATOR)?.result).toBe("Nobody wins: no tickets were entered.");
  });

  it("plays a seat's draw with its own tickets as the item, and the text of its own result", () => {
    const loser = gameOneRun({
      view: { kind: "player", seat: 1 },
      rounds: SEAT2_ROUNDS,
      log: SEAT2_LOG,
    });
    expect(drawPlayOf(loser, 1, SEAT2)).toEqual({
      id: "fixture-run:5",
      marked: false,
      items: [{ seat: 1, value: "Your tickets: 2" }],
      result: "Your box is empty. You did not win round 1.",
    });

    const winner = gameOneRun({
      view: { kind: "player", seat: 0 },
      rounds: SEAT1_ROUNDS,
      log: PRIVATE_LOG.slice(0, 1),
    });
    expect(drawPlayOf(winner, 1, SEAT1)).toEqual({
      id: "fixture-run:4",
      marked: false,
      items: [{ seat: 0, value: "Your tickets: 13" }],
      result: "You won round 1. The total of all tickets T is 20, and your prize is $5.00.",
    });
  });

  it("plays nothing for a round that is not drawn, or whose entry is not in the log", () => {
    const run = gameOneRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS, log: [] });
    expect(drawPlayOf(run, 1, SPECTATOR)).toBeNull();
    const open = gameOneRun({
      view: { kind: "spectator" },
      rounds: [
        {
          round: 1,
          tickets: [1, null, null, null, null],
          total: 0,
          winner: null,
          prize: 0,
          resolved: false,
        },
      ],
      log: SPECTATOR_LOG,
    });
    expect(drawPlayOf(open, 1, SPECTATOR)).toBeNull();
    expect(drawPlayOf(open, 2, SPECTATOR)).toBeNull();
  });
});
