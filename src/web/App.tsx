/**
 * The app shell: the header with the run id, status, the view of the run and the theme toggle, then the tabs of
 * the setup, the five game sections (each game tab is a GameLayout, see src/web/game) and the Visualizations tab
 * (see src/web/visualizations). The tab of the current phase is selected when a run is loaded or the phase
 * changes, and the user's own choice stays until then, except the Visualizations tab, which the user's choice
 * holds until the run changes, because its charts watch the whole run. The view comes from the
 * URL hash, next to the run id. A switch from a player view that would show more secrets waits for the user's answer (see
 * runHash.ts). The header also exports the run as a JSON file. A player view's export holds every secret, so while the run
 * has not finished it waits for the user's answer: then the export is a button, never a link, so that no browser command
 * (a middle click, or "Save link as") skips the answer.
 */

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { RunView } from "../run/projection.js";
import { exportUrl, viewQuery } from "./api.js";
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
import { ResultsPanel } from "./game/game5/ResultsPanel.js";
import { outsideDiscussionOf } from "./game/model.js";
import { useRunSelection } from "./runHash.js";
import { SetupTab } from "./setup/SetupTab.js";
import { TABS, type TabId, tabForPhase } from "./tabs.js";
import { VisualizationsTab } from "./visualizations/VisualizationsTab.js";
import { useRun } from "./useRun.js";
import { useTheme } from "./theme.js";

const TAB_PREFIX = "sections";

/** The label of the export for the spectator, who sees every secret of the run anyway. */
const SPECTATOR_EXPORT_LABEL = "Export run as JSON";
/** The label of the export in a player view: the file holds every secret, and the label says so. */
const PLAYER_EXPORT_LABEL = "Export the full run (shows every secret)";

/** The final results of a finished run, shown in the Game 5 tab above the game's own view, or nothing. */
function resultsOf(tab: TabId, run: RunView | null): ReactNode {
  if (run === null || tab !== "game5" || run.results === null) {
    return null;
  }
  return <ResultsPanel results={run.results} />;
}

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

interface ExportRunProps {
  run: RunView | null;
}

/**
 * Starts the download of a file from a URL. A temporary link with the download attribute is clicked and then removed, so
 * the browser saves the file under the name given.
 */
function startDownload(href: string, file: string): void {
  const link = document.createElement("a");
  link.href = href;
  link.download = file;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
}

/**
 * The export of the run on screen: the JSON file that the server sends (GET /api/runs/:id/export). In a player view the
 * export holds every secret of the run, so its label says so. While such a run is not finished, the export is a button
 * with no href, and the download starts only after the user's answer: a middle click or "Save link as" cannot skip the
 * question. Every other export is a link with the download attribute, so the browser saves the file under the run's id.
 * A finished run shows everything to every viewer (see RULES.md, section 2.19), so it needs no answer.
 */
function ExportRun({ run }: ExportRunProps) {
  const [asking, setAsking] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const player = run !== null && run.view.kind === "player";
  const label = player ? PLAYER_EXPORT_LABEL : SPECTATOR_EXPORT_LABEL;

  useEffect(() => {
    if (asking) {
      cancelRef.current?.focus();
    }
  }, [asking]);

  if (run === null) {
    return (
      <div className="export-run">
        <button type="button" className="button" disabled>
          {label}
        </button>
      </div>
    );
  }

  const href = exportUrl(run.id);
  const file = `${run.id}.json`;
  const questioned = player && !run.game.finished;

  const setTrigger = (element: HTMLElement | null): void => {
    triggerRef.current = element;
  };
  const close = (): void => {
    setAsking(false);
    triggerRef.current?.focus();
  };
  const onDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };
  const download = (): void => {
    close();
    startDownload(href, file);
  };

  return (
    <div className={asking ? "export-run export-run--pending" : "export-run"}>
      {questioned ? (
        <button ref={setTrigger} type="button" className="button" onClick={() => setAsking(true)}>
          {label}
        </button>
      ) : (
        <a ref={setTrigger} className="button" href={href} download={file}>
          {label}
        </a>
      )}
      {asking && (
        <div
          role="alertdialog"
          aria-labelledby="export-confirm-title"
          aria-describedby="export-confirm-text"
          className="confirm"
          onKeyDown={onDialogKeyDown}
        >
          <p id="export-confirm-title" className="confirm-title">
            Export the full run?
          </p>
          <p id="export-confirm-text">
            The file holds every secret of this run: the seed, the system prompts, and the replies
            and reasoning of every seat. The run has not finished, so no player should see it.
            Download it only when no player can see the screen.
          </p>
          <div className="confirm-actions">
            <button ref={cancelRef} type="button" className="button" onClick={close}>
              Cancel
            </button>
            <button type="button" className="button button--primary" onClick={download}>
              Download the full run
            </button>
          </div>
        </div>
      )}
    </div>
  );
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
  // The choice of a game tab holds until the run or the phase changes, and then the phase tab is shown again.
  // The choice of the Visualizations tab holds until the run changes only: the charts watch the whole run, so
  // a phase change must not pull the viewer to the new game tab.
  const choiceKey = (tab: TabId): string =>
    tab === "visualizations" ? `run:${runId ?? ""}` : `phase:${runId ?? ""}|${phaseTab}`;
  const [choice, setChoice] = useState<{ key: string; tab: TabId } | null>(null);
  const selected = choice !== null && choice.key === choiceKey(choice.tab) ? choice.tab : phaseTab;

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
        <ExportRun key={run === null ? "" : `${run.id}|${viewQuery(run.view)}`} run={run} />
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
          onSelect={(tab) => setChoice({ key: choiceKey(tab), tab })}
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
            ) : tab.id === "visualizations" ? (
              <VisualizationsTab run={run} loading={loading} error={error} />
            ) : (
              <GameLayout
                tab={tab.id}
                run={run}
                loading={loading}
                error={error}
                visual={visualOf(tab.id, run)}
                results={resultsOf(tab.id, run)}
              />
            )}
          </section>
        ))}
      </main>
    </>
  );
}
