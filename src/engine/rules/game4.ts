/**
 * Game 4 prize pick resolution (see docs/RULES.md, section 7). This file only works out which
 * card goes to which seat, and whether the round was a clean sweep. It does not pay money or
 * medals, apply the briefcase bonus, or handle game flow and log messages.
 */

import { SEATS, type Seat } from "../seats.js";
import type { Game4Award, Game4Prize, RulesConfig } from "../types.js";

/** The cards for one round, and whether they are the boosted cards. */
export interface Game4RoundPrizes {
  prizes: Game4Prize[];
  boosted: boolean;
}

/** The outcome of one round of picks. Awards are in prize order. */
export interface Game4Resolution {
  awards: Omit<Game4Award, "paid">[];
  cleanSweep: boolean;
}

/** True when two card lists hold the same cards in the same order with the same values. */
function sameCards(a: Game4Prize[], b: Game4Prize[]): boolean {
  return (
    a.length === b.length &&
    a.every((card, i) => {
      const other = b[i];
      return (
        other !== undefined &&
        card.id === other.id &&
        card.label === other.label &&
        card.cash === other.cash &&
        card.medals === other.medals
      );
    })
  );
}

/**
 * Returns the cards for one round. The boosted cards are used only when the round before
 * was a clean sweep, which needs `roundIndex` above 0. `boosted` is true only when the cards
 * used differ from the normal cards. The cards are copies, so changing them never changes the
 * rules.
 */
export function prizesForRound(
  rules: RulesConfig,
  roundIndex: number,
  previousCleanSweep: boolean,
): Game4RoundPrizes {
  const round = rules.game4.rounds[roundIndex];
  if (!Number.isInteger(roundIndex) || round === undefined) {
    throw new RangeError(
      `prizesForRound needs a round index from 0 to ${rules.game4.rounds.length - 1}, got ${String(roundIndex)}`,
    );
  }
  const useBoosted = previousCleanSweep && roundIndex > 0;
  const source = useBoosted ? round.boostedPrizes : round.prizes;
  return {
    prizes: source.map((card) => ({ ...card })),
    boosted: useBoosted && !sameCards(round.prizes, round.boostedPrizes),
  };
}

/**
 * Checks one picked card id. Returns null when `id` is the id of one of `prizes`, and a
 * readable reason otherwise.
 */
export function validatePick(id: unknown, prizes: Game4Prize[]): string | null {
  if (typeof id === "string" && prizes.some((prize) => prize.id === id)) {
    return null;
  }
  const ids = prizes.map((prize) => prize.id).join(", ");
  return `Pick one of the cards shown: ${ids}.`;
}

/**
 * Works out the awards for one round. `picks[i]` is the card id picked by seat i. A card
 * picked by exactly one seat is claimed by that seat. A card picked by two or more seats
 * clashes and goes to no one. A card nobody picked is unpicked. The round is a clean sweep
 * when every seat picked a different card.
 */
export function resolvePicks(prizes: Game4Prize[], picks: string[]): Game4Resolution {
  if (picks.length !== SEATS.length) {
    throw new RangeError(`resolvePicks needs ${SEATS.length} picks, got ${picks.length}`);
  }
  for (const id of picks) {
    const reason = validatePick(id, prizes);
    if (reason !== null) {
      throw new RangeError(`${reason} Got ${String(id)}.`);
    }
  }

  const counts = new Map<string, number>();
  for (const id of picks) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  const awards = prizes.map((prize): Omit<Game4Award, "paid"> => {
    const count = counts.get(prize.id) ?? 0;
    if (count === 0) {
      return { prizeId: prize.id, seat: null, status: "unpicked" };
    }
    if (count > 1) {
      return { prizeId: prize.id, seat: null, status: "clash" };
    }
    // `picks` is in seat order and holds this id exactly once, so indexOf gives its seat.
    return { prizeId: prize.id, seat: picks.indexOf(prize.id) as Seat, status: "claimed" };
  });

  const cleanSweep = [...counts.values()].every((count) => count === 1);
  return { awards, cleanSweep };
}
