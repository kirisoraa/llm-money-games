export class TokenHttpError extends Error {
  constructor(readonly status: number) {
    super(`OAuth token request failed (HTTP ${status}).`);
  }
}

/** Never include response bodies in errors: even malformed responses can contain tokens. */
export async function readTokenResponse(response: Response, now: number, skew = 0) {
  if (!response.ok) throw new TokenHttpError(response.status);
  const data: unknown = await response.json().catch(() => null);
  if (data && typeof data === "object") {
    const { access_token, refresh_token, expires_in } = data as Record<string, unknown>;
    if (
      typeof access_token === "string" &&
      access_token &&
      typeof refresh_token === "string" &&
      refresh_token &&
      typeof expires_in === "number"
    ) {
      const expires = now + expires_in * 1000 - skew;
      if (Number.isFinite(expires))
        return { access: access_token, refresh: refresh_token, expires };
    }
  }
  throw new Error("Invalid OAuth token response.");
}
