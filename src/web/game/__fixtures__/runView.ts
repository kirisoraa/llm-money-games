/**
 * Builds typed run projections for the game view tests. The web layer may import only types from the run layer, so
 * the tests build the projection by hand, with the same shape that RunView has. Every value is plain data.
 */

import type { Cents } from "../../../engine/money.js";
import type { Seat } from "../../../engine/seats.js";
import type {
  Audience,
  BalanceVisibility,
  DiscussionState,
  GameId,
  LogBody,
  LogEntry,
  Phase,
  PendingRequest,
} from "../../../engine/types.js";
import type { PlayerSetupView, RunView } from "../../../run/projection.js";
import type {
  AttemptRecord,
  RunError,
  RunStatus,
  TurnRecord,
  ViewMode,
} from "../../../run/types.js";

export const NAMES = ["Ann", "Ben", "Cid", "Dee", "Eve"];

export function llmPlayer(name: string, model = "fixture-model"): PlayerSetupView {
  return {
    kind: "llm",
    name,
    llm: {
      provider: "llamacpp",
      serverUrl: "http://localhost:33635",
      model,
      thinking: "default",
      systemPrompt: null,
    },
  };
}

export function humanPlayer(name: string): PlayerSetupView {
  return { kind: "human", name };
}

export function mockPlayer(name: string): PlayerSetupView {
  return { kind: "mock", name, strategy: "random" };
}

/** A log entry. The id is the place in the log. */
export function entry(
  id: number,
  game: GameId,
  body: LogBody,
  options: { round?: number | null; audience?: Audience } = {},
): LogEntry {
  return {
    id,
    game,
    round: options.round === undefined ? 1 : options.round,
    audience: options.audience ?? { kind: "public" },
    body,
  };
}

function requestFor(seat: Seat, game: GameId, round: number | null): PendingRequest {
  return {
    seat,
    game,
    round,
    context: "pre-choice",
    allow: {
      message: true,
      submit: null,
      gifts: false,
      medalGifts: false,
      done: true,
      draftSplit: false,
      proposal: false,
      takeCar: false,
    },
    turnsUsed: 0,
    turnLimit: 10,
  };
}

/**
 * A turn record. Each entry of `reasoning` is one attempt, and null means an attempt without reasoning. The turn
 * starts at `cursor`, the log length when the turn was asked. `failures` is indexed by attempt.
 */
export function turn(options: {
  index: number;
  seat: Seat;
  game: GameId;
  cursor: number;
  round?: number | null;
  reasoning?: (string | null)[];
  failures?: AttemptRecord["failure"][];
}): TurnRecord {
  const round = options.round === undefined ? 1 : options.round;
  const attempts = (options.reasoning ?? []).map((reasoning, index) => ({
    startedAt: "2026-01-31T15:00:00.000Z",
    finishedAt: "2026-01-31T15:00:01.000Z",
    source: "llm" as const,
    messages: null,
    rawOutput: "",
    reasoning,
    error: null,
    failure: options.failures?.[index] ?? null,
    durationMs: 1000,
  }));
  return {
    index: options.index,
    seat: options.seat,
    step: options.index,
    logCursor: options.cursor,
    request: requestFor(options.seat, options.game, round),
    requestText: null,
    attempts,
    accepted: null,
    acceptedText: null,
  };
}

export function discussion(options: Partial<DiscussionState> = {}): DiscussionState {
  return {
    kind: "pre-choice",
    participants: [0, 1, 2, 3, 4],
    deciders: [0, 1, 2, 3, 4],
    finished: [],
    turnsUsed: 0,
    turnLimit: 10,
    cursor: 0,
    forced: false,
    ...options,
  };
}

export interface RunOptions {
  status?: RunStatus;
  view?: ViewMode;
  activeSeat?: Seat | null;
  phase?: Phase;
  finished?: boolean;
  log?: LogEntry[];
  /** The pending request that the viewer may see, or null. Its seat is also the seat that must reply. */
  pending?: PendingRequest | null;
  turns?: TurnRecord[];
  players?: PlayerSetupView[];
  balances?: (Cents | null)[];
  medals?: number[];
  /** Whether every player's balance is public. Private keeps the other seats' money hidden. */
  balanceVisibility?: BalanceVisibility;
  game3Stacks?: (Cents | null)[] | null;
  briefcase?: Cents;
  briefcaseHolder?: Seat | null;
  error?: RunError | null;
  updatedAt?: string;
}

/** A run projection. Without options it is a running Game 1 at the first round, spectator view, five players. */
export function runOf(options: RunOptions = {}): RunView {
  const status = options.status ?? "running";
  const phase: Phase = options.phase ?? {
    game: "game1",
    round: 1,
    discussion: discussion(),
  };
  const players = options.players ?? [
    llmPlayer("Ann"),
    llmPlayer("Ben"),
    mockPlayer("Cid"),
    humanPlayer("Dee"),
    mockPlayer("Eve"),
  ];
  const holder = options.briefcaseHolder ?? null;
  return {
    id: "fixture-run",
    createdAt: "2026-01-31T15:00:00.000Z",
    updatedAt: options.updatedAt ?? "2026-01-31T15:00:00.000Z",
    status,
    error: options.error ?? null,
    revision: 1,
    setup: {
      limits: { preChoice: 10, postRound: 10, market: 15, negotiation: 15 },
      maxRetries: 2,
      seed: "seed",
      viewMode: { kind: "spectator" },
      balanceVisibility: options.balanceVisibility ?? "private",
      players,
    },
    view: options.view ?? { kind: "spectator" },
    game: {
      viewer: options.view?.kind === "player" ? options.view.seat : "spectator",
      names: NAMES,
      medals: options.medals ?? [0, 0, 0, 0, 0],
      balances: options.balances ?? [100000, 20000, 30000, 40000, 50000],
      game3Stacks: options.game3Stacks ?? null,
      briefcase: options.briefcase ?? 500000,
      phase,
      finished: options.finished ?? false,
      log: options.log ?? [],
      games: {
        game1: [],
        game2: [],
        game3: null,
        game4: [],
        briefcaseAward:
          holder === null
            ? null
            : {
                holder,
                medals: [0, 0, 0, 0, 0],
                tiedOnMedals: [],
                tiedOnMoney: [],
                usedDraw: false,
              },
        game5: null,
      },
      pending: options.pending ?? null,
      pendingSeat: options.pending?.seat ?? options.activeSeat ?? null,
    },
    turns: options.turns ?? [],
    activeSeat: options.activeSeat ?? null,
    results: null,
  };
}
