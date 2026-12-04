import { describe, expect, it } from "vitest";
import { getFinalResults, getPlayerView, type Viewer } from "../../engine/index.js";
import type { RunView } from "../../run/projection.js";
import type { RunRecord } from "../../run/types.js";
import { buildFixtures } from "../../../scripts/make-fixtures.js";
import { entry, runOf } from "../game/__fixtures__/runView.js";
import {
  SEGMENTS,
  SEGMENT_LABELS,
  SEGMENT_SHORT_LABELS,
  balanceTimeline,
  giftTotals,
  medalTimeline,
  moneyKnown,
  reachedSegments,
  segmentEarnings,
  segmentOf,
} from "./ledger.js";

describe("the segments and their labels", () => {
  it("lists the segments in the order they are played", () => {
    expect(SEGMENTS).toEqual(["game1", "game2", "game3", "game4", "market", "game5"]);
  });

  it("names each segment", () => {
    expect(SEGMENT_LABELS).toEqual({
      game1: "Game 1 Prize draw",
      game2: "Game 2 Lowest unique bid",
      game3: "Game 3 Magic Money Machine",
      game4: "Game 4 Pick a prize",
      market: "Medal trading",
      game5: "Game 5 The ultimatum",
    });
  });

  it("shortens each segment", () => {
    expect(SEGMENT_SHORT_LABELS).toEqual({
      game1: "Game 1",
      game2: "Game 2",
      game3: "Game 3",
      game4: "Game 4",
      market: "Market",
      game5: "Game 5",
    });
  });
});

describe("segmentOf", () => {
  it("maps every game to its own segment and the final phase to Game 5", () => {
    expect(segmentOf("game1")).toBe("game1");
    expect(segmentOf("game2")).toBe("game2");
    expect(segmentOf("game3")).toBe("game3");
    expect(segmentOf("game4")).toBe("game4");
    expect(segmentOf("market")).toBe("market");
    expect(segmentOf("game5")).toBe("game5");
    expect(segmentOf("final")).toBe("game5");
  });
});

describe("reachedSegments", () => {
  it("reaches Game 1 at the start of a run", () => {
    expect(reachedSegments(runOf())).toEqual(["game1"]);
  });

  it("reaches every segment up to the segment of the current phase", () => {
    const run = runOf({ phase: { game: "game3", round: 1, discussion: null } });
    expect(reachedSegments(run)).toEqual(["game1", "game2", "game3"]);
  });

  it("reaches every segment in the final phase and when the run is finished", () => {
    const finalRun = runOf({ phase: { game: "final", round: null, discussion: null } });
    expect(reachedSegments(finalRun)).toEqual([...SEGMENTS]);
    expect(reachedSegments(runOf({ finished: true }))).toEqual([...SEGMENTS]);
  });
});

describe("moneyKnown", () => {
  it("knows every balance for the spectator and for a finished run", () => {
    expect(moneyKnown(runOf())).toEqual([true, true, true, true, true]);
    const finishedPlayer = runOf({ finished: true, view: { kind: "player", seat: 1 } });
    expect(moneyKnown(finishedPlayer)).toEqual([true, true, true, true, true]);
  });

  it("knows only the viewer's balance in a player view of an unfinished run", () => {
    // The player-facing Seat 2 is engine seat 1, so only index 1 is known.
    expect(moneyKnown(runOf({ view: { kind: "player", seat: 1 } }))).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
  });
});

describe("balanceTimeline", () => {
  it("adds each prize and gift to the running totals", () => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "money", from: "game", to: 0, amount: 10000, reason: "prize" }),
        entry(1, "game1", { type: "money", from: 0, to: 1, amount: 2000, reason: "gift" }),
      ],
    });
    const events = balanceTimeline(run).events;
    expect(events.map((event) => event.values)).toEqual([
      [10000, 0, 0, 0, 0],
      [8000, 2000, 0, 0, 0],
    ]);
    expect(events.map((event) => ({ logId: event.logId, segment: event.segment }))).toEqual([
      { logId: 0, segment: "game1" },
      { logId: 1, segment: "game1" },
    ]);
  });

  it("skips a Game 3 stack gift, which moves no banked balance", () => {
    const run = runOf({
      log: [
        entry(0, "game3", { type: "money", from: 0, to: 1, amount: 3000, reason: "gift" }),
        entry(1, "game3", { type: "money", from: "game", to: 1, amount: 4000, reason: "bank" }),
      ],
    });
    expect(balanceTimeline(run).events.map((event) => event.values)).toEqual([[0, 4000, 0, 0, 0]]);
  });

  it("counts a money entry in the final phase in the Game 5 segment", () => {
    const run = runOf({
      phase: { game: "final", round: null, discussion: null },
      log: [
        entry(0, "final", {
          type: "money",
          from: "game",
          to: 0,
          amount: 500000,
          reason: "briefcase",
        }),
      ],
    });
    const events = balanceTimeline(run).events;
    expect(events).toHaveLength(1);
    expect(events[0]?.segment).toBe("game5");
    expect(segmentEarnings(run).game5[0]).toBe(500000);
  });

  it("shows null for the seats a player view does not know", () => {
    // The player-facing Seat 2 is engine seat 1.
    const run = runOf({
      view: { kind: "player", seat: 1 },
      balances: [null, 30000, null, null, null],
      log: [
        entry(
          0,
          "game1",
          { type: "money", from: "game", to: 1, amount: 30000, reason: "prize" },
          { audience: { kind: "seats", seats: [1] } },
        ),
        entry(1, "game1", { type: "money", from: "game", to: 0, amount: 10000, reason: "prize" }),
      ],
    });
    expect(moneyKnown(run)).toEqual([false, true, false, false, false]);
    expect(balanceTimeline(run).events.map((event) => event.values)).toEqual([
      [null, 30000, null, null, null],
      [null, 30000, null, null, null],
    ]);
  });
});

describe("medalTimeline", () => {
  it("adds prize medals, moves gift medals and keeps the removed ones out of every seat", () => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "medals", from: "game", to: 0, count: 2, reason: "prize" }),
        entry(1, "market", { type: "medals", from: 0, to: 1, count: 1, reason: "gift" }),
        entry(2, "game4", {
          type: "medals",
          from: "game",
          to: "removed",
          count: 1,
          reason: "unclaimed",
        }),
      ],
    });
    const events = medalTimeline(run).events;
    expect(events.map((event) => event.values)).toEqual([
      [2, 0, 0, 0, 0],
      [1, 1, 0, 0, 0],
      [1, 1, 0, 0, 0],
    ]);
    expect(events.map((event) => event.segment)).toEqual(["game1", "market", "game4"]);
  });
});

describe("segmentEarnings", () => {
  it("gives the net balance change of each seat in each segment", () => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "money", from: "game", to: 0, amount: 10000, reason: "prize" }),
        entry(1, "game1", { type: "money", from: 0, to: 1, amount: 2000, reason: "gift" }),
        entry(2, "game3", { type: "money", from: 1, to: 2, amount: 3000, reason: "gift" }),
        entry(3, "game3", { type: "money", from: "game", to: 2, amount: 4000, reason: "bank" }),
        entry(4, "market", { type: "money", from: 2, to: 3, amount: 500, reason: "gift" }),
      ],
    });
    expect(segmentEarnings(run)).toEqual({
      game1: [8000, 2000, 0, 0, 0],
      game2: [0, 0, 0, 0, 0],
      game3: [0, 0, 4000, 0, 0],
      game4: [0, 0, 0, 0, 0],
      market: [0, 0, -500, 500, 0],
      game5: [0, 0, 0, 0, 0],
    });
  });

  it("gives null for the seats a player view does not know", () => {
    const run = runOf({
      view: { kind: "player", seat: 1 },
      log: [
        entry(0, "game2", { type: "money", from: "game", to: 2, amount: 4000, reason: "prize" }),
      ],
    });
    expect(segmentEarnings(run).game2).toEqual([null, 0, null, null, null]);
  });
});

describe("giftTotals", () => {
  it("counts the money and medal gifts between seats, including the Game 3 stack gifts", () => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "money", from: 0, to: 1, amount: 2000, reason: "gift" }),
        entry(1, "game3", { type: "money", from: 0, to: 1, amount: 3000, reason: "gift" }),
        entry(2, "market", { type: "medals", from: 0, to: 3, count: 2, reason: "gift" }),
        entry(3, "game1", { type: "money", from: "game", to: 0, amount: 10000, reason: "prize" }),
        entry(4, "game4", {
          type: "medals",
          from: "game",
          to: "removed",
          count: 1,
          reason: "unclaimed",
        }),
      ],
    });
    // The Game 3 stack gift counts: it adds 3000 to seat 0 moneyGiven and seat 1 moneyReceived.
    expect(giftTotals(run)).toEqual([
      { moneyGiven: 5000, moneyReceived: 0, medalsGiven: 2, medalsReceived: 0 },
      { moneyGiven: 0, moneyReceived: 5000, medalsGiven: 0, medalsReceived: 0 },
      { moneyGiven: 0, moneyReceived: 0, medalsGiven: 0, medalsReceived: 0 },
      { moneyGiven: 0, moneyReceived: 0, medalsGiven: 0, medalsReceived: 2 },
      { moneyGiven: 0, moneyReceived: 0, medalsGiven: 0, medalsReceived: 0 },
    ]);
  });
});

describe("the fixture records", () => {
  const records = buildFixtures();
  // The spectator and the player-facing Seat 2, which is engine seat 1.
  const viewers: readonly Viewer[] = ["spectator", 1];

  /** A RunView of one record for one viewer, with the engine's own player view as its game. */
  function runViewOf(record: RunRecord, viewer: Viewer): RunView {
    return {
      ...runOf({
        view: viewer === "spectator" ? { kind: "spectator" } : { kind: "player", seat: viewer },
      }),
      game: getPlayerView(record.state, viewer),
    };
  }

  it("ends every known seat's balance at the balance the view shows", () => {
    for (const record of records) {
      for (const viewer of viewers) {
        const run = runViewOf(record, viewer);
        const last = balanceTimeline(run).events.at(-1);
        run.game.balances.forEach((balance, seat) => {
          if (balance === null) {
            // An unknown seat is null in every event, and null before the first one too.
            expect(last?.values[seat] ?? null, `${record.id}, seat ${seat}`).toBeNull();
          } else {
            expect(last?.values[seat] ?? 0, `${record.id}, seat ${seat}`).toBe(balance);
          }
        });
      }
    }
  });

  it("ends every seat's medals at the medals the view shows", () => {
    for (const record of records) {
      for (const viewer of viewers) {
        const run = runViewOf(record, viewer);
        const last = medalTimeline(run).events.at(-1);
        run.game.medals.forEach((count, seat) => {
          expect(last?.values[seat] ?? 0, `${record.id}, seat ${seat}`).toBe(count);
        });
      }
    }
  });

  it("gives the same segment earnings as the final results for the finished fixture", () => {
    const record = records.find((candidate) => candidate.status === "finished");
    expect(record).toBeDefined();
    if (record === undefined) {
      throw new Error("The fixtures hold no finished run.");
    }
    const run = runViewOf(record, "spectator");
    const earnings = segmentEarnings(run);
    for (const result of getFinalResults(record.state)) {
      for (const id of SEGMENTS) {
        expect(earnings[id][result.seat], `${result.seat} in ${id}`).toBe(result.segments[id]);
      }
    }
  });
});
