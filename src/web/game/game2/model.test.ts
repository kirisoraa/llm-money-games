import { describe, expect, it } from "vitest";
import { type Game1Access, accessOf } from "../game1/model.js";
import { LOG, SEAT2_ROUNDS, SPECTATOR_ROUNDS, gameTwoRun } from "./__fixtures__/picks.js";
import { game2Row, multiplierOf, outcomeOf, revealPlayOf, rowHasMark } from "./model.js";

/** The spectator of a run that goes on: sees every pick, and the players may not, so the open round's picks carry the mark. */
const SPECTATOR: Game1Access = { all: true, viewer: null, marks: true };
/** Seat 2, the viewer of the player view. */
const SEAT2: Game1Access = { all: false, viewer: 1, marks: false };

describe("game2Row", () => {
  it("shows a round that has not started with no seats and no submissions", () => {
    const run = gameTwoRun({ view: { kind: "spectator" }, rounds: [], log: [] });
    const row = game2Row(run, 1, SPECTATOR);
    expect(row.status).toBe("not-started");
    expect(row.numbers.every((cell) => cell.seats.length === 0 && !cell.winning)).toBe(true);
    expect(row.submissions).toEqual([]);
  });

  it("reads the status of the open round as in progress, and of another unresolved round as not drawn", () => {
    const run = gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS });
    expect(game2Row(run, 1, SPECTATOR).status).toBe("drawn");
    expect(game2Row(run, 3, SPECTATOR).status).toBe("in-progress");
    const later = gameTwoRun({
      view: { kind: "spectator" },
      rounds: SPECTATOR_ROUNDS,
      phase: { game: "game3", round: null, discussion: null },
    });
    expect(game2Row(later, 3, SPECTATOR).status).toBe("not-drawn");
  });

  it("places each seat in its number column once the round is resolved, and names a clash and the winning number", () => {
    const run = gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS });
    const row = game2Row(run, 1, SPECTATOR);
    expect(row.numbers.map((cell) => cell.seats)).toEqual([[4], [2], [0, 1], [], [3]]);
    // Number 1 is the unique number that wins, number 3 is a clash, and nothing else is named.
    expect(row.numbers.map((cell) => [cell.clash, cell.winning])).toEqual([
      [false, true],
      [false, false],
      [true, false],
      [false, false],
      [false, false],
    ]);
    expect(row.winner).toBe(4);
    expect(row.prize).toBe(2000);
  });

  it("gives the spectator every pick of the open round, marked, and the seats that submitted", () => {
    const run = gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS });
    const row = game2Row(run, 3, SPECTATOR);
    expect(row.status).toBe("in-progress");
    // The open round's seats have no column yet: the picks stay with the submissions.
    expect(row.numbers.every((cell) => cell.seats.length === 0)).toBe(true);
    expect(row.submissions.map((s) => [s.submitted, s.pick])).toEqual([
      [true, { kind: "value", value: 1, marked: true }],
      [true, { kind: "value", value: 2, marked: true }],
      [true, { kind: "value", value: 4, marked: true }],
      [false, { kind: "empty", label: "—" }],
      [false, { kind: "empty", label: "—" }],
    ]);
    expect(rowHasMark(row)).toBe(true);
  });

  it("shows a seat its own pick, and hides the submitted pick of another seat until the round is resolved", () => {
    const run = gameTwoRun({ view: { kind: "player", seat: 1 }, rounds: SEAT2_ROUNDS });
    const row = game2Row(run, 3, SEAT2);
    expect(row.submissions.map((s) => [s.submitted, s.pick])).toEqual([
      [true, { kind: "hidden" }],
      [true, { kind: "value", value: 2 }],
      [true, { kind: "hidden" }],
      [false, { kind: "empty", label: "—" }],
      [false, { kind: "empty", label: "—" }],
    ]);
    // The own pick is the seat's own, so it carries no mark, but the hidden picks of seats 1 and 3 do.
    expect(rowHasMark(row)).toBe(true);
  });

  it("does not mark the picks of a resolved round, which every viewer sees", () => {
    const run = gameTwoRun({ view: { kind: "player", seat: 1 }, rounds: SEAT2_ROUNDS });
    const row = game2Row(run, 1, SEAT2);
    expect(row.numbers.map((cell) => cell.seats)).toEqual([[4], [2], [0, 1], [], [3]]);
    expect(rowHasMark(row)).toBe(false);
  });

  it("does not mark the picks of a finished run, which every viewer sees", () => {
    const finished = gameTwoRun({
      view: { kind: "spectator" },
      rounds: SPECTATOR_ROUNDS,
      finished: true,
    });
    const row = game2Row(finished, 3, accessOf(finished));
    expect(row.submissions[0]?.pick).toEqual({ kind: "value", value: 1 });
    expect(rowHasMark(row)).toBe(false);
  });
});

describe("outcomeOf", () => {
  it("says that nobody wins when no number is unique", () => {
    expect(outcomeOf(2, null, null, 0, ["Ann"])).toBe("No unique number: nobody wins");
  });

  it("names the winner, the unique number, and the prize as the multiplier times the number", () => {
    expect(outcomeOf(1, 4, 1, 2000, ["Ann", "Ben", "Cid", "Dee", "Eve"])).toBe(
      "Seat 5 · Eve wins with the unique number 1: $20.00 × 1 = $20.00.",
    );
    expect(multiplierOf(2)).toBe(5000);
  });

  it("rejects a round that has no multiplier", () => {
    expect(() => multiplierOf(4)).toThrow(RangeError);
  });
});

describe("revealPlayOf", () => {
  it("plays a resolved round once, with each pick and the outcome, keyed to the reveal entry", () => {
    const run = gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS });
    const play = revealPlayOf(run, 1, ["Ann", "Ben", "Cid", "Dee", "Eve"]);
    expect(play?.id).toBe("fixture-run:6");
    expect(play?.items.map((item) => item.value)).toEqual([
      "Picked 3",
      "Picked 3",
      "Picked 2",
      "Picked 5",
      "Picked 1",
    ]);
    expect(play?.result).toBe("Seat 5 · Eve wins with the unique number 1: $20.00 × 1 = $20.00.");
  });

  it("has no play for an open round, or for a resolved round whose reveal is not in the log", () => {
    const run = gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS });
    expect(revealPlayOf(run, 3, ["a"])).toBeNull();
    const missing = gameTwoRun({
      view: { kind: "spectator" },
      rounds: SPECTATOR_ROUNDS,
      log: LOG.filter((item) => item.body.type !== "gm" || item.body.tag !== "reveal"),
    });
    expect(revealPlayOf(missing, 1, ["a"])).toBeNull();
  });

  it("names the no-winner round in the same words", () => {
    const run = gameTwoRun({ view: { kind: "player", seat: 1 }, rounds: SEAT2_ROUNDS });
    expect(revealPlayOf(run, 2, ["a"])?.result).toBe("No unique number: nobody wins");
  });
});
