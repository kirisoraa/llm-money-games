/**
 * The provider-neutral contract of an LLM chat provider (see docs/PROVIDERS.md). A provider sends the
 * messages of one seat to a model server and returns the text of the reply, with the reasoning when
 * the server sends it. The contract names no server: each provider reads its own settings from the
 * `LlmSettings` of the request (settings.ts) and reads its credentials through a `CredentialSource`.
 * This file holds only types and the error class. It does no I/O.
 */

import type { ChatMessage } from "./messages.js";
import type { LlmSettings, ProviderId } from "./settings.js";

/**
 * How much the model may think before it replies. `default` sends no thinking fields, so the server
 * decides. The other levels map to the request fields in llamacpp.ts and in docs/PROVIDERS.md.
 */
export type ThinkingLevel = "default" | "off" | "low" | "medium" | "high";

/** One chat request to a provider. */
export interface LlmRequest {
  /** The settings of the seat, as the setup saved them. Each provider reads the fields it knows. */
  settings: LlmSettings;
  messages: ChatMessage[];
  /** The JSON Schema that the reply must match (see schema.ts). */
  jsonSchema: object;
  signal?: AbortSignal;
  /** The time limit of the call in milliseconds. The provider's default applies when it is missing. */
  timeoutMs?: number;
}

/** The token counts of one call, when the server reports them. */
export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
}

/** The result of one chat call. */
export interface LlmResult {
  /** The text of the reply. It is not parsed here: parse.ts checks it against the request. */
  content: string;
  /** The reasoning text, or null when the server sent none. */
  reasoning: string | null;
  finishReason: string | null;
  usage: LlmUsage | null;
  durationMs: number;
}

/** One model that a provider lists. `free` is null when the provider does not say whether it is free. */
export interface ModelInfo {
  id: string;
  label: string;
  free: boolean | null;
}

/** What a model list is asked for. A provider that needs a server address reads `serverUrl`. */
export interface ModelQuery {
  serverUrl?: string;
}

/**
 * The ways a provider call can fail:
 * - `unreachable`: the server could not be reached, such as a refused connection or a DNS failure.
 * - `http`: the server answered with a status that is not 2xx.
 * - `timeout`: the call ran longer than its time limit.
 * - `aborted`: the caller cancelled the call through its signal.
 * - `bad-response`: the server answered 2xx, but the body is not the shape the provider expects.
 * - `auth`: the call cannot be made because a credential is missing: no key in the environment, no
 *   sign-in, or a token that could not be refreshed.
 */
export type ProviderErrorKind =
  "unreachable" | "http" | "timeout" | "aborted" | "bad-response" | "auth";

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  /** The HTTP status for an `http` error, otherwise undefined. */
  readonly status: number | undefined;

  constructor(kind: ProviderErrorKind, message: string, status?: number) {
    super(message);
    this.name = "ProviderError";
    this.kind = kind;
    this.status = status;
  }
}

/**
 * Where a provider gets its credentials. The providers ask for them here and never read the
 * environment themselves. `apiKey` returns null when the variable is not set. `subscriptionToken`
 * rejects with a ProviderError of kind `auth` when sign-in is missing or expired. Transient refresh
 * failures and cancellation use their own error kinds.
 */
export interface CredentialSource {
  apiKey(envVar: string): string | null;
  subscriptionToken(
    vendor: "codex" | "claude",
    signal?: AbortSignal,
  ): Promise<{ accessToken: string; accountId: string | null }>;
}

/** A chat provider. Its id names the provider in the setup, the run record and the UI. */
export interface LlmProvider {
  id: ProviderId;
  chat(req: LlmRequest): Promise<LlmResult>;
  /** The models that the provider lists, in the order it gives them. */
  listModels(query: ModelQuery, signal?: AbortSignal): Promise<ModelInfo[]>;
}

/** The providers that the server can use, by id. `get` returns null for an id without a provider. */
export interface ProviderRegistry {
  get(id: ProviderId): LlmProvider | null;
}
