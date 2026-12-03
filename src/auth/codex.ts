import { chatgptAccountId } from "./jwt.js";
import { fetchTokenResponse, readTokenResponse } from "./tokenResponse.js";

const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
export const CODEX_PORT = 1455;
export const CODEX_PATH = "/auth/callback";
const REDIRECT_URI = `http://localhost:${CODEX_PORT}${CODEX_PATH}`;

export function codexAuthorizeUrl(
  challenge: string,
  state: string,
  redirectUri = REDIRECT_URI,
): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    scope: "openid profile email offline_access",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    id_token_add_organizations: "true",
    codex_cli_simplified_flow: "true",
    originator: "llm_money_games",
  });
  return `https://auth.openai.com/oauth/authorize?${params}`;
}

async function requestToken(fields: Record<string, string>, signal?: AbortSignal, fetcher = fetch) {
  const { response, signal: requestSignal } = await fetchTokenResponse(
    fetcher,
    "https://auth.openai.com/oauth/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: CLIENT_ID, ...fields }),
      signal,
      redirect: "error",
    },
  );
  const credential = await readTokenResponse(response, Date.now(), requestSignal);
  const accountId = chatgptAccountId(credential.access);
  if (!accountId) throw new Error("Codex token is missing the ChatGPT account ID.");
  return { ...credential, accountId };
}

export function exchangeCodex(
  code: string,
  verifier: string,
  signal?: AbortSignal,
  fetcher = fetch,
  redirectUri = REDIRECT_URI,
) {
  return requestToken(
    {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    },
    signal,
    fetcher,
  );
}

export function refreshCodex(refresh: string, signal?: AbortSignal, fetcher = fetch) {
  return requestToken({ grant_type: "refresh_token", refresh_token: refresh }, signal, fetcher);
}
