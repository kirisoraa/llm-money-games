import { describe, expect, it } from "vitest";
import {
  HIDDEN_LABEL,
  formatMoney,
  isLiveStatus,
  seatColor,
  seatName,
  seatStyle,
  statusLabel,
} from "./format.js";
import type { RunStatus } from "../run/types.js";

describe("seatName", () => {
  it("shows the seat number and the name", () => {
    expect(seatName(0, ["Ann", "Ben"])).toBe("Seat 1 · Ann");
    expect(seatName(1, ["Ann", "Ben"])).toBe("Seat 2 · Ben");
  });

  it("leaves out a blank name", () => {
    expect(seatName(1, ["Ann", "  "])).toBe("Seat 2");
    expect(seatName(2, [])).toBe("Seat 3");
  });
});

describe("seat colours", () => {
  it("refers to the token of the seat, never to a colour value", () => {
    expect(seatColor(0)).toBe("var(--seat-1)");
    expect(seatColor(4)).toBe("var(--seat-5)");
    expect(seatStyle(3)).toEqual({ "--seat-color": "var(--seat-4)" });
  });
});

describe("statuses", () => {
  const statuses: RunStatus[] = [
    "idle",
    "running",
    "waiting-human",
    "paused",
    "error",
    "finished",
    "stopped",
  ];

  it("has a label for every status", () => {
    for (const status of statuses) {
      expect(statusLabel(status).length).toBeGreaterThan(0);
    }
  });

  it("marks only a playing or waiting run as live", () => {
    expect(statuses.filter(isLiveStatus)).toEqual(["running", "waiting-human"]);
  });
});

describe("formatMoney and the hidden label", () => {
  it("re-exports the engine's money format", () => {
    expect(formatMoney(123456)).toBe("$1,234.56");
  });

  it("uses one label for hidden values", () => {
    expect(HIDDEN_LABEL).toBe("Hidden from players");
  });
});
