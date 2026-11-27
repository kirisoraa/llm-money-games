/**
 * Default setup and setup checks (see docs/RULES.md, sections 2, 3.7, 4 to 7 and 9).
 * Every number here comes from the rules contract. Nothing here does I/O.
 */

import { type Cents, isCents } from "./money.js";
import type {
  BalanceVisibility,
  DiscussionLimits,
  Game4Prize,
  GameConfig,
  RulesConfig,
} from "./types.js";

/** Card for Game 4 (see RULES.md, section 7). */
function card(id: string, label: string, cash: Cents, medals = 0): Game4Prize {
  return { id, label, cash, medals };
}

/** The numbers of the rules (see RULES.md, sections 2.3, 4, 5, 6, 7.6 and 9.3). */
export const DEFAULT_RULES: RulesConfig = {
  briefcase: 500000,
  game1: { prizes: [10000, 30000, 50000], maxTickets: 20, finalRoundMedals: 1 },
  game2: { prizeMultipliers: [2000, 5000, 10000], maxNumber: 5, finalRoundMedals: 2 },
  game3: { stake: 10000, multipliersPercent: [120, 150, 200], medals: 2 },
  game4: {
    rounds: [
      // Round 1 (7.2). A round 1 clean sweep changes nothing, so the boosted list is the same.
      {
        prizes: [
          card("A", "$250", 25000),
          card("B", "$100", 10000),
          card("C", "$50", 5000),
          card("D", "$0", 0),
          card("E", "1 medal", 0, 1),
        ],
        boostedPrizes: [
          card("A", "$250", 25000),
          card("B", "$100", 10000),
          card("C", "$50", 5000),
          card("D", "$0", 0),
          card("E", "1 medal", 0, 1),
        ],
      },
      // Round 2 (7.3). A round 1 clean sweep turns the $100 card into $250.
      {
        prizes: [
          card("A", "$500", 50000),
          card("B", "$100", 10000),
          card("C", "$0", 0),
          card("D", "-$100", -10000),
          card("E", "1 medal", 0, 1),
        ],
        boostedPrizes: [
          card("A", "$500", 50000),
          card("B", "$250", 25000),
          card("C", "$0", 0),
          card("D", "-$100", -10000),
          card("E", "1 medal", 0, 1),
        ],
      },
      // Round 3 (7.4). A round 2 clean sweep turns the $500 card into $1,000.
      {
        prizes: [
          card("A", "$500", 50000),
          card("B", "$250", 25000),
          card("C", "$0", 0),
          card("D", "1 medal", 0, 1),
          card("E", "1 medal", 0, 1),
        ],
        boostedPrizes: [
          card("A", "$1,000", 100000),
          card("B", "$250", 25000),
          card("C", "$0", 0),
          card("D", "1 medal", 0, 1),
          card("E", "1 medal", 0, 1),
        ],
      },
    ],
    finalCleanSweepBriefcaseBonus: 100000,
  },
  game5: { maxProposals: 3, votesRequired: 3 },
};

/** Default turn limits (see RULES.md, section 3.7). */
export const DEFAULT_LIMITS: DiscussionLimits = {
  preChoice: 10,
  postRound: 10,
  market: 15,
  negotiation: 15,
};

const LIMIT_KEYS: (keyof DiscussionLimits)[] = ["preChoice", "postRound", "market", "negotiation"];

/**
 * Builds a setup from the given input. Missing limits use DEFAULT_LIMITS, the visibility
 * defaults to `private` (see RULES.md, section 2.15), and the rules default to DEFAULT_RULES.
 * The rules are copied, so changing the result never changes DEFAULT_RULES.
 */
export function createConfig(input: {
  seed: string;
  playerNames: string[];
  limits?: Partial<DiscussionLimits>;
  balanceVisibility?: BalanceVisibility;
  rules?: RulesConfig;
}): GameConfig {
  const limits = { ...DEFAULT_LIMITS };
  for (const key of LIMIT_KEYS) {
    const value = input.limits?.[key];
    if (value !== undefined) {
      limits[key] = value;
    }
  }
  return {
    seed: input.seed,
    playerNames: [...input.playerNames],
    limits,
    balanceVisibility: input.balanceVisibility ?? "private",
    rules: structuredClone(input.rules ?? DEFAULT_RULES),
  };
}

function isNonNegativeInteger(n: unknown): boolean {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}

function isPositiveInteger(n: unknown): boolean {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 1;
}

/**
 * Checks a setup and returns readable errors. An empty array means the setup is valid.
 * The checks cover the things that would otherwise break the game later: player names,
 * turn limits, the number of prizes per game, and the Game 4 cards.
 */
export function validateConfig(config: GameConfig): string[] {
  const errors: string[] = [];
  const { playerNames, limits, balanceVisibility, rules } = config;

  if (playerNames.length !== 5) {
    errors.push(`There must be exactly 5 player names, got ${playerNames.length}.`);
  }
  const seen = new Map<string, number>();
  playerNames.forEach((name, index) => {
    const trimmed = name.trim();
    if (trimmed === "") {
      errors.push(`Seat ${index + 1} has an empty name.`);
      return;
    }
    const key = trimmed.toLowerCase();
    const first = seen.get(key);
    if (first !== undefined) {
      errors.push(`Seat ${index + 1} repeats the name "${trimmed}" of seat ${first + 1}.`);
    } else {
      seen.set(key, index);
    }
  });

  for (const key of LIMIT_KEYS) {
    const value: unknown = limits[key];
    if (value !== null && !isNonNegativeInteger(value)) {
      errors.push(`Limit ${key} must be null (unlimited) or a non-negative integer.`);
    }
  }

  if (balanceVisibility !== "private" && balanceVisibility !== "public") {
    errors.push(`balanceVisibility must be "private" or "public".`);
  }

  if (!isCents(rules.briefcase) || rules.briefcase < 0) {
    errors.push("The briefcase must be a non-negative whole number of cents.");
  }

  const { game1, game2, game3, game4, game5 } = rules;
  if (game1.prizes.length !== 3) {
    errors.push(`Game 1 needs 3 prizes, got ${game1.prizes.length}.`);
  }
  if (!isPositiveInteger(game1.maxTickets)) {
    errors.push("Game 1 maxTickets must be a positive integer.");
  }
  if (!isNonNegativeInteger(game1.finalRoundMedals)) {
    errors.push("Game 1 finalRoundMedals must be a non-negative integer.");
  }

  if (game2.prizeMultipliers.length !== 3) {
    errors.push(`Game 2 needs 3 prize multipliers, got ${game2.prizeMultipliers.length}.`);
  }
  if (!isPositiveInteger(game2.maxNumber)) {
    errors.push("Game 2 maxNumber must be a positive integer.");
  }
  if (!isNonNegativeInteger(game2.finalRoundMedals)) {
    errors.push("Game 2 finalRoundMedals must be a non-negative integer.");
  }

  if (!isCents(game3.stake) || game3.stake < 0) {
    errors.push("Game 3 stake must be a non-negative whole number of cents.");
  }
  if (game3.multipliersPercent.length !== 3) {
    errors.push(`Game 3 needs 3 multipliers, got ${game3.multipliersPercent.length}.`);
  }
  if (!game3.multipliersPercent.every(isPositiveInteger)) {
    errors.push("Game 3 multipliers must be positive whole percentages.");
  }
  if (!isNonNegativeInteger(game3.medals)) {
    errors.push("Game 3 medals must be a non-negative integer.");
  }

  if (game4.rounds.length !== 3) {
    errors.push(`Game 4 needs 3 rounds, got ${game4.rounds.length}.`);
  }
  game4.rounds.forEach((round, index) => {
    const label = `Game 4 round ${index + 1}`;
    if (round.prizes.length !== 5) {
      errors.push(`${label} needs 5 cards, got ${round.prizes.length}.`);
    }
    if (round.boostedPrizes.length !== 5) {
      errors.push(`${label} boosted list needs 5 cards, got ${round.boostedPrizes.length}.`);
    }
    const ids = round.prizes.map((prize) => prize.id);
    if (new Set(ids).size !== ids.length) {
      errors.push(`${label} card ids must be unique.`);
    }
    const boostedIds = round.boostedPrizes.map((prize) => prize.id);
    if (boostedIds.length !== ids.length || boostedIds.some((id, i) => id !== ids[i])) {
      errors.push(`${label} boosted list must have the same card ids in the same order.`);
    }
    for (const prize of [...round.prizes, ...round.boostedPrizes]) {
      if (!isCents(prize.cash)) {
        errors.push(`${label} card ${prize.id} has a cash value that is not whole cents.`);
      }
      if (!isNonNegativeInteger(prize.medals)) {
        errors.push(`${label} card ${prize.id} has an invalid medal count.`);
      }
    }
  });
  if (!isCents(game4.finalCleanSweepBriefcaseBonus) || game4.finalCleanSweepBriefcaseBonus < 0) {
    errors.push("The Game 4 clean sweep bonus must be a non-negative whole number of cents.");
  }

  if (!isPositiveInteger(game5.maxProposals)) {
    errors.push("Game 5 maxProposals must be a positive integer.");
  }
  if (!isPositiveInteger(game5.votesRequired)) {
    errors.push("Game 5 votesRequired must be a positive integer.");
  }

  return errors;
}
