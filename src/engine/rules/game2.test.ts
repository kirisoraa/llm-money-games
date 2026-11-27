import { describe, expect, it } from "vitest";
import { resolveLowestUnique, validateNumber } from "./game2.js";

describe("validateNumber", () => {
  it("accepts whole numbers from 1 to max", () => {
    expect(validateNumber(1, 5)).toBeNull();
    expect(validateNumber(3, 5)).toBeNull();
    expect(validateNumber(5, 5)).toBeNull();
  });

  it("returns a readable reason for 0 and for a number above max", () => {
    expect(validateNumber(0, 5)).toBe("Numbers must be a whole number from 1 to 5.");
    expect(validateNumber(6, 5)).toBe("Numbers must be a whole number from 1 to 5.");
  });

  it("returns a reason for a fraction", () => {
    expect(validateNumber(1.5, 5)).toBe("Numbers must be a whole number from 1 to 5.");
  });

  it("returns a reason for a string or other non-number", () => {
    for (const value of ["3", null, undefined, NaN, Infinity, true]) {
      expect(validateNumber(value, 5)).toBe("Numbers must be a whole number from 1 to 5.");
    }
  });
});

describe("resolveLowestUnique", () => {
  it("picks the lowest unique number, here 2 from seat 2, and pays 2000 times 2", () => {
    expect(resolveLowestUnique([1, 1, 2, 3, 3], 2000)).toEqual({
      winner: 2,
      winningNumber: 2,
      prize: 4000,
    });
  });

  it("picks the unique 5 from seat 4 when every lower number is repeated", () => {
    expect(resolveLowestUnique([1, 1, 2, 2, 5], 10000)).toEqual({
      winner: 4,
      winningNumber: 5,
      prize: 50000,
    });
  });

  it("has no winner and prize 0 when every number is repeated", () => {
    expect(resolveLowestUnique([3, 3, 3, 3, 3], 5000)).toEqual({
      winner: null,
      winningNumber: null,
      prize: 0,
    });
  });

  it("picks seat 4 with winning number 1 when that is the lowest unique number", () => {
    expect(resolveLowestUnique([4, 4, 5, 5, 1], 2000)).toEqual({
      winner: 4,
      winningNumber: 1,
      prize: 2000,
    });
  });

  it("skips a lower number that is repeated and picks the next unique one", () => {
    // 1 is repeated, so 3 from seat 4 is the lowest unique number.
    expect(resolveLowestUnique([5, 1, 1, 3, 5], 5000)).toEqual({
      winner: 3,
      winningNumber: 3,
      prize: 15000,
    });
  });

  it("picks the lowest unique number whatever the order of the picks", () => {
    // The lower unique number is picked by seat 1 after the higher one, and by seat 0 before it.
    expect(resolveLowestUnique([2, 1, 3, 3, 3], 2000)).toEqual({
      winner: 1,
      winningNumber: 1,
      prize: 2000,
    });
    expect(resolveLowestUnique([1, 2, 3, 3, 3], 2000)).toEqual({
      winner: 0,
      winningNumber: 1,
      prize: 2000,
    });
  });

  it("has no winner when two numbers repeat and the rest are tied", () => {
    expect(resolveLowestUnique([2, 2, 4, 4, 4], 2000)).toEqual({
      winner: null,
      winningNumber: null,
      prize: 0,
    });
  });

  it("gives prize 0 with no winner whatever the multiplier", () => {
    expect(resolveLowestUnique([2, 2, 2, 2, 2], 10000).prize).toBe(0);
  });

  it("does not change the input array", () => {
    const numbers = [1, 1, 2, 3, 3];
    resolveLowestUnique(numbers, 2000);
    expect(numbers).toEqual([1, 1, 2, 3, 3]);
  });

  it("throws a RangeError for the wrong number of picks", () => {
    expect(() => resolveLowestUnique([1, 2, 3, 4], 2000)).toThrow(RangeError);
  });

  it("throws a RangeError for a pick that is zero, negative or not a whole number", () => {
    expect(() => resolveLowestUnique([0, 2, 3, 4, 5], 2000)).toThrow(RangeError);
    expect(() => resolveLowestUnique([-1, 2, 3, 4, 5], 2000)).toThrow(RangeError);
    expect(() => resolveLowestUnique([1.5, 2, 3, 4, 5], 2000)).toThrow(RangeError);
  });

  it("throws a RangeError for a multiplier that is not whole cents", () => {
    expect(() => resolveLowestUnique([1, 2, 3, 4, 5], 20.5)).toThrow(RangeError);
  });

  it("throws a RangeError when the prize is not a safe integer", () => {
    // 5 is the winning number here, and MAX_SAFE_INTEGER * 5 is not a safe integer.
    expect(() => resolveLowestUnique([2, 2, 3, 3, 5], Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
  });
});
