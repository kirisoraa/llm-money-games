import { describe, expect, it } from "vitest";
import { SEATS, isSeat, seatFromNumber, seatLabel, seatNumber, type Seat } from "./seats.js";

describe("seats", () => {
  it("lists the five seats from 0 to 4", () => {
    expect([...SEATS]).toEqual([0, 1, 2, 3, 4]);
  });

  it("recognises only the five seat values", () => {
    for (const seat of [0, 1, 2, 3, 4]) {
      expect(isSeat(seat)).toBe(true);
    }
    for (const value of [-1, 5, 1.5, NaN, "1", null, undefined]) {
      expect(isSeat(value)).toBe(false);
    }
  });

  it("converts a seat to its 1-based number", () => {
    expect(seatNumber(0)).toBe(1);
    expect(seatNumber(4)).toBe(5);
  });

  it("converts 1-based numbers 1 to 5 to seats", () => {
    expect(seatFromNumber(1)).toBe(0);
    expect(seatFromNumber(5)).toBe(4);
  });

  it("returns null for numbers outside 1 to 5 or not integers", () => {
    expect(seatFromNumber(0)).toBe(null);
    expect(seatFromNumber(6)).toBe(null);
    expect(seatFromNumber(2.5)).toBe(null);
    expect(seatFromNumber(NaN)).toBe(null);
  });

  it("round-trips every seat through its number", () => {
    for (const seat of SEATS) {
      expect(seatFromNumber(seatNumber(seat))).toBe(seat);
    }
  });

  it("labels seats the way players see them", () => {
    expect(seatLabel(2)).toBe("Seat 3");
    expect(seatLabel(0 as Seat)).toBe("Seat 1");
  });
});
