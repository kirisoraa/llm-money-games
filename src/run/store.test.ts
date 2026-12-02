import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_LIMITS, getPendingRequest } from "../engine/index.js";
import { RunStore, createRunId } from "./store.js";
import {
  type RunRecord,
  type RunSetup,
  type TurnRecord,
  createRunRecord,
  isRunId,
  validateRunSetup,
} from "./types.js";

/** A record that the code before the provider contract saved, with one llama.cpp seat and one rejected try. */
const BEFORE_CHANGE_RECORD = new URL(
  "./__fixtures__/llamacpp-record-before-change.json",
  import.meta.url,
);

const ID = "2026-01-31-1530-ab12";
const NOW = new Date("2026-01-31T15:30:00.000Z");

function setup(): RunSetup {
  return {
    players: [
      {
        kind: "llm",
        name: "Ann",
        llm: {
          provider: "llamacpp",
          serverUrl: "http://localhost:33635",
          model: "test-model",
          thinking: "low",
          systemPrompt: "You play.",
        },
      },
      { kind: "human", name: "Ben" },
      { kind: "mock", name: "Cid", strategy: "random" },
      { kind: "mock", name: "Dee", strategy: "cooperative" },
      { kind: "mock", name: "Eve", strategy: "greedy" },
    ],
    limits: { ...DEFAULT_LIMITS },
    maxRetries: 2,
    seed: "store-seed",
    viewMode: { kind: "player", seat: 1 },
    balanceVisibility: "public",
  };
}

/** A record with one turn, two attempts and an error, so that every nested field is exercised. */
function recordWithTurn(id = ID): RunRecord {
  const record = createRunRecord(setup(), id, NOW);
  const request = getPendingRequest(record.state);
  if (request === null) {
    throw new Error("A new game must ask for a reply.");
  }
  const turn: TurnRecord = {
    index: 0,
    seat: request.seat,
    step: record.state.step,
    logCursor: 1,
    request,
    requestText: "Reply with JSON.",
    attempts: [
      {
        startedAt: "2026-01-31T15:30:01.000Z",
        finishedAt: "2026-01-31T15:30:02.000Z",
        source: "llm",
        messages: [{ role: "system", content: "You play." }],
        rawOutput: "not json",
        reasoning: "Thinking about it.",
        error: "The reply is not JSON.",
        failure: "invalid",
        durationMs: 1000,
      },
      {
        startedAt: "2026-01-31T15:30:03.000Z",
        finishedAt: "2026-01-31T15:30:03.500Z",
        source: "llm",
        messages: null,
        rawOutput: '{"done":true}',
        reasoning: null,
        error: null,
        failure: null,
        durationMs: 500,
      },
    ],
    accepted: { done: true },
    acceptedText: '{"done":true}',
  };
  record.turns.push(turn);
  record.status = "running";
  record.error = {
    kind: "invalid-reply",
    seat: request.seat,
    message: "The reply is not JSON.",
    at: "2026-01-31T15:30:02.000Z",
  };
  record.revision = 3;
  record.updatedAt = "2026-01-31T15:30:03.500Z";
  return record;
}

let root: string;
let store: RunStore;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "run-store-"));
  store = new RunStore(join(root, "runs"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("RunStore save and load", () => {
  it("loads a saved record deep-equal to the original", async () => {
    const record = recordWithTurn();
    await store.save(record);
    expect(await store.load(ID)).toStrictEqual(record);
  });

  it("round-trips a new record without turns", async () => {
    const record = createRunRecord(setup(), ID, NOW);
    await store.save(record);
    expect(await store.load(ID)).toStrictEqual(record);
  });

  it("writes runs/<id>/run.json and leaves no temporary file behind", async () => {
    await store.save(recordWithTurn());
    const folder = join(root, "runs", ID);
    expect(await readdir(folder)).toEqual(["run.json"]);
    const text = await readFile(join(folder, "run.json"), "utf8");
    expect(JSON.parse(text).id).toBe(ID);
  });

  it("replaces the older record with the newer one", async () => {
    const record = recordWithTurn();
    await store.save(record);
    record.status = "finished";
    record.revision = 4;
    await store.save(record);
    expect(await store.load(ID)).toStrictEqual(record);
  });

  it("throws when the run does not exist", async () => {
    await expect(store.load(ID)).rejects.toThrow(`Run "${ID}" does not exist.`);
  });
});

describe("RunStore create", () => {
  it("saves a new run and loads it deep-equal", async () => {
    const record = recordWithTurn();
    await store.create(record);
    expect(await store.load(ID)).toStrictEqual(record);
  });

  it("fails when the run folder already exists, and keeps the saved record", async () => {
    const record = recordWithTurn();
    await store.save(record);
    await expect(store.create({ ...record, revision: 9 })).rejects.toThrow(
      `Run "${ID}" already exists.`,
    );
    expect(await store.load(ID)).toStrictEqual(record);
  });

  it("removes the folder it made when the first write fails, so the id can be used again", async () => {
    // BigInt cannot be written as JSON, so the write fails before any file is made.
    const broken = { ...recordWithTurn(), revision: 1n as unknown as number };
    await expect(store.create(broken)).rejects.toThrow(/BigInt/);
    expect(existsSync(join(root, "runs", ID))).toBe(false);
    const record = recordWithTurn();
    await store.create(record);
    expect(await store.load(ID)).toStrictEqual(record);
  });

  it("rejects an invalid id before it touches the disk", async () => {
    await expect(store.create({ ...recordWithTurn(), id: "../escape" })).rejects.toThrow(
      /Invalid run id/,
    );
    expect(existsSync(join(root, "runs"))).toBe(false);
  });
});

describe("RunStore ids", () => {
  it("rejects path-like ids on load, save and delete, and writes nothing outside the folder", async () => {
    await expect(store.load("../etc")).rejects.toThrow(/Invalid run id "\.\.\/etc"/);
    await expect(store.delete("../etc")).rejects.toThrow(/Invalid run id/);
    await expect(store.save({ ...recordWithTurn(), id: "../escape" })).rejects.toThrow(
      /Invalid run id/,
    );
    await expect(store.load("")).rejects.toThrow(/Invalid run id/);
    await expect(store.load("Upper")).rejects.toThrow(/Invalid run id/);
    await expect(store.load("a".repeat(65))).rejects.toThrow(/Invalid run id/);
    expect(await readdir(root)).toEqual([]);
    expect(existsSync(join(root, "escape"))).toBe(false);
  });
});

describe("RunStore crash safety", () => {
  it("still loads the last complete record when a stale temporary file is left behind", async () => {
    const record = recordWithTurn();
    await store.save(record);
    const folder = join(root, "runs", ID);
    // A write that was cut off part way, before the rename: the complete file must win.
    await writeFile(join(folder, "run.json.0123abcd.tmp"), '{"formatVersion":1,"id":"' + ID);
    await writeFile(
      join(folder, "run.json.beefcafe.tmp"),
      JSON.stringify({ ...record, revision: 9 }),
    );
    expect(await store.load(ID)).toStrictEqual(record);
    expect(await store.list()).toHaveLength(1);
  });
});

describe("RunStore load checks", () => {
  it("rejects a record with an unknown format version with a clear error", async () => {
    await store.save(recordWithTurn());
    const file = join(root, "runs", ID, "run.json");
    const data = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, JSON.stringify({ ...data, formatVersion: 2 }));
    await expect(store.load(ID)).rejects.toThrow(
      `The record of run "${ID}" uses format version 2, but this build reads only format version 1.`,
    );
  });

  it("rejects a damaged record file", async () => {
    await mkdir(join(root, "runs", ID), { recursive: true });
    await writeFile(join(root, "runs", ID, "run.json"), "{not json");
    await expect(store.load(ID)).rejects.toThrow(/is not valid JSON/);
  });

  it("rejects a file that is not an object", async () => {
    await mkdir(join(root, "runs", ID), { recursive: true });
    await writeFile(join(root, "runs", ID, "run.json"), "[1, 2]");
    await expect(store.load(ID)).rejects.toThrow(/is not an object/);
  });

  it("rejects a record that belongs to another run", async () => {
    await store.save(recordWithTurn());
    const other = recordWithTurn("2026-01-31-1600-cd34");
    await writeFile(join(root, "runs", ID, "run.json"), JSON.stringify(other));
    await expect(store.load(ID)).rejects.toThrow(
      `The record in the folder of run "${ID}" is for run "2026-01-31-1600-cd34".`,
    );
  });
});

describe("RunStore list and delete", () => {
  it("lists summaries in id order and skips folders that are not runs", async () => {
    const later = recordWithTurn("2026-01-31-1530-zz00");
    const earlier = createRunRecord(setup(), "2026-01-30-0900-aa11", NOW);
    await store.save(later);
    await store.save(earlier);
    await mkdir(join(root, "runs", "empty-1"));
    await mkdir(join(root, "runs", "Not_A_Run"), { recursive: true });
    await writeFile(join(root, "runs", "stray.txt"), "hello");

    expect(await store.list()).toStrictEqual([
      {
        id: "2026-01-30-0900-aa11",
        createdAt: earlier.createdAt,
        updatedAt: earlier.updatedAt,
        status: "idle",
        playerNames: ["Ann", "Ben", "Cid", "Dee", "Eve"],
        phase: earlier.state.phase,
      },
      {
        id: "2026-01-31-1530-zz00",
        createdAt: later.createdAt,
        updatedAt: later.updatedAt,
        status: "running",
        playerNames: ["Ann", "Ben", "Cid", "Dee", "Eve"],
        phase: later.state.phase,
      },
    ]);
  });

  it("lists a damaged or unknown-format run as damaged and still lists the valid runs", async () => {
    const good = createRunRecord(setup(), "2026-01-30-0900-aa11", NOW);
    await store.save(good);
    const corrupt = "2026-01-31-1530-bad1";
    await mkdir(join(root, "runs", corrupt), { recursive: true });
    await writeFile(join(root, "runs", corrupt, "run.json"), "{not json");
    const future = "2026-01-31-1530-new2";
    await store.save({ ...recordWithTurn(future), formatVersion: 2 } as unknown as RunRecord);
    const shapeless = "2026-01-31-1530-odd3";
    await mkdir(join(root, "runs", shapeless), { recursive: true });
    await writeFile(
      join(root, "runs", shapeless, "run.json"),
      JSON.stringify({ formatVersion: 1, id: shapeless }),
    );

    const listed = await store.list();
    expect(listed).toStrictEqual([
      {
        id: "2026-01-30-0900-aa11",
        createdAt: good.createdAt,
        updatedAt: good.updatedAt,
        status: "idle",
        playerNames: ["Ann", "Ben", "Cid", "Dee", "Eve"],
        phase: good.state.phase,
      },
      {
        id: corrupt,
        status: "damaged",
        error: expect.stringMatching(/is not valid JSON/),
      },
      {
        id: future,
        status: "damaged",
        error: `The record of run "${future}" uses format version 2, but this build reads only format version 1.`,
      },
      {
        id: shapeless,
        status: "damaged",
        error: expect.any(String),
      },
    ]);
    expect(await store.load("2026-01-30-0900-aa11")).toStrictEqual(good);
  });

  it("lists nothing when the runs folder does not exist", async () => {
    const empty = new RunStore(join(root, "missing"));
    expect(await empty.list()).toEqual([]);
  });

  it("deletes a run, and deleting it again does nothing", async () => {
    await store.save(recordWithTurn());
    await store.delete(ID);
    await expect(store.load(ID)).rejects.toThrow(/does not exist/);
    await expect(store.delete(ID)).resolves.toBeUndefined();
  });
});

describe("RunStore folder setting", () => {
  it("uses RUNS_DIR when no folder is given", async () => {
    const previous = process.env.RUNS_DIR;
    process.env.RUNS_DIR = join(root, "env-runs");
    try {
      const fromEnv = new RunStore();
      await fromEnv.save(recordWithTurn());
      expect(existsSync(join(root, "env-runs", ID, "run.json"))).toBe(true);
    } finally {
      if (previous === undefined) {
        delete process.env.RUNS_DIR;
      } else {
        process.env.RUNS_DIR = previous;
      }
    }
  });
});

describe("createRunId", () => {
  it("makes an id from the UTC date and time and a four-character suffix", () => {
    const id = createRunId(new Date("2026-01-31T15:30:00.000Z"));
    expect(id).toMatch(/^2026-01-31-1530-[a-z0-9]{4}$/);
    expect(isRunId(id)).toBe(true);
    expect(createRunId(new Date("2026-02-01T00:05:59.000Z"))).toMatch(/^2026-02-01-0005-/);
  });

  it("gives different suffixes for ids made at the same time", () => {
    const ids = new Set(Array.from({ length: 50 }, () => createRunId(NOW)));
    expect(ids.size).toBeGreaterThan(45);
  });
});

describe("RunStore and the provider contract", () => {
  it("loads a llama.cpp record saved before the provider contract, and it validates", async () => {
    const text = await readFile(BEFORE_CHANGE_RECORD, "utf8");
    await mkdir(join(root, "runs", ID), { recursive: true });
    await writeFile(join(root, "runs", ID, "run.json"), text);

    const loaded = await store.load(ID);
    expect(validateRunSetup(loaded.setup)).toEqual([]);
    expect(loaded.setup.players[0]).toEqual({
      kind: "llm",
      name: "Ann",
      llm: {
        provider: "llamacpp",
        serverUrl: "http://localhost:33635",
        model: "gemma4-26b-a4b-qat-uncensored-mtp",
        thinking: "low",
        systemPrompt: "You play the game.",
      },
    });
    expect(loaded.status).toBe("paused");
    expect(loaded.turns[0]?.attempts[0]?.error).toBe("The reply is not JSON.");
  });
});
