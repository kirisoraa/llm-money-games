import * as fs from "node:fs";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderError } from "../players/llm/provider.js";
import { AuthStore } from "./store.js";

vi.mock(import("node:fs"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, fsyncSync: vi.fn(actual.fsyncSync) };
});

const codex = { access: "old", refresh: "refresh", expires: 1000, accountId: "account" };
const claude = { access: "other", refresh: "other-refresh", expires: 2000 };
const renewed = { ...codex, access: "new", refresh: "rotated", expires: 90_000 };
const signedOut = { signedIn: false, expires: null, error: null };

function pendingRefresh() {
  let resolve!: (credential: typeof renewed) => void;
  const promise = new Promise<typeof renewed>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

let root: string;
let path: string;
let store: AuthStore;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "llm-auth-test-"));
  path = join(root, "config", "auth.json");
  store = new AuthStore(path);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(fs.fsyncSync).mockReset();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("AuthStore", () => {
  it("round trips both vendors and removes only the selected vendor", () => {
    expect(store.status()).toEqual({ codex: signedOut, claude: signedOut });
    expect(existsSync(path)).toBe(false);
    store.save("codex", codex);
    store.save("claude", claude);
    const reopened = new AuthStore(path);
    expect(reopened.read("codex")).toEqual(codex);
    expect(reopened.read("claude")).toEqual(claude);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ version: 1, codex, claude });
    expect(reopened.status()).toEqual({
      codex: { signedIn: true, expires: codex.expires, error: null },
      claude: { signedIn: true, expires: claude.expires, error: null },
    });
    reopened.remove("codex");
    expect(store.read("codex")).toBeNull();
    expect(store.read("claude")).toEqual(claude);
  });

  it.skipIf(process.platform === "win32")(
    "creates a 0700 directory and 0600 auth file, including after replacement",
    () => {
      store.save("codex", codex);
      expect(statSync(dirname(path)).mode & 0o777).toBe(0o700);
      expect(statSync(path).mode & 0o777).toBe(0o600);
      store.save("claude", claude);
      expect(statSync(path).mode & 0o777).toBe(0o600);
    },
  );

  it("uses the configured auth path before the XDG default", () => {
    vi.stubEnv("XDG_CONFIG_HOME", root);
    vi.stubEnv("LLM_MONEY_GAMES_AUTH_FILE", path);
    new AuthStore().save("codex", codex);
    expect(store.read("codex")).toEqual(codex);
    vi.stubEnv("LLM_MONEY_GAMES_AUTH_FILE", undefined);
    new AuthStore().save("claude", claude);
    expect(new AuthStore(join(root, "llm-money-games", "auth.json")).read("claude")).toEqual(
      claude,
    );
  });

  it("reports damage for both vendors, logs only once across stores, and preserves the file until save", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    mkdirSync(dirname(path));
    const status = { ...signedOut, error: expect.stringContaining("auth file is damaged") };
    for (const damaged of ["{not JSON", '{"version":1,"codex":{"access":"secret"}}']) {
      writeFileSync(path, damaged);
      expect(store.status()).toEqual({ codex: status, claude: status });
      expect(new AuthStore(path).status()).toEqual({ codex: status, claude: status });
      const refresh = vi.fn(async () => renewed);
      await expect(store.accessToken("codex", refresh, 0)).rejects.toMatchObject({ kind: "auth" });
      expect(refresh).not.toHaveBeenCalled();
      store.remove("codex");
      expect(readFileSync(path, "utf8")).toBe(damaged);
    }
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("auth file is damaged"));
    store.save("codex", codex);
    expect(store.read("codex")).toEqual(codex);
    expect(store.status().codex.error).toBeNull();
  });

  it.skipIf(process.platform === "win32")(
    "flushes the directory after rename on a best-effort basis",
    async () => {
      const { fsyncSync: originalSync } = await vi.importActual<typeof fs>("node:fs");
      const directorySync = vi.fn();
      vi.mocked(fs.fsyncSync).mockImplementation((fd) => {
        if (fs.fstatSync(fd).isDirectory()) {
          directorySync(JSON.parse(readFileSync(path, "utf8")));
          throw new Error("directory sync unavailable");
        }
        originalSync(fd);
      });
      store.save("codex", codex);
      expect(directorySync).toHaveBeenCalledExactlyOnceWith({ version: 1, codex });
      expect(store.read("codex")).toEqual(codex);
    },
  );

  it("reuses a token with over 60 seconds left but refreshes at exactly 60 seconds", async () => {
    store.save("codex", renewed);
    const refresh = vi.fn(async () => ({ ...renewed, access: "next" }));
    await expect(store.accessToken("codex", refresh, 29_999)).resolves.toEqual({
      accessToken: "new",
      accountId: "account",
    });
    expect(refresh).not.toHaveBeenCalled();
    const { signal } = new AbortController();
    await expect(store.accessToken("codex", refresh, 30_000, signal)).resolves.toEqual({
      accessToken: "next",
      accountId: "account",
    });
    expect(refresh).toHaveBeenCalledExactlyOnceWith("rotated", expect.any(AbortSignal));
    expect(refresh.mock.calls[0]).not.toContain(signal);
  });

  it("shares a single refresh between parallel expired-token calls and persists the rotation", async () => {
    store.save("codex", codex);
    const pending = pendingRefresh();
    const refresh = vi.fn(() => pending.promise);
    const first = store.accessToken("codex", refresh, 2000);
    const second = store.accessToken("codex", refresh, 2000);
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledExactlyOnceWith("refresh", expect.any(AbortSignal));
    pending.resolve(renewed);
    await expect(Promise.all([first, second])).resolves.toEqual([
      { accessToken: "new", accountId: "account" },
      { accessToken: "new", accountId: "account" },
    ]);
    expect(new AuthStore(path).read("codex")).toEqual(renewed);
  });

  it("preserves credentials on failure, reports a retryable error, and allows retry", async () => {
    store.save("claude", claude);
    const before = readFileSync(path, "utf8");
    const failure = vi.fn(async () => {
      throw new Error("private cause");
    });
    const attempt = store.accessToken("claude", failure, 2000);
    await expect(attempt).rejects.toBeInstanceOf(ProviderError);
    await expect(attempt).rejects.toMatchObject({
      kind: "unreachable",
      message: "Could not refresh the Claude sign-in. Try again.",
    });
    expect(readFileSync(path, "utf8")).toBe(before);
    await expect(store.accessToken("claude", async () => claude, 2000)).resolves.toEqual({
      accessToken: "other",
      accountId: null,
    });
  });

  it("does not restore credentials after sign-out during refresh", async () => {
    store.save("codex", codex);
    const pending = pendingRefresh();
    const attempt = store.accessToken("codex", () => pending.promise, 2000);
    await Promise.resolve();
    store.remove("codex");
    pending.resolve(renewed);
    await expect(attempt).rejects.toMatchObject({ kind: "auth" });
    expect(store.read("codex")).toBeNull();
  });

  it("lets either caller abort without cancelling the shared refresh", async () => {
    store.save("codex", codex);
    const pending = pendingRefresh();
    const first = new AbortController();
    const second = new AbortController();
    const refresh = vi.fn<(refresh: string, signal?: AbortSignal) => typeof pending.promise>(
      () => pending.promise,
    );
    const one = store.accessToken("codex", refresh, 2000, first.signal);
    const two = store.accessToken("codex", refresh, 2000, second.signal);
    const survivor = store.accessToken("codex", refresh, 2000);
    first.abort();
    second.abort();
    await expect(Promise.allSettled([one, two])).resolves.toMatchObject([
      { status: "rejected", reason: { kind: "aborted" } },
      { status: "rejected", reason: { kind: "aborted" } },
    ]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.calls[0]?.[1]?.aborted).toBe(false);
    pending.resolve(renewed);
    await expect(survivor).resolves.toMatchObject({ accessToken: "new" });
  });

  it("times out the shared refresh even if the refresher ignores its signal", async () => {
    store.save("codex", codex);
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    const pending = pendingRefresh();
    const attempt = store.accessToken("codex", () => pending.promise, 2000);
    expect(timeout).toHaveBeenCalledExactlyOnceWith(30_000);
    deadline.abort();
    await expect(attempt).rejects.toMatchObject({
      kind: "timeout",
      message: expect.stringContaining("Try again"),
    });
    pending.resolve(renewed);
    expect(store.read("codex")).toEqual(codex);
  });

  it("gives waiting callers the newer explicit save without overwriting it", async () => {
    store.save("codex", codex);
    const pending = pendingRefresh();
    const first = store.accessToken("codex", () => pending.promise, 2000);
    const second = store.accessToken("codex", () => pending.promise, 2000);
    await Promise.resolve();
    const saved = { ...renewed, access: "explicit" };
    store.save("codex", saved);
    pending.resolve(renewed);
    await expect(Promise.all([first, second])).resolves.toEqual([
      { accessToken: "explicit", accountId: "account" },
      { accessToken: "explicit", accountId: "account" },
    ]);
    expect(store.read("codex")).toEqual(saved);
  });
});
