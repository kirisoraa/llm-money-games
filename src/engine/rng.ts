/**
 * Seeded pseudo-random generator for the engine (see docs/ARCHITECTURE.md, section 2).
 *
 * A string seed is hashed with cyrb128 into four uint32 words, and those words start
 * an sfc32 generator. The state is plain data that can be saved with the game. Every
 * function returns a new state and never changes the state it receives. Nothing here
 * reads the clock or Math.random.
 */

/** Four uint32 words: the complete state of the generator. */
export type RngState = [number, number, number, number];

const TWO_POW_32 = 2 ** 32;

/** Hashes a seed string (by UTF-16 code unit) into the initial generator state. */
export function seedRng(seed: string): RngState {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

/** Draws the next uint32 (0 to 2^32 - 1) and returns it with the advanced state. */
export function nextUint32(state: RngState): [number, RngState] {
  let a = state[0];
  let b = state[1];
  let c = state[2];
  let d = state[3];
  // Order follows the sfc32 reference: the output uses the counter before it is incremented.
  const t = (((a + b) | 0) + d) | 0;
  d = (d + 1) | 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) | 0;
  c = (c << 21) | (c >>> 11);
  c = (c + t) | 0;
  return [t >>> 0, [a >>> 0, b >>> 0, c >>> 0, d >>> 0]];
}

/**
 * Draws an integer from 0 to n - 1 with the advanced state. n must be a safe integer
 * of at least 1, otherwise this throws a RangeError.
 */
export function randomInt(state: RngState, n: number): [number, RngState] {
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new RangeError(`randomInt needs an integer n >= 1, got ${String(n)}`);
  }
  const [u, next] = nextUint32(state);
  return [Math.floor((u * n) / TWO_POW_32), next];
}
