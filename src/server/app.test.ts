import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthStore } from "../auth/store.js";
import { SignInFlows } from "../auth/flows.js";
import { DEFAULT_LIMITS, type Seat, getPendingRequest, getPlayerView } from "../engine/index.js";
import {
  type LlmProvider,
  type LlmResult,
  type ModelInfo,
  ProviderError,
  type ProviderRegistry,
} from "../players/llm/provider.js";
import { listedModels, registryOf } from "../players/llm/__fixtures__/registry.js";
import { PROVIDER_CATALOG } from "../players/llm/catalog.js";
import { NO_CREDENTIALS } from "../players/llm/registry.js";
import type { ProviderCatalogEntry, ProviderId } from "../players/llm/settings.js";
import { DEFAULT_SYSTEM_PROMPT } from "../players/llm/systemPrompt.js";
import { createMockPlayer } from "../players/mock.js";
import { RunController } from "../run/controller.js";
import { RunStore } from "../run/store.js";
import type { PlayerSetup, RunRecord, RunSetup } from "../run/types.js";
import {
  MAX_BODY_BYTES,
  MODEL_LIST_TIMEOUT_MS,
  PING_INTERVAL_MS,
  type ProviderListing,
  RunEvents,
  createApp,
  createServerContext,
} from "./app.js";
import { createEnvCredentials } from "./credentials.js";
import { configFromEnv, startServer } from "./main.js";

const SEED = "server-seed-5521";
const UNKNOWN_ID = "2026-01-31-1530-zzzz";

/** Five mock players, Seat 1 to Seat 5. */
function mockPlayers(): PlayerSetup[] {
  return [
    { kind: "mock", name: "Ann", strategy: "random" },
    { kind: "mock", name: "Ben", strategy: "cooperative" },
    { kind: "mock", name: "Cid", strategy: "greedy" },
    { kind: "mock", name: "Dee", strategy: "random" },
    { kind: "mock", name: "Eve", strategy: "cooperative" },
  ];
}

function setup(players: PlayerSetup[] = mockPlayers()): RunSetup {
  return {
    players,
    limits: { ...DEFAULT_LIMITS },
    maxRetries: 2,
    seed: SEED,
    viewMode: { kind: "spectator" },
    balanceVisibility: "private",
  };
}

/** The provider of the tests. It never calls a server: each test sets what listModels does. */
function fakeProvider(
  listModels: LlmProvider["listModels"] = async () => listedModels("model-a", "model-b"),
) {
  const provider: LlmProvider = {
    id: "llamacpp",
    chat: async (): Promise<LlmResult> => {
      throw new Error("The tests make no chat calls.");
    },
    listModels,
  };
  return provider;
}

interface Harness {
  app: ReturnType<typeof createApp>;
  authStore: AuthStore;
  signInFlows: SignInFlows;
  controller: RunController;
  store: RunStore;
  events: RunEvents;
  dir: string;
}

interface HarnessOptions {
  webDir?: string;
  listModels?: LlmProvider["listModels"];
  allowedHosts?: string[];
  modelListTimeoutMs?: number;
}

/** A server with a temporary run folder. The context wires the controller to the events hub. */
async function harness(options: HarnessOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), "run-server-"));
  const provider = fakeProvider(options.listModels);
  const { store, events, controller, authStore, signInFlows } = createServerContext({
    runsDir: dir,
    authStore: new AuthStore(join(dir, "auth.json")),
    providers: registryOf(provider),
  });
  const app = createApp({
    controller,
    store,
    authStore,
    signInFlows,
    providers: registryOf(provider),
    credentials: NO_CREDENTIALS,
    events,
    webDir: options.webDir,
    allowedHosts: options.allowedHosts,
    modelListTimeoutMs: options.modelListTimeoutMs,
  });
  return { app, controller, store, events, dir, authStore, signInFlows } satisfies Harness;
}

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

/** Creates a run through the API and returns its id. */
async function createRun(h: Harness, runSetup: RunSetup = setup()): Promise<string> {
  const res = await h.app.request("/api/runs", json({ setup: runSetup }));
  expect(res.status).toBe(201);
  const body = (await res.json()) as { id: string };
  return body.id;
}

async function control(h: Harness, id: string, action: string): Promise<Response> {
  return h.app.request(`/api/runs/${id}/control`, json({ action }));
}

async function readRun(h: Harness, id: string, query = ""): Promise<Record<string, unknown>> {
  const res = await h.app.request(`/api/runs/${id}${query}`);
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, unknown>;
}

/** The seat of the run's human player, where Seat 5 is a human and every other seat a mock. */
const HUMAN_SEAT: Seat = 4;

function humanLastSetup(): RunSetup {
  const players = mockPlayers();
  players[4] = { kind: "human", name: "Eve" };
  return setup(players);
}

interface SseFrame {
  event: string | null;
  data: string;
}

/** Reads the frames of a server-sent events stream, one at a time. Comment lines are skipped. */
class SseReader {
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private buffer = "";
  private readonly decoder = new TextDecoder();

  constructor(body: ReadableStream<Uint8Array>) {
    this.reader = body.getReader();
  }

  /** The next block of text up to a blank line, as it was sent. */
  async nextBlock(): Promise<string> {
    for (;;) {
      const end = this.buffer.indexOf("\n\n");
      if (end !== -1) {
        const block = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end + 2);
        return block;
      }
      const { done, value } = await this.reader.read();
      if (done) {
        throw new Error("The stream ended before the next block.");
      }
      this.buffer += this.decoder.decode(value, { stream: true });
    }
  }

  /** The next event frame. Comment blocks such as pings are skipped. */
  async next(): Promise<SseFrame> {
    for (;;) {
      const frame = parseFrame(await this.nextBlock());
      if (frame !== null) {
        return frame;
      }
    }
  }

  async close(): Promise<void> {
    await this.reader.cancel().catch(() => undefined);
  }
}

function parseFrame(raw: string): SseFrame | null {
  let event: string | null = null;
  const data: string[] = [];
  for (const line of raw.split("\n")) {
    if (line.startsWith("event: ")) {
      event = line.slice("event: ".length);
    } else if (line.startsWith("data: ")) {
      data.push(line.slice("data: ".length));
    }
  }
  return data.length === 0 ? null : { event, data: data.join("\n") };
}

let h: Harness;

beforeEach(async () => {
  h = await harness();
});

afterEach(async () => {
  await rm(h.dir, { recursive: true, force: true });
});

describe("health and defaults", () => {
  it("answers the health check", async () => {
    const res = await h.app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("returns the default system prompt and limits", async () => {
    const res = await h.app.request("/api/defaults");
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.DEFAULT_SYSTEM_PROMPT).toBe(DEFAULT_SYSTEM_PROMPT);
    expect(body.DEFAULT_LIMITS).toEqual(DEFAULT_LIMITS);
  });
});

describe("creating and listing runs", () => {
  it("creates a run and lists it as idle", async () => {
    const id = await createRun(h);
    expect(id).toMatch(/^[a-z0-9-]{1,64}$/);
    const res = await h.app.request("/api/runs");
    const body = (await res.json()) as { runs: { id: string; status: string }[] };
    expect(body.runs).toEqual([
      expect.objectContaining({ id, status: "idle", playerNames: expect.any(Array) }),
    ]);
  });

  it("returns 400 with readable errors for an invalid setup", async () => {
    const bad = { ...setup(), seed: "", maxRetries: -1 };
    const res = await h.app.request("/api/runs", json({ setup: bad }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { errors: string[] };
    expect(body.errors).toEqual(
      expect.arrayContaining([
        "The seed must not be empty.",
        "maxRetries must be null (no limit) or a non-negative whole number.",
      ]),
    );
  });

  it("returns 400 when the body is not JSON, not an object, or has no setup", async () => {
    const notJson = await h.app.request("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{oops",
    });
    expect(notJson.status).toBe(400);
    expect(await notJson.json()).toEqual({ error: "The request body must be JSON." });

    const array = await h.app.request("/api/runs", json([1, 2]));
    expect(array.status).toBe(400);

    const missing = await h.app.request("/api/runs", json({}));
    expect(missing.status).toBe(400);
    expect((await missing.json()) as { errors: string[] }).toEqual({
      errors: ["The request needs a run setup object named setup."],
    });
  });

  it("returns 400 for a setup with the wrong shapes instead of a server error", async () => {
    const odd = {
      players: [null, 7, { kind: "llm", name: 3 }],
      limits: "many",
      maxRetries: "2",
      seed: 9,
      viewMode: null,
      balanceVisibility: 5,
    };
    const res = await h.app.request("/api/runs", json({ setup: odd }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { errors: string[] };
    expect(body.errors.length).toBeGreaterThan(0);
  });
});

describe("the run view and the control route", () => {
  it("returns 404 for an unknown run on every route", async () => {
    const paths = [
      `/api/runs/${UNKNOWN_ID}`,
      `/api/runs/${UNKNOWN_ID}/export`,
      `/api/runs/${UNKNOWN_ID}/events`,
    ];
    for (const path of paths) {
      const res = await h.app.request(path);
      expect(res.status, path).toBe(404);
      expect(await res.json()).toEqual({ error: `Run "${UNKNOWN_ID}" does not exist.` });
    }
    const control404 = await control(h, UNKNOWN_ID, "start");
    expect(control404.status).toBe(404);
    const turn404 = await h.app.request(
      `/api/runs/${UNKNOWN_ID}/turns`,
      json({ seat: 1, reply: {} }),
    );
    expect(turn404.status).toBe(404);
  });

  it("returns 404 for an id that is not a valid run id", async () => {
    const res = await h.app.request("/api/runs/..%2Fetc");
    expect(res.status).toBe(404);
  });

  it("returns 400 for an unknown view", async () => {
    const id = await createRun(h);
    const res = await h.app.request(`/api/runs/${id}?view=seat-9`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'The view must be "spectator", "seat-1" to "seat-5", or left out.',
    });
  });

  it("returns 400 for an unknown control action or a body without one", async () => {
    const id = await createRun(h);
    const res = await control(h, id, "fly");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain("start, pause");
    const none = await h.app.request(`/api/runs/${id}/control`, json({}));
    expect(none.status).toBe(400);
  });

  it("plays five mock players to the end after control start", async () => {
    const id = await createRun(h);
    const res = await control(h, id, "start");
    expect(res.status).toBe(200);
    await h.controller.settled(id);

    const run = await readRun(h, id);
    expect(run.status).toBe("finished");
    expect(run.results).not.toBeNull();
    expect(run.activeSeat).toBeNull();
  });

  it("answers 409 with the reason when the run is not in a state to start", async () => {
    const id = await createRun(h);
    await control(h, id, "start");
    await h.controller.settled(id);

    const again = await control(h, id, "start");
    expect(again.status).toBe(409);
    const body = (await again.json()) as { error: string };
    expect(body.error).toBe(`Run "${id}" is finished. Only an idle run can start.`);
  });

  it("shows everything to the spectator and every turn once the run is finished", async () => {
    const id = await createRun(h);
    await control(h, id, "start");
    await h.controller.settled(id);

    const spectator = await readRun(h, id, "?view=spectator");
    const seat = await readRun(h, id, "?view=seat-2");
    const turns = (spectator.turns as unknown[]).length;
    expect(turns).toBeGreaterThan(0);
    expect((seat.turns as unknown[]).length).toBe(turns);
    expect(spectator.view).toEqual({ kind: "spectator" });
    expect(seat.view).toEqual({ kind: "player", seat: 1 });
    expect((spectator.setup as { seed: string }).seed).toBe(SEED);
  });

  it("hides other seats' turns and the seed from a player view before the end", async () => {
    const id = await createRun(h, humanLastSetup());
    await control(h, id, "start");
    await h.controller.settled(id);

    const run = await readRun(h, id);
    expect(run.status).toBe("waiting-human");
    expect(run.activeSeat).toBe(HUMAN_SEAT);

    const spectator = await readRun(h, id, "?view=spectator");
    const seat = await readRun(h, id, "?view=seat-1");
    const spectatorTurns = spectator.turns as { seat: number }[];
    const seatTurns = seat.turns as { seat: number }[];
    expect(new Set(spectatorTurns.map((turn) => turn.seat)).size).toBeGreaterThan(1);
    expect(seatTurns.every((turn) => turn.seat === 0)).toBe(true);
    expect((spectator.setup as { seed: string | null }).seed).toBe(SEED);
    expect((seat.setup as { seed: string | null }).seed).toBeNull();
  });

  it("uses the run's own view mode when the query is left out", async () => {
    const id = await createRun(h, { ...setup(), viewMode: { kind: "player", seat: 2 } });
    const run = await readRun(h, id);
    expect(run.view).toEqual({ kind: "player", seat: 2 });
  });

  it("returns 500 with a readable message, not a stack trace, for a damaged run", async () => {
    const id = await createRun(h);
    await writeFile(join(h.dir, id, "run.json"), "{ not json");
    const res = await h.app.request(`/api/runs/${id}`);
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("is not valid JSON");
    expect(body.error).not.toMatch(/\bat \S+\.(ts|js):\d+/);
  });
});

describe("human turns", () => {
  it("rejects an invalid reply with 400 and the engine's reason", async () => {
    const id = await createRun(h, humanLastSetup());
    await control(h, id, "start");
    await h.controller.settled(id);

    const res = await h.app.request(
      `/api/runs/${id}/turns`,
      json({ seat: 5, reply: { bogus: 1 } }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'A reply cannot have a field named "bogus".' });

    const run = await readRun(h, id);
    expect(run.status).toBe("waiting-human");
  });

  it("rejects a reply from the wrong seat with the seat that must reply", async () => {
    const id = await createRun(h, humanLastSetup());
    await control(h, id, "start");
    await h.controller.settled(id);

    const res = await h.app.request(`/api/runs/${id}/turns`, json({ seat: 1, reply: {} }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "Seat 1 cannot reply now; Seat 5 must reply.",
    );
  });

  it("rejects a seat outside 1 to 5 and a reply that is not an object", async () => {
    const id = await createRun(h, humanLastSetup());
    const badSeat = await h.app.request(`/api/runs/${id}/turns`, json({ seat: 6, reply: {} }));
    expect(badSeat.status).toBe(400);
    expect(((await badSeat.json()) as { error: string }).error).toBe(
      "The seat must be a whole number from 1 to 5.",
    );
    const badReply = await h.app.request(`/api/runs/${id}/turns`, json({ seat: 5, reply: "yes" }));
    expect(badReply.status).toBe(400);
    expect(((await badReply.json()) as { error: string }).error).toBe(
      "The reply must be a JSON object.",
    );
  });

  it("accepts a valid reply and plays on to the end", async () => {
    const id = await createRun(h, humanLastSetup());
    await control(h, id, "start");
    await h.controller.settled(id);

    const record: RunRecord = await h.controller.get(id);
    const request = getPendingRequest(record.state);
    expect(request?.seat).toBe(HUMAN_SEAT);
    // A mock player's reply is a valid reply, so it stands in for a human's.
    const reply = createMockPlayer("greedy", SEED, HUMAN_SEAT).decide(
      getPlayerView(record.state, HUMAN_SEAT),
      request as NonNullable<typeof request>,
    );
    const res = await h.app.request(
      `/api/runs/${id}/turns`,
      json({ seat: HUMAN_SEAT + 1, reply: structuredClone(reply) }),
    );
    expect(res.status).toBe(200);
    await h.controller.settled(id);
    const run = await readRun(h, id);
    expect(run.status).not.toBe("error");
    expect(run.status).not.toBe("running");
  });
});

describe("export", () => {
  it("returns the run as a download named after its id", async () => {
    const id = await createRun(h);
    await control(h, id, "start");
    await h.controller.settled(id);

    const res = await h.app.request(`/api/runs/${id}/export`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="${id}.json"`);
    const body = (await res.json()) as { id: string; exportedAt: string; setup: { seed: string } };
    expect(body.id).toBe(id);
    expect(body.setup.seed).toBe(SEED);
    expect(typeof body.exportedAt).toBe("string");
  });
});

describe("model list", () => {
  it("returns the model ids of the server", async () => {
    const provider = await harness({ listModels: async () => listedModels("model-a", "model-b") });
    try {
      const res = await provider.app.request("/api/llm/models", json({ serverUrl: "localhost:1" }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        models: [
          { id: "model-a", label: "model-a", free: null },
          { id: "model-b", label: "model-b", free: null },
        ],
      });
    } finally {
      await rm(provider.dir, { recursive: true, force: true });
    }
  });

  it("returns the provider's error kind when the server cannot be reached", async () => {
    const provider = await harness({
      listModels: async () => {
        throw new ProviderError("unreachable", "The server could not be reached.");
      },
    });
    try {
      const res = await provider.app.request("/api/llm/models", json({ serverUrl: "http://x" }));
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({
        error: "The server could not be reached.",
        kind: "unreachable",
      });
    } finally {
      await rm(provider.dir, { recursive: true, force: true });
    }
  });

  it("answers 504 for a timeout and 400 for an empty address", async () => {
    const provider = await harness({
      listModels: async () => {
        throw new ProviderError("timeout", "Too slow.");
      },
    });
    try {
      const timeout = await provider.app.request(
        "/api/llm/models",
        json({ serverUrl: "http://x" }),
      );
      expect(timeout.status).toBe(504);
      expect(((await timeout.json()) as { kind: string }).kind).toBe("timeout");

      const empty = await provider.app.request("/api/llm/models", json({ serverUrl: "  " }));
      expect(empty.status).toBe(400);
    } finally {
      await rm(provider.dir, { recursive: true, force: true });
    }
  });
  it("reads the provider and the server address, and answers 400 for an unknown provider", async () => {
    let seenQuery: unknown;
    const provider = await harness({
      listModels: async (query) => {
        seenQuery = query;
        return listedModels("model-a");
      },
    });
    try {
      const res = await provider.app.request(
        "/api/llm/models",
        json({ provider: "llamacpp", serverUrl: "localhost:1" }),
      );
      expect(res.status).toBe(200);
      expect(seenQuery).toEqual({ serverUrl: "localhost:1" });

      const unknown = await provider.app.request(
        "/api/llm/models",
        json({ provider: "nope", serverUrl: "http://x" }),
      );
      expect(unknown.status).toBe(400);
      expect(await unknown.json()).toEqual({
        error:
          "The provider must be one of: llamacpp, openrouter, openai, anthropic, codex-subscription, claude-subscription.",
      });

      const notText = await provider.app.request("/api/llm/models", json({ provider: 3 }));
      expect(notText.status).toBe(400);
    } finally {
      await rm(provider.dir, { recursive: true, force: true });
    }
  });

  it("answers 400 for a provider that needs a server address, when none is given", async () => {
    const provider = await harness();
    try {
      const res = await provider.app.request("/api/llm/models", json({ provider: "llamacpp" }));
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toContain("The server URL");
    } finally {
      await rm(provider.dir, { recursive: true, force: true });
    }
  });

  it("answers 401 with the kind auth when a credential is missing", async () => {
    const provider = await harness({
      listModels: async () => {
        throw new ProviderError("auth", "No key is set up on this server.");
      },
    });
    try {
      const res = await provider.app.request("/api/llm/models", json({ serverUrl: "http://x" }));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({
        error: "No key is set up on this server.",
        kind: "auth",
      });
    } finally {
      await rm(provider.dir, { recursive: true, force: true });
    }
  });
});

describe("the server-sent events stream", () => {
  it("sends an update event after a control action", async () => {
    const id = await createRun(h);
    const res = await h.app.request(`/api/runs/${id}/events`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const stream = new SseReader(res.body as ReadableStream<Uint8Array>);
    try {
      const first = await stream.next();
      expect(first.event).toBe("update");
      expect(JSON.parse(first.data)).toEqual({ revision: 0, status: "idle" });

      await control(h, id, "start");
      let last: { revision: number; status: string } | null = null;
      for (let i = 0; i < 1000; i += 1) {
        const frame = await stream.next();
        expect(frame.event).toBe("update");
        last = JSON.parse(frame.data) as { revision: number; status: string };
        if (last.status === "finished") {
          break;
        }
      }
      expect(last?.status).toBe("finished");
      expect(last?.revision).toBeGreaterThan(0);
    } finally {
      await stream.close();
    }
  });

  it("does not send the same revision twice when the controller and a route both announce it", async () => {
    const id = await createRun(h);
    const res = await h.app.request(`/api/runs/${id}/events`);
    const stream = new SseReader(res.body as ReadableStream<Uint8Array>);
    try {
      await stream.next();
      h.events.publish({ id, revision: 7, status: "running" });
      h.events.publish({ id, revision: 7, status: "running" });
      h.events.publish({ id, revision: 8, status: "paused" });
      expect(JSON.parse((await stream.next()).data)).toEqual({ revision: 7, status: "running" });
      expect(JSON.parse((await stream.next()).data)).toEqual({ revision: 8, status: "paused" });
    } finally {
      await stream.close();
    }
  });
});

describe("the ping of the events stream", () => {
  it("sends a comment ping every 15 seconds", async () => {
    const id = await createRun(h);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const res = await h.app.request(`/api/runs/${id}/events`);
    const stream = new SseReader(res.body as ReadableStream<Uint8Array>);
    try {
      expect((await stream.nextBlock()).startsWith("event: update")).toBe(true);
      vi.advanceTimersByTime(PING_INTERVAL_MS - 1);
      vi.advanceTimersByTime(1);
      expect(await stream.nextBlock()).toBe(": ping");
    } finally {
      await stream.close();
      vi.useRealTimers();
    }
  });
});

describe("the web files in production", () => {
  it("serves the built files and falls back to index.html for other paths", async () => {
    const web = await mkdtemp(join(tmpdir(), "run-web-"));
    try {
      await writeFile(join(web, "index.html"), "<html>the web app</html>");
      await mkdir(join(web, "assets"));
      await writeFile(join(web, "assets", "app.js"), "console.log('app');");
      const served = await harness({ webDir: web });
      try {
        const index = await served.app.request("/");
        expect(index.status).toBe(200);
        expect(await index.text()).toContain("the web app");

        const asset = await served.app.request("/assets/app.js");
        expect(asset.status).toBe(200);
        expect(await asset.text()).toContain("console.log");

        const route = await served.app.request("/runs/some-run");
        expect(route.status).toBe(200);
        expect(await route.text()).toContain("the web app");

        const api = await served.app.request("/api/unknown");
        expect(api.status).toBe(404);
        expect(await api.json()).toEqual({ error: "Not found." });
      } finally {
        await rm(served.dir, { recursive: true, force: true });
      }
    } finally {
      await rm(web, { recursive: true, force: true });
    }
  });

  it("does not serve a file outside the web folder", async () => {
    const base = await mkdtemp(join(tmpdir(), "run-traversal-"));
    try {
      const web = join(base, "web");
      await mkdir(web);
      await writeFile(join(web, "index.html"), "<html>the web app</html>");
      await writeFile(join(base, "secret.json"), '{"seed":"PLANTED-SECRET"}');
      const served = await harness({ webDir: web });
      try {
        for (const path of ["/..%2fsecret.json", "/%2e%2e/secret.json", "/../secret.json"]) {
          const res = await served.app.request(path);
          expect(await res.text(), path).not.toContain("PLANTED-SECRET");
        }
      } finally {
        await rm(served.dir, { recursive: true, force: true });
      }
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it("serves no web files when no web folder is given", async () => {
    const res = await h.app.request("/runs/some-run");
    expect(res.status).toBe(404);
  });
});

describe("internal errors", () => {
  it("answers 500 with a generic message and no stack trace", async () => {
    const dir = await mkdtemp(join(tmpdir(), "run-broken-"));
    const store = new RunStore(dir);
    store.list = async () => {
      throw new Error("disk exploded at /secret/path");
    };
    const provider = fakeProvider();
    const controller = new RunController({
      store,
      providers: registryOf(provider),
      now: () => new Date(),
      onChange: () => undefined,
    });
    const authStore = new AuthStore(join(dir, "auth.json"));
    const app = createApp({
      authStore,
      signInFlows: new SignInFlows(authStore),
      controller,
      store,
      providers: registryOf(provider),
      credentials: NO_CREDENTIALS,
      events: new RunEvents(),
    });
    const original = console.error;
    console.error = () => undefined;
    try {
      const res = await app.request("/api/runs");
      expect(res.status).toBe(500);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe("The server could not finish the request.");
      expect(JSON.stringify(body)).not.toContain("secret");
    } finally {
      console.error = original;
      await rm(dir, { recursive: true, force: true });
    }
  });
});

/** A POST with a JSON body and the given headers. */
async function postWith(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return h.app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function runCount(): Promise<number> {
  const body = (await (await h.app.request("/api/runs")).json()) as { runs: unknown[] };
  return body.runs.length;
}

describe("the Host header", () => {
  it("accepts localhost, 127.0.0.1 and [::1] on any port", async () => {
    for (const host of [
      "localhost",
      "localhost:8787",
      "127.0.0.1:9000",
      "[::1]",
      "[::1]:8787",
      "LOCALHOST:1",
    ]) {
      const res = await h.app.request("/api/health", { headers: { host } });
      expect(res.status, host).toBe(200);
    }
  });

  it("refuses other names, such as the ones a DNS rebinding page sends", async () => {
    const names = [
      "evil.example",
      "evil.example:8787",
      "localhost.evil.example",
      "evil.example@localhost",
      "localhost/..",
    ];
    for (const host of names) {
      const res = await h.app.request("/api/health", { headers: { host } });
      expect(res.status, host).toBe(403);
      expect(await res.json()).toEqual({
        error: "The Host header names a host that this server does not allow.",
      });
    }
  });

  it("refuses a request whose URL names another host when no Host header is sent", async () => {
    const res = await h.app.request("http://evil.example/api/health");
    expect(res.status).toBe(403);
  });

  it("accepts the configured host and the ALLOWED_HOSTS names, with any port", async () => {
    const other = await harness({ allowedHosts: ["192.168.1.20", "box.lan:9000"] });
    try {
      for (const host of ["192.168.1.20:8787", "box.lan", "box.lan:1234"]) {
        const res = await other.app.request("/api/health", { headers: { host } });
        expect(res.status, host).toBe(200);
      }
      const refused = await other.app.request("/api/health", { headers: { host: "other.lan" } });
      expect(refused.status).toBe(403);
    } finally {
      await rm(other.dir, { recursive: true, force: true });
    }
  });

  it("refuses to start with an allowed host that is not a host name", () => {
    expect(() =>
      createApp({
        authStore: h.authStore,
        signInFlows: h.signInFlows,
        controller: h.controller,
        store: h.store,
        providers: registryOf(fakeProvider()),
        credentials: NO_CREDENTIALS,
        events: h.events,
        allowedHosts: ["bad/host"],
      }),
    ).toThrow('"bad/host" is not a host name that the server can allow.');
  });
});

describe("the Origin header", () => {
  it("refuses a POST from another site and creates nothing", async () => {
    const res = await postWith("/api/runs", { setup: setup() }, { origin: "http://evil.example" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "The request comes from another site." });
    expect(await runCount()).toBe(0);
  });

  it("refuses the opaque origin null and another port on the same host", async () => {
    const opaque = await postWith("/api/runs", { setup: setup() }, { origin: "null" });
    expect(opaque.status).toBe(403);
    const otherPort = await postWith(
      "/api/runs",
      { setup: setup() },
      { origin: "http://localhost:9999", host: "localhost:8787" },
    );
    expect(otherPort.status).toBe(403);
  });

  it("accepts an origin that names the request host", async () => {
    const res = await postWith(
      "/api/runs",
      { setup: setup() },
      { origin: "http://localhost:8787", host: "localhost:8787" },
    );
    expect(res.status).toBe(201);
  });
});

describe("the content type and size of POST requests", () => {
  it("refuses text/plain with 415, so no form can post a run", async () => {
    const res = await h.app.request("/api/runs", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ setup: setup() }),
    });
    expect(res.status).toBe(415);
    expect(await runCount()).toBe(0);
  });

  it("refuses a POST with no content type with 415", async () => {
    const res = await h.app.request("/api/runs", {
      method: "POST",
      body: new TextEncoder().encode(JSON.stringify({ setup: setup() })),
    });
    expect(res.status).toBe(415);
  });

  it("accepts application/json with a charset parameter", async () => {
    const res = await h.app.request("/api/runs", {
      method: "POST",
      headers: { "content-type": "Application/JSON; charset=utf-8" },
      body: JSON.stringify({ setup: setup() }),
    });
    expect(res.status).toBe(201);
  });

  it("refuses a body over 1 MB with 413", async () => {
    const res = await postWith("/api/runs", { setup: { seed: "x".repeat(MAX_BODY_BYTES) } });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({
      error: `The request body must be at most ${MAX_BODY_BYTES} bytes.`,
    });
    expect(await runCount()).toBe(0);
  });

  it("reads a body of exactly 1 MB without a size error", async () => {
    const start = '{"setup":{"seed":"';
    const end = '"}}';
    const body = `${start}${"x".repeat(MAX_BODY_BYTES - start.length - end.length)}${end}`;
    expect(new TextEncoder().encode(body).length).toBe(MAX_BODY_BYTES);
    const res = await h.app.request("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    expect(res.status).toBe(400);
  });
});

describe("the saved setup", () => {
  it("keeps only the known fields of the setup, the players and the LLM settings", async () => {
    const llm = {
      provider: "llamacpp",
      serverUrl: "http://localhost:33635",
      model: "model-a",
      thinking: "off",
      systemPrompt: "Be brief.",
    };
    const dirty = {
      ...setup(),
      extra: "not saved",
      limits: { ...DEFAULT_LIMITS, bonus: 1 },
      viewMode: { kind: "player", seat: 2, note: "x" },
      players: [
        { kind: "llm", name: "Ann", llm: { ...llm, apiKey: "secret" }, note: "x" },
        ...mockPlayers()
          .slice(1)
          .map((player) => ({ ...player, token: "secret" })),
      ],
    } as unknown as RunSetup;
    const id = await createRun(h, dirty);

    const res = await h.app.request(`/api/runs/${id}/export`);
    const body = (await res.json()) as { setup: RunSetup };
    expect(body.setup).toEqual({
      ...setup(),
      viewMode: { kind: "player", seat: 2 },
      players: [{ kind: "llm", name: "Ann", llm }, ...mockPlayers().slice(1)],
    });
  });
});

describe("the events of turns played in the background", () => {
  it("sends the updates of a run that the controller plays without any route call", async () => {
    const id = await createRun(h);
    const res = await h.app.request(`/api/runs/${id}/events`);
    const stream = new SseReader(res.body as ReadableStream<Uint8Array>);
    try {
      expect(JSON.parse((await stream.next()).data)).toEqual({ revision: 0, status: "idle" });

      await h.controller.start(id);
      let last: { revision: number; status: string } | null = null;
      for (let i = 0; i < 1000 && last?.status !== "finished"; i += 1) {
        last = JSON.parse((await stream.next()).data) as { revision: number; status: string };
      }
      expect(last?.status).toBe("finished");
      expect(last?.revision).toBeGreaterThan(0);
    } finally {
      await stream.close();
    }
  });
});

describe("the model list time limit", () => {
  it("answers 504 with kind timeout when the model server does not answer in time", async () => {
    let seen: AbortSignal | undefined;
    const slow = await harness({
      modelListTimeoutMs: 20,
      listModels: (_url, signal) => {
        seen = signal;
        return new Promise<ModelInfo[]>((_resolve, reject) => {
          signal?.addEventListener("abort", () =>
            reject(new ProviderError("aborted", "The call was aborted.")),
          );
        });
      },
    });
    try {
      const res = await slow.app.request("/api/llm/models", json({ serverUrl: "http://x" }));
      expect(res.status).toBe(504);
      expect(await res.json()).toEqual({
        error: "The model server did not answer in time.",
        kind: "timeout",
      });
      expect(seen?.aborted).toBe(true);
    } finally {
      await rm(slow.dir, { recursive: true, force: true });
    }
  });

  it("passes the client's abort to the model call, and the default limit is 15 seconds", async () => {
    expect(MODEL_LIST_TIMEOUT_MS).toBe(15_000);
    let seen: AbortSignal | undefined;
    const quick = await harness({
      listModels: async (_url, signal) => {
        seen = signal;
        return listedModels("model-a");
      },
    });
    const gone = new AbortController();
    gone.abort();
    try {
      const res = await quick.app.request("/api/llm/models", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ serverUrl: "http://x" }),
        signal: gone.signal,
      });
      expect(res.status).toBe(200);
      expect(seen?.aborted).toBe(true);
    } finally {
      await rm(quick.dir, { recursive: true, force: true });
    }
  });
});

/** A catalog entry for the providers route tests. Only the credential matters to the route. */
function entryOf(
  id: ProviderId,
  credential: ProviderCatalogEntry["credential"],
): ProviderCatalogEntry {
  return {
    id,
    label: id,
    group: "api",
    credential,
    needsServerUrl: false,
    modelsHaveFreeFlag: false,
    settings: [],
  };
}

/** A registry that holds a fake provider for each of the given ids. */
function registryWith(...ids: ProviderId[]): ProviderRegistry {
  return { get: (id) => (ids.includes(id) ? { ...fakeProvider(), id } : null) };
}

/** A server whose providers route reads the given environment, and lists the given catalog. */
async function providersServer(options: {
  providers: ProviderRegistry;
  env: NodeJS.ProcessEnv;
  catalog?: ProviderCatalogEntry[];
  tokenFetch?: typeof fetch;
  authPath?: string;
}) {
  const dir = await mkdtemp(join(tmpdir(), "run-providers-"));
  const { store, events, controller, authStore, signInFlows } = createServerContext({
    runsDir: dir,
    authStore: new AuthStore(join(dir, options.authPath ?? "auth.json")),
    providers: options.providers,
    tokenFetch: options.tokenFetch,
  });
  const app = createApp({
    controller,
    store,
    authStore,
    signInFlows,
    providers: options.providers,
    credentials: createEnvCredentials(options.env, authStore, options.tokenFetch),
    catalog: options.catalog,
    events,
  });
  return { app, dir, authStore };
}

describe("the providers route", () => {
  const PLANTED_KEY = "sk-planted-value-7731";

  it("lists the catalog entries that have a provider, with the status of each key", async () => {
    const server = await providersServer({
      providers: registryWith("openrouter", "anthropic"),
      env: { FAKE_OPENROUTER_API_KEY: PLANTED_KEY },
      catalog: [
        entryOf("openrouter", { kind: "env", envVar: "FAKE_OPENROUTER_API_KEY" }),
        entryOf("openai", { kind: "env", envVar: "FAKE_OPENAI_API_KEY" }),
        entryOf("anthropic", { kind: "env", envVar: "FAKE_ANTHROPIC_API_KEY" }),
      ],
    });
    try {
      const res = await server.app.request("/api/providers");
      expect(res.status).toBe(200);
      const body = (await res.json()) as { providers: ProviderListing[] };
      expect(body.providers.map((item) => item.id)).toEqual(["openrouter", "anthropic"]);
      expect(body.providers[0]?.status).toEqual({
        ready: true,
        detail: "FAKE_OPENROUTER_API_KEY is set",
      });
      expect(body.providers[1]?.status).toEqual({
        ready: false,
        detail: "Set FAKE_ANTHROPIC_API_KEY in .env",
      });
      expect(body.providers[0]?.credential).toEqual({
        kind: "env",
        envVar: "FAKE_OPENROUTER_API_KEY",
      });
    } finally {
      await rm(server.dir, { recursive: true, force: true });
    }
  });

  it("never sends a planted key value, even when the key has spaces around it", async () => {
    const server = await providersServer({
      providers: registryWith("openrouter"),
      env: { FAKE_OPENROUTER_API_KEY: `  ${PLANTED_KEY}  ` },
      catalog: [entryOf("openrouter", { kind: "env", envVar: "FAKE_OPENROUTER_API_KEY" })],
    });
    try {
      const res = await server.app.request("/api/providers");
      const text = await res.text();
      expect(text).toContain("FAKE_OPENROUTER_API_KEY is set");
      expect(text).not.toContain(PLANTED_KEY);
    } finally {
      await rm(server.dir, { recursive: true, force: true });
    }
  });

  it("treats a blank key as not set", async () => {
    const server = await providersServer({
      providers: registryWith("openrouter"),
      env: { FAKE_OPENROUTER_API_KEY: "   " },
      catalog: [entryOf("openrouter", { kind: "env", envVar: "FAKE_OPENROUTER_API_KEY" })],
    });
    try {
      const body = (await (await server.app.request("/api/providers")).json()) as {
        providers: ProviderListing[];
      };
      expect(body.providers[0]?.status.ready).toBe(false);
    } finally {
      await rm(server.dir, { recursive: true, force: true });
    }
  });

  it("shows a sign-in as not signed in, and a provider with no credential as ready", async () => {
    const server = await providersServer({
      providers: registryWith("codex-subscription", "llamacpp"),
      env: {},
      catalog: [
        entryOf("codex-subscription", { kind: "sign-in", vendor: "codex" }),
        entryOf("llamacpp", { kind: "none" }),
      ],
    });
    try {
      const body = (await (await server.app.request("/api/providers")).json()) as {
        providers: ProviderListing[];
      };
      expect(body.providers.map((item) => item.status)).toEqual([
        { ready: false, detail: "Not signed in" },
        { ready: true, detail: "No key is needed." },
      ]);
    } finally {
      await rm(server.dir, { recursive: true, force: true });
    }
  });

  it("lists llama.cpp, ready, from the built-in catalog", async () => {
    const dir = await mkdtemp(join(tmpdir(), "run-providers-"));
    try {
      const { store, events, controller, authStore, signInFlows } = createServerContext({
        runsDir: dir,
        authStore: new AuthStore(join(dir, "auth.json")),
        providers: registryOf(fakeProvider()),
      });
      const app = createApp({
        controller,
        store,
        authStore,
        signInFlows,
        providers: registryOf(fakeProvider()),
        credentials: NO_CREDENTIALS,
        events,
      });
      const body = (await (await app.request("/api/providers")).json()) as {
        providers: ProviderListing[];
      };
      expect(body.providers.map((item) => [item.id, item.status.ready])).toEqual([
        ["llamacpp", true],
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the server started by main.ts", () => {
  it("starts on a free port and answers the health check", async () => {
    const dir = await mkdtemp(join(tmpdir(), "run-main-"));
    const running = await startServer({
      port: 0,
      host: "127.0.0.1",
      runsDir: dir,
      authStore: new AuthStore(join(dir, "auth.json")),
      providers: registryOf(fakeProvider()),
      credentials: NO_CREDENTIALS,
    });
    try {
      expect(running.port).toBeGreaterThan(0);
      const res = await fetch(`http://127.0.0.1:${running.port}/api/health`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "ok" });
    } finally {
      await running.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reads the settings from the environment, with defaults", () => {
    expect(configFromEnv({})).toEqual({
      port: 8787,
      host: "127.0.0.1",
      runsDir: "runs",
      allowedHosts: [],
      webDir: undefined,
    });
    expect(
      configFromEnv({
        PORT: "9000",
        HOST: " 0.0.0.0 ",
        RUNS_DIR: "/data/runs",
        ALLOWED_HOSTS: " box.lan , ,other.test:81",
        NODE_ENV: "production",
      }),
    ).toEqual({
      port: 9000,
      host: "0.0.0.0",
      runsDir: "/data/runs",
      allowedHosts: ["box.lan", "other.test:81"],
      webDir: "dist/web",
    });
  });

  it("refuses a PORT that is not a whole number from 0 to 65535", () => {
    expect(() => configFromEnv({ PORT: "70000" })).toThrow(
      'PORT must be a whole number from 0 to 65535, not "70000".',
    );
    expect(() => configFromEnv({ PORT: "http" })).toThrow("PORT must be");
  });
});

describe("the auth routes", () => {
  it("treats an unreadable auth file as signed out in both routes and the credential source", async () => {
    const server = await providersServer({
      providers: registryWith("codex-subscription"),
      env: {},
    });
    try {
      // A directory in place of the file gives a read failure even when tests run as root.
      await mkdir(join(server.dir, "auth.json"));
      const status = await server.app.request("/api/auth/status");
      expect(status.status).toBe(200);
      const signedOut = {
        signedIn: false,
        expires: null,
        error: expect.stringMatching(
          /^The subscription auth file cannot be read: EISDIR.*\. Fix its permissions\.$/,
        ),
      };
      expect(await status.json()).toEqual({ codex: signedOut, claude: signedOut });
      const providers = await server.app.request("/api/providers");
      expect(providers.status).toBe(200);
      expect(await providers.json()).toMatchObject({
        providers: [
          { id: "codex-subscription", status: { ready: false, detail: "Not signed in" } },
        ],
      });
      await expect(
        createEnvCredentials({}, server.authStore).subscriptionToken("codex"),
      ).rejects.toMatchObject({ kind: "auth" });
    } finally {
      await rm(server.dir, { recursive: true, force: true });
    }
  });

  it.each(["read", "write"] as const)(
    "reports an auth file %s failure instead of blaming the code",
    async (failure) => {
      const { app, dir } = await providersServer({
        providers: registryWith("claude-subscription"),
        env: {},
        authPath: failure === "read" ? "auth.json" : "blocked/auth.json",
        tokenFetch: async () =>
          Response.json({ access_token: "access", refresh_token: "refresh", expires_in: 3600 }),
      });
      try {
        if (failure === "read") await mkdir(join(dir, "auth.json"));
        // A dangling parent symlink makes load see ENOENT, but mkdir still fails.
        else await symlink(join(dir, "missing"), join(dir, "blocked"), "dir");
        const start = await app.request("/api/auth/claude/start", json({ mode: "paste" }));
        const { flowId } = (await start.json()) as { flowId: string };
        const complete = await app.request(
          "/api/auth/claude/complete",
          json({ flowId, input: "code" }),
        );
        expect(complete.status).toBe(500);
        const { error } = (await complete.json()) as { error: string };
        expect(error).toMatch(
          failure === "read"
            ? /^The auth file could not be written: EISDIR/
            : /^The auth file could not be written: (?:ENOENT|EEXIST):.*mkdir/,
        );
        expect(error).not.toMatch(/check the/i);
        const poll = await app.request(`/api/auth/flows/${flowId}`);
        expect(await poll.json()).toEqual({ state: "error", error });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  it.each(["network", "timeout", "5xx"])(
    "reports retryable token %s failures as 502 and accepts another paste",
    async (failure) => {
      const secret = "must-not-log-this-token-or-code";
      const tokenFetch = vi
        .fn<typeof fetch>()
        .mockImplementationOnce(async () => {
          if (failure === "5xx") return new Response(secret, { status: 503 });
          if (failure === "timeout") throw new DOMException(secret, "TimeoutError");
          throw new TypeError(secret);
        })
        .mockImplementation(async () =>
          Response.json({ access_token: "access", refresh_token: "refresh", expires_in: 3600 }),
        );
      const { app, dir } = await providersServer({
        providers: registryWith("claude-subscription"),
        env: {},
        tokenFetch,
      });
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        const start = await app.request("/api/auth/claude/start", json({ mode: "paste" }));
        expect(start.status).toBe(200);
        const { flowId } = (await start.json()) as { flowId: string };
        const complete = () =>
          app.request("/api/auth/claude/complete", json({ flowId, input: secret }));
        const response = await complete();
        expect(response.status).toBe(502);
        const message = "The sign-in server could not be reached. Try again.";
        expect(await response.json()).toEqual({ error: message });
        expect(log).toHaveBeenCalledWith(
          expect.stringContaining(
            { network: "network layer", timeout: "timed out", "5xx": "HTTP 503" }[failure]!,
          ),
        );
        expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
        const poll = () => app.request(`/api/auth/flows/${flowId}`);
        expect(await (await poll()).json()).toEqual({ state: "pending", notice: message });
        expect((await complete()).status).toBe(200);
        expect(await (await poll()).json()).toEqual({ state: "done" });
      } finally {
        log.mockRestore();
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  it("signs in through paste, reports readiness, and signs out without exposing tokens", async () => {
    const access = "planted-access-4325";
    const refresh = "planted-refresh-3367";
    const tokenFetch = vi.fn<typeof fetch>(async (_url, options) => {
      const body: unknown = JSON.parse(String(options?.body));
      expect(body).toMatchObject({ grant_type: "authorization_code", code: "accepted" });
      return Response.json({ access_token: access, refresh_token: refresh, expires_in: 3600 });
    });
    const { app, dir, authStore } = await providersServer({
      providers: registryWith("claude-subscription"),
      catalog: [entryOf("claude-subscription", { kind: "sign-in", vendor: "claude" })],
      env: {},
      tokenFetch,
    });
    const request = async (path: string, expected = 200, init?: RequestInit): Promise<unknown> => {
      const response = await app.request(path, init);
      const text = await response.text();
      expect(text).not.toContain(access);
      expect(text).not.toContain(refresh);
      expect(response.status, text).toBe(expected);
      return JSON.parse(text) as unknown;
    };
    const signedOut = { signedIn: false, expires: null, error: null };
    try {
      expect(await request("/api/auth/status")).toEqual({ codex: signedOut, claude: signedOut });
      const start = "/api/auth/claude/start";
      await request(start, 403, {
        ...json({ mode: "paste" }),
        headers: { "content-type": "application/json", origin: "https://other.example" },
      });
      await request(start, 403, {
        ...json({ mode: "paste" }),
        headers: { "content-type": "application/json", host: "other.example" },
      });
      await request(start, 415, { method: "POST", body: "{}" });
      await request("/api/auth/unknown/start", 404, json({ mode: "paste" }));
      await request(start, 400, json({ mode: "invalid" }));
      const flow = (await request(start, 200, json({ mode: "paste" }))) as {
        flowId: string;
        mode: string;
        url: string;
      };
      expect(flow.mode).toBe("paste");
      const poll = `/api/auth/flows/${flow.flowId}`;
      expect(await request(poll)).toEqual({ state: "pending", notice: null });
      await request("/api/auth/codex/cancel", 404, json({ flowId: flow.flowId }));
      await request(
        "/api/auth/claude/complete",
        400,
        json({ flowId: flow.flowId, input: `code=x&error=denied&error_description=${access}` }),
      );
      const state = new URL(flow.url).searchParams.get("state");
      await request(
        "/api/auth/claude/complete",
        200,
        json({ flowId: flow.flowId, input: `accepted#${state}` }),
      );
      expect(tokenFetch).toHaveBeenCalledTimes(1);
      expect(authStore.read("claude")).toMatchObject({ access, refresh });
      expect(await request(poll)).toEqual({ state: "done" });
      expect(await request("/api/auth/status")).toEqual({
        codex: signedOut,
        claude: { signedIn: true, expires: expect.any(Number), error: null },
      });
      expect(await request("/api/providers")).toMatchObject({
        providers: [{ id: "claude-subscription", status: { ready: true, detail: "Signed in" } }],
      });
      const pending = (await request(start, 200, json({ mode: "paste" }))) as { flowId: string };
      await request("/api/auth/claude/cancel", 200, json({ flowId: pending.flowId }));
      expect(await request(`/api/auth/flows/${pending.flowId}`)).toEqual({
        state: "error",
        error: "Sign-in cancelled.",
      });
      await request("/api/auth/claude/sign-out", 200, json({}));
      expect(await request("/api/auth/status")).toEqual({ codex: signedOut, claude: signedOut });
      expect(await request("/api/providers")).toMatchObject({
        providers: [{ status: { ready: false, detail: "Not signed in" } }],
      });
      await writeFile(join(dir, "auth.json"), `broken ${refresh}`);
      expect(await request("/api/auth/status")).toEqual({
        codex: { ...signedOut, error: expect.stringContaining("auth file is damaged") },
        claude: { ...signedOut, error: expect.stringContaining("auth file is damaged") },
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

it("keeps the web provider fixture aligned with the server catalog", async () => {
  const fixture = JSON.parse(
    await readFile(new URL("../web/setup/providers.fixture.json", import.meta.url), "utf8"),
  ) as ProviderListing[];
  const catalog = fixture.map(({ status, ...entry }) => {
    expect(status).toEqual({ ready: expect.any(Boolean), detail: expect.any(String) });
    return entry;
  });
  expect(catalog).toEqual(PROVIDER_CATALOG);
});
