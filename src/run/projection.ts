/**
 * The run projections (see docs/ARCHITECTURE.md, section 4). A projection is the part of one run that one
 * viewer may see: the spectator sees everything, and a seat sees its own view of the game. The projection
 * changes no record and does no I/O. Every value it returns is a copy, so changing it never changes the
 * stored record.
 *
 * Before the end of the run, a player view hides the other seats' secrets. That covers the game (the
 * engine's own player view), the turn records of the other seats (their replies, reasoning and errors),
 * the system prompts of the other seats, the run seed (the seed fixes every random draw and every mock
 * player's choice, so it would reveal the hidden parts of the game) and the message of another seat's
 * error. When the run is finished, a player view shows everything except the setup redactions.
 */

import {
  type FinalResult,
  type PlayerView,
  type Seat,
  type Viewer,
  getFinalResults,
  getPlayerView,
} from "../engine/index.js";
import type { ThinkingLevel } from "../players/llm/provider.js";
import type { MockStrategy } from "../players/mock.js";
import type {
  PlayerSetup,
  RunError,
  RunRecord,
  RunSetup,
  RunStatus,
  TurnRecord,
  ViewMode,
} from "./types.js";

/** The message that replaces the text of another seat's error in a player view. */
export const HIDDEN_ERROR_MESSAGE = "Hidden from this view.";

/** One player's setup as one viewer may see it. A system prompt is null when it is hidden. */
export type PlayerSetupView =
  | {
      kind: "llm";
      name: string;
      llm: {
        provider: "llamacpp";
        serverUrl: string;
        model: string;
        thinking: ThinkingLevel;
        systemPrompt: string | null;
      };
    }
  | { kind: "human"; name: string }
  | { kind: "mock"; name: string; strategy: MockStrategy };

/** The setup of a run as one viewer may see it. The seed is null when it is hidden. */
export interface RunSetupView extends Omit<RunSetup, "players" | "seed"> {
  players: PlayerSetupView[];
  seed: string | null;
}

/** One turn as one viewer may see it. It is the stored turn record, copied. */
export type TurnView = TurnRecord;

/** Everything one viewer may see of one run. */
export interface RunView {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: RunStatus;
  error: RunError | null;
  revision: number;
  setup: RunSetupView;
  view: ViewMode;
  game: PlayerView;
  turns: TurnView[];
  /** The seat that must reply now, or null when nobody is asked. Visible to everyone. */
  activeSeat: Seat | null;
  /** The final results, once the run has finished. Null before that. */
  results: FinalResult[] | null;
}

/** The viewer of a view mode: the spectator, or the seat of a player view. */
function viewerOf(view: ViewMode): Viewer {
  return view.kind === "spectator" ? "spectator" : view.seat;
}

/** A player's setup for one viewer. Only the seat's own system prompt is shown to a player. */
function playerSetupView(player: PlayerSetup, showPrompt: boolean): PlayerSetupView {
  if (player.kind !== "llm") {
    return player;
  }
  return {
    ...player,
    llm: { ...player.llm, systemPrompt: showPrompt ? player.llm.systemPrompt : null },
  };
}

/** The run setup as one viewer may see it. `setup` must already be a copy. */
function setupView(setup: RunSetup, viewer: Viewer): RunSetupView {
  const spectator = viewer === "spectator";
  return {
    limits: setup.limits,
    maxRetries: setup.maxRetries,
    seed: spectator ? setup.seed : null,
    viewMode: setup.viewMode,
    balanceVisibility: setup.balanceVisibility,
    players: setup.players.map((player, index) =>
      playerSetupView(player, spectator || index === viewer),
    ),
  };
}

/**
 * The turns as one viewer may see them. A player sees only the turns of its own seat before the end, and
 * every turn once the run is finished. The spectator sees every turn.
 */
function turnsView(turns: TurnRecord[], viewer: Viewer, finished: boolean): TurnView[] {
  if (viewer === "spectator" || finished) {
    return turns;
  }
  return turns.filter((turn) => turn.seat === viewer);
}

/**
 * The error as one viewer may see it. The seat and the kind are shown to everyone. The message is shown
 * to the spectator, to the seat of the error and to every viewer once the run is finished.
 */
function errorView(error: RunError | null, viewer: Viewer, finished: boolean): RunError | null {
  if (error === null || viewer === "spectator" || finished || error.seat === viewer) {
    return error;
  }
  return { kind: error.kind, seat: error.seat, message: HIDDEN_ERROR_MESSAGE, at: error.at };
}

/**
 * The view of one run for one viewer. A player view names the seat whose view it shows, and the
 * spectator view shows everything. Throws a RangeError when the seat is not a seat from 1 to 5.
 */
export function projectRun(record: RunRecord, view: ViewMode): RunView {
  const copy = structuredClone(record);
  const viewer = viewerOf(view);
  const finished = copy.state.finished;
  const game = getPlayerView(copy.state, viewer);
  return {
    id: copy.id,
    createdAt: copy.createdAt,
    updatedAt: copy.updatedAt,
    status: copy.status,
    error: errorView(copy.error, viewer, finished),
    revision: copy.revision,
    setup: setupView(copy.setup, viewer),
    view: structuredClone(view),
    game,
    turns: turnsView(copy.turns, viewer, finished),
    activeSeat: game.pendingSeat,
    results: finished ? getFinalResults(copy.state) : null,
  };
}

/**
 * The full record for a JSON export, with the time of the export. It holds every secret of the run, so
 * only the spectator may be given it. Nothing is hidden here.
 */
export function exportRun(
  record: RunRecord,
  now: Date = new Date(),
): RunRecord & { exportedAt: string } {
  return { ...structuredClone(record), exportedAt: now.toISOString() };
}
