import { describe, expect, it } from "vitest";
import { dollarsToCents, formatMoney, isCents } from "./money.js";

describe("isCents", () => {
  it("accepts safe integers, including zero and negatives", () => {
    expect(isCents(0)).toBe(true);
    expect(isCents(-5)).toBe(true);
    expect(isCents(Number.MAX_SAFE_INTEGER)).toBe(true);
  });

  it("rejects fractions, non-finite numbers, unsafe integers and other types", () => {
    expect(isCents(1.5)).toBe(false);
    expect(isCents(NaN)).toBe(false);
    expect(isCents(Infinity)).toBe(false);
    expect(isCents(2 ** 53)).toBe(false);
    expect(isCents("5")).toBe(false);
    expect(isCents(null)).toBe(false);
  });
});

describe("formatMoney", () => {
  it("formats with thousands separators and two decimals", () => {
    expect(formatMoney(123456)).toBe("$1,234.56");
    expect(formatMoney(0)).toBe("$0.00");
    expect(formatMoney(-10000)).toBe("-$100.00");
  });

  it("pads small amounts and groups large ones", () => {
    expect(formatMoney(5)).toBe("$0.05");
    expect(formatMoney(100)).toBe("$1.00");
    expect(formatMoney(-123456789)).toBe("-$1,234,567.89");
    expect(formatMoney(Number.MAX_SAFE_INTEGER)).toBe("$90,071,992,547,409.91");
  });

  it("shows negative zero as $0.00", () => {
    expect(formatMoney(-0)).toBe("$0.00");
  });

  it("throws a RangeError for values that are not whole cents", () => {
    expect(() => formatMoney(1.5)).toThrow(RangeError);
    expect(() => formatMoney(NaN)).toThrow(RangeError);
  });
});

describe("dollarsToCents", () => {
  it("converts whole and fractional dollar amounts", () => {
    expect(dollarsToCents(12.5)).toBe(1250);
    expect(dollarsToCents(19.99)).toBe(1999);
    expect(dollarsToCents(-0.01)).toBe(-1);
    expect(dollarsToCents(0)).toBe(0);
  });

  it("absorbs floating-point noise from binary arithmetic", () => {
    expect(dollarsToCents(0.1 + 0.2)).toBe(30);
  });

  it("returns 0, not -0, for negative zero", () => {
    expect(Object.is(dollarsToCents(-0), 0)).toBe(true);
  });

  it("returns null for numbers with more than two decimals", () => {
    expect(dollarsToCents(1.234)).toBe(null);
    expect(dollarsToCents(0.005)).toBe(null);
  });

  it("returns null for non-finite numbers", () => {
    expect(dollarsToCents(NaN)).toBe(null);
    expect(dollarsToCents(Infinity)).toBe(null);
    expect(dollarsToCents(-Infinity)).toBe(null);
  });

  it("returns null when the cents would not be a safe integer", () => {
    expect(dollarsToCents(1e20)).toBe(null);
  });
});
