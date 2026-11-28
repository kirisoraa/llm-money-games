/**
 * The helpers that the round-based panels share (see game2/model.ts and game3/model.ts): the status of a round, the log
 * entry that tells the reveal of a round, and the spectator's mark on a cell. Nothing here touches the DOM. The input is
 * always a projection (RunView), so every value is already what the viewer may see.
 */

import type { GameId, LogEntry } from "../../engine/types.js";
import type { RunView } from "../../run/projection.js";
import type { Cell } from "./game1/model.js";

/** The status of one round in a panel's grid. `drawn` is a resolved round. */
export type RoundStatus = "not-started" | "in-progress" | "not-drawn" | "drawn";

/**
 * The status of a round that has a record. An unresolved round is in progress while the run is at that round of the
 * game, and not drawn otherwise.
 */
export function roundStatusOf(
  run: RunView,
  game: GameId,
  round: number,
  resolved: boolean,
): RoundStatus {
  if (resolved) {
    return "drawn";
  }
  const { game: phaseGame, round: phaseRound } = run.game.phase;
  return phaseGame === game && phaseRound === round ? "in-progress" : "not-drawn";
}

/** The gamemaster entry that tells the reveal of a round, or undefined when the log has none for this viewer. */
export function revealEntryOf(run: RunView, game: GameId, round: number): LogEntry | undefined {
  return run.game.log.find(
    (candidate) =>
      candidate.game === game &&
      candidate.round === round &&
      candidate.body.type === "gm" &&
      candidate.body.tag === "reveal",
  );
}

/** Marks a value or a label when the spectator sees what the players may not. A hidden cell has no mark. */
export function marking<T>(cell: Cell<T>, marked: boolean): Cell<T> {
  if (!marked || cell.kind === "hidden") {
    return cell;
  }
  return { ...cell, marked: true };
}

/** True when a cell shows the hidden mark: a value the viewer may not see, or a value the spectator marks. */
export function cellHasMark(cell: Cell<unknown>): boolean {
  return cell.kind === "hidden" ? true : cell.marked === true;
}
