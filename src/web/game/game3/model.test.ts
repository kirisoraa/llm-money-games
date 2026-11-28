import { describe, expect, it } from "vitest";
import { type Game1Access, accessOf } from "../game1/model.js";
import { cellHasMark } from "../rounds.js";
import {
  FINISHED_LOG,
  FINISHED_RECORD,
  SEAT1_RECORD,
  SPECTATOR_LOG,
  SPECTATOR_RECORD,
  TIE_LOG,
  TIE_RECORD,
  gameThreeRun,
} from "./__fixtures__/machine.js";
import { contributionsShown, machineRow, medalResultOf, revealPlayOf } from "./model.js";

/** The spectator of a run that goes on: sees every value, and the players may not, so those values carry the mark. */
const SPECTATOR: Game1Access = { all: true, viewer: null, marks: true };
/** Seat 1, the viewer of the player view while the run goes on. */
const SEAT1: Game1Access = { all: false, viewer: 0, marks: false };

describe("machineRow: the spectator", () => {
  const run = gameThreeRun({ view: { kind: "spectator" }, record: SPECTATOR_RECORD });

  it("shows the boost, the total in, the payout and the share of a resolved round, with the total and the payout marked", () => {
    const row = machineRow(run, 1, SPECTATOR);
    expect(row.status).toBe("drawn");
    expect(row.boost).toBe(120);
    expect(row.total).toEqual({ kind: "value", value: 7000, marked: true });
    expect(row.payout).toEqual({ kind: "value", value: 8400, marked: true });
    // The share is announced to everyone, so it carries no mark.
    expect(row.share).toEqual({ kind: "value", value: 1700 });
  });

  it("shows the contributions of a resolved round, with the mark, and each seat's amount in order", () => {
    const row = machineRow(run, 2, SPECTATOR);
    expect(row.contributions).toEqual([
      { kind: "value", value: 1000, marked: true },
      { kind: "value", value: 0, marked: true },
      { kind: "value", value: 2000, marked: true },
      { kind: "value", value: 0, marked: true },
      { kind: "value", value: 500, marked: true },
    ]);
  });

  it("names an open round by its status, without a total, a payout or a share, so that it never reads as zero", () => {
    const row = machineRow(run, 3, SPECTATOR);
    expect(row.status).toBe("in-progress");
    expect(row.total).toEqual({ kind: "empty", label: "—" });
    expect(row.payout).toEqual({ kind: "empty", label: "—" });
    expect(row.share).toEqual({ kind: "empty", label: "—" });
  });

  it("reads a round that has not started as empty", () => {
    const record = { ...SPECTATOR_RECORD, rounds: [] };
    const row = machineRow(gameThreeRun({ view: { kind: "spectator" }, record }), 1, SPECTATOR);
    expect(row.status).toBe("not-started");
    expect(row.boost).toBeNull();
    expect(row.total).toEqual({ kind: "empty", label: "—" });
  });
});

describe("machineRow: a seat while the run goes on", () => {
  const run = gameThreeRun({ view: { kind: "player", seat: 0 }, record: SEAT1_RECORD });

  it("shows the share of a resolved round, and not the total or the payout", () => {
    const row = machineRow(run, 1, SEAT1);
    expect(row.share).toEqual({ kind: "value", value: 1700 });
    expect(row.total).toEqual({ kind: "empty", label: "Not shown" });
    expect(row.payout).toEqual({ kind: "empty", label: "Not shown" });
    // The row carries no mark: the players see only what the view gives them.
    expect([row.total, row.payout, row.share].some(cellHasMark)).toBe(false);
  });

  it("shows only the viewer's own contribution, and hides the others", () => {
    const row = machineRow(run, 1, SEAT1);
    expect(row.contributions).toEqual([
      { kind: "value", value: 2000 },
      { kind: "hidden" },
      { kind: "hidden" },
      { kind: "hidden" },
      { kind: "hidden" },
    ]);
  });

  it("names the open round's contributions as empty, even the viewer's own", () => {
    const row = machineRow(run, 3, SEAT1);
    expect(row.contributions.every((cell) => cell.kind === "empty")).toBe(true);
  });
});

describe("a finished run", () => {
  const run = gameThreeRun({
    view: { kind: "player", seat: 0 },
    record: FINISHED_RECORD,
    finished: true,
    log: FINISHED_LOG,
  });

  it("shows every value to every viewer, with no mark", () => {
    const row = machineRow(run, 3, SEAT1);
    expect(row.total).toEqual({ kind: "value", value: 3500 });
    expect(row.payout).toEqual({ kind: "value", value: 7000 });
    expect(row.contributions.map(cellHasMark)).toEqual([false, false, false, false, false]);
  });
});

describe("contributionsShown", () => {
  it("is off while Game 3 is open, for the spectator too", () => {
    const run = gameThreeRun({ view: { kind: "spectator" }, record: SPECTATOR_RECORD });
    expect(contributionsShown(run, accessOf(run))).toBe(false);
  });

  it("opens for the spectator once Game 3 has ended, and for a player only when the run has ended", () => {
    const spectator = gameThreeRun({ view: { kind: "spectator" }, record: FINISHED_RECORD });
    expect(contributionsShown(spectator, accessOf(spectator))).toBe(true);
    const seat = gameThreeRun({ view: { kind: "player", seat: 0 }, record: FINISHED_RECORD });
    expect(contributionsShown(seat, accessOf(seat))).toBe(false);
    const finished = gameThreeRun({
      view: { kind: "player", seat: 0 },
      record: FINISHED_RECORD,
      finished: true,
      log: FINISHED_LOG,
    });
    expect(contributionsShown(finished, accessOf(finished))).toBe(true);
  });
});

describe("medalResultOf", () => {
  it("is pending until the stacks are banked", () => {
    expect(medalResultOf(SPECTATOR_RECORD)).toEqual({ kind: "pending" });
    expect(medalResultOf(null)).toEqual({ kind: "pending" });
  });

  it("names the winner of the medals, and the tie that awards nobody medals", () => {
    expect(medalResultOf(FINISHED_RECORD)).toEqual({ kind: "winner", seat: 1 });
    expect(medalResultOf(TIE_RECORD)).toEqual({ kind: "tie", seats: [1, 3] });
  });
});

describe("revealPlayOf", () => {
  const run = gameThreeRun({ view: { kind: "spectator" }, record: SPECTATOR_RECORD });

  it("plays the reveal of the spectator's resolved round, with each contribution and the result, all marked", () => {
    const play = revealPlayOf(run, 2, SPECTATOR);
    expect(play).not.toBeNull();
    expect(play?.id).toBe(
      `fixture-run:${SPECTATOR_LOG.find((item) => item.round === 2 && item.body.type === "gm" && item.body.tag === "reveal")?.id}`,
    );
    expect(play?.marked).toBe(true);
    expect(play?.items.map((item) => item.amount)).toEqual([1000, 0, 2000, 0, 500]);
    expect(play?.result).toBe("The total of $35.00 is boosted to $52.50. Each box gets $11.00.");
  });

  it("plays no reveal for an open round", () => {
    expect(revealPlayOf(run, 3, SPECTATOR)).toBeNull();
  });

  it("plays no reveal for a player while the run goes on, since the reveal is for the spectator", () => {
    const seat = gameThreeRun({ view: { kind: "player", seat: 0 }, record: SEAT1_RECORD });
    expect(revealPlayOf(seat, 2, SEAT1)).toBeNull();
  });

  it("plays the reveal of a finished run for a player, with no mark", () => {
    const finished = gameThreeRun({
      view: { kind: "player", seat: 0 },
      record: FINISHED_RECORD,
      finished: true,
      log: FINISHED_LOG,
    });
    const play = revealPlayOf(finished, 3, { all: true, viewer: 0, marks: false });
    expect(play?.marked).toBe(false);
    expect(play?.result).toBe("The total of $35.00 is boosted to $70.00. Each box gets $14.00.");
  });

  it("plays no reveal when the view does not show the total, or every contribution of the round", () => {
    // Round 2 is resolved and its reveal is in the log, but the view holds only seat 1's own contribution and no total.
    const hidden = gameThreeRun({
      view: { kind: "player", seat: 0 },
      record: SEAT1_RECORD,
      finished: true,
      log: FINISHED_LOG,
    });
    expect(revealPlayOf(hidden, 2, { all: true, viewer: 0, marks: false })).toBeNull();
    const partial = gameThreeRun({
      view: { kind: "player", seat: 0 },
      record: {
        ...FINISHED_RECORD,
        rounds: FINISHED_RECORD.rounds.map((round) => ({
          ...round,
          contributions: round.contributions.map((amount, seat) => (seat === 0 ? amount : null)),
        })),
      },
      finished: true,
      log: FINISHED_LOG,
    });
    expect(revealPlayOf(partial, 3, { all: true, viewer: 0, marks: false })).toBeNull();
  });

  it("plays no reveal when the log has no reveal entry for the round", () => {
    const withoutReveal = gameThreeRun({
      view: { kind: "spectator" },
      record: SPECTATOR_RECORD,
      log: SPECTATOR_LOG.filter((item) => item.body.type !== "gm" || item.body.tag !== "reveal"),
    });
    expect(revealPlayOf(withoutReveal, 2, SPECTATOR)).toBeNull();
  });

  it("plays the tie's reveal without a medal in the text, for the tie variant", () => {
    const tie = gameThreeRun({
      view: { kind: "spectator" },
      record: TIE_RECORD,
      finished: true,
      log: TIE_LOG,
    });
    expect(revealPlayOf(tie, 3, { all: true, viewer: null, marks: false })?.result).toBe(
      "The total of $35.00 is boosted to $70.00. Each box gets $14.00.",
    );
  });
});
