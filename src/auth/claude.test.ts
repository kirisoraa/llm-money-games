import { expect, it, vi } from "vitest";
import {
  CLAUDE_PASTE_REDIRECT,
  claudeAuthorizeUrl,
  exchangeClaude,
  refreshClaude,
} from "./claude.js";

const client_id = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";

it.each(["http://localhost:53692/callback", "https://platform.claude.com/oauth/code/callback"])(
  "builds a Claude authorize URL for %s",
  (redirect_uri) => {
    const url = new URL(claudeAuthorizeUrl("challenge", "verifier", redirect_uri));
    expect(url.origin + url.pathname).toBe("https://claude.ai/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id,
      redirect_uri,
      code: "true",
      response_type: "code",
      state: "verifier",
      scope:
        "org:create_api_key user:profile user:inference user:sessions:claude_code user:mcp_servers user:file_upload",
      code_challenge: "challenge",
      code_challenge_method: "S256",
    });
  },
);

it("exchanges and refreshes JSON tokens with an expiry buffer", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ access_token: "access", refresh_token: "new", expires_in: 900 }),
  );
  const before = Date.now();
  const credential = await exchangeClaude(
    "code",
    "verifier",
    CLAUDE_PASTE_REDIRECT,
    undefined,
    fetcher,
  );
  expect(credential).toMatchObject({ access: "access", refresh: "new" });
  expect(credential.expires).toBeGreaterThanOrEqual(before + 600_000);
  expect(credential.expires).toBeLessThanOrEqual(Date.now() + 600_000);
  await expect(refreshClaude("old", undefined, fetcher)).resolves.toMatchObject({ refresh: "new" });
  const expected = [
    {
      client_id,
      redirect_uri: CLAUDE_PASTE_REDIRECT,
      grant_type: "authorization_code",
      code: "code",
      state: "verifier",
      code_verifier: "verifier",
    },
    { client_id, grant_type: "refresh_token", refresh_token: "old" },
  ];
  expect(fetcher).toHaveBeenCalledTimes(2);
  fetcher.mock.calls.forEach(([url, init], i) => {
    expect(url).toBe("https://platform.claude.com/v1/oauth/token");
    expect(init).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" } });
    expect(JSON.parse(init?.body as string)).toEqual(expected[i]);
  });
});
