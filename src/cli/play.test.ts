import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createConfig, createGame } from "../engine/index.js";
import {
  type LlmProvider,
  type LlmRequest,
  type LlmResult,
  ProviderError,
} from "../players/llm/provider.js";
import { listedModels, registryOf } from "../players/llm/__fixtures__/registry.js";
import { DEFAULT_SYSTEM_PROMPT } from "../players/llm/systemPrompt.js";
import { RunStore } from "../run/store.js";
import type { RunSetup } from "../run/types.js";
import {
  type PlayRequest,
  SEGMENTS,
  UsageError,
  parseCliArgs,
  parseSetupText,
  playRun,
  resultsLines,
  runCli,
} from "./play.js";

const NOW = new Date("2026-01-31T15:30:00.000Z");
const RUN_ID = "2026-01-31-1530-ab12";
const EXAMPLES = fileURLToPath(new URL("../../examples/", import.meta.url));

/** A mock seat with the given strategy. */
function mockSeat(name: string, strategy: string): Record<string, unknown> {
  return { kind: "mock", name, strategy };
}

/** A setup text with one LLM seat (Ann, seat 1) and four mock seats. The LLM seat has no prompt. */
function llmAndMocksText(maxRetries: number | null): string {
  return JSON.stringify({
    players: [
      {
        kind: "llm",
        name: "Ann",
        llm: {
          provider: "llamacpp",
          serverUrl: "http://localhost:33635",
          model: "test-model",
          thinking: "off",
        },
      },
      mockSeat("Ben", "random"),
      mockSeat("Cy", "cooperative"),
      mockSeat("Dee", "greedy"),
      mockSeat("Eve", "random"),
    ],
    limits: { preChoice: 5, postRound: 5, market: 5, negotiation: 5 },
    maxRetries,
    seed: "cli-llm",
    viewMode: { kind: "spectator" },
    balanceVisibility: "private",
  });
}

function llmAndMocks(maxRetries: number | null): RunSetup {
  return parseSetupText(llmAndMocksText(maxRetries), "test setup");
}

/** A setup of five mock seats. */
function mockSetup(seed = "cli-mock"): RunSetup {
  return parseSetupText(
    JSON.stringify({
      players: [
        mockSeat("Ann", "random"),
        mockSeat("Ben", "cooperative"),
        mockSeat("Cy", "greedy"),
        mockSeat("Dee", "random"),
        mockSeat("Eve", "cooperative"),
      ],
      limits: { preChoice: 10, postRound: 10, market: 15, negotiation: 15 },
      maxRetries: 3,
      seed,
      viewMode: { kind: "spectator" },
      balanceVisibility: "private",
    }),
    "test mock setup",
  );
}

function textResult(content: string): LlmResult {
  return { content, reasoning: null, finishReason: "stop", usage: null, durationMs: 1 };
}

/** A provider that answers each call with `answer`, and keeps the requests it was sent. */
function fakeProvider(answer: (call: number, req: LlmRequest) => Promise<LlmResult> | LlmResult): {
  provider: LlmProvider;
  calls: LlmRequest[];
} {
  const calls: LlmRequest[] = [];
  const provider: LlmProvider = {
    id: "llamacpp",
    async chat(req) {
      calls.push(req);
      return answer(calls.length, req);
    },
    async listModels() {
      return listedModels("test-model");
    },
  };
  return { provider, calls };
}

/** A valid Game 1 pre-choice reply for Seat 1: zero tickets. */
const VALID_TICKETS = JSON.stringify({ submit: 0 });

/** Lines of the run that start with a turn number, such as "turn 3: ...". */
function turnLines(lines: readonly string[]): string[] {
  return lines.filter((line) => /^turn \d+:/.test(line));
}

describe("parseCliArgs", () => {
  it("reads a setup file with an optional segment", () => {
    expect(parseCliArgs(["examples/mock-setup.json"])).toEqual({
      kind: "new",
      setupPath: "examples/mock-setup.json",
      until: null,
    });
    expect(parseCliArgs(["examples/mock-setup.json", "--until", "game2"])).toEqual({
      kind: "new",
      setupPath: "examples/mock-setup.json",
      until: "game2",
    });
  });

  it("reads --resume with an id and --until in either form", () => {
    expect(parseCliArgs(["--resume", RUN_ID])).toEqual({ kind: "resume", id: RUN_ID, until: null });
    expect(parseCliArgs(["--until=market", "--resume", RUN_ID])).toEqual({
      kind: "resume",
      id: RUN_ID,
      until: "market",
    });
  });

  it("reads -h as help", () => {
    expect(parseCliArgs(["-h"])).toEqual({ kind: "help" });
  });

  it("accepts every segment that --until names", () => {
    for (const segment of SEGMENTS) {
      expect(parseCliArgs(["setup.json", "--until", segment])).toMatchObject({ until: segment });
    }
    expect(SEGMENTS).toEqual(["game1", "game2", "game3", "game4", "market", "game5"]);
  });

  it.each([
    [[], /Give a setup JSON file/],
    [["a.json", "b.json"], /not several/],
    [["a.json", "--resume", RUN_ID], /not both/],
    [["--resume", "../escape"], /not a run id/],
    [["a.json", "--until", "game9"], /--until must be one of/],
    [["a.json", "--until", "final"], /--until must be one of/],
    [["a.json", "--until"], /argument missing/],
    [["a.json", "--fast"], /Unknown option/],
  ])("refuses %j with a usage error", (argv, message) => {
    expect(() => parseCliArgs(argv)).toThrow(UsageError);
    expect(() => parseCliArgs(argv)).toThrow(message);
  });
});

describe("parseSetupText", () => {
  it("reads the mock example as five mock seats", async () => {
    const text = await readFile(join(EXAMPLES, "mock-setup.json"), "utf8");
    const setup = parseSetupText(text, "mock-setup.json");
    expect(setup.players.map((player) => player.kind)).toEqual([
      "mock",
      "mock",
      "mock",
      "mock",
      "mock",
    ]);
    expect(setup.seed).toBe("headless-mock-1");
  });

  it("reads the llama.cpp example and gives its LLM seats the default prompt", async () => {
    const text = await readFile(join(EXAMPLES, "llamacpp-setup.json"), "utf8");
    const setup = parseSetupText(text, "llamacpp-setup.json");
    expect(setup.players).toHaveLength(5);
    expect(setup.limits).toMatchObject({ preChoice: 5, postRound: 5 });
    for (const player of setup.players) {
      expect(player).toMatchObject({
        kind: "llm",
        llm: {
          provider: "llamacpp",
          serverUrl: "http://localhost:33635",
          model: "gemma4-26b-a4b-qat-uncensored-mtp",
          thinking: "off",
          systemPrompt: DEFAULT_SYSTEM_PROMPT,
        },
      });
    }
  });

  it("keeps a system prompt that the file gives", () => {
    const parsed = JSON.parse(llmAndMocksText(null)) as {
      players: { llm?: Record<string, unknown> }[];
    };
    const first = parsed.players[0]?.llm;
    if (first === undefined) {
      throw new Error("The test setup has no LLM seat.");
    }
    first.systemPrompt = "Custom prompt for {{name}}.";
    const setup = parseSetupText(JSON.stringify(parsed), "custom");
    expect(setup.players[0]).toMatchObject({
      llm: { systemPrompt: "Custom prompt for {{name}}." },
    });
  });

  it("keeps only the known fields of the setup", () => {
    const parsed = JSON.parse(JSON.stringify(mockSetup())) as Record<string, unknown>;
    parsed.extra = "not part of the setup";
    const setup = parseSetupText(JSON.stringify(parsed), "extra");
    expect(setup).not.toHaveProperty("extra");
  });

  it("refuses a human seat, which the runner cannot play", () => {
    const parsed = JSON.parse(JSON.stringify(mockSetup())) as { players: unknown[] };
    parsed.players[1] = { kind: "human", name: "Ben" };
    expect(() => parseSetupText(JSON.stringify(parsed), "human")).toThrow(/Seat 2 to a human/);
  });

  it("refuses text that is not JSON", () => {
    expect(() => parseSetupText("{", "broken.json")).toThrow(/broken.json is not valid JSON/);
  });

  it("lists every problem of an invalid setup", () => {
    const parsed = JSON.parse(JSON.stringify(mockSetup())) as Record<string, unknown>;
    parsed.seed = "";
    expect(() => parseSetupText(JSON.stringify(parsed), "bad.json")).toThrow(
      /bad.json is not a valid run setup:\n- The seed must not be empty/,
    );
  });
});

describe("resultsLines", () => {
  it("prints a header and one row per seat, with money formatted", () => {
    const setup = mockSetup();
    const state = createGame(
      createConfig({
        seed: setup.seed,
        playerNames: setup.players.map((player) => player.name),
        limits: setup.limits,
        balanceVisibility: setup.balanceVisibility,
      }),
    );
    const lines = resultsLines(state);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toMatch(/^Seat\s+Name\s+Game 1/);
    expect(lines[1]).toMatch(/^\s*1\s+Ann\s+\$0\.00/);
    expect(lines[5]).toMatch(/^\s*5\s+Eve\s+\$0\.00/);
  });
});

describe("playRun", () => {
  let dir: string;
  let store: RunStore;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "play-cli-"));
    store = new RunStore(dir);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** Plays a request with the given provider, and returns the outcome and every printed line. */
  async function play(request: PlayRequest, provider: LlmProvider, signal?: AbortSignal) {
    const lines: string[] = [];
    const outcome = await playRun(request, {
      store,
      providers: registryOf(provider),
      out: (line) => lines.push(line),
      now: () => NOW,
      signal,
    });
    return { outcome, lines };
  }

  /** A provider that must not be called: the mock runs never use it. */
  const unused = fakeProvider(() => {
    throw new Error("The provider must not be called.");
  });

  describe("with mock players", () => {
    it("plays the run to the end, prints each turn and the final results", async () => {
      const { outcome, lines } = await play(
        { kind: "new", setup: mockSetup(), until: null },
        unused.provider,
      );

      expect(outcome.exitCode).toBe(0);
      expect(outcome.status).toBe("finished");
      expect(outcome.record.state.finished).toBe(true);
      expect(lines[0]).toMatch(/^Created run \S+$/);
      expect(lines.find((line) => line.startsWith("Seats: "))).toContain(
        "Seat 1 Ann (mock random)",
      );

      const turns = turnLines(lines);
      expect(turns).toHaveLength(outcome.record.turns.length);
      expect(turns[0]).toMatch(/^turn 0: Seat 1 Ann \[mock\] Game 1 round 1 pre-choice: /);
      expect(turns.some((line) => /\[mock\] Market: /.test(line))).toBe(true);
      expect(turns.some((line) => /\[mock\] Final: /.test(line))).toBe(true);
      expect(lines).toContain(
        "Replies: " + turns.length + " accepted, 0 rejected, 0 provider failures.",
      );
      expect(lines).toContain("Final results:");
      expect(lines.some((line) => /^\s*5\s+Eve\s/.test(line))).toBe(true);
      expect(unused.calls).toHaveLength(0);

      const saved = await store.load(outcome.id);
      expect(saved.status).toBe("finished");
    });

    it("pauses before the --until segment and resumes to the end", async () => {
      const first = await play(
        { kind: "new", setup: mockSetup("cli-until"), until: "game2" },
        unused.provider,
      );
      expect(first.outcome.exitCode).toBe(0);
      expect(first.outcome.status).toBe("paused");
      expect(first.outcome.record.state.phase.game).toBe("game2");
      expect(first.outcome.record.turns.every((turn) => turn.accepted !== null)).toBe(true);
      expect(first.lines).toContain("Pausing before Game 2, as --until asks.");
      expect(first.lines.some((line) => line.startsWith("Results so far:"))).toBe(true);

      const earlier = first.outcome.record.turns.length;
      const second = await play(
        { kind: "resume", id: first.outcome.id, until: null },
        unused.provider,
      );
      expect(second.outcome.status).toBe("finished");
      expect(second.outcome.exitCode).toBe(0);
      // Only the turns of this invocation are printed.
      expect(turnLines(second.lines)).toHaveLength(second.outcome.record.turns.length - earlier);
      expect(second.lines).toContain("Final results:");
    });

    it("pauses before the next turn when the run already is in the --until segment", async () => {
      const { outcome, lines } = await play(
        { kind: "new", setup: mockSetup("cli-game1"), until: "game1" },
        unused.provider,
      );
      expect(outcome.status).toBe("paused");
      expect(outcome.record.turns).toHaveLength(0);
      expect(lines).toContain("Pausing before Game 1, as --until asks.");
    });

    it("says so when resumed a run that already finished, and plays nothing", async () => {
      const done = await play(
        { kind: "new", setup: mockSetup("cli-done"), until: null },
        unused.provider,
      );
      const again = await play(
        { kind: "resume", id: done.outcome.id, until: null },
        unused.provider,
      );
      expect(again.lines).toContain(`Run ${done.outcome.id} has already finished.`);
      expect(turnLines(again.lines)).toHaveLength(0);
      expect(again.outcome.exitCode).toBe(0);
    });

    it("fails with a usage error when the run to resume does not exist", async () => {
      await expect(
        play({ kind: "resume", id: RUN_ID, until: null }, unused.provider),
      ).rejects.toThrow(UsageError);
    });
  });

  describe("with an LLM seat", () => {
    it("prints each rejected reply with its reason and stops in error when the retries run out", async () => {
      const { provider, calls } = fakeProvider(() => textResult("not json"));
      const { outcome, lines } = await play(
        { kind: "new", setup: llmAndMocks(1), until: null },
        provider,
      );

      expect(outcome.exitCode).toBe(1);
      expect(outcome.status).toBe("error");
      expect(calls).toHaveLength(2);
      expect(lines.filter((line) => /attempt \d rejected: /.test(line))).toHaveLength(2);
      expect(lines.find((line) => line.includes("attempt 1 rejected"))).toMatch(
        /^ {2}turn 0, Seat 1 Ann, attempt 1 rejected: /,
      );
      expect(lines.some((line) => line.startsWith("Error (invalid-reply) at Seat 1: "))).toBe(true);
      expect(lines).toContain("Replies: 0 accepted, 2 rejected, 0 provider failures.");
      expect(lines.some((line) => line.startsWith(`Run ${outcome.id} is in error.`))).toBe(true);
    });

    it("prints a reply that is accepted after a rejected one, with the count", async () => {
      // The first reply is rejected and the second is accepted. Later calls are rejected, so the run
      // stops in error after the first turn, which is all this test looks at.
      const { provider } = fakeProvider((call) =>
        textResult(call === 2 ? VALID_TICKETS : "not json"),
      );
      const { outcome, lines } = await play(
        { kind: "new", setup: llmAndMocks(2), until: null },
        provider,
      );

      expect(lines).toContain(
        'turn 0: Seat 1 Ann [llm] Game 1 round 1 pre-choice: {"submit":0} (after 1 rejected)',
      );
      expect(outcome.record.turns[0]?.accepted).toEqual({
        submit: { kind: "tickets", tickets: 0 },
      });
    });

    it("prints a provider failure and stops in error with exit code 1", async () => {
      const { provider, calls } = fakeProvider(() => {
        throw new ProviderError("unreachable", "Connection refused");
      });
      const { outcome, lines } = await play(
        { kind: "new", setup: llmAndMocks(null), until: null },
        provider,
      );

      expect(outcome.exitCode).toBe(1);
      expect(calls).toHaveLength(1);
      expect(lines).toContain("  turn 0, Seat 1 Ann, attempt 1 failed: Connection refused");
      expect(lines.some((line) => line.startsWith("Error (provider) at Seat 1: "))).toBe(true);
      expect(lines).toContain("Replies: 0 accepted, 0 rejected, 1 provider failures.");
    });

    it("resumes an errored run by sending the failed call again", async () => {
      const failing = fakeProvider(() => {
        throw new ProviderError("unreachable", "Connection refused");
      });
      const first = await play(
        { kind: "new", setup: llmAndMocks(0), until: null },
        failing.provider,
      );
      expect(first.outcome.status).toBe("error");

      const retrying = fakeProvider(() => textResult("still not json"));
      const second = await play(
        { kind: "resume", id: first.outcome.id, until: null },
        retrying.provider,
      );
      expect(retrying.calls).toHaveLength(1);
      expect(second.outcome.status).toBe("error");
      expect(second.outcome.record.error).toMatchObject({ kind: "invalid-reply", seat: 0 });
      expect(second.outcome.exitCode).toBe(1);
    });

    it("pauses at once and exits with code 130 when the run is interrupted", async () => {
      const interrupt = new AbortController();
      // The call waits until the controller aborts it. The listener is set before the interrupt, as a
      // real call would be, so the abort cannot pass unseen.
      const { provider } = fakeProvider(
        (_call, req) =>
          new Promise<LlmResult>((_resolve, reject) => {
            req.signal?.addEventListener("abort", () => {
              reject(new ProviderError("aborted", "The call was stopped."));
            });
            interrupt.abort();
          }),
      );
      const { outcome, lines } = await play(
        { kind: "new", setup: llmAndMocks(null), until: null },
        provider,
        interrupt.signal,
      );

      expect(outcome.exitCode).toBe(130);
      expect(outcome.status).toBe("paused");
      expect(lines).toContain("Stop requested. Pausing the run.");
      // The stopped call is dropped, so its turn stays open with no attempt.
      expect(outcome.record.turns[0]?.attempts).toHaveLength(0);
      expect(outcome.record.turns[0]?.accepted).toBeNull();
    });
  });
});

describe("runCli", () => {
  it("prints the usage and returns 2 for bad arguments", async () => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli([], {
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      providers: registryOf(fakeProvider(() => textResult("")).provider),
    });
    expect(code).toBe(2);
    expect(err[0]).toMatch(/Give a setup JSON file/);
    expect(err.join("\n")).toContain("Usage:");
    expect(out).toHaveLength(0);
  });

  it("prints the usage and returns 0 for --help", async () => {
    const out: string[] = [];
    const code = await runCli(["--help"], {
      out: (line) => out.push(line),
      err: () => undefined,
      providers: registryOf(fakeProvider(() => textResult("")).provider),
    });
    expect(code).toBe(0);
    expect(out.join("\n")).toContain("Usage:");
  });

  it("returns 2 for a setup file that cannot be read", async () => {
    const err: string[] = [];
    const code = await runCli(["/no/such/setup.json"], {
      out: () => undefined,
      err: (line) => err.push(line),
      providers: registryOf(fakeProvider(() => textResult("")).provider),
    });
    expect(code).toBe(2);
    expect(err[0]).toMatch(/Cannot read the setup file "\/no\/such\/setup.json"/);
  });

  it("plays the mock example end to end and returns 0", async () => {
    const dir = await mkdtemp(join(tmpdir(), "play-cli-run-"));
    try {
      const out: string[] = [];
      const code = await runCli([join(EXAMPLES, "mock-setup.json")], {
        out: (line) => out.push(line),
        err: () => undefined,
        providers: registryOf(fakeProvider(() => textResult("")).provider),
        store: new RunStore(dir),
        now: () => NOW,
      });
      expect(code).toBe(0);
      expect(out).toContain("Final results:");
      expect(out.some((line) => line.startsWith("Run ") && line.endsWith(" finished."))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
