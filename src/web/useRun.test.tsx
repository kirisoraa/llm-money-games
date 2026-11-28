import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunView } from "../run/projection.js";
import type { ViewMode } from "../run/types.js";
import { BACKOFF_MAX_MS, BACKOFF_START_MS, nextBackoff, useRun } from "./useRun.js";

/** A stand-in for EventSource, which jsdom does not have. Tests fire its events by hand. */
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  private readonly listeners = new Map<string, (() => void)[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
  }

  fire(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }
}

function runView(status: RunView["status"], revision: number): RunView {
  return { id: "abc", status, revision } as unknown as RunView;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("nextBackoff", () => {
  it("doubles the delay up to the maximum", () => {
    expect(nextBackoff(BACKOFF_START_MS)).toBe(BACKOFF_START_MS * 2);
    expect(nextBackoff(BACKOFF_MAX_MS)).toBe(BACKOFF_MAX_MS);
    expect(nextBackoff(BACKOFF_MAX_MS - 1)).toBe(BACKOFF_MAX_MS);
  });
});

describe("useRun", () => {
  let fetchMock: ReturnType<typeof vi.fn<(url: string) => Promise<Response>>>;

  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    fetchMock = vi.fn<(url: string) => Promise<Response>>();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("loads nothing without a run id", () => {
    const { result } = renderHook(() => useRun(null));
    expect(result.current).toEqual({ run: null, loading: false, error: null });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it("loads the run, then reloads it on every update of the stream", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(runView("idle", 1)));
    const { result } = renderHook(() => useRun("abc"));
    expect(result.current.loading).toBe(true);

    await act(async () => {});
    expect(result.current).toEqual({ run: runView("idle", 1), loading: false, error: null });
    expect(FakeEventSource.instances[0]?.url).toBe("/api/runs/abc/events");

    fetchMock.mockResolvedValueOnce(jsonResponse(runView("running", 2)));
    await act(async () => {
      FakeEventSource.instances[0]?.fire("update");
    });
    expect(result.current.run).toEqual(runView("running", 2));
  });

  it("reconnects after a lost stream, with the first delay, and reloads the run", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async () => jsonResponse(runView("running", 3)));
    const { result } = renderHook(() => useRun("abc"));
    await act(async () => {});
    await act(async () => {
      FakeEventSource.instances[0]?.fire("open");
    });

    await act(async () => {
      FakeEventSource.instances[0]?.fire("error");
    });
    expect(FakeEventSource.instances[0]?.closed).toBe(true);
    expect(result.current.error).toBe("The live connection was lost. Trying again.");
    expect(result.current.run).toEqual(runView("running", 3));

    await act(async () => {
      vi.advanceTimersByTime(BACKOFF_START_MS);
    });
    expect(FakeEventSource.instances).toHaveLength(2);

    const callsBefore = fetchMock.mock.calls.length;
    await act(async () => {
      FakeEventSource.instances[1]?.fire("open");
    });
    await act(async () => {});
    expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore);
    expect(result.current.error).toBeNull();
  });

  it("stops the stream when the run does not exist", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Run "abc" does not exist.' }, 404));
    const { result } = renderHook(() => useRun("abc"));
    await act(async () => {});

    expect(result.current).toEqual({
      run: null,
      loading: false,
      error: 'Run "abc" does not exist.',
    });
    expect(FakeEventSource.instances[0]?.closed).toBe(true);
  });

  it("keeps the last run and shows the error when a reload fails", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(runView("idle", 1)));
    const { result } = renderHook(() => useRun("abc"));
    await act(async () => {});

    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => {
      FakeEventSource.instances[0]?.fire("update");
    });
    expect(result.current.run).toEqual(runView("idle", 1));
    expect(result.current.error).toBe("The server could not be reached.");
  });

  it("asks for the chosen view, and keeps the last run on screen until the new view loads", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(runView("running", 1)));
    const { result, rerender } = renderHook(
      ({ view }: { view: ViewMode | null }) => useRun("abc", view),
      { initialProps: { view: null as ViewMode | null } },
    );
    await act(async () => {});
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe("/api/runs/abc");

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ ...runView("running", 2), view: { kind: "player", seat: 1 } }),
    );
    rerender({ view: { kind: "player", seat: 1 } });
    expect(result.current.run).toEqual(runView("running", 1));
    expect(result.current.loading).toBe(true);

    await act(async () => {});
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe("/api/runs/abc?view=seat-2");
    expect(result.current.run?.revision).toBe(2);
    expect(result.current.loading).toBe(false);
  });

  it("does not show the run of another id while the new id loads", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(runView("idle", 1)));
    const { result, rerender } = renderHook(({ id }: { id: string }) => useRun(id), {
      initialProps: { id: "abc" },
    });
    await act(async () => {});
    expect(result.current.run).toEqual(runView("idle", 1));

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Run "xyz" does not exist.' }, 404));
    rerender({ id: "xyz" });
    expect(result.current).toEqual({ run: null, loading: true, error: null });

    await act(async () => {});
    expect(result.current).toEqual({
      run: null,
      loading: false,
      error: 'Run "xyz" does not exist.',
    });
  });

  it("closes the stream when unmounted", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(runView("idle", 1)));
    const { unmount } = renderHook(() => useRun("abc"));
    await act(async () => {});
    unmount();
    expect(FakeEventSource.instances[0]?.closed).toBe(true);
  });
});
