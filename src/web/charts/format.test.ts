import { describe, expect, it } from "vitest";
import { formatMoneyShort } from "./format.js";

describe("formatMoneyShort", () => {
  it("drops the trailing .00", () => {
    expect(formatMoneyShort(25000)).toBe("$250");
    expect(formatMoneyShort(100000)).toBe("$1,000");
    expect(formatMoneyShort(-10000)).toBe("-$100");
    expect(formatMoneyShort(0)).toBe("$0");
  });

  it("keeps the cents when they are not zero", () => {
    expect(formatMoneyShort(49550)).toBe("$495.50");
    expect(formatMoneyShort(5)).toBe("$0.05");
    expect(formatMoneyShort(123456789)).toBe("$1,234,567.89");
    expect(formatMoneyShort(-123456789)).toBe("-$1,234,567.89");
  });

  it("rejects values that are not whole cents, as formatMoney does", () => {
    expect(() => formatMoneyShort(1.5)).toThrow(RangeError);
    expect(() => formatMoneyShort(Number.NaN)).toThrow(RangeError);
  });
});
