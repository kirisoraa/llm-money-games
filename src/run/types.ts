/**
 * The run record: the saved state of one run (see docs/ARCHITECTURE.md, section 3). A record holds the
 * setup of the run (who plays each seat and the settings), the engine state, the turn records and the
 * run status. This file holds the types, the setup check and the creation of a new record. It does no
 * I/O.
 */

import {
  type BalanceVisibility,
  type DiscussionLimits,
  DEFAULT_LIMITS,
  DEFAULT_RULES,
  type GameConfig,
  type GameState,
  type PendingRequest,
  type Seat,
  type TurnReply,
  createConfig,
  createGame,
  isSeat,
  validateConfig,
} from "../engine/index.js";
import { normaliseServerUrl } from "../players/llm/llamacpp.js";
import type { ChatMessage } from "../players/llm/messages.js";
import type { ThinkingLevel } from "../players/llm/provider.js";
import type { MockStrategy } from "../players/mock.js";

/** The run ids that the store accepts: lowercase letters, digits and hyphens, 1 to 64 characters. */
export const RUN_ID_PATTERN = /^[a-z0-9-]{1,64}$/;

/** True when the text is a valid run id. Ids are also used as folder names, so this blocks traversal. */
export function isRunId(id: unknown): id is string {
  return typeof id === "string" && RUN_ID_PATTERN.test(id);
}

/** Who plays one seat. An `llm` seat asks a model server for each reply. */
export type PlayerSetup =
  | {
      kind: "llm";
      name: string;
      llm: {
        provider: "llamacpp";
        serverUrl: string;
        model: string;
        thinking: ThinkingLevel;
        systemPrompt: string;
      };
    }
  | { kind: "human"; name: string }
  | { kind: "mock"; name: string; strategy: MockStrategy };

/** What the viewer of the run sees: everything as a spectator, or one seat's view. */
export type ViewMode = { kind: "spectator" } | { kind: "player"; seat: Seat };

/** The setup of one run. The players are listed in seat order, Seat 1 first. */
export interface RunSetup {
  players: PlayerSetup[];
  limits: DiscussionLimits;
  maxRetries: number | null;
  seed: string;
  viewMode: ViewMode;
  balanceVisibility: BalanceVisibility;
}

/**
 * One try at a reply, from a model, a human or a mock player. `failure` tells why the try did not give
 * an accepted reply: `provider` when the call failed, `invalid` when the reply failed the parse or the
 * engine check, and null when the reply was accepted. Only `invalid` tries count against maxRetries.
 */
export interface AttemptRecord {
  startedAt: string;
  finishedAt: string;
  source: "llm" | "human" | "mock";
  messages: ChatMessage[] | null;
  rawOutput: string;
  reasoning: string | null;
  error: string | null;
  failure: "provider" | "invalid" | null;
  durationMs: number | null;
}

/** One turn of the run: the request, every attempt at a reply, and the reply the engine accepted. */
export interface TurnRecord {
  index: number;
  seat: Seat;
  step: number;
  logCursor: number;
  request: PendingRequest;
  requestText: string | null;
  attempts: AttemptRecord[];
  accepted: TurnReply | null;
  acceptedText: string | null;
  /**
   * The index in `attempts` where the current retry budget starts. A manual retry after an invalid reply
   * starts a new budget, and it must survive a restart, so it is saved. Missing means 0 (see controller.ts).
   */
  budgetStart?: number;
}

export type RunStatus =
  "idle" | "running" | "waiting-human" | "paused" | "error" | "finished" | "stopped";

/**
 * The last error of the run. `invalid-reply` is a reply the engine rejected and the retries ran out;
 * `provider` a failed call; `internal` an exception in the run loop, such as a failed save.
 */
export interface RunError {
  kind: "invalid-reply" | "provider" | "internal";
  seat: Seat;
  message: string;
  at: string;
}

/** The saved record of one run. `formatVersion` is checked when the record is loaded. */
export interface RunRecord {
  formatVersion: 1;
  id: string;
  createdAt: string;
  updatedAt: string;
  setup: RunSetup;
  state: GameState;
  turns: TurnRecord[];
  status: RunStatus;
  error: RunError | null;
  revision: number;
}

const THINKING_LEVELS: readonly ThinkingLevel[] = ["default", "off", "low", "medium", "high"];
const MOCK_STRATEGIES: readonly MockStrategy[] = ["random", "cooperative", "greedy"];
const VIEW_KINDS: readonly string[] = ["spectator", "player"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(n: unknown): boolean {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}

/** True when the address works as a server URL after the provider's normalisation. */
function isServerUrl(raw: string): boolean {
  try {
    const { protocol } = new URL(normaliseServerUrl(raw));
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

function llmErrors(seat: string, llm: unknown): string[] {
  if (!isRecord(llm)) {
    return [`${seat} needs LLM settings.`];
  }
  const errors: string[] = [];
  if (llm.provider !== "llamacpp") {
    errors.push(`${seat} has an unknown LLM provider.`);
  }
  if (typeof llm.serverUrl !== "string" || !isServerUrl(llm.serverUrl)) {
    errors.push(`${seat} needs a valid server URL, such as http://localhost:33635.`);
  }
  if (typeof llm.model !== "string" || llm.model.trim() === "") {
    errors.push(`${seat} needs a model id.`);
  }
  if (!(THINKING_LEVELS as readonly unknown[]).includes(llm.thinking)) {
    errors.push(`${seat} has an unknown thinking level.`);
  }
  if (typeof llm.systemPrompt !== "string") {
    errors.push(`${seat} needs a system prompt.`);
  }
  return errors;
}

/**
 * Checks a run setup and returns readable errors. An empty array means the setup is valid. The
 * seats, names, limits and balance visibility are checked by the engine's validateConfig, so the
 * same rules apply here. The checks on the players, the seed, maxRetries and the view mode are
 * added on top. The input may come from an untrusted client, so a value that is not an object gives
 * an error in the list instead of a throw.
 */
export function validateRunSetup(setup: RunSetup): string[] {
  if (!isRecord(setup)) {
    return ["The run setup must be an object."];
  }
  if (!Array.isArray(setup.players)) {
    return ["The players must be a list."];
  }
  const errors: string[] = [];
  const playerNames: string[] = [];
  setup.players.forEach((player, index) => {
    const seat = `Seat ${index + 1}`;
    const record: Record<string, unknown> = isRecord(player) ? player : {};
    if (typeof record.name !== "string") {
      errors.push(`${seat} needs a text name.`);
    }
    playerNames.push(typeof record.name === "string" ? record.name : "");
    switch (record.kind) {
      case "human":
        break;
      case "mock":
        if (!(MOCK_STRATEGIES as readonly unknown[]).includes(record.strategy)) {
          errors.push(`${seat} has an unknown mock strategy.`);
        }
        break;
      case "llm":
        errors.push(...llmErrors(seat, record.llm));
        break;
      default:
        errors.push(`${seat} has an unknown player kind.`);
    }
  });

  if (typeof setup.seed !== "string" || setup.seed.trim() === "") {
    errors.push("The seed must not be empty.");
  }
  if (!isRecord(setup.limits)) {
    errors.push("The limits must be an object.");
  }
  if (setup.maxRetries !== null && !isNonNegativeInteger(setup.maxRetries)) {
    errors.push("maxRetries must be null (no limit) or a non-negative whole number.");
  }

  const view: unknown = setup.viewMode;
  if (!isRecord(view) || !VIEW_KINDS.includes(String(view.kind))) {
    errors.push('viewMode must be "spectator" or a player view.');
  } else if (view.kind === "player" && !isSeat(view.seat)) {
    errors.push("A player view must name a seat from 1 to 5.");
  }

  // The engine check runs on the same names, limits and visibility, with the default rules.
  const config: GameConfig = {
    seed: typeof setup.seed === "string" ? setup.seed : "",
    playerNames,
    limits: isRecord(setup.limits) ? setup.limits : DEFAULT_LIMITS,
    balanceVisibility: setup.balanceVisibility,
    rules: DEFAULT_RULES,
  };
  errors.push(...validateConfig(config));
  return errors;
}

/**
 * Creates the record of a new run that is waiting to start: the engine config comes from the setup,
 * the game starts through createGame, and the record holds a copy of the setup. The creation time
 * is `now`. Throws an Error that lists the problems when the setup or the id is invalid.
 */
export function createRunRecord(setup: RunSetup, id: string, now: Date): RunRecord {
  if (!isRunId(id)) {
    throw new Error(`Invalid run id "${String(id)}".`);
  }
  const errors = validateRunSetup(setup);
  if (errors.length > 0) {
    throw new Error(`The run setup is invalid:\n- ${errors.join("\n- ")}`);
  }
  const config = createConfig({
    seed: setup.seed,
    playerNames: setup.players.map((player) => player.name),
    limits: setup.limits,
    balanceVisibility: setup.balanceVisibility,
  });
  const state = createGame(config);
  const createdAt = now.toISOString();
  return {
    formatVersion: 1,
    id,
    createdAt,
    updatedAt: createdAt,
    setup: structuredClone(setup),
    state,
    turns: [],
    status: "idle",
    error: null,
    revision: 0,
  };
}
