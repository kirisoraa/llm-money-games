import { describe, expect, it } from "vitest";
import {
  type GameState,
  type PendingRequest,
  type Seat,
  DEFAULT_LIMITS,
  applyTurn,
  createConfig,
  createGame,
  getFinalResults,
  getPendingRequest,
  getPlayerView,
} from "../engine/index.js";
import { type MockStrategy, createMockPlayer } from "../players/mock.js";
import { simulateRun } from "../players/simulate.js";
import { exportRun, HIDDEN_ERROR_MESSAGE, projectRun } from "./projection.js";
import {
  type PlayerSetup,
  type RunError,
  type RunRecord,
  type RunSetup,
  type TurnRecord,
  createRunRecord,
} from "./types.js";

const ID = "2026-01-31-1530-ab12";
const NOW = new Date("2026-01-31T15:30:00.000Z");
const SEED = "PLANTED-SEED-7741";
const SERVER = "http://localhost:33635";
const STRATEGIES: MockStrategy[] = ["random", "cooperative", "greedy", "random", "cooperative"];

/**
 * Values planted in the run. Each one is unique in the serialised views, so a search for it shows
 * whether a view holds it. The numbers are cents, placed in the state of the other seats.
 */
const PLANT = {
  /** Seat 2's Game 3 contribution. */
  contribution: 4817263,
  /** Seat 4's banked balance, hidden under `private` balance visibility. */
  balance: 7654321,
  /** Seat 3's Game 3 stack. */
  stack: 3141592,
  /** Seat 2's reasoning, raw output, error text, prompt and request text. */
  reasoning: "PLANTED-REASONING-SEAT-2",
  raw: "PLANTED-RAW-OUTPUT-SEAT-2",
  error: "PLANTED-ERROR-TEXT-SEAT-2",
  prompt: "PLANTED-SYSTEM-PROMPT-SEAT-2",
  requestText: "PLANTED-REQUEST-TEXT-SEAT-2",
};

/** Seat 1's own values, which its own view must keep. */
const OWN = {
  prompt: "OWN-SYSTEM-PROMPT-SEAT-1",
  reasoning: "OWN-REASONING-SEAT-1",
  contribution: 2600,
};

function llm(name: string, systemPrompt: string): PlayerSetup {
  return {
    kind: "llm",
    name,
    llm: {
      provider: "llamacpp",
      serverUrl: SERVER,
      model: "test-model",
      thinking: "off",
      systemPrompt,
    },
  };
}

function mock(name: string, strategy: MockStrategy): PlayerSetup {
  return { kind: "mock", name, strategy };
}

/** Seats 1 and 2 are LLM seats, and seats 3 to 5 are mock seats. Balances are private. */
function setup(): RunSetup {
  return {
    players: [
      llm("Ann", OWN.prompt),
      llm("Ben", PLANT.prompt),
      mock("Cid", "random"),
      mock("Dee", "cooperative"),
      mock("Eve", "greedy"),
    ],
    limits: { ...DEFAULT_LIMITS },
    maxRetries: null,
    seed: SEED,
    viewMode: { kind: "spectator" },
    balanceVisibility: "private",
  };
}

function engineConfig(run: RunSetup) {
  return createConfig({
    seed: run.seed,
    playerNames: run.players.map((player) => player.name),
    limits: run.limits,
    balanceVisibility: run.balanceVisibility,
  });
}

/** Plays the mock strategies until Game 3 has a contribution and no seat has replied to it yet. */
function midGame3State(run: RunSetup): GameState {
  const players = STRATEGIES.map((strategy, seat) =>
    createMockPlayer(strategy, run.seed, seat as Seat),
  );
  let state = createGame(engineConfig(run));
  for (let steps = 0; steps < 5000; steps += 1) {
    const game3 = state.games.game3;
    const hasContribution = game3?.rounds.some((round) =>
      round.contributions.some((amount) => amount !== null),
    );
    if (state.phase.game === "game3" && game3 !== null && hasContribution && !game3.banked) {
      return state;
    }
    const request = getPendingRequest(state);
    if (request === null) {
      break;
    }
    const player = players[request.seat];
    if (player === undefined) {
      throw new Error(`No player for seat ${request.seat}.`);
    }
    const applied = applyTurn(
      state,
      request.seat,
      player.decide(getPlayerView(state, request.seat), request),
    );
    if (!applied.ok) {
      throw new Error(applied.error);
    }
    state = applied.state;
  }
  throw new Error("The test run did not reach Game 3.");
}

function pendingOf(state: GameState): PendingRequest {
  const request = getPendingRequest(state);
  if (request === null) {
    throw new Error("The test state has no pending request.");
  }
  return request;
}

/**
 * A mid-Game-3 run. Seat 1 has an accepted turn, and seat 2 has an open turn with an invalid try. The
 * planted values are placed in the state and in the turn records.
 */
function midGameRecord(): RunRecord {
  const run = setup();
  const state = midGame3State(run);
  const game3 = state.games.game3;
  if (game3 === null) {
    throw new Error("The test state has no Game 3 record.");
  }
  const round = game3.rounds[0];
  if (round === undefined) {
    throw new Error("The test state has no Game 3 round.");
  }
  round.contributions[0] = OWN.contribution;
  round.contributions[1] = PLANT.contribution;
  game3.stacks[2] = PLANT.stack;
  state.balances[3] = PLANT.balance;

  const pending = pendingOf(state);
  const ownTurn: TurnRecord = {
    index: 0,
    seat: 0,
    step: 0,
    logCursor: 0,
    request: { ...pending, seat: 0 },
    requestText: "OWN-REQUEST-TEXT-SEAT-1",
    attempts: [
      {
        startedAt: NOW.toISOString(),
        finishedAt: NOW.toISOString(),
        source: "llm",
        messages: [{ role: "system", content: OWN.prompt }],
        rawOutput: "OWN-RAW-OUTPUT-SEAT-1",
        reasoning: OWN.reasoning,
        error: null,
        failure: null,
        durationMs: 12,
      },
    ],
    accepted: { submit: { kind: "contribution", amount: OWN.contribution } },
    acceptedText: "OWN-ACCEPTED-SEAT-1",
  };
  const otherTurn: TurnRecord = {
    index: 1,
    seat: 1,
    step: 1,
    logCursor: 0,
    request: { ...pending, seat: 1 },
    requestText: PLANT.requestText,
    attempts: [
      {
        startedAt: NOW.toISOString(),
        finishedAt: NOW.toISOString(),
        source: "llm",
        messages: [{ role: "system", content: PLANT.prompt }],
        rawOutput: PLANT.raw,
        reasoning: PLANT.reasoning,
        error: PLANT.error,
        failure: "invalid",
        durationMs: 12,
      },
    ],
    accepted: null,
    acceptedText: null,
  };
  const record = createRunRecord(run, ID, NOW);
  return { ...record, state, turns: [ownTurn, otherTurn], status: "running" };
}

/** A finished run from the mock strategies, with one turn of seat 2 that holds the planted reasoning. */
function finishedRecord(): RunRecord {
  const run = setup();
  const { state } = simulateRun(engineConfig(run), STRATEGIES);
  const turn: TurnRecord = {
    index: 0,
    seat: 1,
    step: 0,
    logCursor: 0,
    request: { ...pendingOf(midGame3State(run)), seat: 1 },
    requestText: PLANT.requestText,
    attempts: [
      {
        startedAt: NOW.toISOString(),
        finishedAt: NOW.toISOString(),
        source: "llm",
        messages: null,
        rawOutput: PLANT.raw,
        reasoning: PLANT.reasoning,
        error: null,
        failure: null,
        durationMs: 12,
      },
    ],
    accepted: { submit: { kind: "contribution", amount: 0 } },
    acceptedText: "ACCEPTED-AFTER-THE-END",
  };
  const record = createRunRecord(run, ID, NOW);
  return { ...record, state, turns: [turn], status: "finished" };
}

const seatView = (seat: number) => ({ kind: "player" as const, seat: seat as Seat });

describe("projectRun for a mid-Game-3 run", () => {
  it("keeps another seat's contribution, balance, stack and reasoning out of a seat's view", () => {
    const seat1 = JSON.stringify(projectRun(midGameRecord(), seatView(0)));
    expect(seat1).not.toContain(String(PLANT.contribution));
    expect(seat1).not.toContain(String(PLANT.balance));
    expect(seat1).not.toContain(String(PLANT.stack));
    expect(seat1).not.toContain(PLANT.reasoning);
    expect(seat1).not.toContain(PLANT.raw);
    expect(seat1).not.toContain(PLANT.error);
    expect(seat1).not.toContain(PLANT.prompt);
    expect(seat1).not.toContain(PLANT.requestText);
  });

  it("hides the run seed from a seat's view, because the seed fixes every hidden draw", () => {
    const seat1 = JSON.stringify(projectRun(midGameRecord(), seatView(0)));
    expect(seat1).not.toContain(SEED);
  });

  it("keeps the seat's own contribution, reasoning and system prompt in its view", () => {
    const view = projectRun(midGameRecord(), seatView(0));
    expect(view.game.games.game3?.rounds[0]?.contributions[0]).toBe(OWN.contribution);
    expect(view.setup.players[0]).toMatchObject({
      kind: "llm",
      llm: { systemPrompt: OWN.prompt },
    });
    expect(JSON.stringify(view.turns)).toContain(OWN.reasoning);
  });

  it("shows the spectator every planted value", () => {
    const spectator = JSON.stringify(projectRun(midGameRecord(), { kind: "spectator" }));
    for (const planted of [
      String(PLANT.contribution),
      String(PLANT.balance),
      String(PLANT.stack),
      PLANT.reasoning,
      PLANT.raw,
      PLANT.error,
      PLANT.prompt,
      PLANT.requestText,
      SEED,
    ]) {
      expect(spectator).toContain(planted);
    }
  });

  it("gives the spectator the same game as a seat's view has, plus the other seats' secrets", () => {
    const record = midGameRecord();
    const spectator = projectRun(record, { kind: "spectator" });
    const seat1 = projectRun(record, seatView(0));
    expect(spectator.game.games.game3?.rounds[0]?.contributions[1]).toBe(PLANT.contribution);
    expect(seat1.game.games.game3?.rounds[0]?.contributions[1]).toBeNull();
  });

  it("keeps only the viewer's own turns before the end", () => {
    const seat1 = projectRun(midGameRecord(), seatView(0));
    expect(seat1.turns.map((turn) => turn.seat)).toEqual([0]);
    expect(seat1.turns.map((turn) => turn.index)).toEqual([0]);

    const seat2 = projectRun(midGameRecord(), seatView(1));
    expect(seat2.turns.map((turn) => turn.seat)).toEqual([1]);
    expect(JSON.stringify(seat2.turns)).toContain(PLANT.reasoning);
    expect(JSON.stringify(seat2.turns)).not.toContain(OWN.reasoning);
  });

  it("gives the spectator every turn and every attempt", () => {
    const spectator = projectRun(midGameRecord(), { kind: "spectator" });
    expect(spectator.turns.map((turn) => turn.seat)).toEqual([0, 1]);
    expect(spectator.turns.flatMap((turn) => turn.attempts)).toHaveLength(2);
  });

  it("hides the system prompts of the other seats and keeps the server and the model", () => {
    const seat1 = projectRun(midGameRecord(), seatView(0));
    expect(seat1.setup.players[1]).toEqual({
      kind: "llm",
      name: "Ben",
      llm: {
        provider: "llamacpp",
        serverUrl: SERVER,
        model: "test-model",
        thinking: "off",
        systemPrompt: null,
      },
    });
    expect(seat1.setup.players[2]).toEqual({ kind: "mock", name: "Cid", strategy: "random" });
    expect(seat1.setup.seed).toBeNull();
  });

  it("shows every system prompt and the seed to the spectator", () => {
    const spectator = projectRun(midGameRecord(), { kind: "spectator" });
    expect(spectator.setup.seed).toBe(SEED);
    expect(spectator.setup.players[1]).toMatchObject({ llm: { systemPrompt: PLANT.prompt } });
  });

  it("names the seat that must reply now, visible to every view", () => {
    const record = midGameRecord();
    expect(projectRun(record, { kind: "spectator" }).activeSeat).toBe(1);
    expect(projectRun(record, seatView(0)).activeSeat).toBe(1);
  });

  it("has no final results before the end", () => {
    expect(projectRun(midGameRecord(), { kind: "spectator" }).results).toBeNull();
    expect(projectRun(midGameRecord(), seatView(0)).results).toBeNull();
  });
});

describe("projectRun errors", () => {
  function withError(kind: RunError["kind"]): RunRecord {
    return {
      ...midGameRecord(),
      status: "error",
      error: { kind, seat: 1, message: PLANT.error, at: NOW.toISOString() },
    };
  }

  it.each(["invalid-reply", "internal", "provider"] as const)(
    "keeps only the kind and the seat of another seat's %s error in a seat's view",
    (kind) => {
      const view = projectRun(withError(kind), seatView(0));
      expect(view.error).toEqual({
        kind,
        seat: 1,
        message: HIDDEN_ERROR_MESSAGE,
        at: NOW.toISOString(),
      });
      expect(JSON.stringify(view)).not.toContain(PLANT.error);
    },
  );

  it("shows the message of an error to its own seat and to the spectator", () => {
    expect(projectRun(withError("invalid-reply"), seatView(1)).error?.message).toBe(PLANT.error);
    expect(projectRun(withError("invalid-reply"), { kind: "spectator" }).error?.message).toBe(
      PLANT.error,
    );
  });
});

describe("projectRun for a finished run", () => {
  it("gives a seat the same game as the spectator, apart from the viewer", () => {
    const record = finishedRecord();
    const spectator = projectRun(record, { kind: "spectator" });
    const seat1 = projectRun(record, seatView(0));
    expect(seat1.game).toEqual({ ...spectator.game, viewer: 0 });
  });

  it("shows every turn and every reasoning text to a seat", () => {
    const seat1 = projectRun(finishedRecord(), seatView(0));
    expect(seat1.turns.map((turn) => turn.seat)).toEqual([1]);
    expect(JSON.stringify(seat1.turns)).toContain(PLANT.reasoning);
    expect(JSON.stringify(seat1.turns)).toContain("ACCEPTED-AFTER-THE-END");
  });

  it("gives the final results, and nobody must reply", () => {
    const record = finishedRecord();
    const view = projectRun(record, seatView(0));
    expect(view.results).toEqual(getFinalResults(record.state));
    expect(view.activeSeat).toBeNull();
  });

  it("shows another seat's error in full once the run has finished", () => {
    const record: RunRecord = {
      ...finishedRecord(),
      error: { kind: "internal", seat: 1, message: PLANT.error, at: NOW.toISOString() },
    };
    expect(projectRun(record, seatView(0)).error?.message).toBe(PLANT.error);
  });
});

describe("projectRun copies and checks", () => {
  it("never changes the record it was given", () => {
    const record = midGameRecord();
    const before = structuredClone(record);
    const view = projectRun(record, { kind: "spectator" });
    const firstAttempt = view.turns[0]?.attempts[0];
    if (firstAttempt !== undefined) {
      firstAttempt.rawOutput = "changed";
    }
    view.setup.players[0] = { kind: "human", name: "changed" };
    expect(record).toEqual(before);
  });

  it("is the same view for the same record and viewer", () => {
    const record = midGameRecord();
    expect(projectRun(record, seatView(0))).toEqual(projectRun(record, seatView(0)));
  });

  it("rejects a seat that is not a seat from 1 to 5", () => {
    expect(() => projectRun(midGameRecord(), seatView(7))).toThrow(RangeError);
  });

  it("copies the run's own fields", () => {
    const record = midGameRecord();
    const view = projectRun(record, seatView(0));
    expect(view).toMatchObject({
      id: ID,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      status: "running",
      revision: record.revision,
      view: { kind: "player", seat: 0 },
    });
  });
});

describe("exportRun", () => {
  it("holds the full record and the time of the export", () => {
    const record = midGameRecord();
    const exported = exportRun(record, NOW);
    expect(exported).toEqual({ ...structuredClone(record), exportedAt: NOW.toISOString() });
    expect(JSON.stringify(exported)).toContain(PLANT.reasoning);
    expect(JSON.stringify(exported)).toContain(SEED);
  });

  it("uses the current time when no time is given", () => {
    const before = Date.now();
    const exported = exportRun(midGameRecord());
    const at = Date.parse(exported.exportedAt);
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
  });
});
