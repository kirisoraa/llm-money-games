/**
 * The app shell: the header with the run id, status, the view of the run and the theme toggle, then the tabs of
 * the setup and the five game sections (each game tab is a GameLayout, see src/web/game). The tab of the current phase is selected when a run is loaded or the phase
 * changes, and the user's own choice stays until then. The view comes from the URL hash, next to the run id. A
 * switch from a player view that would show more secrets waits for the user's answer (see runHash.ts).
 */

import { type ReactNode, useEffect, useState } from "react";
import type { RunView } from "../run/projection.js";
import { SeatText } from "./components/SeatLabel.js";
import { TabList, panelElementId, tabElementId } from "./components/TabList.js";
import { ThemeToggle } from "./components/ThemeToggle.js";
import { ViewSwitch } from "./components/ViewSwitch.js";
import { isLiveStatus, statusLabel } from "./format.js";
import { Announcer } from "./game/Announcer.js";
import { GameLayout } from "./game/GameLayout.js";
import { Game1Panel } from "./game/game1/Game1Panel.js";
import { Game2Panel } from "./game/game2/Game2Panel.js";
import { Game3Panel } from "./game/game3/Game3Panel.js";
import { Game4Panel } from "./game/game4/Game4Panel.js";
import { Game5Panel } from "./game/game5/Game5Panel.js";
import { outsideDiscussionOf } from "./game/model.js";
import { useRunSelection } from "./runHash.js";
import { SetupTab } from "./setup/SetupTab.js";
import { TABS, type TabId, tabForPhase } from "./tabs.js";
import { useRun } from "./useRun.js";
import { useTheme } from "./theme.js";

const TAB_PREFIX = "sections";

/** The visualisation slot of a game tab: the game's own panel, or nothing for a tab that has none, or no run. */
function visualOf(tab: TabId, run: RunView | null): ReactNode {
  if (run === null) {
    return null;
  }
  switch (tab) {
    case "game1":
      return <Game1Panel run={run} />;
    case "game2":
      return <Game2Panel run={run} />;
    case "game3":
      return <Game3Panel run={run} />;
    case "game4":
      return <Game4Panel run={run} />;
    case "game5":
      return <Game5Panel run={run} />;
    default:
      return null;
  }
}

export function App() {
  const selection = useRunSelection();
  const { runId, view, question, reportShownView } = selection;
  const { run, loading, error } = useRun(runId, view);
  const { theme, toggleTheme } = useTheme();

  // The view on screen decides whether a switch needs the user's confirmation, so the route hook gets it here.
  useEffect(() => {
    reportShownView(run === null ? null : run.view);
  }, [run, reportShownView]);

  const phaseTab = tabForPhase(run === null ? null : run.game.phase.game);
  // The choice of the user holds until the run or the phase changes, and then the phase tab is shown again.
  const followKey = `${runId ?? ""}|${phaseTab}`;
  const [choice, setChoice] = useState<{ key: string; tab: TabId } | null>(null);
  const selected = choice !== null && choice.key === followKey ? choice.tab : phaseTab;

  const names = run?.game.names ?? [];
  const live = run !== null && isLiveStatus(run.status);

  return (
    <>
      <header className="app-header">
        <div className="masthead">
          <p className="eyebrow">Money games</p>
          <h1 className="run-title">{runId ?? "No run selected"}</h1>
        </div>
        <dl className="facts">
          <div>
            <dt>Status</dt>
            <dd>
              {run === null ? (
                "—"
              ) : (
                <span className={live ? "tag tag--signal" : "tag"}>{statusLabel(run.status)}</span>
              )}
            </dd>
          </div>
          {run !== null && run.activeSeat !== null && outsideDiscussionOf(run) === null && (
            <div>
              <dt>Current turn</dt>
              <dd>
                <span className="tag tag--signal">
                  <SeatText seat={run.activeSeat} names={names} />
                </span>
              </dd>
            </div>
          )}
        </dl>
        <ViewSwitch
          view={run === null ? null : run.view}
          names={names}
          question={question}
          onChoose={selection.selectView}
          onConfirm={selection.confirmQuestion}
          onKeep={selection.keepQuestion}
        />
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </header>

      <main className="app-main">
        {error !== null && (
          <p role="alert" className="notice notice--alert">
            {error}
          </p>
        )}
        {loading && (
          <p role="status" className="notice">
            Loading the run…
          </p>
        )}
        <Announcer key={runId ?? ""} run={run} />
        <TabList
          label="Setup and game sections"
          idPrefix={TAB_PREFIX}
          tabs={TABS}
          selected={selected}
          onSelect={(tab) => setChoice({ key: followKey, tab })}
        />
        {TABS.map((tab) => (
          <section
            key={tab.id}
            id={panelElementId(TAB_PREFIX, tab.id)}
            role="tabpanel"
            aria-labelledby={tabElementId(TAB_PREFIX, tab.id)}
            hidden={tab.id !== selected}
            tabIndex={0}
            className="panel"
          >
            {tab.id === "setup" ? (
              <SetupTab
                active={selected === "setup"}
                currentRunId={runId}
                onSelectRun={selection.selectRun}
              />
            ) : (
              <GameLayout
                tab={tab.id}
                run={run}
                loading={loading}
                error={error}
                visual={visualOf(tab.id, run)}
              />
            )}
          </section>
        ))}
      </main>
    </>
  );
}
