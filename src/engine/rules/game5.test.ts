import { describe, expect, it } from "vitest";
import { seedRng } from "../rng.js";
import { awardBriefcase, tallyVotes, validateSplit } from "./game5.js";

const EQUAL_SPLIT = [120000, 120000, 120000, 120000, 120000];

describe("awardBriefcase", () => {
  it("gives the briefcase to the seat with the most medals when there is no tie", () => {
    const rng = seedRng("medals");
    const { award, rng: after } = awardBriefcase([3, 1, 0, 0, 0], [0, 0, 0, 0, 0], rng);
    expect(award).toEqual({
      holder: 0,
      medals: [3, 1, 0, 0, 0],
      tiedOnMedals: [],
      tiedOnMoney: [],
      usedDraw: false,
    });
    expect(after).toBe(rng);
  });

  it("breaks a medal tie by banked money and reports the tie on medals", () => {
    const { award } = awardBriefcase([2, 2, 1, 0, 0], [10000, 30000, 0, 0, 0], seedRng("money"));
    expect(award.holder).toBe(1);
    expect(award.tiedOnMedals).toEqual([0, 1]);
    expect(award.tiedOnMoney).toEqual([]);
    expect(award.usedDraw).toBe(false);
  });

  it("uses a seeded draw when medals and money both tie, and gives the same result for the same rng", () => {
    const rng = seedRng("draw");
    const first = awardBriefcase([2, 2, 0, 0, 0], [5000, 5000, 0, 0, 0], rng);
    const second = awardBriefcase([2, 2, 0, 0, 0], [5000, 5000, 0, 0, 0], rng);
    expect([0, 1]).toContain(first.award.holder);
    expect(first.award.tiedOnMedals).toEqual([0, 1]);
    expect(first.award.tiedOnMoney).toEqual([0, 1]);
    expect(first.award.usedDraw).toBe(true);
    expect(first.rng).not.toBe(rng);
    expect(second).toEqual(first);
  });

  it("lets the seeded draw pick either tied seat across seeds", () => {
    const holders = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const { award } = awardBriefcase([1, 1, 0, 0, 0], [0, 0, 0, 0, 0], seedRng(`seed-${i}`));
      holders.add(award.holder);
    }
    expect([...holders].sort()).toEqual([0, 1]);
  });

  it("picks the only seat with the most money when every seat has zero medals", () => {
    const { award, rng: after } = awardBriefcase(
      [0, 0, 0, 0, 0],
      [0, 0, 500, 0, 0],
      seedRng("zero"),
    );
    expect(award.holder).toBe(2);
    expect(award.tiedOnMedals).toEqual([0, 1, 2, 3, 4]);
    expect(award.tiedOnMoney).toEqual([]);
    expect(award.usedDraw).toBe(false);
    expect(after).toEqual(seedRng("zero"));
  });

  it("returns a copy of the medal counts, not the caller's array", () => {
    const medals = [1, 0, 0, 0, 0];
    const { award } = awardBriefcase(medals, [0, 0, 0, 0, 0], seedRng("copy"));
    expect(award.medals).toEqual(medals);
    expect(award.medals).not.toBe(medals);
  });

  it("throws when the medal or balance lists do not have one entry per seat", () => {
    expect(() => awardBriefcase([1, 0, 0, 0], [0, 0, 0, 0, 0], seedRng("x"))).toThrow(RangeError);
    expect(() => awardBriefcase([1, 0, 0, 0, 0], [0, 0, 0, 0], seedRng("x"))).toThrow(RangeError);
  });
});

describe("validateSplit", () => {
  it("accepts an equal split of the briefcase", () => {
    expect(validateSplit(EQUAL_SPLIT, 600000)).toBeNull();
  });

  it("accepts a split that gives everything to one seat, including the holder", () => {
    expect(validateSplit([600000, 0, 0, 0, 0], 600000)).toBeNull();
  });

  it("names both amounts when the split adds up to the wrong total", () => {
    expect(validateSplit([119900, 120000, 120000, 120000, 120000], 600000)).toBe(
      "The split adds up to $5,999.00 but must add up to $6,000.00.",
    );
  });

  it("gives a reason for a sum too large to show", () => {
    const huge = Number.MAX_SAFE_INTEGER;
    expect(validateSplit([huge, huge, 0, 0, 0], 600000)).toBe(
      "The split adds up to an amount too large to show but must add up to $6,000.00.",
    );
  });

  it("gives a reason for a negative amount", () => {
    expect(validateSplit([-1, 120001, 120000, 120000, 120000], 600000)).toBe(
      "Each amount must be a whole number of cents, zero or more.",
    );
  });

  it("gives a reason for a fraction of a cent", () => {
    expect(validateSplit([120000.5, 120000, 120000, 120000, 119999.5], 600000)).toBe(
      "Each amount must be a whole number of cents, zero or more.",
    );
  });

  it("gives a reason for a non-number entry", () => {
    expect(validateSplit(["120000", 120000, 120000, 120000, 120000], 600000)).toBe(
      "Each amount must be a whole number of cents, zero or more.",
    );
  });

  it("gives a reason when there are not five amounts", () => {
    const reason = "A split must give an amount to each of the 5 players.";
    expect(validateSplit([200000, 200000, 200000, 0], 600000)).toBe(reason);
    expect(validateSplit(null, 600000)).toBe(reason);
    expect(validateSplit(undefined, 600000)).toBe(reason);
  });

  it("throws when the total is not a safe integer of cents", () => {
    expect(() => validateSplit(EQUAL_SPLIT, 6000.5)).toThrow(RangeError);
  });
});

describe("tallyVotes", () => {
  it("accepts when the yes votes reach the required number", () => {
    expect(tallyVotes([true, true, true, false], 3)).toEqual({ yes: 3, accepted: true });
  });

  it("rejects when the yes votes fall short of the required number", () => {
    expect(tallyVotes([true, true, false, false], 3)).toEqual({ yes: 2, accepted: false });
  });

  it("counts no votes as a rejection", () => {
    expect(tallyVotes([false, false, false, false], 3)).toEqual({ yes: 0, accepted: false });
  });
});
