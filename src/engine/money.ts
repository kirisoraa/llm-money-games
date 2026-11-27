/**
 * Money in integer cents (see docs/RULES.md, section 1.6). Amounts are shown as
 * dollars such as $1,234.56, but the engine stores whole cents.
 */

export type Cents = number;

/** True for a safe integer, the only shape the engine accepts as an amount of cents. */
export function isCents(n: unknown): n is Cents {
  return Number.isSafeInteger(n);
}

/** Formats cents as dollars with two decimals and thousands separators, e.g. $1,234.56 or -$100.00. */
export function formatMoney(c: Cents): string {
  if (!isCents(c)) {
    throw new RangeError(`formatMoney needs a safe integer number of cents, got ${String(c)}`);
  }
  const sign = c < 0 ? "-" : "";
  // Work on the digit string, not on floating-point division, so the result is exact.
  const digits = Math.abs(c).toString().padStart(3, "0");
  const dollars = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const cents = digits.slice(-2);
  return `${sign}$${dollars}.${cents}`;
}

/**
 * Converts a dollar amount to cents. Returns null when the number is not finite or
 * has more than two decimals (for example 1.234), or when the result is not a safe
 * integer.
 */
export function dollarsToCents(d: number): Cents | null {
  if (!Number.isFinite(d)) {
    return null;
  }
  const scaled = d * 100;
  const cents = Math.round(scaled);
  if (Math.abs(cents - scaled) >= 1e-6 || !isCents(cents)) {
    return null;
  }
  // Turn -0 into 0 so that results compare equal under Object.is as well.
  return cents === 0 ? 0 : cents;
}
