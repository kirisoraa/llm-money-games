import { afterEach, describe, expect, it, vi } from "vitest";
import { type FetchFunction, type RetryDelay, send } from "./http.js";

const init = { method: "POST", body: '{"model":"test"}' } as const;
const url = "https://example.invalid/chat";
const limits = { signal: undefined, timeoutMs: 100_000 };

afterEach(() => vi.useRealTimers());

describe("HTTP retries", () => {
  it.each([429, 502, 503, 504])("retries HTTP %i with the same request", async (status) => {
    const fetch = vi
      .fn<FetchFunction>()
      .mockResolvedValueOnce(new Response("Try again later", { status }))
      .mockResolvedValueOnce(new Response("ok"));
    const delay = vi.fn<RetryDelay>(async () => {});
    await expect(send(fetch, url, init, { ...limits, delay })).resolves.toBe("ok");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]).toEqual(fetch.mock.calls[0]);
    expect(delay).toHaveBeenCalledWith(2000, expect.any(AbortSignal));
  });

  it("stops after three retries and reports the last HTTP answer", async () => {
    const fetch = vi.fn(async () => new Response("Still busy", { status: 503 }));
    const delay = vi.fn<RetryDelay>(async () => {});
    await expect(send(fetch, url, init, { ...limits, delay })).rejects.toMatchObject({
      kind: "http",
      status: 503,
      message: "The server answered HTTP 503: Still busy",
    });
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(delay.mock.calls.map((args) => args[0])).toEqual([2000, 4000, 8000]);
  });

  it.each([
    ["7", 7000],
    ["120", 60_000],
    ["Tue, 01 Dec 2026 12:00:30 GMT", 30_000],
    ["Tue, 01 Dec 2026 12:02:00 GMT", 60_000],
    ["Tue, 01 Dec 2026 11:59:50 GMT", 0],
    ["invalid", 2000],
  ])("honors Retry-After %s as %i ms", async (header, ms) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
    const fetch = vi
      .fn<FetchFunction>()
      .mockResolvedValueOnce(
        new Response("Busy", { status: 503, headers: { "Retry-After": header } }),
      )
      .mockResolvedValueOnce(new Response("ok"));
    const delay = vi.fn<RetryDelay>(async () => {});
    await expect(send(fetch, url, init, { ...limits, delay })).resolves.toBe("ok");
    expect(delay).toHaveBeenCalledExactlyOnceWith(ms, expect.any(AbortSignal));
  });

  it.each(["Daily QUOTA exceeded", "No credits left", '{"code":"insufficient_quota"}'])(
    "does not retry terminal 429: %s",
    async (body) => {
      const fetch = vi.fn(
        async () => new Response(body, { status: 429, headers: { "Retry-After": "1" } }),
      );
      const delay = vi.fn<RetryDelay>(async () => {});
      await expect(send(fetch, url, init, { ...limits, delay })).rejects.toMatchObject({
        kind: "http",
        status: 429,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(delay).not.toHaveBeenCalled();
    },
  );

  it("does not retry other HTTP errors", async () => {
    const fetch = vi.fn(async () => new Response("failure", { status: 500 }));
    const delay = vi.fn<RetryDelay>(async () => {});
    await expect(send(fetch, url, init, { ...limits, delay })).rejects.toMatchObject({
      kind: "http",
      status: 500,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(delay).not.toHaveBeenCalled();
  });

  it.each(["aborted", "timeout"])("ends a pending wait immediately on %s", async (kind) => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fetch = vi.fn(async () => new Response("Busy", { status: 429 }));
    const pending = send(fetch, url, init, { signal: controller.signal, timeoutMs: 50 });
    const result = expect(pending).rejects.toMatchObject({
      kind,
      message:
        kind === "timeout"
          ? "The call timed out while it waited to retry after HTTP 429."
          : "The call was aborted.",
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(2);
    if (kind === "aborted") {
      controller.abort();
    } else {
      await vi.advanceTimersByTimeAsync(50);
    }
    await result;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
