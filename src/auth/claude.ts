import { fetchTokenResponse, readTokenResponse } from "./tokenResponse.js";

const CLIENT_ID = atob("OWQxYzI1MGEtZTYxYi00NGQ5LTg4ZWQtNTk0NGQxOTYyZjVl");
export const CLAUDE_PORT = 53692;
export const CLAUDE_PATH = "/callback";
export const CLAUDE_PASTE_REDIRECT = "https://platform.claude.com/oauth/code/callback";

export function claudeAuthorizeUrl(
  challenge: string,
  verifier: string,
  redirectUri: string,
): string {
  const params = new URLSearchParams({
    code: "true",
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: redirectUri,
    scope:
      "org:create_api_key user:profile user:inference user:sessions:claude_code user:mcp_servers user:file_upload",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: verifier,
  });
  return `https://claude.ai/oauth/authorize?${params}`;
}

async function requestToken(fields: Record<string, string>, signal?: AbortSignal, fetcher = fetch) {
  const { response, signal: requestSignal } = await fetchTokenResponse(
    fetcher,
    "https://platform.claude.com/v1/oauth/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: CLIENT_ID, ...fields }),
      signal,
      redirect: "error",
    },
  );
  return readTokenResponse(response, Date.now(), requestSignal, 300_000);
}

export function exchangeClaude(
  code: string,
  verifier: string,
  redirectUri: string,
  signal?: AbortSignal,
  fetcher = fetch,
) {
  return requestToken(
    {
      grant_type: "authorization_code",
      code,
      state: verifier,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    },
    signal,
    fetcher,
  );
}

export function refreshClaude(refresh: string, signal?: AbortSignal, fetcher = fetch) {
  return requestToken({ grant_type: "refresh_token", refresh_token: refresh }, signal, fetcher);
}
