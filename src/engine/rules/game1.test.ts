import { describe, expect, it } from "vitest";
import { randomInt, seedRng, type RngState } from "../rng.js";
import { resolveDraw, validateTickets } from "./game1.js";

/** Freezes a state so that any attempt to write to it throws in strict mode. */
function frozen(state: RngState): RngState {
  return Object.freeze([...state]) as RngState;
}

/** Seeds 0 to count-1 as "seed-0", "seed-1", and so on, so that tests can run many draws. */
function seeds(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `seed-${i}`);
}

describe("validateTickets", () => {
  it("accepts whole numbers from 0 to max", () => {
    expect(validateTickets(0, 20)).toBeNull();
    expect(validateTickets(1, 20)).toBeNull();
    expect(validateTickets(20, 20)).toBeNull();
  });

  it("returns a readable reason for a number above max", () => {
    expect(validateTickets(21, 20)).toBe("Tickets must be a whole number from 0 to 20.");
  });

  it("returns a reason for a negative number", () => {
    expect(validateTickets(-1, 20)).toBe("Tickets must be a whole number from 0 to 20.");
  });

  it("returns a reason for a fraction", () => {
    expect(validateTickets(2.5, 20)).toBe("Tickets must be a whole number from 0 to 20.");
  });

  it("returns a reason for a string or other non-number", () => {
    for (const value of ["3", null, undefined, NaN, Infinity, true]) {
      expect(validateTickets(value, 20)).toBe("Tickets must be a whole number from 0 to 20.");
    }
  });
});

describe("resolveDraw", () => {
  it("gives a single ticket and a prize of 10000 to seat 0", () => {
    const result = resolveDraw([1, 0, 0, 0, 0], 10000, seedRng("single"));
    expect(result.total).toBe(1);
    expect(result.winner).toBe(0);
    expect(result.prize).toBe(10000);
  });

  it("divides the prize by the total with floor", () => {
    const result = resolveDraw([20, 20, 20, 20, 20], 50000, seedRng("big"));
    expect(result.total).toBe(100);
    expect(result.prize).toBe(500);
  });

  it("rounds the prize down to a whole cent", () => {
    // 10000 / 3 = 3333.33..., so each of the three seats gets 3333 cents.
    const result = resolveDraw([1, 1, 1, 0, 0], 10000, seedRng("third"));
    expect(result.total).toBe(3);
    expect(result.prize).toBe(3333);
    expect([0, 1, 2]).toContain(result.winner);
  });

  it("returns no winner, prize 0 and the same rng when nobody entered", () => {
    const rng = frozen(seedRng("empty"));
    const before = [...rng];
    const result = resolveDraw([0, 0, 0, 0, 0], 10000, rng);
    expect(result.total).toBe(0);
    expect(result.winner).toBeNull();
    expect(result.prize).toBe(0);
    expect(result.rng).toEqual(before);
  });

  it("always picks seat 1 when only seat 1 entered", () => {
    for (const seed of seeds(20)) {
      expect(resolveDraw([0, 3, 0, 0, 0], 10000, seedRng(seed)).winner).toBe(1);
    }
  });

  it("always picks seat 4 when only seat 4 entered, for 20 seeds", () => {
    for (const seed of seeds(20)) {
      expect(resolveDraw([0, 0, 0, 0, 5], 10000, seedRng(seed)).winner).toBe(4);
    }
  });

  it("maps ticket indexes to seats in seat order", () => {
    // Tickets [2, 0, 3, 0, 1] give indexes 0-1 to seat 0, 2-4 to seat 2 and 5 to seat 4.
    const indexToSeat = [0, 0, 2, 2, 2, 4] as const;
    for (const seed of seeds(60)) {
      const [index] = randomInt(seedRng(seed), 6);
      const result = resolveDraw([2, 0, 3, 0, 1], 10000, seedRng(seed));
      expect(result.winner).toBe(indexToSeat[index]);
    }
  });

  it("uses exactly one draw from the rng when somebody entered", () => {
    const rng = seedRng("one-draw");
    const [, expectedNext] = randomInt(rng, 7);
    const result = resolveDraw([1, 2, 0, 3, 1], 10000, rng);
    expect(result.rng).toEqual(expectedNext);
  });

  it("is deterministic for a fixed seed", () => {
    // Recorded from the current generator: seed "game1" gives first uint32 4276148496,
    // and floor(4276148496 * 5 / 2^32) = 4, so seat 4 (index 4 of 5 tickets) wins.
    const result = resolveDraw([1, 1, 1, 1, 1], 10000, seedRng("game1"));
    expect(result).toEqual({
      total: 5,
      winner: 4,
      prize: 2000,
      rng: [4151287982, 2599443342, 3533897716, 1895225657],
    });
  });

  it("gives each seat a share close to its share of tickets", () => {
    // Seats 0 and 1 hold 1 and 3 tickets, so over many draws seat 1 should win about 3/4.
    let state = seedRng("frequency");
    let seatOneWins = 0;
    const draws = 4000;
    for (let i = 0; i < draws; i++) {
      const result = resolveDraw([1, 3, 0, 0, 0], 10000, state);
      if (result.winner === 1) {
        seatOneWins++;
      }
      state = result.rng;
    }
    const share = seatOneWins / draws;
    expect(share).toBeGreaterThan(0.72);
    expect(share).toBeLessThan(0.78);
  });

  it("does not change the input tickets or the input rng", () => {
    const tickets = [1, 2, 0, 0, 3];
    const rng = frozen(seedRng("immutable"));
    const before = [...rng];
    resolveDraw(tickets, 10000, rng);
    expect(tickets).toEqual([1, 2, 0, 0, 3]);
    expect([...rng]).toEqual(before);
  });

  it("throws a RangeError for invalid ticket counts", () => {
    const rng = seedRng("bad-tickets");
    expect(() => resolveDraw([1, 0, 0, 0], 10000, rng)).toThrow(RangeError);
    expect(() => resolveDraw([1, -1, 0, 0, 0], 10000, rng)).toThrow(RangeError);
    expect(() => resolveDraw([1, 0.5, 0, 0, 0], 10000, rng)).toThrow(RangeError);
  });

  it("throws a RangeError for a prize that is not whole cents", () => {
    expect(() => resolveDraw([1, 0, 0, 0, 0], 100.5, seedRng("bad-prize"))).toThrow(RangeError);
  });
});
