/**
 * The layout of a game tab. The phase banner comes first. While a person must reply in this tab, the person's reply form
 * sits directly under it, so the form is in view without scrolling. Then the controls and the scoreboard, then the final
 * results (the prop `results`, shown once the run has finished), in the top band that spans the game's width. Then the
 * visualisation slot, which holds the game's own view (the prop `visual`, empty for a game without one yet). The chat and
 * reasoning are the side.
 * From 90rem the banner, the scoreboard, the results and the visualisation form a left column, and the side is a
 * full-height column beside it (see game.css). Before a game starts, the tab says so. With no projection on screen, the tab says that a run
 * is loading, that it could not be loaded, or that no run is open.
 */

import type { ReactNode } from "react";
import type { RunView } from "../../run/projection.js";
import { ChatLog } from "./ChatLog.js";
import { HumanTurnForm } from "./HumanTurnForm.js";
import { PhaseBanner } from "./PhaseBanner.js";
import { RunControls } from "./RunControls.js";
import { Scoreboard } from "./Scoreboard.js";
import { type GameTab, gamesOfTab, hasStarted, personRequestOf } from "./model.js";

interface GameLayoutProps {
  tab: GameTab;
  run: RunView | null;
  /** True while the selected run loads. */
  loading?: boolean;
  /** The message of the failed load of the selected run, or null. */
  error?: string | null;
  /** The game's view for the visualisation slot, or nothing while the tab has none. */
  visual?: ReactNode;
  /** The final results of a finished run, in the top band under the scoreboard, or nothing before the run has finished. */
  results?: ReactNode;
}

export function GameLayout({
  tab,
  run,
  loading = false,
  error = null,
  visual = null,
  results = null,
}: GameLayoutProps) {
  if (run === null) {
    // The app shows the load's message at the top, so this state names the failure without another alert role.
    if (error !== null) {
      return (
        <div className="game">
          <section className="error-panel" aria-label="The run could not be loaded">
            <h2 className="game-heading">The run could not be loaded</h2>
            <p className="error-message">{error}</p>
          </section>
        </div>
      );
    }
    if (loading) {
      // The app's notice at the top is the one live region for the load, so this text is plain.
      return (
        <div className="game">
          <p className="empty-state">
            The run is loading. The game appears here once it has loaded.
          </p>
        </div>
      );
    }
    return (
      <div className="game">
        <p className="empty-state">No run is open. Open a run in the Setup tab to see this game.</p>
      </div>
    );
  }
  const games = gamesOfTab(tab);
  const started = hasStarted(run, tab);
  const personRequest = personRequestOf(run, games);

  return (
    <div className="game">
      <div className="game-top">
        <PhaseBanner run={run} />
        {personRequest !== null && (
          // The key changes with each new request, so the form starts empty for every reply that is asked.
          <HumanTurnForm
            key={`${run.id}:${JSON.stringify(personRequest)}`}
            run={run}
            request={personRequest}
          />
        )}
        <RunControls run={run} />
        <Scoreboard run={run} />
        {results}
      </div>
      <div className="game-main">
        {!started && (
          <p className="empty-game">
            This game has not started yet.
            {run.status === "idle" ? " Start the run in the Setup tab." : ""}
          </p>
        )}
        <div className="game-visual" data-game-tab={tab}>
          {visual}
        </div>
      </div>
      <aside className="game-side">
        <ChatLog run={run} games={games} />
      </aside>
    </div>
  );
}
