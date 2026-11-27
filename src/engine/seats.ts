/**
 * The five seats of a game (see docs/RULES.md, section 2.1). Seats are stored as
 * 0-based numbers, and the player-facing numbers are 1-based.
 */

export type Seat = 0 | 1 | 2 | 3 | 4;

export const SEATS: readonly Seat[] = [0, 1, 2, 3, 4];

export function isSeat(n: unknown): n is Seat {
  return typeof n === "number" && (SEATS as readonly number[]).includes(n);
}

/** The 1-based number shown to players, from 1 to 5. */
export function seatNumber(seat: Seat): number {
  return seat + 1;
}

/** Converts a 1-based seat number (1 to 5) to a seat. Returns null for anything else. */
export function seatFromNumber(n: number): Seat | null {
  if (!Number.isInteger(n) || n < 1 || n > SEATS.length) {
    return null;
  }
  return (n - 1) as Seat;
}

/** The label shown to players, for example "Seat 3" for seat 2. */
export function seatLabel(seat: Seat): string {
  return `Seat ${seatNumber(seat)}`;
}
