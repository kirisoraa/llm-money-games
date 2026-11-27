import { describe, expect, it } from "vitest";
import { nextUint32, randomInt, seedRng, type RngState } from "./rng.js";

/** Freezes a state so that any attempt to write to it throws in strict mode. */
function frozen(state: RngState): RngState {
  return Object.freeze([...state]) as RngState;
}

/**
 * Reference sfc32 that takes raw words and returns `count` outputs. It follows the
 * published order: the output uses the counter before it is incremented. It uses
 * modular arithmetic on plain numbers, so it does not share bit tricks with the module.
 */
function referenceSfc32(words: readonly number[], count: number): number[] {
  const mod = 2 ** 32;
  let a = words[0] ?? 0;
  let b = words[1] ?? 0;
  let c = words[2] ?? 0;
  let d = words[3] ?? 0;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = (a + b + d) % mod;
    d = (d + 1) % mod;
    const newA = (b ^ (b >>> 9)) >>> 0;
    const newB = (c + c * 8) % mod;
    const rotated = ((c * 2 ** 21) % mod) + Math.floor(c / 2 ** 11);
    const newC = (rotated + t) % mod;
    a = newA;
    b = newB;
    c = newC;
    out.push(t);
  }
  return out;
}

describe("seedRng", () => {
  it("gives equal states for equal seeds", () => {
    expect(seedRng("abc")).toEqual(seedRng("abc"));
  });

  it("gives different states for different seeds", () => {
    expect(seedRng("abc")).not.toEqual(seedRng("abd"));
  });

  it("returns four uint32 words", () => {
    const state = seedRng("money");
    expect(state).toHaveLength(4);
    for (const word of state) {
      expect(Number.isInteger(word)).toBe(true);
      expect(word).toBeGreaterThanOrEqual(0);
      expect(word).toBeLessThan(2 ** 32);
    }
  });
});

describe("nextUint32", () => {
  it("matches the golden sequence for seed 'money'", () => {
    // Recorded from the cyrb128 + sfc32 algorithm. If this changes, the generator
    // changed and every saved run that uses it would replay differently.
    let state = seedRng("money");
    const values: number[] = [];
    for (let i = 0; i < 5; i++) {
      const [value, next] = nextUint32(state);
      values.push(value);
      state = next;
    }
    expect(values).toEqual([3985874483, 2758842276, 2230259864, 604773971, 3209926192]);
  });

  it("matches the sfc32 reference order from raw state [1, 2, 3, 4]", () => {
    // Words are a = 1, b = 2, c = 3, d = 4. The first output is a + b + d = 7 only if
    // the counter is read before it is incremented. Reading it after would give 8.
    let state: RngState = [1, 2, 3, 4];
    const values: number[] = [];
    for (let i = 0; i < 5; i++) {
      const [value, next] = nextUint32(state);
      values.push(value);
      state = next;
    }
    expect(values[0]).toBe(7);
    expect(values).toEqual(referenceSfc32([1, 2, 3, 4], 5));
  });

  it("returns uint32 values", () => {
    let state = seedRng("range");
    for (let i = 0; i < 1000; i++) {
      const [value, next] = nextUint32(state);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(2 ** 32);
      state = next;
    }
  });

  it("does not change the input state", () => {
    const state = frozen(seedRng("abc"));
    const before = [...state];
    const [, next] = nextUint32(state);
    expect([...state]).toEqual(before);
    expect(next).not.toBe(state);
  });

  it("is deterministic from the same state", () => {
    const state = seedRng("abc");
    expect(nextUint32(state)).toEqual(nextUint32(state));
  });
});

describe("randomInt", () => {
  it("always returns 0 when n is 1", () => {
    let state = seedRng("one");
    for (let i = 0; i < 100; i++) {
      const [value, next] = randomInt(state, 1);
      expect(value).toBe(0);
      state = next;
    }
  });

  it("returns values from 0 to n - 1", () => {
    let state = seedRng("small");
    for (let i = 0; i < 1000; i++) {
      const [value, next] = randomInt(state, 7);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(7);
      state = next;
    }
  });

  it("is floor(u32 * n / 2^32) of the next uint32", () => {
    const state = seedRng("formula");
    const [u] = nextUint32(state);
    const [value] = randomInt(state, 10);
    expect(value).toBe(Math.floor((u * 10) / 2 ** 32));
  });

  it("does not change the input state", () => {
    const state = frozen(seedRng("abc"));
    const before = [...state];
    randomInt(state, 5);
    expect([...state]).toEqual(before);
  });

  it("spreads 10,000 draws of 0 to 4 roughly evenly", () => {
    let state = seedRng("money");
    const counts = [0, 0, 0, 0, 0];
    for (let i = 0; i < 10000; i++) {
      const [value, next] = randomInt(state, 5);
      counts[value] = (counts[value] ?? 0) + 1;
      state = next;
    }
    for (const count of counts) {
      expect(count).toBeGreaterThanOrEqual(1700);
      expect(count).toBeLessThanOrEqual(2300);
    }
  });

  it("throws a RangeError for an invalid n", () => {
    const state = seedRng("bad");
    for (const n of [0, -1, 1.5, NaN, Infinity]) {
      expect(() => randomInt(state, n)).toThrow(RangeError);
    }
  });
});
