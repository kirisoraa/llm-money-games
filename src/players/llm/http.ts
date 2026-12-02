/**
 * The HTTP transport that the chat providers share (see docs/PROVIDERS.md, section 1.4). It sends one request
 * and returns the body text of a 2xx answer. A timeout, a caller's abort and a network failure are told apart,
 * and every other failure throws a ProviderError. It also holds the small readers of JSON bodies that the
 * providers share. It knows no provider's fields, and it never logs a body or a header.
 */

import { type LlmUsage, ProviderError } from "./provider.js";

/** The fetch function a provider calls. The default is the global one, looked up at each call. */
export type FetchFunction = typeof fetch;

/** The time limit of one call when the request gives none: 600 seconds. */
export const DEFAULT_TIMEOUT_MS = 600_000;

/** The longest body excerpt that an `http` error message carries. */
const EXCERPT_LENGTH = 300;

/** The time limit of a call: the requested one, or the default. Throws a RangeError for a value that is not positive. */
export function timeoutLimit(requested: number | undefined): number {
  const timeoutMs = requested ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError(`timeoutMs must be a positive number, got ${timeoutMs}.`);
  }
  return timeoutMs;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function badResponse(message: string): never {
  throw new ProviderError("bad-response", message);
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return badResponse("The server's body is not valid JSON.");
  }
}

/** The start of a failed answer's body as one short line, for an error message. */
export function bodyNote(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat === "") {
    return " with no body";
  }
  const cut = flat.length > EXCERPT_LENGTH ? `${flat.slice(0, EXCERPT_LENGTH)}...` : flat;
  return `: ${cut}`;
}

export function detail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One request: its method, its extra headers, and its JSON body text when it has one. */
export interface SendInit {
  method: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
}

/**
 * Sends one request and returns the body text of a 2xx answer. A timeout, a caller's abort and a network failure
 * are told apart, so each has its own error kind. Every other failure throws a ProviderError.
 */
export async function send(
  fetcher: FetchFunction,
  url: string,
  init: SendInit,
  limits: { signal: AbortSignal | undefined; timeoutMs: number },
): Promise<string> {
  const { signal, timeoutMs } = limits;
  if (signal?.aborted === true) {
    throw new ProviderError("aborted", "The call was aborted before it started.");
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = (): void => controller.abort();
  signal?.addEventListener("abort", forwardAbort, { once: true });

  const classify = (error: unknown): ProviderError => {
    if (error instanceof ProviderError) {
      return error;
    }
    if (timedOut) {
      return new ProviderError("timeout", `The server did not answer within ${timeoutMs} ms.`);
    }
    if (signal?.aborted === true) {
      return new ProviderError("aborted", "The call was aborted.");
    }
    return new ProviderError("unreachable", `The server could not be reached: ${detail(error)}`);
  };

  try {
    const headers: Record<string, string> = { Accept: "application/json", ...init.headers };
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    const response = await fetcher(url, {
      method: init.method,
      headers,
      body: init.body,
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new ProviderError(
        "http",
        `The server answered HTTP ${response.status}${bodyNote(text)}`,
        response.status,
      );
    }
    return text;
  } catch (error) {
    throw classify(error);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }
}

/** The usage counts, or null when the server sends none in the usual form. */
export function readUsage(value: unknown): LlmUsage | null {
  if (!isRecord(value)) {
    return null;
  }
  const { prompt_tokens: promptTokens, completion_tokens: completionTokens } = value;
  if (typeof promptTokens !== "number" || typeof completionTokens !== "number") {
    return null;
  }
  return { promptTokens, completionTokens };
}
