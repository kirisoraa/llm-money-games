/**
 * The app shell: the header with the run id, status, view mode and theme toggle, then the tabs of the
 * setup and the six game sections. The tab of the current phase is selected when a run is loaded or the phase
 * changes, and the user's own choice stays until then.
 */

import { useState } from "react";
import { SeatLabel } from "./components/SeatLabel.js";
import { TabList, panelElementId, tabElementId } from "./components/TabList.js";
import { ThemeToggle } from "./components/ThemeToggle.js";
import { isLiveStatus, seatName, statusLabel } from "./format.js";
import { GamePlaceholder } from "./panels/GamePlaceholder.js";
import { SetupPanel } from "./panels/SetupPanel.js";
import { useRunId } from "./runHash.js";
import { TABS, type TabId, tabForPhase } from "./tabs.js";
import { useRun } from "./useRun.js";
import { useTheme } from "./theme.js";

const TAB_PREFIX = "sections";

export function App() {
  const [runId, selectRun] = useRunId();
  const { run, loading, error } = useRun(runId);
  const { theme, toggleTheme } = useTheme();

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
          <div>
            <dt>View</dt>
            <dd>
              {run === null ? (
                "—"
              ) : run.view.kind === "player" ? (
                <SeatLabel seat={run.view.seat} names={names} />
              ) : (
                "Spectator"
              )}
            </dd>
          </div>
          {run !== null && run.activeSeat !== null && (
            <div>
              <dt>Current turn</dt>
              <dd>
                <span className="tag tag--signal">{seatName(run.activeSeat, names)}</span>
              </dd>
            </div>
          )}
        </dl>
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
              <SetupPanel currentRunId={runId} onSelectRun={selectRun} />
            ) : (
              <GamePlaceholder title={tab.label} />
            )}
          </section>
        ))}
      </main>
    </>
  );
}
