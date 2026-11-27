import { describe, expect, it } from "vitest";
import { game3MedalResult, resolveMachineRound, validateContribution } from "./game3.js";

describe("validateContribution", () => {
  it("accepts whole dollars from $0.00 up to the whole-dollar part of the stack", () => {
    expect(validateContribution(0, 10000)).toBeNull();
    expect(validateContribution(5000, 10000)).toBeNull();
    expect(validateContribution(10000, 10000)).toBeNull();
  });

  it("accepts the whole-dollar part of a stack that has cents", () => {
    expect(validateContribution(10000, 10050)).toBeNull();
  });

  it("returns a reason for an amount above the stack", () => {
    expect(validateContribution(10100, 10000)).toBe(
      "Contributions must be a whole dollar amount from $0.00 to $100.00.",
    );
  });

  it("returns a reason for an amount with cents", () => {
    expect(validateContribution(150, 10000)).toBe(
      "Contributions must be a whole dollar amount from $0.00 to $100.00.",
    );
  });

  it("returns a reason for a negative amount and for a non-number", () => {
    expect(validateContribution(-100, 10000)).not.toBeNull();
    for (const value of ["100", null, undefined, NaN, Infinity, 100.5]) {
      expect(validateContribution(value, 10000)).not.toBeNull();
    }
  });

  it("only allows $0.00 when the stack is under one dollar", () => {
    expect(validateContribution(0, 99)).toBeNull();
    expect(validateContribution(100, 99)).toBe(
      "Contributions must be a whole dollar amount from $0.00 to $0.00.",
    );
  });

  it("throws a RangeError for a stack that is negative or not whole cents", () => {
    expect(() => validateContribution(0, -100)).toThrow(RangeError);
    expect(() => validateContribution(0, 100.5)).toThrow(RangeError);
  });
});

describe("resolveMachineRound", () => {
  it("splits a 120% boost of $500.00 across five players as $120.00 each", () => {
    expect(resolveMachineRound([10000, 10000, 10000, 10000, 10000], 120)).toEqual({
      total: 50000,
      payout: 60000,
      share: 12000,
    });
  });

  it("rounds a share below half a dollar down to $0.00", () => {
    // $1.00 total at 150%: payout $1.50, share $0.30, which rounds to $0.00.
    expect(resolveMachineRound([100, 0, 0, 0, 0], 150)).toEqual({
      total: 100,
      payout: 150,
      share: 0,
    });
  });

  it("rounds a share up when it is half a dollar or more", () => {
    // $5.00 at 150% is $7.50 paid out. A fifth is $1.50, which rounds up to $2.00.
    expect(resolveMachineRound([500, 0, 0, 0, 0], 150)).toEqual({
      total: 500,
      payout: 750,
      share: 200,
    });
  });

  it("rounds halves up at exactly $2.50 of payout", () => {
    // Payout $2.50 divided by 5 is $0.50, which rounds up to $1.00.
    expect(resolveMachineRound([250, 0, 0, 0, 0], 100)).toEqual({
      total: 250,
      payout: 250,
      share: 100,
    });
    // Payout $2.40 divided by 5 is $0.48, which rounds down to $0.00.
    expect(resolveMachineRound([240, 0, 0, 0, 0], 100)).toEqual({
      total: 240,
      payout: 240,
      share: 0,
    });
  });

  it("gives a share of 0 when nobody contributes", () => {
    expect(resolveMachineRound([0, 0, 0, 0, 0], 200)).toEqual({
      total: 0,
      payout: 0,
      share: 0,
    });
  });

  it("throws a RangeError for the wrong number of contributions", () => {
    expect(() => resolveMachineRound([100, 0, 0, 0], 120)).toThrow(RangeError);
  });

  it("throws a RangeError for a negative or non-integer contribution", () => {
    expect(() => resolveMachineRound([-100, 0, 0, 0, 0], 120)).toThrow(RangeError);
    expect(() => resolveMachineRound([1.5, 0, 0, 0, 0], 120)).toThrow(RangeError);
  });

  it("throws a RangeError for a multiplier that is negative or not an integer", () => {
    expect(() => resolveMachineRound([100, 0, 0, 0, 0], -120)).toThrow(RangeError);
    expect(() => resolveMachineRound([100, 0, 0, 0, 0], 120.5)).toThrow(RangeError);
  });

  it("throws a RangeError when the payout is not a whole number of cents", () => {
    // 1 cent at 150% gives 1.5 cents.
    expect(() => resolveMachineRound([1, 0, 0, 0, 0], 150)).toThrow(RangeError);
  });

  it("throws a RangeError when the boosted total is not a safe integer", () => {
    expect(() => resolveMachineRound([Number.MAX_SAFE_INTEGER, 0, 0, 0, 0], 200)).toThrow(
      RangeError,
    );
  });
});

describe("game3MedalResult", () => {
  it("gives the medals to the seat with the largest stack", () => {
    expect(game3MedalResult([30000, 20000, 0, 0, 0])).toEqual({
      winner: 0,
      tiedSeats: [],
    });
  });

  it("gives nobody the medals when two or more seats tie for the largest stack", () => {
    expect(game3MedalResult([10000, 20000, 20000, 5000, 0])).toEqual({
      winner: null,
      tiedSeats: [1, 2],
    });
  });

  it("lists every tied seat in seat order when all five tie", () => {
    expect(game3MedalResult([10000, 10000, 10000, 10000, 10000])).toEqual({
      winner: null,
      tiedSeats: [0, 1, 2, 3, 4],
    });
  });

  it("throws a RangeError for the wrong number of stacks", () => {
    expect(() => game3MedalResult([10000, 20000])).toThrow(RangeError);
  });

  it("throws a RangeError for a negative or non-integer stack", () => {
    expect(() => game3MedalResult([-1, 0, 0, 0, 0])).toThrow(RangeError);
    expect(() => game3MedalResult([1.5, 0, 0, 0, 0])).toThrow(RangeError);
  });
});
