import { describe, expect, it, vi } from "vitest";
import {
  type DiscussionLimits,
  type GameConfig,
  type GameState,
  type LogEntry,
  SEATS,
  applyTurn,
  createConfig,
  createGame,
  getFinalResults,
  isSeat,
} from "../engine/index.js";
import { type MockStrategy } from "./mock.js";
import { type SimulatedRun, simulateRun } from "./simulate.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];
const STRATEGIES: MockStrategy[] = ["random", "cooperative", "greedy"];
const SEEDS = Array.from({ length: 20 }, (_, index) => `sim-seed-${index + 1}`);

const LIMIT_SETS: [string, Partial<DiscussionLimits>][] = [
  ["default limits", {}],
  ["all limits at 0", { preChoice: 0, postRound: 0, market: 0, negotiation: 0 }],
  ["unlimited limits", { preChoice: null, postRound: null, market: null, negotiation: null }],
];

/** Mixed strategies: each seat plays a different one, and the mix changes with the seed. */
function mixedStrategies(index: number): MockStrategy[] {
  return SEATS.map((seat) => STRATEGIES[(index + seat) % STRATEGIES.length] ?? "random");
}

function configFor(seed: string, limits: Partial<DiscussionLimits>): GameConfig {
  return createConfig({ seed, playerNames: NAMES, limits });
}

function sum(values: readonly number[]): number {
  return values.reduce((acc, value) => acc + value, 0);
}

/**
 * The change in money held by the seats, as the log records it. A payment from the game adds to
 * the seat, a payment to the game takes away. A gift between seats adds and takes away the same
 * amount, so it changes no total.
 */
function moneyChange(entries: readonly LogEntry[]): number {
  return entries.reduce((net, entry) => {
    const { body } = entry;
    if (body.type !== "money") {
      return net;
    }
    return net + (isSeat(body.to) ? body.amount : 0) - (isSeat(body.from) ? body.amount : 0);
  }, 0);
}

/** The change in medals held by the seats, as the log records it (same rule as money). */
function medalChange(entries: readonly LogEntry[]): number {
  return entries.reduce((net, entry) => {
    const { body } = entry;
    if (body.type !== "medals") {
      return net;
    }
    return net + (isSeat(body.to) ? body.count : 0) - (isSeat(body.from) ? body.count : 0);
  }, 0);
}

/**
 * Replays the recorded replies on a fresh setup. After every reply it checks that balances and
 * medals are never negative, that the money and medals the log records explain every change, and
 * that every gift moves a positive amount between two different seats.
 */
function replayChecked(config: GameConfig, run: SimulatedRun): GameState {
  let state = createGame(config);
  for (const [index, { seat, reply }] of run.replies.entries()) {
    const result = applyTurn(state, seat, reply);
    if (!result.ok) {
      throw new Error(`Recorded reply ${index + 1} was rejected on replay: ${result.error}`);
    }
    const next = result.state;
    expect(next.balances.every((balance) => balance >= 0)).toBe(true);
    expect(next.medals.every((medals) => medals >= 0)).toBe(true);
    const added = next.log.slice(state.log.length);
    expect(sum(next.balances) - sum(state.balances)).toBe(moneyChange(added));
    expect(sum(next.medals) - sum(state.medals)).toBe(medalChange(added));
    for (const entry of added) {
      if (entry.body.type === "money" && entry.body.reason === "gift") {
        expect(entry.body.amount).toBeGreaterThan(0);
        expect(entry.body.from).not.toBe(entry.body.to);
      }
    }
    state = next;
  }
  return state;
}

/** The invariants of one finished run. */
function expectInvariants(config: GameConfig, run: SimulatedRun): void {
  expect(run.state.finished).toBe(true);
  expect(run.state.balances.every((balance) => balance >= 0)).toBe(true);
  expect(run.state.medals.every((medals) => medals >= 0)).toBe(true);

  // A fresh setup and the recorded replies give exactly the same final state.
  expect(replayChecked(config, run)).toEqual(run.state);

  const results = getFinalResults(run.state);
  for (const result of results) {
    // Each seat's segment changes add up to its final balance, since every balance starts at zero.
    expect(sum(Object.values(result.segments))).toBe(result.finalBalance);
  }
  expect(results.map((result) => result.finalBalance)).toEqual(run.state.balances);
  expect(sum(results.map((result) => result.medals))).toBe(sum(run.state.medals));
}

describe.each(LIMIT_SETS)("simulateRun with %s", (_label, limits) => {
  it.each(SEEDS.map((seed, index) => [seed, index] as const))(
    "finishes and keeps every invariant for seed %s",
    (seed, index) => {
      const config = configFor(seed, limits);
      const run = simulateRun(config, mixedStrategies(index));
      expectInvariants(config, run);
    },
  );
});

describe.each(STRATEGIES)("simulateRun with every seat %s", (strategy) => {
  it.each(SEEDS.map((seed) => [seed] as const))(
    "finishes and keeps every invariant for seed %s",
    (seed) => {
      const config = configFor(seed, {});
      const run = simulateRun(
        config,
        SEATS.map((): MockStrategy => strategy),
      );
      expectInvariants(config, run);
    },
  );
});

describe("simulateRun", () => {
  it("gives deep-equal states for the same seed and strategies", () => {
    const strategies = mixedStrategies(3);
    const first = simulateRun(configFor("repeatable", {}), strategies);
    const second = simulateRun(configFor("repeatable", {}), strategies);
    expect(second.state).toEqual(first.state);
    expect(second.replies).toEqual(first.replies);
  });

  it("gives the car to a greedy holder, and pays the briefcase out to all seats in one outcome", () => {
    const config = configFor("all-greedy", {});
    const run = simulateRun(
      config,
      SEATS.map(() => "greedy"),
    );
    const record = run.state.games.game5;
    expect(record?.outcome).toBe("car");
    const game5Paid = getFinalResults(run.state).reduce(
      (acc, result) => acc + result.segments.game5,
      0,
    );
    expect(game5Paid).toBe(record?.briefcase);
  });

  it("pays an accepted even split when every seat is cooperative", () => {
    const config = configFor("all-cooperative", {});
    const run = simulateRun(
      config,
      SEATS.map(() => "cooperative"),
    );
    expect(run.state.games.game5?.outcome).toBe("accepted");
    const game5Paid = getFinalResults(run.state).reduce(
      (acc, result) => acc + result.segments.game5,
      0,
    );
    expect(game5Paid).toBe(run.state.games.game5?.briefcase);
  });

  it("throws when the run takes more replies than the step cap allows", () => {
    expect(() => simulateRun(configFor("capped", {}), mixedStrategies(0), 3)).toThrow(
      /did not finish within 3 replies/,
    );
  });

  it("throws when the engine rejects a mock reply", async () => {
    // A player that always sends an out-of-range ticket count, which the engine must reject.
    vi.resetModules();
    vi.doMock("./mock.js", () => ({
      createMockPlayer: () => ({
        decide: () => ({ submit: { kind: "tickets", tickets: 999 } }),
      }),
    }));
    try {
      const { simulateRun: simulateWithBadPlayers } = await import("./simulate.js");
      expect(() => simulateWithBadPlayers(configFor("bad-reply", {}), mixedStrategies(0))).toThrow(
        /sent a reply the engine rejected/,
      );
    } finally {
      vi.doUnmock("./mock.js");
      vi.resetModules();
    }
  });

  it("throws when the strategies do not give one strategy per seat", () => {
    expect(() => simulateRun(configFor("short", {}), ["greedy"])).toThrow(RangeError);
  });
});
