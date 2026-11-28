import { describe, expect, it } from "vitest";
import { runOf } from "../__fixtures__/runView.js";
import {
  DRAW_TIE_AWARD,
  MARKET_LOG,
  MONEY_TIE_AWARD,
  NO_TIE_AWARD,
  marketRun,
} from "./__fixtures__/market.js";
import {
  marketDoneSeats,
  marketStarted,
  marketTransfersOf,
  marketWindowOf,
  tieBreakOf,
} from "./marketModel.js";

describe("marketStarted", () => {
  it("is false before the run reaches the market, and false for an idle run", () => {
    expect(marketStarted(runOf({ status: "idle" }))).toBe(false);
    expect(marketStarted(runOf({ status: "running" }))).toBe(false);
    expect(
      marketStarted(
        runOf({ phase: { game: "game4", round: 3, discussion: null }, status: "running" }),
      ),
    ).toBe(false);
  });

  it("is true in the market and in every later game", () => {
    expect(marketStarted(marketRun({ open: true }))).toBe(true);
    expect(marketStarted(marketRun({ open: false }))).toBe(true);
    expect(
      marketStarted(
        runOf({ phase: { game: "final", round: null, discussion: null }, status: "finished" }),
      ),
    ).toBe(true);
  });
});

describe("marketWindowOf", () => {
  it("is open with the turns left of the limit while the market discussion is open", () => {
    expect(marketWindowOf(marketRun({ turnLimit: 15, turnsUsed: 4 }))).toEqual({
      state: "open",
      turnsLeft: 11,
    });
  });

  it("has no turns left to count when the window has no limit", () => {
    expect(marketWindowOf(marketRun({ turnLimit: null, turnsUsed: 4 }))).toEqual({
      state: "open",
      turnsLeft: null,
    });
  });

  it("counts no fewer than zero turns left", () => {
    expect(marketWindowOf(marketRun({ turnLimit: 3, turnsUsed: 3 }))).toEqual({
      state: "open",
      turnsLeft: 0,
    });
  });

  it("is closed once the market discussion has closed", () => {
    expect(marketWindowOf(marketRun({ open: false, award: NO_TIE_AWARD }))).toEqual({
      state: "closed",
    });
  });
});

describe("marketTransfersOf", () => {
  it("lists the money and medal entries of the market, in log order, and nothing else", () => {
    const transfers = marketTransfersOf(marketRun({}));
    expect(transfers.map((transfer) => transfer.id)).toEqual([3, 4, 6, 7]);
    expect(transfers).toEqual([
      { kind: "money", id: 3, from: 0, to: 1, amount: 5000, reason: "gift" },
      { kind: "medals", id: 4, from: 2, to: 0, count: 2, reason: "gift" },
      { kind: "medals", id: 6, from: 0, to: 4, count: 1, reason: "gift" },
      { kind: "money", id: 7, from: 4, to: 2, amount: 1000, reason: "gift" },
    ]);
  });

  it("lists no transfer for a window with none", () => {
    const log = MARKET_LOG.filter(
      (entry) => entry.body.type !== "money" && entry.body.type !== "medals",
    );
    expect(marketTransfersOf(marketRun({ log }))).toEqual([]);
  });
});

describe("marketDoneSeats", () => {
  it("takes the seats with a done entry in the market", () => {
    expect(marketDoneSeats(marketRun({ open: false }))).toEqual([1, 3]);
  });

  it("adds the seats that the open discussion lists as finished, so the two sources agree", () => {
    expect(marketDoneSeats(marketRun({ open: true, finished: [1, 3] }))).toEqual([1, 3]);
    expect(marketDoneSeats(marketRun({ open: true, finished: [4] }))).toEqual([1, 3, 4]);
  });

  it("uses only the log once the window has closed, so a discussion that is gone adds nothing", () => {
    // The first six entries hold the done entry of seat 2 (id 5) and none of seat 4.
    expect(marketDoneSeats(marketRun({ open: false, log: MARKET_LOG.slice(0, 6) }))).toEqual([1]);
    expect(marketDoneSeats(marketRun({ open: false, log: MARKET_LOG.slice(0, 5) }))).toEqual([]);
  });
});

describe("tieBreakOf", () => {
  it("is null when the medals did not tie", () => {
    expect(tieBreakOf(NO_TIE_AWARD)).toBeNull();
  });

  it("names the money stage when the banked money decided among the seats tied on medals", () => {
    expect(tieBreakOf(MONEY_TIE_AWARD)).toEqual({
      stage: "money",
      medalTied: [1, 2],
      moneyTied: [],
    });
  });

  it("names the draw when the seats tied on banked money too", () => {
    expect(tieBreakOf(DRAW_TIE_AWARD)).toEqual({
      stage: "draw",
      medalTied: [1, 2, 3],
      moneyTied: [2, 3],
    });
  });
});
