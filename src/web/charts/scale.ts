/**
 * Scale and tick helpers for the hand-written SVG charts. Pure numbers only: no DOM and
 * no chart library, so every helper is testable in plain Node.
 */

/**
 * Builds a linear map from a domain to a range. The ends of the domain map to the ends
 * of the range and values outside the domain extrapolate on the same line, which lets an
 * axis show a little room beyond the data. A domain with equal ends is degenerate: every
 * value maps to the middle of the range instead of dividing by zero.
 */
export function linearScale(
  domain: [number, number],
  range: [number, number],
): (value: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  if (d0 === d1) {
    const middle = (r0 + r1) / 2;
    return () => middle;
  }
  const span = d1 - d0;
  return (value: number) => r0 + ((value - d0) / span) * (r1 - r0);
}

/** The step shapes a nice step may have: 1, 2, 2.5 or 5 times a power of ten. */
const STEP_SHAPES = [1, 2, 2.5, 5, 10] as const;

/**
 * The power of ten at or below raw, corrected for floating-point error in Math.log10 so
 * that magnitude <= raw < magnitude * 10 holds even for values such as 1000 or 0.001.
 */
function magnitudeBelow(raw: number): number {
  let magnitude = 10 ** Math.floor(Math.log10(raw));
  if (raw < magnitude) {
    magnitude /= 10;
  } else if (raw >= magnitude * 10) {
    magnitude *= 10;
  }
  return magnitude;
}

/**
 * The nice step near rawStep: the shape candidate closest to rawStep, preferring the
 * larger candidate on a tie so that steps grow towards the data rather than shrink.
 * With integer, only whole steps of at least 1 are considered, for countable values
 * such as people; if no candidate qualifies, 1 is the smallest whole step.
 */
function niceStep(rawStep: number, integer: boolean): number {
  const magnitude = magnitudeBelow(rawStep);
  const candidates = STEP_SHAPES.map((shape) => shape * magnitude);
  const allowed = integer
    ? candidates.filter((step) => step >= 1 && Number.isInteger(step))
    : candidates;
  const [first, ...rest] = allowed;
  if (first === undefined) {
    return 1;
  }
  let best = first;
  for (const step of rest) {
    const distance = Math.abs(step - rawStep);
    const bestDistance = Math.abs(best - rawStep);
    if (distance < bestDistance || (distance === bestDistance && step > best)) {
      best = step;
    }
  }
  return best;
}

/**
 * Rounds away the binary floating-point noise in start + i * step. Ticks are multiples
 * of a nice step, so rounding to twelve decimal places leaves every exact value
 * unchanged while turning 0.6000000000000001 into 0.6. Values at chart-relevant scales
 * are far below this limit, so very large results are returned untouched.
 */
function tidy(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e15) {
    return value;
  }
  const rounded = Math.round(value * 1e12) / 1e12;
  // Turn -0 into 0 so results compare equal under Object.is as well.
  return rounded === 0 ? 0 : rounded;
}

/**
 * Evenly spaced "nice" ticks for an axis. The step is 1, 2, 2.5 or 5 times a power of
 * ten, near (max - min) / count, and the ticks run from floor(min / step) * step up to
 * ceil(max / step) * step, so both bounds fall within the tick span. A domain where min
 * equals max is widened to min + 1 so that it still yields ticks. With integer, the step
 * is a whole number of at least 1. min above max leaves no ascending span, so the
 * result is empty.
 */
export function niceTicks(
  min: number,
  max: number,
  count: number,
  options?: { integer?: boolean },
): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new RangeError(`niceTicks needs finite bounds, got ${String(min)} and ${String(max)}`);
  }
  if (!Number.isFinite(count) || count < 1) {
    throw new RangeError(`niceTicks needs a count of at least 1, got ${String(count)}`);
  }
  const low = min;
  const high = min === max ? min + 1 : max;
  if (low > high) {
    return [];
  }
  const step = niceStep((high - low) / count, options?.integer === true);
  const start = Math.floor(low / step) * step;
  const end = Math.ceil(high / step) * step;
  const steps = Math.round((end - start) / step);
  const ticks: number[] = [];
  for (let i = 0; i <= steps; i++) {
    ticks.push(tidy(start + i * step));
  }
  return ticks;
}
