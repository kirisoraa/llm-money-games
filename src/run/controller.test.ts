import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type GameConfig,
  type GameState,
  DEFAULT_LIMITS,
  type PendingRequest,
  createConfig,
  getPendingRequest,
} from "../engine/index.js";
import { type LlmRequest, type LlmResult, ProviderError } from "../players/llm/provider.js";
import { createProviderRegistry } from "../players/llm/registry.js";
import { listedModels, registryOf } from "../players/llm/__fixtures__/registry.js";
import { type MockStrategy } from "../players/mock.js";
import { simulateRun } from "../players/simulate.js";
import { RunController } from "./controller.js";
import { RunStore } from "./store.js";
import { type PlayerSetup, type RunRecord, type RunSetup, createRunRecord } from "./types.js";

const ID = "2026-01-31-1530-ab12";
const NOW = new Date("2026-01-31T15:30:00.000Z");
const SEED = "controller-seed";
const DEFAULT_PROMPT = "You are {{name}} in Seat {{seat}}.";

/** An LLM seat. Its prompt template uses both placeholders, so the rendering is exercised too. */
function llm(name = "Ann", systemPrompt = DEFAULT_PROMPT): PlayerSetup {
  return {
    kind: "llm",
    name,
    llm: {
      provider: "llamacpp",
      serverUrl: "http://localhost:33635",
      model: "test-model",
      thinking: "off",
      systemPrompt,
    },
  };
}

function mock(strategy: MockStrategy, name: string): PlayerSetup {
  return { kind: "mock", name, strategy };
}

function human(name = "Ben"): PlayerSetup {
  return { kind: "human", name };
}

function setupWith(players: PlayerSetup[], maxRetries: number | null = null): RunSetup {
  return {
    players,
    limits: { ...DEFAULT_LIMITS },
    maxRetries,
    seed: SEED,
    viewMode: { kind: "spectator" },
    balanceVisibility: "public",
  };
}

/** Seat 1 is an LLM seat and the others are mocks. Used by most tests. */
function llmAndMocks(maxRetries: number | null = null): RunSetup {
  return setupWith(
    [
      llm(),
      mock("random", "Cid"),
      mock("cooperative", "Dee"),
      mock("random", "Eve"),
      mock("greedy", "Fay"),
    ],
    maxRetries,
  );
}

/** Five mock seats, enough for a full run. Used by the tests that need a run with no LLM seat. */
function mockStrategiesFive(): PlayerSetup[] {
  const strategies: MockStrategy[] = ["random", "cooperative", "greedy", "random", "cooperative"];
  return strategies.map((strategy, index) => mock(strategy, `P${index + 1}`));
}

function engineConfig(setup: RunSetup): GameConfig {
  return createConfig({
    seed: setup.seed,
    playerNames: setup.players.map((player) => player.name),
    limits: setup.limits,
    balanceVisibility: setup.balanceVisibility,
  });
}

function requestOf(state: GameState): PendingRequest {
  const request = getPendingRequest(state);
  if (request === null) {
    throw new Error("The test expected a pending request.");
  }
  return request;
}

/** A reply that the engine accepts for the request: it submits, decides or takes the car. */
function validReplyJson(state: GameState): string {
  const request = requestOf(state);
  const { allow } = request;
  if (allow.submit !== null) {
    const spec = allow.submit;
    switch (spec.kind) {
      case "tickets":
      case "number":
        return JSON.stringify({ submit: spec.min });
      case "contribution":
        return JSON.stringify({ submit: 0 });
      case "prize":
        return JSON.stringify({ submit: spec.options[0]?.id ?? "" });
      case "vote":
        return JSON.stringify({ submit: "accept" });
    }
  }
  if (allow.done) {
    return JSON.stringify({ done: true });
  }
  if (allow.takeCar) {
    return JSON.stringify({ take_car: true });
  }
  if (allow.proposal) {
    // The briefcase is in cents, and an even split of it is in dollars.
    const each = state.briefcase / 100 / 5;
    return JSON.stringify({ proposal: [each, each, each, each, each] });
  }
  return "{}";
}

type Answer = (call: number, req: LlmRequest, state: GameState) => string | Promise<string>;

const VALID: Answer = (_call, _req, state) => validReplyJson(state);

/**
 * A store whose save fails once, on the first record that `failWhen` picks. Used to check that a
 * failed save ends the run as an internal error instead of leaving it running.
 */
class FailOnceStore extends RunStore {
  private failWhen: ((record: RunRecord) => boolean) | null;

  constructor(dir: string, failWhen: (record: RunRecord) => boolean) {
    super(dir);
    this.failWhen = failWhen;
  }

  override async save(record: RunRecord): Promise<void> {
    if (this.failWhen !== null && this.failWhen(record)) {
      this.failWhen = null;
      throw new Error("The disk is full.");
    }
    await super.save(record);
  }
}

/**
 * A provider that answers with the given function. It records every call, and it reads the current
 * state of the run through the controller, so that a valid reply can be built for the request.
 */
function controllerFor(
  dir: string,
  answer: Answer = VALID,
  pauseWhen?: (record: RunRecord) => boolean,
  store: RunStore = new RunStore(dir),
) {
  const calls: LlmRequest[] = [];
  let pauseRequested = false;
  const controller: RunController = new RunController({
    store,
    providers: registryOf({
      id: "llamacpp",
      async chat(req): Promise<LlmResult> {
        calls.push(req);
        const { state } = await controller.get(ID);
        const content = await answer(calls.length, req, state);
        return { content, reasoning: null, finishReason: "stop", usage: null, durationMs: 1 };
      },
      async listModels() {
        return listedModels("test-model");
      },
    }),
    now: () => NOW,
    onChange: (record: RunRecord) => {
      if (!pauseRequested && record.status === "running" && pauseWhen?.(record) === true) {
        pauseRequested = true;
        void controller.pause(ID);
      }
    },
  });
  return { controller, store, calls };
}

describe("RunController", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "run-controller-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function createRun(setup: RunSetup, store: RunStore): Promise<void> {
    await store.create(createRunRecord(setup, ID, NOW));
  }

  it.each([
    [
      "max_output_tokens",
      "{",
      "The model stopped early (max_output_tokens). The reply is not valid JSON",
    ],
    ["max_tokens", "{}", 'The model stopped early (max_tokens). The field "submit" is required'],
    ["stop", "{", "The reply is not valid JSON"],
    ["end_turn", "{", "The reply is not valid JSON"],
    ["completed", "{", "The reply is not valid JSON"],
    [null, "{", "The reply is not valid JSON"],
  ] as const)(
    "stores the rejected Claude attempt and run error for finish reason %s without the wire identity",
    async (stop, reply, error) => {
      const identity = "You are Claude Code, Anthropic's official CLI for Claude.";
      const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
        expect(JSON.parse(init?.body as string).system).toEqual([
          { type: "text", text: identity },
          { type: "text", text: "You are Ann in Seat 1." },
        ]);
        return Response.json({ content: [{ type: "text", text: reply }], stop_reason: stop });
      });
      const store = new RunStore(dir);
      const setup = llmAndMocks(0);
      setup.limits.preChoice = 0;
      setup.players[0] = {
        kind: "llm",
        name: "Ann",
        llm: {
          provider: "claude-subscription",
          model: "test-model",
          thinking: "default",
          thinkingBudget: null,
          effort: "default",
          systemPrompt: DEFAULT_PROMPT,
        },
      };
      await createRun(setup, store);
      const controller = new RunController({
        store,
        providers: createProviderRegistry({
          fetch,
          credentials: {
            apiKey: () => null,
            subscriptionToken: async () => ({ accessToken: "test-token", accountId: null }),
          },
        }),
        now: () => NOW,
        onChange: () => {},
      });
      await controller.start(ID);
      await controller.settled(ID);

      const saved = await store.load(ID);
      const attempt = saved.turns[0]?.attempts[0];
      expect(attempt?.failure).toBe("invalid");
      expect(attempt?.error?.startsWith(error)).toBe(true);
      expect(saved.error).toMatchObject({ kind: "invalid-reply", message: attempt?.error });
      expect(attempt?.messages?.[0]).toEqual({ role: "system", content: "You are Ann in Seat 1." });
      expect(JSON.stringify(attempt?.messages)).not.toContain(identity);
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("stops after maxRetries retries with three attempts and an invalid-reply error", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(2), store);
    const { controller, calls } = controllerFor(dir, () => "not json");

    await controller.start(ID);
    await controller.settled(ID);

    const record = await controller.get(ID);
    expect(record.status).toBe("error");
    expect(record.error).toMatchObject({ kind: "invalid-reply", seat: 0 });
    expect(record.turns[0]?.attempts).toHaveLength(3);
    expect(record.turns[0]?.attempts.map((attempt) => attempt.failure)).toEqual([
      "invalid",
      "invalid",
      "invalid",
    ]);
    expect(calls).toHaveLength(3);
    // Each retry shows the model its rejected reply and the reason.
    const retry = calls[1]?.messages ?? [];
    expect(retry.slice(-2)).toEqual([
      { role: "assistant", content: "not json" },
      { role: "user", content: expect.stringContaining("Your last reply was rejected:") },
    ]);
  });

  it("with no retry cap, keeps asking until a valid reply comes", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(null), store);
    let invalid = 5;
    const { controller } = controllerFor(dir, (_call, _req, state) => {
      if (invalid > 0) {
        invalid -= 1;
        return "not json";
      }
      return validReplyJson(state);
    });

    await controller.start(ID);
    await controller.settled(ID);

    const record = await controller.get(ID);
    expect(record.status).toBe("finished");
    expect(record.turns[0]?.attempts).toHaveLength(6);
    expect(record.turns[0]?.accepted).not.toBeNull();
  });

  it("sends the seat's settings to its provider", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(), store);
    const { controller, calls } = controllerFor(dir, VALID);

    await controller.start(ID);
    await controller.settled(ID);

    expect(calls[0]?.settings).toEqual({
      provider: "llamacpp",
      serverUrl: "http://localhost:33635",
      model: "test-model",
      thinking: "off",
    });
  });

  it("records a missing provider as a provider failure with an auth error, and makes no call", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(), store);
    const controller = new RunController({
      store,
      providers: { get: () => null },
      now: () => NOW,
      onChange: () => undefined,
    });

    await controller.start(ID);
    await controller.settled(ID);

    const errored = await controller.get(ID);
    expect(errored.status).toBe("error");
    expect(errored.error).toMatchObject({
      kind: "provider",
      seat: 0,
      message: 'No provider is set up for "llamacpp" on this server.',
    });
    expect(errored.turns[0]?.attempts).toMatchObject([
      { source: "llm", failure: "provider", rawOutput: "" },
    ]);
  });

  it("gives a new set of retries on a manual retry, and keeps that budget after a restart", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(1), store);
    const first = controllerFor(dir, () => "not json");
    await first.controller.start(ID);
    await first.controller.settled(ID);
    expect((await first.controller.get(ID)).turns[0]?.attempts).toHaveLength(2);

    // A new process gets the same error, and the retry starts a new budget of one retry.
    const second = controllerFor(dir, () => "not json");
    await second.controller.retry(ID);
    await second.controller.settled(ID);

    const record = await second.controller.get(ID);
    expect(record.status).toBe("error");
    expect(record.error).toMatchObject({ kind: "invalid-reply" });
    expect(record.turns[0]?.attempts).toHaveLength(4);
    expect(record.turns[0]?.budgetStart).toBe(2);
  });

  it("stores a provider failure, then sends the same call again on retry", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(), store);
    const failing = controllerFor(dir, () => {
      throw new ProviderError("unreachable", "Connection refused.");
    });
    await failing.controller.start(ID);
    await failing.controller.settled(ID);

    const errored = await failing.controller.get(ID);
    expect(errored.status).toBe("error");
    expect(errored.error).toMatchObject({ kind: "provider", message: "Connection refused." });
    expect(errored.turns[0]?.attempts).toHaveLength(1);

    const healed = controllerFor(dir, VALID);
    await healed.controller.retry(ID);
    await healed.controller.settled(ID);

    // The retry sends the failed call again, with the same messages, before anything else.
    expect(healed.calls[0]?.messages).toEqual(failing.calls[0]?.messages);
    const after = await healed.controller.get(ID);
    expect(after.turns[0]?.accepted).not.toBeNull();
    expect(after.turns[0]?.attempts).toHaveLength(2);
  });

  it("does not count a provider failure against maxRetries, and keeps the budget on retry", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(1), store);
    // Call 1 is an invalid reply, call 2 fails at the provider, and every later call is invalid.
    const answer: Answer = (call) => {
      if (call === 2) {
        throw new ProviderError("unreachable", "Connection refused.");
      }
      return "not json";
    };
    const first = controllerFor(dir, answer);
    await first.controller.start(ID);
    await first.controller.settled(ID);
    const errored = await first.controller.get(ID);
    expect(errored.error).toMatchObject({ kind: "provider" });
    expect(errored.turns[0]?.attempts.map((attempt) => attempt.failure)).toEqual([
      "invalid",
      "provider",
    ]);

    // The retry sends the failed call again. Its invalid reply is the second one of the budget,
    // so with maxRetries 1 the run stops with an invalid-reply error.
    const second = controllerFor(dir, answer);
    await second.controller.retry(ID);
    await second.controller.settled(ID);

    expect(second.calls[0]?.messages).toEqual(first.calls[1]?.messages);
    const record = await second.controller.get(ID);
    expect(record.status).toBe("error");
    expect(record.error).toMatchObject({ kind: "invalid-reply", seat: 0 });
    expect(record.turns[0]?.attempts.map((attempt) => attempt.failure)).toEqual([
      "invalid",
      "provider",
      "invalid",
    ]);
  });

  it("aborts a call on pause, keeps the turn open, and sends it again on resume", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(), store);
    const hang: Answer = (call, req, state) => {
      if (call > 1) {
        return validReplyJson(state);
      }
      return new Promise<string>((_resolve, reject) => {
        req.signal?.addEventListener("abort", () => {
          reject(new ProviderError("aborted", "The call was aborted."));
        });
      });
    };
    const { controller, calls } = controllerFor(dir, hang);

    // The call hangs until it is aborted, so `start` returns while the loop is still in the call.
    await controller.start(ID);
    await vi.waitFor(() => {
      if (calls.length === 0) {
        throw new Error("The call has not started yet.");
      }
    });
    await controller.pause(ID);
    await controller.settled(ID);

    const paused = await controller.get(ID);
    expect(paused.status).toBe("paused");
    expect(paused.turns[0]?.accepted).toBeNull();
    expect(paused.turns[0]?.attempts).toHaveLength(0);

    await controller.resume(ID);
    await controller.settled(ID);

    // The second call is the same turn, so it has the same messages as the aborted call.
    expect(calls[1]?.messages).toEqual(calls[0]?.messages);
    const done = await controller.get(ID);
    expect(done.status).toBe("finished");
    expect(done.turns[0]?.accepted).not.toBeNull();
    expect(done.turns[0]?.attempts).toHaveLength(1);
  });

  it("stops during an LLM call, then resumes the run to the finish", async () => {
    const setup = llmAndMocks(null);
    const stoppedDir = join(dir, "stopped");
    const straightDir = join(dir, "straight");
    await createRun(setup, new RunStore(stoppedDir));
    await createRun(setup, new RunStore(straightDir));
    const hang: Answer = (call, req, state) => {
      if (call > 1) {
        return validReplyJson(state);
      }
      return new Promise<string>((_resolve, reject) => {
        req.signal?.addEventListener("abort", () => {
          reject(new ProviderError("aborted", "The call was aborted."));
        });
      });
    };
    const { controller, calls } = controllerFor(stoppedDir, hang);

    await controller.start(ID);
    await vi.waitFor(() => {
      if (calls.length === 0) {
        throw new Error("The call has not started yet.");
      }
    });
    await controller.stop(ID);
    await controller.settled(ID);

    const stopped = await controller.get(ID);
    expect(stopped.status).toBe("stopped");
    expect(stopped.turns[0]?.attempts).toHaveLength(0);

    await controller.resume(ID);
    await controller.settled(ID);

    const finished = await controller.get(ID);
    expect(finished.status).toBe("finished");
    expect(finished.turns[0]?.attempts).toHaveLength(1);

    const straight = controllerFor(straightDir, VALID);
    await straight.controller.start(ID);
    await straight.controller.settled(ID);
    const straightRecord = await straight.controller.get(ID);
    expect(finished.state).toEqual(straightRecord.state);
    expect(finished.turns.map((turn) => turn.accepted)).toEqual(
      straightRecord.turns.map((turn) => turn.accepted),
    );
  }, 60_000);

  it("waits for a human seat, refuses a wrong seat and an invalid reply, then accepts a valid one", async () => {
    const store = new RunStore(dir);
    await createRun(
      setupWith([
        human(),
        mock("cooperative", "B"),
        mock("random", "C"),
        mock("greedy", "D"),
        mock("cooperative", "E"),
      ]),
      store,
    );
    const { controller } = controllerFor(dir);

    await controller.start(ID);
    await controller.settled(ID);
    expect((await controller.get(ID)).status).toBe("waiting-human");

    const wrongSeat = await controller.submitHuman(ID, 1, {
      submit: { kind: "tickets", tickets: 0 },
    });
    expect(wrongSeat.ok).toBe(false);

    const invalid = await controller.submitHuman(ID, 0, {
      submit: { kind: "tickets", tickets: 99 },
    });
    expect(invalid.ok).toBe(false);
    const waiting = await controller.get(ID);
    expect(waiting.status).toBe("waiting-human");
    expect(waiting.turns[0]?.attempts).toHaveLength(1);
    expect(waiting.turns[0]?.attempts[0]?.error).not.toBeNull();
    expect(waiting.turns[0]?.attempts[0]?.failure).toBe("invalid");

    const valid = await controller.submitHuman(ID, 0, { submit: { kind: "tickets", tickets: 0 } });
    expect(valid).toEqual({ ok: true });
    await controller.settled(ID);
    // The four mock seats reply, then Seat 1 is asked again, so the run waits for it again.
    const done = await controller.get(ID);
    expect(done.status).toBe("waiting-human");
    expect(done.turns[0]?.acceptedText).toBe('{"submit":{"kind":"tickets","tickets":0}}');
    expect(done.turns.at(-1)).toMatchObject({ seat: 0, accepted: null });
    expect(done.turns).toHaveLength(6);
  });

  it("refuses a human reply when the run is not waiting for one", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(), store);
    const { controller } = controllerFor(dir);

    const result = await controller.submitHuman(ID, 0, { done: true });

    expect(result.ok).toBe(false);
  });

  it("plays a full mock run to finished, with one accepted reply per engine step", async () => {
    const strategies: MockStrategy[] = ["random", "cooperative", "greedy", "random", "cooperative"];
    const setup = setupWith(strategies.map((strategy, index) => mock(strategy, `P${index + 1}`)));
    const store = new RunStore(dir);
    await createRun(setup, store);
    const { controller, calls } = controllerFor(dir);

    await controller.start(ID);
    await controller.settled(ID);

    const record = await controller.get(ID);
    expect(record.status).toBe("finished");
    expect(calls).toHaveLength(0);
    expect(record.turns).toHaveLength(record.state.step);
    expect(record.turns.every((turn) => turn.accepted !== null)).toBe(true);
    // The same seed and strategies give the same replies as the simulator.
    const simulated = simulateRun(engineConfig(setup), strategies);
    expect(record.turns.map((turn) => turn.accepted)).toEqual(
      simulated.replies.map((entry) => entry.reply),
    );
    expect(record.state).toEqual(simulated.state);
  }, 60_000);

  it("resumes a paused run after a restart to the same final state as an uninterrupted run", async () => {
    const setup = llmAndMocks(null);
    const paused = join(dir, "paused");
    const straight = join(dir, "straight");
    await createRun(setup, new RunStore(paused));
    await createRun(setup, new RunStore(straight));

    // The first process pauses once the run has 60 turns.
    const first = controllerFor(paused, VALID, (record) => record.turns.length >= 60);
    await first.controller.start(ID);
    await first.controller.settled(ID);
    const stopped = await first.controller.get(ID);
    expect(stopped.status).toBe("paused");
    expect(stopped.state.finished).toBe(false);
    expect(stopped.turns.length).toBeGreaterThanOrEqual(60);

    // A second process over the same folder resumes it. Its random mock seats rebuild their draws.
    const second = controllerFor(paused, VALID);
    await second.controller.resume(ID);
    await second.controller.settled(ID);
    const resumed = await second.controller.get(ID);

    const uninterrupted = controllerFor(straight, VALID);
    await uninterrupted.controller.start(ID);
    await uninterrupted.controller.settled(ID);
    const straightRecord = await uninterrupted.controller.get(ID);

    expect(resumed.status).toBe("finished");
    expect(resumed.state).toEqual(straightRecord.state);
    expect(resumed.turns.map((turn) => turn.accepted)).toEqual(
      straightRecord.turns.map((turn) => turn.accepted),
    );
  }, 60_000);

  it("loads a run that was waiting for a human as paused, and resumes it to the same wait", async () => {
    const store = new RunStore(dir);
    await createRun(
      setupWith([
        human(),
        mock("random", "C"),
        mock("random", "D"),
        mock("greedy", "E"),
        mock("cooperative", "F"),
      ]),
      store,
    );
    const first = controllerFor(dir);
    await first.controller.start(ID);
    await first.controller.settled(ID);
    expect((await first.controller.get(ID)).status).toBe("waiting-human");

    const second = controllerFor(dir);
    expect((await second.controller.get(ID)).status).toBe("paused");

    await second.controller.resume(ID);
    await second.controller.settled(ID);
    expect((await second.controller.get(ID)).status).toBe("waiting-human");
    await expect(second.controller.start(ID)).rejects.toThrow();
  });

  it("resumes a turn that was interrupted between attempts with the same retry message", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(2), store);
    // The first process pauses right after the first rejected reply is saved.
    const first = controllerFor(
      dir,
      () => "not json",
      (record) => record.turns[0]?.attempts.length === 1,
    );
    await first.controller.start(ID);
    await first.controller.settled(ID);
    expect((await first.controller.get(ID)).status).toBe("paused");

    const second = controllerFor(dir, VALID);
    await second.controller.resume(ID);
    await second.controller.settled(ID);

    expect(second.calls[0]?.messages.slice(-2)).toEqual([
      { role: "assistant", content: "not json" },
      { role: "user", content: expect.stringContaining("Your last reply was rejected:") },
    ]);
    expect((await second.controller.get(ID)).status).toBe("finished");
  });

  it("records a failed system prompt as an internal error, without calling the provider", async () => {
    const store = new RunStore(dir);
    const players = llmAndMocks().players;
    await createRun(setupWith([llm("Ann", "Hello {{nope}}"), ...players.slice(1)]), store);
    const { controller, calls } = controllerFor(dir);

    await controller.start(ID);
    await controller.settled(ID);

    const record = await controller.get(ID);
    expect(record.status).toBe("error");
    expect(record.error).toMatchObject({ kind: "internal", seat: 0 });
    expect(record.error?.message).toContain("{{nope}}");
    expect(record.turns[0]?.attempts).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it("records a failed save as an internal error, and retry runs the loop again to the finish", async () => {
    const store = new FailOnceStore(dir, (record) => record.status === "finished");
    const strategies: MockStrategy[] = ["random", "cooperative", "greedy", "random", "cooperative"];
    await createRun(
      setupWith(strategies.map((strategy, index) => mock(strategy, `P${index + 1}`))),
      store,
    );
    const { controller } = controllerFor(dir, VALID, undefined, store);

    await controller.start(ID);
    // The loop ended on the failed save, so `settled` resolves and does not reject.
    await expect(controller.settled(ID)).resolves.toBeUndefined();

    const failed = await controller.get(ID);
    expect(failed.status).toBe("error");
    expect(failed.error).toMatchObject({
      kind: "internal",
      message: "The disk is full.",
      seat: failed.turns.at(-1)?.seat,
    });

    await controller.retry(ID);
    await controller.settled(ID);
    const finished = await controller.get(ID);
    expect(finished.status).toBe("finished");
    expect(finished.error).toBeNull();
  });

  it("rejects a start whose save fails, and does not launch the loop", async () => {
    const store = new FailOnceStore(dir, (record) => record.status === "running");
    await createRun(llmAndMocks(), store);
    const { controller, calls } = controllerFor(dir, VALID, undefined, store);

    await expect(controller.start(ID)).rejects.toThrow("The disk is full.");
    await controller.settled(ID);
    await new Promise<void>((resolve) => setImmediate(resolve));

    // No loop ran: no provider call, and the file still holds the idle record.
    expect(calls).toHaveLength(0);
    expect((await store.load(ID)).status).toBe("idle");
  });

  it("rejects a resume whose save fails, and does not launch the loop", async () => {
    const store = new RunStore(dir);
    await createRun(setupWith(mockStrategiesFive()), store);
    // The first process pauses once the run has 3 turns.
    const first = controllerFor(dir, VALID, (record) => record.turns.length >= 3, store);
    await first.controller.start(ID);
    await first.controller.settled(ID);
    expect((await first.controller.get(ID)).status).toBe("paused");

    const failing = new FailOnceStore(dir, (record) => record.status === "running");
    const second = controllerFor(dir, VALID, undefined, failing);
    await expect(second.controller.resume(ID)).rejects.toThrow("The disk is full.");
    await second.controller.settled(ID);
    await new Promise<void>((resolve) => setImmediate(resolve));

    // No loop ran, so no turn was added after the pause.
    expect((await failing.load(ID)).turns).toHaveLength(3);
    expect((await failing.load(ID)).status).toBe("paused");
  });

  it("clears a stale internal error on resume, so the finished run has no error", async () => {
    // The save of the finished record fails, so the loop ends as an internal error.
    const store = new FailOnceStore(dir, (record) => record.status === "finished");
    await createRun(setupWith(mockStrategiesFive()), store);
    const { controller } = controllerFor(dir, VALID, undefined, store);

    await controller.start(ID);
    await controller.settled(ID);
    expect(await controller.get(ID)).toMatchObject({
      status: "error",
      error: { kind: "internal" },
    });

    await controller.pause(ID);
    expect((await controller.get(ID)).status).toBe("paused");
    await controller.resume(ID);
    await controller.settled(ID);

    const finished = await controller.get(ID);
    expect(finished.status).toBe("finished");
    expect(finished.error).toBeNull();
    expect((await store.load(ID)).error).toBeNull();
  });

  it("keeps an exhausted retry budget across a pause, so resume makes no extra call", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(1), store);
    const { controller, calls } = controllerFor(dir, () => "not json");

    await controller.start(ID);
    await controller.settled(ID);
    expect(calls).toHaveLength(2);

    await controller.pause(ID);
    await controller.resume(ID);
    await controller.settled(ID);

    // The budget is spent, so the run goes back to waiting for `retry` without another call.
    const record = await controller.get(ID);
    expect(record.status).toBe("error");
    expect(record.error).toMatchObject({ kind: "invalid-reply", seat: 0 });
    expect(record.turns[0]?.attempts).toHaveLength(2);
    expect(calls).toHaveLength(2);
  });

  it("refuses to start a run twice, and to retry a run that is not in error", async () => {
    const store = new RunStore(dir);
    await createRun(llmAndMocks(), store);
    const { controller } = controllerFor(dir);

    await expect(controller.retry(ID)).rejects.toThrow();
    await controller.start(ID);
    await controller.settled(ID);
    expect((await controller.get(ID)).status).toBe("finished");
    await expect(controller.start(ID)).rejects.toThrow();
    await expect(controller.retry(ID)).rejects.toThrow();
  }, 60_000);
});
