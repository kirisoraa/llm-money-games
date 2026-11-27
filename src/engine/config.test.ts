import { describe, expect, it } from "vitest";
import { DEFAULT_LIMITS, DEFAULT_RULES, createConfig, validateConfig } from "./config.js";
import { seedRng } from "./rng.js";
import type { GameConfig, GameState } from "./types.js";

const NAMES = ["A", "B", "C", "D", "E"];

function baseConfig(): GameConfig {
  return createConfig({ seed: "s", playerNames: [...NAMES] });
}

describe("createConfig and DEFAULT_RULES", () => {
  it("produces a valid default setup", () => {
    expect(validateConfig(createConfig({ seed: "s", playerNames: NAMES }))).toEqual([]);
  });

  it("defaults the visibility to private and the limits to DEFAULT_LIMITS", () => {
    const config = baseConfig();
    expect(config.balanceVisibility).toBe("private");
    expect(config.limits).toEqual(DEFAULT_LIMITS);
  });

  it("keeps explicit limits and fills in the others", () => {
    const config = createConfig({
      seed: "s",
      playerNames: NAMES,
      limits: { preChoice: null, market: 0 },
      balanceVisibility: "public",
    });
    expect(config.limits).toEqual({ ...DEFAULT_LIMITS, preChoice: null, market: 0 });
    expect(config.balanceVisibility).toBe("public");
  });

  it("copies the rules so that changing a setup never changes DEFAULT_RULES", () => {
    const config = baseConfig();
    config.rules.game1.prizes[0] = 1;
    const firstCard = config.rules.game4.rounds[0]?.prizes[0];
    if (firstCard !== undefined) {
      firstCard.cash = 1;
    }
    expect(DEFAULT_RULES.game1.prizes[0]).toBe(10000);
    expect(DEFAULT_RULES.game4.rounds[0]?.prizes[0]?.cash).toBe(25000);
  });

  it("uses the numbers from docs/RULES.md", () => {
    expect(DEFAULT_RULES.briefcase).toBe(500000);
    expect(DEFAULT_RULES.game1.prizes).toEqual([10000, 30000, 50000]);
    expect(DEFAULT_RULES.game1.maxTickets).toBe(20);
    expect(DEFAULT_RULES.game1.finalRoundMedals).toBe(1);
    expect(DEFAULT_RULES.game2.prizeMultipliers).toEqual([2000, 5000, 10000]);
    expect(DEFAULT_RULES.game2.maxNumber).toBe(5);
    expect(DEFAULT_RULES.game2.finalRoundMedals).toBe(2);
    expect(DEFAULT_RULES.game3).toEqual({
      stake: 10000,
      multipliersPercent: [120, 150, 200],
      medals: 2,
    });
    expect(DEFAULT_RULES.game4.finalCleanSweepBriefcaseBonus).toBe(100000);
    expect(DEFAULT_RULES.game5).toEqual({ maxProposals: 3, votesRequired: 3 });
  });

  it("lays out the Game 4 cards and their clean sweep boosts (section 7)", () => {
    const [round1, round2, round3] = DEFAULT_RULES.game4.rounds;
    expect(round1?.prizes.map((p) => [p.label, p.cash, p.medals])).toEqual([
      ["$250", 25000, 0],
      ["$100", 10000, 0],
      ["$50", 5000, 0],
      ["$0", 0, 0],
      ["1 medal", 0, 1],
    ]);
    expect(round1?.boostedPrizes).toEqual(round1?.prizes);
    expect(round2?.prizes.map((p) => p.cash)).toEqual([50000, 10000, 0, -10000, 0]);
    expect(round2?.boostedPrizes[1]).toEqual({ id: "B", label: "$250", cash: 25000, medals: 0 });
    expect(round3?.prizes.map((p) => [p.cash, p.medals])).toEqual([
      [50000, 0],
      [25000, 0],
      [0, 0],
      [0, 1],
      [0, 1],
    ]);
    expect(round3?.boostedPrizes[0]).toEqual({ id: "A", label: "$1,000", cash: 100000, medals: 0 });
  });
});

describe("validateConfig", () => {
  it("rejects a wrong number of players", () => {
    const config = baseConfig();
    config.playerNames = ["A", "B", "C", "D"];
    expect(validateConfig(config).join("\n")).toMatch(/exactly 5 player names/);
  });

  it("rejects empty names", () => {
    const config = baseConfig();
    config.playerNames[2] = "   ";
    expect(validateConfig(config).join("\n")).toMatch(/Seat 3 has an empty name/);
  });

  it("rejects duplicate names after trimming and ignoring case", () => {
    const config = createConfig({ seed: "s", playerNames: ["A", "a", "C", "D", "E"] });
    expect(validateConfig(config).join("\n")).toMatch(/repeats the name "a"/);

    const padded = createConfig({ seed: "s", playerNames: [" Ann ", "ANN", "C", "D", "E"] });
    expect(validateConfig(padded).join("\n")).toMatch(/repeats the name "ANN"/);
  });

  it("rejects limits that are negative or not whole numbers", () => {
    const negative = createConfig({ seed: "s", playerNames: NAMES, limits: { preChoice: -1 } });
    expect(validateConfig(negative).join("\n")).toMatch(/Limit preChoice/);

    const fraction = createConfig({ seed: "s", playerNames: NAMES, limits: { postRound: 2.5 } });
    expect(validateConfig(fraction).join("\n")).toMatch(/Limit postRound/);
  });

  it("accepts null limits as unlimited and 0 as no discussion", () => {
    const config = createConfig({
      seed: "s",
      playerNames: NAMES,
      limits: { preChoice: null, postRound: null, market: null, negotiation: 0 },
    });
    expect(validateConfig(config)).toEqual([]);
  });

  it("rejects an unknown balance visibility", () => {
    const config = baseConfig();
    (config as { balanceVisibility: string }).balanceVisibility = "secret";
    expect(validateConfig(config).join("\n")).toMatch(/balanceVisibility/);
  });

  it("rejects prize lists that do not have 3 entries", () => {
    const config = baseConfig();
    config.rules.game1.prizes = [100, 300];
    config.rules.game2.prizeMultipliers = [2000, 5000, 10000, 20000];
    const text = validateConfig(config).join("\n");
    expect(text).toMatch(/Game 1 needs 3 prizes, got 2/);
    expect(text).toMatch(/Game 2 needs 3 prize multipliers, got 4/);
  });

  it("rejects Game 3 multipliers that are not three positive percentages", () => {
    const config = baseConfig();
    config.rules.game3.multipliersPercent = [120, 0, 200];
    expect(validateConfig(config).join("\n")).toMatch(/positive whole percentages/);
  });

  it("rejects Game 4 setups that are not 3 rounds of 5 cards with unique ids", () => {
    const fewRounds = baseConfig();
    fewRounds.rules.game4.rounds = fewRounds.rules.game4.rounds.slice(0, 2);
    expect(validateConfig(fewRounds).join("\n")).toMatch(/Game 4 needs 3 rounds, got 2/);

    const fewCards = baseConfig();
    fewCards.rules.game4.rounds[0]?.prizes.pop();
    expect(validateConfig(fewCards).join("\n")).toMatch(/Game 4 round 1 needs 5 cards, got 4/);

    const duplicate = baseConfig();
    const round = duplicate.rules.game4.rounds[1];
    if (round === undefined) {
      throw new Error("the default setup must have a round 2");
    }
    round.prizes[1] = { ...round.prizes[1]!, id: "A" };
    expect(validateConfig(duplicate).join("\n")).toMatch(/Game 4 round 2 card ids must be unique/);
  });

  it("rejects boosted lists whose ids differ from the normal list", () => {
    const config = baseConfig();
    const round = config.rules.game4.rounds[2];
    if (round === undefined) {
      throw new Error("the default setup must have a round 3");
    }
    round.boostedPrizes[0] = { ...round.boostedPrizes[0]!, id: "Z" };
    expect(validateConfig(config).join("\n")).toMatch(/boosted list must have the same card ids/);
  });

  it("rejects game 5 settings that are not positive whole numbers", () => {
    const config = baseConfig();
    config.rules.game5.maxProposals = 0;
    expect(validateConfig(config).join("\n")).toMatch(/Game 5 maxProposals/);
  });
});

describe("GameState JSON round trip", () => {
  it("survives JSON.parse(JSON.stringify(state)) unchanged", () => {
    const config = baseConfig();
    const state: GameState = {
      version: 1,
      config,
      rng: seedRng(config.seed),
      step: 3,
      balances: [0, 4000, 0, 10000, 250],
      medals: [0, 1, 0, 0, 2],
      briefcase: 500000,
      log: [
        {
          id: 0,
          game: "game1",
          round: 1,
          audience: { kind: "seats", seats: [1] },
          body: { type: "money", from: "game", to: 1, amount: 4000, reason: "prize" },
        },
        {
          id: 1,
          game: "game1",
          round: 1,
          audience: { kind: "spectator" },
          body: { type: "choice", seat: 0, choice: { kind: "tickets", tickets: 7 } },
        },
      ],
      phase: {
        game: "game4",
        round: 2,
        discussion: {
          kind: "post-round",
          participants: [0, 1, 2, 3, 4],
          deciders: [],
          finished: [0],
          turnsUsed: 1,
          turnLimit: null,
          cursor: 1,
          forced: false,
        },
      },
      games: {
        game1: [],
        game2: [],
        game3: null,
        game4: [],
        briefcaseAward: null,
        game5: null,
      },
      segmentStartBalances: { game1: [0, 0, 0, 0, 0] },
      finished: false,
    };
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  });
});
