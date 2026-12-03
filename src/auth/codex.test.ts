import { expect, it, vi } from "vitest";
import { codexAuthorizeUrl, exchangeCodex, refreshCodex } from "./codex.js";

const client_id = "app_EMoamEEZ73f0CkXaXp7hrann";
const redirect_uri = "http://localhost:1455/auth/callback";

it("builds the Codex authorize URL", () => {
  const url = new URL(codexAuthorizeUrl("challenge", "state"));
  expect(url.origin + url.pathname).toBe("https://auth.openai.com/oauth/authorize");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id,
    redirect_uri,
    response_type: "code",
    scope: "openid profile email offline_access",
    code_challenge: "challenge",
    code_challenge_method: "S256",
    state: "state",
    id_token_add_organizations: "true",
    codex_cli_simplified_flow: "true",
    originator: "llm_money_games",
  });
});

it("exchanges and refreshes form tokens, extracting the account ID", async () => {
  const payload = Buffer.from(
    JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "account" } }),
  ).toString("base64url");
  const access = `header.${payload}.signature`;
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ access_token: access, refresh_token: "new", expires_in: 900 }),
  );
  const before = Date.now();
  const credential = await exchangeCodex("code", "verifier", undefined, fetcher);
  expect(credential).toMatchObject({ access, refresh: "new", accountId: "account" });
  expect(credential.expires).toBeGreaterThanOrEqual(before + 900_000);
  expect(credential.expires).toBeLessThanOrEqual(Date.now() + 900_000);
  await expect(refreshCodex("old", undefined, fetcher)).resolves.toMatchObject({
    accountId: "account",
    refresh: "new",
  });
  const expected = [
    {
      client_id,
      redirect_uri,
      grant_type: "authorization_code",
      code: "code",
      code_verifier: "verifier",
    },
    { client_id, grant_type: "refresh_token", refresh_token: "old" },
  ];
  expect(fetcher).toHaveBeenCalledTimes(2);
  fetcher.mock.calls.forEach(([url, init], i) => {
    expect(url).toBe("https://auth.openai.com/oauth/token");
    expect(init).toMatchObject({
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual(expected[i]);
  });
  fetcher.mockResolvedValueOnce(
    Response.json({ access_token: "no-account", refresh_token: "new", expires_in: 900 }),
  );
  await expect(refreshCodex("old", undefined, fetcher)).rejects.toThrow("account ID");
});
