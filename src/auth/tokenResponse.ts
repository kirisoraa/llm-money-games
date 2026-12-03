export class TokenHttpError extends Error {
  constructor(readonly status: number) {
    super(`OAuth token request failed (HTTP ${status}).`);
  }
}

export const SIGN_IN_UNAVAILABLE = "The sign-in server could not be reached. Try again.";

export class TokenUnavailableError extends Error {}

function transportFailure(error: unknown, signal?: AbortSignal): TokenUnavailableError {
  const timedOut = [signal?.reason, error].some(
    (value) => value instanceof Error && value.name === "TimeoutError",
  );
  // Never copy raw fetch errors: injected fetchers and remote servers may include secrets.
  return new TokenUnavailableError(
    timedOut
      ? "OAuth token request timed out."
      : "OAuth token request failed at the network layer.",
  );
}

export async function fetchTokenResponse(fetcher: typeof fetch, url: string, init: RequestInit) {
  const timeout = AbortSignal.timeout(30_000);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  try {
    return { response: await fetcher(url, { ...init, signal }), signal };
  } catch (error) {
    throw transportFailure(error, signal);
  }
}

/** Never include response bodies in errors: even malformed responses can contain tokens. */
export async function readTokenResponse(
  response: Response,
  now: number,
  signal: AbortSignal,
  skew = 0,
) {
  if (response.status >= 500)
    throw new TokenUnavailableError(`OAuth token request failed (HTTP ${response.status}).`);
  if (!response.ok) throw new TokenHttpError(response.status);
  const data: unknown = await response.json().catch((error: unknown) => {
    if (error instanceof SyntaxError) return null;
    throw transportFailure(error, signal);
  });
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
