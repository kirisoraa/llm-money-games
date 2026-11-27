/**
 * The provider-neutral contract of an LLM chat provider (see docs/PROVIDERS.md). A provider sends the
 * messages of one seat to a model server and returns the text of the reply, with the reasoning when
 * the server sends it. The contract names no server, so another provider could implement it later.
 * This file holds only types and the error class. It does no I/O.
 */

import type { ChatMessage } from "./messages.js";

/**
 * How much the model may think before it replies. `default` sends no thinking fields, so the server
 * decides. The other levels map to the request fields in llamacpp.ts and in docs/PROVIDERS.md.
 */
export type ThinkingLevel = "default" | "off" | "low" | "medium" | "high";

/** One chat request to a provider. */
export interface LlmRequest {
  serverUrl: string;
  model: string;
  thinking: ThinkingLevel;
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

/**
 * The ways a provider call can fail:
 * - `unreachable`: the server could not be reached, such as a refused connection or a DNS failure.
 * - `http`: the server answered with a status that is not 2xx.
 * - `timeout`: the call ran longer than its time limit.
 * - `aborted`: the caller cancelled the call through its signal.
 * - `bad-response`: the server answered 2xx, but the body is not the shape the provider expects.
 */
export type ProviderErrorKind = "unreachable" | "http" | "timeout" | "aborted" | "bad-response";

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

/** A chat provider. Its id names the provider in the run record and the UI. */
export interface LlmProvider {
  id: "llamacpp";
  chat(req: LlmRequest): Promise<LlmResult>;
  /** The model ids that the server lists, in the order the server gives them. */
  listModels(serverUrl: string, signal?: AbortSignal): Promise<string[]>;
}
