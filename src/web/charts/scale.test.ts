import { describe, expect, it } from "vitest";
import { linearScale, niceTicks } from "./scale.js";

describe("linearScale", () => {
  it("maps the ends of the domain onto the ends of the range", () => {
    const scale = linearScale([0, 10], [100, 0]);
    expect(scale(0)).toBe(100);
    expect(scale(10)).toBe(0);
    expect(scale(5)).toBe(50);
  });

  it("interpolates inside the domain and extrapolates outside it on one line", () => {
    const scale = linearScale([0, 10], [0, 100]);
    expect(scale(2.5)).toBe(25);
    expect(scale(15)).toBe(150);
    expect(scale(-5)).toBe(-50);
  });

  it("maps every value to the middle of the range when the domain has equal ends", () => {
    const scale = linearScale([7, 7], [100, 0]);
    expect(scale(7)).toBe(50);
    expect(scale(0)).toBe(50);
    expect(scale(12345)).toBe(50);
  });

  it("handles a reversed range", () => {
    const scale = linearScale([0, 1], [1, 0]);
    expect(scale(0.25)).toBe(0.75);
  });
});

describe("niceTicks", () => {
  it("matches the acceptance examples", () => {
    expect(niceTicks(0, 90000, 5)).toEqual([0, 20000, 40000, 60000, 80000, 100000]);
    expect(niceTicks(-10000, 50000, 4)).toEqual([-20000, 0, 20000, 40000, 60000]);
    expect(niceTicks(0, 3, 4, { integer: true })).toEqual([0, 1, 2, 3]);
  });

  it("runs from floor(min / step) * step to ceil(max / step) * step", () => {
    // raw step 21 -> nice step 20, so ticks start at 0 and end at 100.
    expect(niceTicks(3, 87, 4)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(0, 60, 6)).toEqual([0, 10, 20, 30, 40, 50, 60]);
  });

  it("uses fractional steps for fractional domains", () => {
    expect(niceTicks(0, 1, 4)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(niceTicks(0, 10, 4)).toEqual([0, 2.5, 5, 7.5, 10]);
  });

  it("widens a domain with equal ends to min + 1", () => {
    expect(niceTicks(5, 5, 4)).toEqual([5, 5.25, 5.5, 5.75, 6]);
  });

  it("keeps integer steps whole and at least 1", () => {
    // raw step 2.5 is not a whole number, so the step drops to 2.
    expect(niceTicks(0, 10, 4, { integer: true })).toEqual([0, 2, 4, 6, 8, 10]);
    // no nice step of the domain is at least 1, so the step becomes 1.
    expect(niceTicks(0, 1, 4, { integer: true })).toEqual([0, 1]);
    expect(niceTicks(0, 0, 4, { integer: true })).toEqual([0, 1]);
  });

  it("returns no ticks when min is above max", () => {
    expect(niceTicks(10, 0, 5)).toEqual([]);
  });

  it("rejects non-finite bounds and a count below 1", () => {
    expect(() => niceTicks(0, Number.NaN, 5)).toThrow(RangeError);
    expect(() => niceTicks(Number.POSITIVE_INFINITY, 10, 5)).toThrow(RangeError);
    expect(() => niceTicks(0, 10, 0)).toThrow(RangeError);
  });
});
