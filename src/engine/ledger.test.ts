import { describe, expect, expectTypeOf, it } from "vitest";
import { createConfig } from "./config.js";
import {
  applyGift,
  applyMedalGift,
  awardMedals,
  chargePenalty,
  payPrize,
  validateGifts,
  validateMedalGifts,
} from "./ledger.js";
import { seedRng } from "./rng.js";
import type { Cents } from "./money.js";
import type { Seat } from "./seats.js";
import type { Audience, GameState, MoneyReason } from "./types.js";

const PUBLIC: Audience = { kind: "public" };

function makeState(balances: number[] = [0, 0, 0, 0, 0], medals: number[] = [0, 0, 0, 0, 0]) {
  const config = createConfig({ seed: "ledger", playerNames: ["A", "B", "C", "D", "E"] });
  const state: GameState = {
    version: 1,
    config,
    rng: seedRng(config.seed),
    step: 0,
    balances: [...balances],
    medals: [...medals],
    briefcase: config.rules.briefcase,
    log: [],
    phase: { game: "game1", round: 2, discussion: null },
    games: { game1: [], game2: [], game3: null, game4: [], briefcaseAward: null, game5: null },
    segmentStartBalances: {},
    finished: false,
  };
  return state;
}

describe("required audience", () => {
  it("makes the caller pass the audience as the last parameter of payPrize and chargePenalty", () => {
    expectTypeOf(payPrize).parameters.toEqualTypeOf<
      [GameState, Seat, Cents, MoneyReason, Audience]
    >();
    expectTypeOf(chargePenalty).parameters.toEqualTypeOf<[GameState, Seat, Cents, Audience]>();
  });
});

describe("payPrize", () => {
  it("adds the amount to the balance and logs a public payment from the game", () => {
    const state = makeState();
    payPrize(state, 2, 30000, "prize", PUBLIC);
    expect(state.balances).toEqual([0, 0, 30000, 0, 0]);
    expect(state.log).toEqual([
      {
        id: 0,
        game: "game1",
        round: 2,
        audience: { kind: "public" },
        body: { type: "money", from: "game", to: 2, amount: 30000, reason: "prize" },
      },
    ]);
  });

  it("uses the audience the caller gives", () => {
    const state = makeState();
    payPrize(state, 0, 10000, "prize", { kind: "seats", seats: [0] });
    expect(state.log[0]?.audience).toEqual({ kind: "seats", seats: [0] });
  });

  it("changes nothing and logs nothing for zero", () => {
    const state = makeState();
    payPrize(state, 1, 0, "prize", PUBLIC);
    expect(state.balances).toEqual([0, 0, 0, 0, 0]);
    expect(state.log).toEqual([]);
  });

  it("throws a RangeError for a negative or fractional amount or a bad seat", () => {
    const state = makeState();
    expect(() => payPrize(state, 0, -1, "prize", PUBLIC)).toThrow(RangeError);
    expect(() => payPrize(state, 0, 1.5, "prize", PUBLIC)).toThrow(RangeError);
    expect(() => payPrize(state, 7 as never, 100, "prize", PUBLIC)).toThrow(RangeError);
  });

  it("names an invalid seat with 1-based seat numbers and without the raw value", () => {
    const state = makeState();
    expect(() => payPrize(state, 7 as never, 100, "prize", PUBLIC)).toThrow(
      "payPrize seat is an invalid seat; it must be from seat 1 to 5.",
    );
  });
});

describe("chargePenalty", () => {
  it("takes at most the balance: a balance of 4000 pays 4000 of a 10000 charge", () => {
    const state = makeState([4000, 0, 0, 0, 0]);
    expect(chargePenalty(state, 0, 10000, PUBLIC)).toBe(4000);
    expect(state.balances[0]).toBe(0);
    expect(state.log[0]?.body).toEqual({
      type: "money",
      from: 0,
      to: "game",
      amount: 4000,
      reason: "penalty",
    });
  });

  it("logs a capped payment under the audience the caller gives, not as public", () => {
    const state = makeState([4000, 0, 0, 0, 0]);
    expect(chargePenalty(state, 0, 10000, { kind: "seats", seats: [0] })).toBe(4000);
    expect(state.log[0]?.audience).toEqual({ kind: "seats", seats: [0] });
  });

  it("takes the full charge when the balance covers it", () => {
    const state = makeState([10000, 0, 0, 0, 0]);
    expect(chargePenalty(state, 0, 3000, PUBLIC)).toBe(3000);
    expect(state.balances[0]).toBe(7000);
  });

  it("pays nothing and logs nothing from an empty balance", () => {
    const state = makeState();
    expect(chargePenalty(state, 3, 10000, PUBLIC)).toBe(0);
    expect(state.balances[3]).toBe(0);
    expect(state.log).toEqual([]);
  });

  it("pays nothing for a zero charge", () => {
    const state = makeState([500, 0, 0, 0, 0]);
    expect(chargePenalty(state, 0, 0, PUBLIC)).toBe(0);
    expect(state.balances[0]).toBe(500);
  });
});

describe("validateGifts", () => {
  it("rejects gifts that add up to more than the giver holds", () => {
    const error = validateGifts(5000, 0, [
      { to: 1, amount: 3000 },
      { to: 2, amount: 3000 },
    ]);
    expect(error).toMatch(/\$50\.00/);
  });

  it("accepts gifts that add up to exactly what the giver holds", () => {
    expect(
      validateGifts(5000, 0, [
        { to: 1, amount: 2000 },
        { to: 2, amount: 3000 },
      ]),
    ).toBeNull();
  });

  it("accepts an empty list of gifts", () => {
    expect(validateGifts(0, 0, [])).toBeNull();
  });

  it("rejects a gift to the giver's own seat", () => {
    expect(validateGifts(5000, 0, [{ to: 0, amount: 100 }])).toMatch(/own seat/);
  });

  it("rejects a gift of zero, a negative amount or a fraction", () => {
    expect(validateGifts(5000, 0, [{ to: 1, amount: 0 }])).toMatch(/positive whole number/);
    expect(validateGifts(5000, 0, [{ to: 1, amount: -100 }])).toMatch(/positive whole number/);
    expect(validateGifts(5000, 0, [{ to: 1, amount: 1.5 }])).toMatch(/positive whole number/);
  });

  it("rejects a receiver that is not a seat", () => {
    expect(validateGifts(5000, 0, [{ to: 5, amount: 100 }])).toMatch(/seat 1 to 5/);
    expect(validateGifts(5000, 0, [{ to: -1, amount: 100 }])).toMatch(/seat 1 to 5/);
  });

  it("names an invalid receiver as an invalid seat, without the raw value", () => {
    expect(validateGifts(5000, 0, [{ to: 9, amount: 100 }])).toBe(
      "A gift needs a receiver from seat 1 to 5, but the receiver is an invalid seat.",
    );
    expect(validateGifts(5000, 0, [{ to: -1, amount: 100 }])).toBe(
      "A gift needs a receiver from seat 1 to 5, but the receiver is an invalid seat.",
    );
  });
});

describe("applyGift", () => {
  it("moves banked money and logs a public gift", () => {
    const state = makeState([5000, 0, 0, 0, 0]);
    applyGift(state, 0, 3, 1200);
    expect(state.balances).toEqual([3800, 0, 0, 1200, 0]);
    expect(state.log[0]).toMatchObject({
      audience: { kind: "public" },
      body: { type: "money", from: 0, to: 3, amount: 1200, reason: "gift" },
    });
  });

  it("refuses an overdraft, a self gift and a zero gift", () => {
    const state = makeState([1000, 0, 0, 0, 0]);
    expect(() => applyGift(state, 0, 1, 1001)).toThrow(RangeError);
    expect(() => applyGift(state, 0, 0, 100)).toThrow(RangeError);
    expect(() => applyGift(state, 0, 1, 0)).toThrow(RangeError);
    expect(state.balances).toEqual([1000, 0, 0, 0, 0]);
    expect(state.log).toEqual([]);
  });

  it("names the giver with a 1-based seat number in an overdraft message", () => {
    const state = makeState([1000, 0, 0, 0, 0]);
    expect(() => applyGift(state, 2, 0, 1)).toThrow("Seat 3 cannot give more than its balance.");
  });
});

describe("medal gifts", () => {
  it("accepts medal gifts up to the medals held", () => {
    const state = makeState([0, 0, 0, 0, 0], [0, 0, 2, 0, 0]);
    expect(
      validateMedalGifts(state, 2, [
        { to: 0, count: 1 },
        { to: 4, count: 1 },
      ]),
    ).toBeNull();
    expect(
      validateMedalGifts(state, 2, [
        { to: 0, count: 2 },
        { to: 4, count: 1 },
      ]),
    ).toMatch(/2 medals/);
  });

  it("rejects a gift to self, a zero count and a receiver that is not a seat", () => {
    const state = makeState([0, 0, 0, 0, 0], [1, 0, 0, 0, 0]);
    expect(validateMedalGifts(state, 0, [{ to: 0, count: 1 }])).toMatch(/own seat/);
    expect(validateMedalGifts(state, 0, [{ to: 1, count: 0 }])).toMatch(/positive whole number/);
    expect(validateMedalGifts(state, 0, [{ to: 9, count: 1 }])).toMatch(/seat 1 to 5/);
  });

  it("names an invalid medal receiver as an invalid seat, without the raw value", () => {
    const state = makeState([0, 0, 0, 0, 0], [1, 0, 0, 0, 0]);
    expect(validateMedalGifts(state, 0, [{ to: 9, count: 1 }])).toBe(
      "A medal gift needs a receiver from seat 1 to 5, but the receiver is an invalid seat.",
    );
  });

  it("applyMedalGift moves medals, logs a public gift and refuses an overdraft", () => {
    const state = makeState([0, 0, 0, 0, 0], [0, 3, 0, 0, 0]);
    applyMedalGift(state, 1, 4, 2);
    expect(state.medals).toEqual([0, 1, 0, 0, 2]);
    expect(state.log[0]).toMatchObject({
      audience: { kind: "public" },
      body: { type: "medals", from: 1, to: 4, count: 2, reason: "gift" },
    });
    expect(() => applyMedalGift(state, 1, 0, 2)).toThrow(RangeError);
    expect(() => applyMedalGift(state, 4, 4, 1)).toThrow(RangeError);
    expect(state.medals).toEqual([0, 1, 0, 0, 2]);
  });

  it("names the giver with a 1-based seat number in an overdraft message", () => {
    const state = makeState([0, 0, 0, 0, 0], [0, 3, 0, 0, 0]);
    expect(() => applyMedalGift(state, 2, 0, 1)).toThrow(
      "Seat 3 cannot give more medals than it holds.",
    );
  });
});

describe("awardMedals", () => {
  it("adds medals and logs a public award from the game", () => {
    const state = makeState();
    awardMedals(state, 4, 2);
    expect(state.medals).toEqual([0, 0, 0, 0, 2]);
    expect(state.log[0]).toMatchObject({
      audience: { kind: "public" },
      body: { type: "medals", from: "game", to: 4, count: 2, reason: "prize" },
    });
  });

  it("does nothing for zero and rejects negative or fractional counts", () => {
    const state = makeState();
    awardMedals(state, 0, 0);
    expect(state.log).toEqual([]);
    expect(() => awardMedals(state, 0, -1)).toThrow(RangeError);
    expect(() => awardMedals(state, 0, 0.5)).toThrow(RangeError);
  });
});
