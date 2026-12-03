/**
 * The HTTP transport that the chat providers share (see docs/PROVIDERS.md, section 1.4). It sends a request
 * with bounded retries and returns the body text of a 2xx answer. A timeout, a caller's abort and a network failure are told apart,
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

/** A retry wait must resolve after the delay or reject when its signal aborts. */
export type RetryDelay = (ms: number, signal: AbortSignal) => Promise<void>;

const wait: RetryDelay = (ms, signal) =>
  new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = (): void => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });

const BACKOFF_MS = [2_000, 4_000, 8_000];
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

function retryAfterMs(header: string | null, fallback: number): number {
  if (header === null) {
    return fallback;
  }
  const value = header.trim();
  const ms = /^\d+$/.test(value)
    ? Number(value) * 1000
    : /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*(?:,| )/i.test(value)
      ? Date.parse(value) - Date.now()
      : NaN;
  return Number.isNaN(ms) ? fallback : Math.max(0, Math.min(ms, 60_000));
}

interface SendLimits {
  signal: AbortSignal | undefined;
  timeoutMs: number;
  delay?: RetryDelay;
  /** Whether to retry transient HTTP failures (default true). */
  retry?: boolean | ((status: number) => boolean);
  /** Removes sensitive text before an error excerpt is shortened. */
  redact?: (text: string) => string;
}

/** Returns the body text of a 2xx answer within the call timeout. */
export function send(
  fetcher: FetchFunction,
  url: string,
  init: SendInit,
  limits: SendLimits,
): Promise<string> {
  return sendStreaming(fetcher, url, init, limits, (response) => response.text());
}

/** Consumes a successful response while the transport's timeout and abort handling are active. */
export async function sendStreaming<T>(
  fetcher: FetchFunction,
  url: string,
  init: SendInit,
  limits: SendLimits,
  consume: (response: Response) => Promise<T>,
): Promise<T> {
  const { signal, timeoutMs, delay = wait, retry = true, redact = (text) => text } = limits;
  if (signal?.aborted === true) {
    throw new ProviderError("aborted", "The call was aborted before it started.");
  }

  const controller = new AbortController();
  let timedOut = false;
  let retryingStatus: number | undefined;
  const timer = setTimeout(() => {
    if (!controller.signal.aborted) {
      timedOut = true;
      controller.abort();
    }
  }, timeoutMs);
  const forwardAbort = (): void => controller.abort();
  signal?.addEventListener("abort", forwardAbort, { once: true });

  const classify = (error: unknown): ProviderError => {
    if (error instanceof ProviderError) {
      return error;
    }
    if (timedOut) {
      const message =
        retryingStatus === undefined
          ? `The server did not answer within ${timeoutMs} ms.`
          : `The call timed out while it waited to retry after HTTP ${retryingStatus}.`;
      return new ProviderError("timeout", message);
    }
    if (signal?.aborted === true) {
      return new ProviderError("aborted", "The call was aborted.");
    }
    return new ProviderError(
      "unreachable",
      `The server could not be reached: ${redact(detail(error))}`,
    );
  };

  try {
    const headers: Record<string, string> = { Accept: "application/json", ...init.headers };
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    for (let attempt = 0; ; attempt++) {
      controller.signal.throwIfAborted();
      const response = await fetcher(url, {
        method: init.method,
        headers,
        body: init.body,
        signal: controller.signal,
      });
      if (response.ok) {
        const result = await consume(response);
        controller.signal.throwIfAborted();
        return result;
      }
      const text = await response.text();
      controller.signal.throwIfAborted();
      const fallback = BACKOFF_MS[attempt];
      const exhausted = response.status === 429 && /quota|credits?|insufficient/i.test(text);
      if (
        !(typeof retry === "function" ? retry(response.status) : retry) ||
        fallback === undefined ||
        !RETRYABLE_STATUS.has(response.status) ||
        exhausted
      ) {
        throw new ProviderError(
          "http",
          `The server answered HTTP ${response.status}${bodyNote(redact(text))}`,
          response.status,
        );
      }
      retryingStatus = response.status;
      await delay(retryAfterMs(response.headers.get("Retry-After"), fallback), controller.signal);
      controller.signal.throwIfAborted();
      retryingStatus = undefined;
    }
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
