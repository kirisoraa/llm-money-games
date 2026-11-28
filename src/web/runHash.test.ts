import { describe, expect, it } from "vitest";
import {
  hashForRun,
  needsViewConfirmation,
  routeOfHash,
  runIdFromHash,
  sameRoute,
  viewFromHash,
} from "./runHash.js";

const SPECTATOR = { kind: "spectator" } as const;
const SEAT_1 = { kind: "player", seat: 0 } as const;
const SEAT_2 = { kind: "player", seat: 1 } as const;

describe("runHash", () => {
  it("reads the run id from the hash, and none from a hash without one", () => {
    expect(runIdFromHash("#run=abc")).toBe("abc");
    expect(runIdFromHash("#run=abc&view=seat-2")).toBe("abc");
    expect(runIdFromHash("run=abc")).toBe("abc");
    expect(runIdFromHash("#run=%20%20")).toBeNull();
    expect(runIdFromHash("")).toBeNull();
    expect(runIdFromHash("#view=seat-2")).toBeNull();
  });

  it("reads the view from the hash, and none when it is missing or unknown", () => {
    expect(viewFromHash("#run=abc&view=seat-2")).toEqual({ kind: "player", seat: 1 });
    expect(viewFromHash("#run=abc&view=spectator")).toEqual({ kind: "spectator" });
    expect(viewFromHash("#run=abc")).toBeNull();
    expect(viewFromHash("#run=abc&view=seat-9")).toBeNull();
  });

  it("writes the hash of a run, with the view when one is given", () => {
    expect(hashForRun("abc")).toBe("#run=abc");
    expect(hashForRun("abc", null)).toBe("#run=abc");
    expect(hashForRun("abc", { kind: "player", seat: 1 })).toBe("#run=abc&view=seat-2");
    expect(hashForRun("abc", { kind: "spectator" })).toBe("#run=abc&view=spectator");
    expect(hashForRun("a b/c")).toBe("#run=a%20b%2Fc");
  });
});

describe("route", () => {
  it("reads the route of a hash, and names no view for a hash without a run", () => {
    expect(routeOfHash("#run=abc&view=seat-2")).toEqual({ runId: "abc", view: SEAT_2 });
    expect(routeOfHash("#run=abc")).toEqual({ runId: "abc", view: null });
    expect(routeOfHash("#view=seat-2")).toEqual({ runId: null, view: null });
  });

  it("compares routes by run and view, not by the text of the hash", () => {
    expect(sameRoute({ runId: "abc", view: null }, { runId: "abc", view: null })).toBe(true);
    expect(sameRoute({ runId: "abc", view: SEAT_2 }, { runId: "abc", view: SEAT_2 })).toBe(true);
    expect(sameRoute({ runId: "abc", view: null }, { runId: "abc", view: SEAT_2 })).toBe(false);
    expect(sameRoute({ runId: "abc", view: SEAT_1 }, { runId: "abc", view: SEAT_2 })).toBe(false);
    expect(sameRoute({ runId: "abc", view: SPECTATOR }, { runId: "x", view: SPECTATOR })).toBe(
      false,
    );
  });

  it("asks before a player view shows the spectator view, another seat, or the run's own view", () => {
    expect(needsViewConfirmation(SEAT_2, SPECTATOR)).toBe(true);
    expect(needsViewConfirmation(SEAT_2, SEAT_1)).toBe(true);
    expect(needsViewConfirmation(SEAT_2, null)).toBe(true);
  });

  it("asks nothing for the same seat, for a switch from the spectator view, or with nothing on screen", () => {
    expect(needsViewConfirmation(SEAT_2, SEAT_2)).toBe(false);
    expect(needsViewConfirmation(SPECTATOR, SEAT_2)).toBe(false);
    expect(needsViewConfirmation(SPECTATOR, null)).toBe(false);
    expect(needsViewConfirmation(SPECTATOR, SPECTATOR)).toBe(false);
    expect(needsViewConfirmation(null, SPECTATOR)).toBe(false);
  });
});
