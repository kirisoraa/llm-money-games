/**
 * Typed calls to the run server's HTTP API (see src/server/app.ts). Each call resolves to the parsed JSON of
 * the response, or rejects with an ApiError that carries the status and the server's readable message. Only
 * type imports come from the engine and the run layer, so no server code reaches the browser.
 */

import { type Seat, seatFromNumber, seatNumber } from "../engine/seats.js";
import type { DiscussionLimits, TurnReply } from "../engine/types.js";
import type { RunView } from "../run/projection.js";
import type { ModelInfo } from "../players/llm/provider.js";
import type { ProviderCatalogEntry, ProviderId } from "../players/llm/settings.js";
import type { RunSummary } from "../run/store.js";
import type { RunRecord, RunSetup, RunStatus, ViewMode } from "../run/types.js";

/** A failed call. Status 0 means that the server could not be reached. */
export class ApiError extends Error {
  readonly status: number;
  readonly kind: string | null;

  constructor(status: number, message: string, kind: string | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.kind = kind;
  }
}

/** The defaults that the server offers for a new setup. */
export interface Defaults {
  DEFAULT_SYSTEM_PROMPT: string;
  DEFAULT_LIMITS: DiscussionLimits;
}

/** The control actions of the control route. */
export type ControlAction = "start" | "pause" | "resume" | "retry" | "stop";

export interface ControlResult {
  id: string;
  status: RunStatus;
  revision: number;
}

export interface TurnResult {
  ok: true;
  status: RunStatus;
  revision: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The readable message of an error body: `error` text, or the list of problems in `errors`. */
function messageFrom(body: unknown, status: number): string {
  if (isRecord(body)) {
    if (typeof body.error === "string") {
      return body.error;
    }
    if (Array.isArray(body.errors)) {
      const problems = body.errors.filter((item): item is string => typeof item === "string");
      if (problems.length > 0) {
        return problems.join(" ");
      }
    }
  }
  return `The server answered with status ${status}.`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { Accept: "application/json", ...init.headers },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(0, "The server could not be reached.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const kind = isRecord(body) && typeof body.kind === "string" ? body.kind : null;
    throw new ApiError(response.status, messageFrom(body, response.status), kind);
  }
  return body as T;
}

function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

/** The path of one run. The id is encoded, so it can never change the path. */
export function runPath(id: string): string {
  return `/api/runs/${encodeURIComponent(id)}`;
}

/** The view query value for a view mode: `spectator`, or `seat-1` to `seat-5`. */
export function viewQuery(view: ViewMode): string {
  return view.kind === "spectator" ? "spectator" : `seat-${seatNumber(view.seat)}`;
}

/** The view mode of a view query value, or null for anything that is not one (including null and undefined). */
export function parseViewQuery(text: string | null | undefined): ViewMode | null {
  if (text === "spectator") {
    return { kind: "spectator" };
  }
  const match = /^seat-([1-5])$/.exec(text ?? "");
  const seat = match?.[1] === undefined ? null : seatFromNumber(Number(match[1]));
  return seat === null ? null : { kind: "player", seat };
}

export function getHealth(): Promise<{ status: string }> {
  return request("/api/health");
}

export function getDefaults(): Promise<Defaults> {
  return request("/api/defaults");
}

export type ProviderListing = ProviderCatalogEntry & { status: { ready: boolean; detail: string } };

export function getProviders(): Promise<{ providers: ProviderListing[] }> {
  return request("/api/providers");
}

export function listRuns(): Promise<{ runs: RunSummary[] }> {
  return request("/api/runs");
}

export function createRun(setup: RunSetup): Promise<{ id: string }> {
  return postJson("/api/runs", { setup });
}

/** One run as the given view shows it. Without a view, the server uses the view of the run's setup. */
export function getRun(id: string, view?: ViewMode): Promise<RunView> {
  const query = view === undefined ? "" : `?view=${viewQuery(view)}`;
  return request(`${runPath(id)}${query}`);
}

export function controlRun(id: string, action: ControlAction): Promise<ControlResult> {
  return postJson(`${runPath(id)}/control`, { action });
}

/** Sends a human reply for a seat. The seat is 0-based here, and the server takes the 1-based number. */
export function submitTurn(id: string, seat: Seat, reply: TurnReply): Promise<TurnResult> {
  return postJson(`${runPath(id)}/turns`, { seat: seatNumber(seat), reply });
}

/**
 * The spectator export of a run: the whole record, with every secret of the run. It is for the spectator
 * only. The server also sends it as a file download, and exportUrl gives that URL.
 */
export function exportRun(id: string): Promise<RunRecord & { exportedAt: string }> {
  return request(`${runPath(id)}/export`);
}

export function exportUrl(id: string): string {
  return `${runPath(id)}/export`;
}

/** The URL of the server-sent events stream of a run. */
export function eventsUrl(id: string): string {
  return `${runPath(id)}/events`;
}

/** The models that a provider offers. The server address is sent for a provider that needs one. */
export async function listModels(
  provider: ProviderId,
  serverUrl: string | undefined,
  signal?: AbortSignal,
): Promise<ModelInfo[]> {
  const body = await postJson<{ models: ModelInfo[] }>(
    "/api/llm/models",
    { provider, serverUrl },
    signal,
  );
  return body.models;
}
export type SubscriptionVendor = "codex" | "claude";
export type SignInMode = "browser" | "paste";
export type SubscriptionStatus = {
  signedIn: boolean;
  expires: number | null;
  error: string | null;
};
export type SignInFlow = { flowId: string; url: string; mode: SignInMode };
export type SignInStatus =
  | { state: "pending"; notice: string | null }
  | { state: "done" }
  | { state: "error"; error: string };

export function getSubscriptionStatus(
  signal?: AbortSignal,
): Promise<Record<SubscriptionVendor, SubscriptionStatus>> {
  return request("/api/auth/status", { signal });
}

export function startSignIn(vendor: SubscriptionVendor, mode: SignInMode): Promise<SignInFlow> {
  return postJson(`/api/auth/${vendor}/start`, { mode });
}

export function getSignInStatus(flowId: string, signal?: AbortSignal): Promise<SignInStatus> {
  return request(`/api/auth/flows/${encodeURIComponent(flowId)}`, { signal });
}

export function completeSignIn(
  vendor: SubscriptionVendor,
  flowId: string,
  input: string,
): Promise<{ ok: true }> {
  return postJson(`/api/auth/${vendor}/complete`, { flowId, input });
}

export function cancelSignIn(vendor: SubscriptionVendor, flowId: string): Promise<{ ok: true }> {
  return postJson(`/api/auth/${vendor}/cancel`, { flowId });
}

export function signOut(vendor: SubscriptionVendor): Promise<{ ok: true }> {
  return postJson(`/api/auth/${vendor}/sign-out`, {});
}
