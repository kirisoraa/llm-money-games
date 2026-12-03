import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuthStore } from "../auth/store.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderError } from "../players/llm/provider.js";
import { createEnvCredentials } from "./credentials.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("createEnvCredentials apiKey", () => {
  it("returns the trimmed value of a set variable", () => {
    const credentials = createEnvCredentials({ FAKE_TEST_API_KEY: "  sk-test-1  " });
    expect(credentials.apiKey("FAKE_TEST_API_KEY")).toBe("sk-test-1");
  });

  it("returns null for a variable that is unset, empty or only spaces", () => {
    const credentials = createEnvCredentials({ FAKE_TEST_EMPTY: "", FAKE_TEST_BLANK: " \t " });
    expect(credentials.apiKey("FAKE_TEST_UNSET")).toBeNull();
    expect(credentials.apiKey("FAKE_TEST_EMPTY")).toBeNull();
    expect(credentials.apiKey("FAKE_TEST_BLANK")).toBeNull();
  });

  it("sees a key that is set after the source was made", () => {
    const env: NodeJS.ProcessEnv = {};
    const credentials = createEnvCredentials(env);
    expect(credentials.apiKey("FAKE_TEST_API_KEY")).toBeNull();
    env.FAKE_TEST_API_KEY = "sk-later";
    expect(credentials.apiKey("FAKE_TEST_API_KEY")).toBe("sk-later");
  });

  it("reads process.env when no environment is given", () => {
    vi.stubEnv("FAKE_TEST_API_KEY", "sk-from-process");
    expect(createEnvCredentials().apiKey("FAKE_TEST_API_KEY")).toBe("sk-from-process");
  });
});

describe("createEnvCredentials subscriptionToken", () => {
  let dir: string;
  let store: AuthStore;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "server-credentials-"));
    store = new AuthStore(join(dir, "auth.json"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("refuses with an auth error that names the vendor, until sign-in exists", async () => {
    const credentials = createEnvCredentials({}, store);
    for (const vendor of ["codex", "claude"] as const) {
      const error = await credentials.subscriptionToken(vendor).then(
        () => null,
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(ProviderError);
      expect((error as ProviderError).kind).toBe("auth");
      expect((error as ProviderError).message).toBe(
        `Sign in to ${vendor === "codex" ? "Codex" : "Claude"} in the Setup tab first.`,
      );
    }
  });

  it("refreshes each vendor through its token endpoint and returns the appropriate account ID", async () => {
    const payload = Buffer.from(
      JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "account" } }),
    ).toString("base64url");
    const codexToken = `a.${payload}.b`;
    const fetcher = vi.fn<typeof fetch>(async (url, options) => {
      const codex = String(url) === "https://auth.openai.com/oauth/token";
      expect(String(url)).toBe(
        codex
          ? "https://auth.openai.com/oauth/token"
          : "https://platform.claude.com/v1/oauth/token",
      );
      expect(String(options?.body)).toContain(
        codex ? "refresh_token=codex-old" : '"refresh_token":"claude-old"',
      );
      return Response.json({
        access_token: codex ? codexToken : "claude-new",
        refresh_token: "rotated",
        expires_in: 3600,
      });
    });
    store.save("codex", { access: "old", refresh: "codex-old", expires: 0, accountId: "old" });
    store.save("claude", { access: "old", refresh: "claude-old", expires: 0 });
    const credentials = createEnvCredentials({}, store, fetcher);
    await expect(credentials.subscriptionToken("codex")).resolves.toEqual({
      accessToken: codexToken,
      accountId: "account",
    });
    await expect(credentials.subscriptionToken("claude")).resolves.toEqual({
      accessToken: "claude-new",
      accountId: null,
    });
    await expect(credentials.subscriptionToken("claude")).resolves.toEqual({
      accessToken: "claude-new",
      accountId: null,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    [400, "auth"],
    [401, "auth"],
    [403, "unreachable"],
    [503, "unreachable"],
  ])("classifies token endpoint HTTP %s as %s without exposing its body", async (status, kind) => {
    store.save("claude", { access: "old", refresh: "claude-old", expires: 0 });
    const credentials = createEnvCredentials(
      {},
      store,
      async () => new Response("private", { status }),
    );
    await expect(credentials.subscriptionToken("claude")).rejects.toMatchObject({
      kind,
      message: expect.not.stringContaining("private"),
    });
  });
});
