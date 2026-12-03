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

const codex = { access: "old", refresh: "refresh", expires: 1000, accountId: "account" };
const claude = { access: "other", refresh: "other-refresh", expires: 2000 };
const renewed = { ...codex, access: "new", refresh: "rotated", expires: 90_000 };
const signedOut = { signedIn: false, expires: null };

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
      codex: { signedIn: true, expires: codex.expires },
      claude: { signedIn: true, expires: claude.expires },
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

  it.each(["{not JSON", '{"version":1,"codex":{"access":"secret"}}'])(
    "reports a damaged file as signed out and preserves it until save (%s)",
    async (damaged) => {
      const report = vi.spyOn(console, "error").mockImplementation(() => {});
      mkdirSync(dirname(path));
      writeFileSync(path, damaged);
      expect(store.status()).toEqual({ codex: signedOut, claude: signedOut });
      expect(report).toHaveBeenCalledWith(expect.stringContaining("auth file is damaged"));
      const refresh = vi.fn(async () => renewed);
      await expect(store.accessToken("codex", refresh, 0)).rejects.toMatchObject({ kind: "auth" });
      expect(refresh).not.toHaveBeenCalled();
      store.remove("codex");
      expect(readFileSync(path, "utf8")).toBe(damaged);
      store.save("codex", codex);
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
    expect(refresh).toHaveBeenCalledExactlyOnceWith("rotated", signal);
  });

  it("shares a single refresh between parallel expired-token calls and persists the rotation", async () => {
    store.save("codex", codex);
    const pending = pendingRefresh();
    const refresh = vi.fn(() => pending.promise);
    const first = store.accessToken("codex", refresh, 2000);
    const second = store.accessToken("codex", refresh, 2000);
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledExactlyOnceWith("refresh", undefined);
    pending.resolve(renewed);
    await expect(Promise.all([first, second])).resolves.toEqual([
      { accessToken: "new", accountId: "account" },
      { accessToken: "new", accountId: "account" },
    ]);
    expect(new AuthStore(path).read("codex")).toEqual(renewed);
  });

  it("preserves credentials on failure, reports an auth error, and allows retry", async () => {
    store.save("claude", claude);
    const before = readFileSync(path, "utf8");
    const failure = vi.fn(async () => {
      throw new Error("private cause");
    });
    const attempt = store.accessToken("claude", failure, 2000);
    await expect(attempt).rejects.toBeInstanceOf(ProviderError);
    await expect(attempt).rejects.toMatchObject({
      kind: "auth",
      message: "The claude sign-in expired. Sign in again in the Setup tab.",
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
});
