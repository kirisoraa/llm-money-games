import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LIMITS } from "../engine/config.js";
import type { ViewMode } from "../run/types.js";
import {
  ApiError,
  controlRun,
  createRun,
  eventsUrl,
  exportRun,
  exportUrl,
  getDefaults,
  getRun,
  listModels,
  listRuns,
  parseViewQuery,
  runPath,
  submitTurn,
  viewQuery,
} from "./api.js";

type FetchMock = ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function lastCall(fetchMock: FetchMock): { url: string; init: RequestInit } {
  const call = fetchMock.mock.calls.at(-1);
  if (call === undefined) {
    throw new Error("fetch was not called");
  }
  return { url: call[0], init: call[1] ?? {} };
}

describe("api", () => {
  let fetchMock: FetchMock;

  beforeEach(() => {
    fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds the paths of a run, with the id encoded", () => {
    expect(runPath("2026-01-31-1530-abcd")).toBe("/api/runs/2026-01-31-1530-abcd");
    expect(runPath("a/b")).toBe("/api/runs/a%2Fb");
    expect(eventsUrl("abc")).toBe("/api/runs/abc/events");
    expect(exportUrl("abc")).toBe("/api/runs/abc/export");
  });

  it("names the view for the query: spectator, or seat-1 to seat-5 from a 0-based seat", () => {
    expect(viewQuery({ kind: "spectator" })).toBe("spectator");
    expect(viewQuery({ kind: "player", seat: 0 })).toBe("seat-1");
    expect(viewQuery({ kind: "player", seat: 4 })).toBe("seat-5");
  });

  it("reads a view query back into a view mode, and refuses anything else", () => {
    expect(parseViewQuery("spectator")).toEqual({ kind: "spectator" });
    expect(parseViewQuery("seat-1")).toEqual({ kind: "player", seat: 0 });
    expect(parseViewQuery("seat-5")).toEqual({ kind: "player", seat: 4 });
    for (const text of ["seat-0", "seat-6", "seat-02", "Spectator", "", null, undefined]) {
      expect(parseViewQuery(text)).toBeNull();
    }
    const views: ViewMode[] = [{ kind: "spectator" }, { kind: "player", seat: 2 }];
    for (const view of views) {
      expect(parseViewQuery(viewQuery(view))).toEqual(view);
    }
  });

  it("gets a run for a view and sends the view query", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ id: "abc" }));
    await expect(getRun("abc", { kind: "player", seat: 2 })).resolves.toEqual({ id: "abc" });
    const { url, init } = lastCall(fetchMock);
    expect(url).toBe("/api/runs/abc?view=seat-3");
    expect(init.method).toBeUndefined();
    expect(new Headers(init.headers).get("Accept")).toBe("application/json");
  });

  it("gets a run without a view query when none is given", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ id: "abc" }));
    await getRun("abc");
    expect(lastCall(fetchMock).url).toBe("/api/runs/abc");
  });

  it("posts JSON for a setup, a control action and a human reply", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ id: "abc", ok: true }, 201));

    await createRun({ players: [], limits: DEFAULT_LIMITS } as never);
    let call = lastCall(fetchMock);
    expect(call.url).toBe("/api/runs");
    expect(call.init.method).toBe("POST");
    expect(new Headers(call.init.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(call.init.body))).toEqual({
      setup: { players: [], limits: DEFAULT_LIMITS },
    });

    await controlRun("abc", "pause");
    call = lastCall(fetchMock);
    expect(call.url).toBe("/api/runs/abc/control");
    expect(JSON.parse(String(call.init.body))).toEqual({ action: "pause" });

    await submitTurn("abc", 0, { message: "hello" });
    call = lastCall(fetchMock);
    expect(call.url).toBe("/api/runs/abc/turns");
    expect(JSON.parse(String(call.init.body))).toEqual({ seat: 1, reply: { message: "hello" } });
  });

  it("gets the spectator export as JSON", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ id: "abc", exportedAt: "now" }));
    await expect(exportRun("abc")).resolves.toMatchObject({ id: "abc", exportedAt: "now" });
    expect(lastCall(fetchMock).url).toBe("/api/runs/abc/export");
  });

  it("gets the defaults and the run list", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ DEFAULT_SYSTEM_PROMPT: "prompt", DEFAULT_LIMITS: DEFAULT_LIMITS }),
    );
    await expect(getDefaults()).resolves.toMatchObject({ DEFAULT_SYSTEM_PROMPT: "prompt" });
    fetchMock.mockResolvedValueOnce(jsonResponse({ runs: [] }));
    await expect(listRuns()).resolves.toEqual({ runs: [] });
    expect(lastCall(fetchMock).url).toBe("/api/runs");
  });

  it("returns the models of a model list, and sends the provider and the address", async () => {
    const models = [
      { id: "a", label: "a", free: null },
      { id: "b", label: "b", free: null },
    ];
    fetchMock.mockImplementation(async () => jsonResponse({ models }));
    await expect(listModels("llamacpp", "http://localhost:33635")).resolves.toEqual(models);
    expect(lastCall(fetchMock).url).toBe("/api/llm/models");
    expect(JSON.parse(String(lastCall(fetchMock).init.body))).toEqual({
      provider: "llamacpp",
      serverUrl: "http://localhost:33635",
    });
  });

  it("turns an error body into an ApiError with the server's message", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ error: "Run is running." }, 409));
    const error: unknown = await getRun("abc").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, message: "Run is running.", kind: null });
  });

  it("joins a list of problems into one message", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ errors: ["Seat 1 needs a name.", "Seed"] }, 400),
    );
    await expect(createRun({} as never)).rejects.toMatchObject({
      status: 400,
      message: "Seat 1 needs a name. Seed",
    });
  });

  it("keeps the kind of a model server failure", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: "The model server did not answer in time.", kind: "timeout" }, 504),
    );
    await expect(listModels("llamacpp", "http://x")).rejects.toMatchObject({
      status: 504,
      kind: "timeout",
    });
  });

  it("gives a generic message when the answer is not JSON", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 500 }));
    await expect(getRun("abc")).rejects.toMatchObject({
      status: 500,
      message: "The server answered with status 500.",
    });
  });

  it("reports an unreachable server with status 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(listRuns()).rejects.toMatchObject({
      status: 0,
      message: "The server could not be reached.",
    });
  });

  it("passes an abort through unchanged", async () => {
    const abort = new DOMException("The request was aborted.", "AbortError");
    fetchMock.mockRejectedValue(abort);
    await expect(listModels("llamacpp", "http://x")).rejects.toBe(abort);
  });
});
