/**
 * The saved runs in a keyboard-focusable scroll region, with the heading, refresh button and alerts above it.
 * A healthy run shows its status and phase and can be opened. Idle runs can be started; paused or stopped runs can
 * be resumed. A damaged run is listed with its problem and has no action. The list reloads every 10 seconds while
 * the Setup tab is shown (`active`), and at once when `refreshKey` changes, for example after a run is created.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { Phase } from "../../engine/types.js";
import type { RunSummary } from "../../run/store.js";
import type { RunStatus } from "../../run/types.js";
import { type ControlAction, controlRun, listRuns } from "../api.js";
import { statusLabel } from "../format.js";
import { TABS, tabForPhase } from "../tabs.js";

/** How often the list reloads while the Setup tab is shown, in milliseconds. */
export const REFRESH_INTERVAL_MS = 10_000;

interface RunListProps {
  currentRunId: string | null;
  onSelectRun: (id: string) => void;
  /** Whether the Setup tab is shown. The list reloads on the timer only while it is. */
  active: boolean;
  /** A new value reloads the list at once, for example after a run was created. */
  refreshKey: number;
}

interface ListState {
  runs: RunSummary[] | null;
  error: string | null;
}

/** The action that a run in this status offers, with its button text. Other statuses offer none. */
const ACTION_OF_STATUS: Partial<Record<RunStatus, { action: ControlAction; label: string }>> = {
  idle: { action: "start", label: "Start" },
  paused: { action: "resume", label: "Resume" },
  stopped: { action: "resume", label: "Resume" },
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The status text of a run in the list. */
function summaryLabel(run: RunSummary): string {
  return run.status === "damaged" ? "Damaged" : statusLabel(run.status);
}

/** The name of the game tab that shows a phase, for example "Game 3 Magic Money Machine". */
export function phaseLabel(phase: Phase): string {
  const tabId = tabForPhase(phase.game);
  return TABS.find((tab) => tab.id === tabId)?.label ?? phase.game;
}

export function RunList({ currentRunId, onSelectRun, active, refreshKey }: RunListProps) {
  const [list, setList] = useState<ListState>({ runs: null, error: null });
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Only the answer to the latest request may change the list, so a slow old answer cannot win.
  const latestRequest = useRef(0);

  const load = useCallback((): void => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    listRuns().then(
      ({ runs }) => {
        if (request === latestRequest.current) {
          setList({ runs, error: null });
        }
      },
      (error: unknown) => {
        if (request === latestRequest.current) {
          setList((previous) => ({ runs: previous.runs, error: messageOf(error) }));
        }
      },
    );
  }, []);

  // The list loads when the tab is shown, then every 10 seconds while it stays shown. A new refreshKey (a
  // created run) reloads it at once, and restarts the timer.
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    load();
    const timer = setInterval(load, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [active, load, refreshKey]);

  const runAction = async (id: string, action: ControlAction): Promise<void> => {
    setBusy(id);
    setActionError(null);
    try {
      await controlRun(id, action);
    } catch (error) {
      setActionError(messageOf(error));
    } finally {
      setBusy(null);
      load();
    }
  };

  return (
    <section className="setup-section">
      <div className="section-head">
        <h2 id="runs-title" className="panel-title">
          Runs
        </h2>
        <button type="button" className="button" onClick={load}>
          Refresh the list
        </button>
      </div>
      {list.error !== null && (
        <p role="alert" className="notice notice--alert">
          {list.error}
        </p>
      )}
      {actionError !== null && (
        <p role="alert" className="notice notice--alert">
          {actionError}
        </p>
      )}
      <div className="run-list-scroll" role="region" tabIndex={0} aria-labelledby="runs-title">
        {list.runs === null && list.error === null && <p role="status">Loading the runs…</p>}
        {list.runs !== null && list.runs.length === 0 && (
          <p className="empty-state">
            No runs yet. Set up the five players below and create the first run.
          </p>
        )}
        {list.runs !== null && list.runs.length > 0 && (
          <ul className="run-list">
            {list.runs.map((run) => {
              if (run.status === "damaged") {
                return (
                  <li key={run.id}>
                    <div className="run-row">
                      <span className="run-id">{run.id}</span>
                      <span className="run-meta">
                        <span>{summaryLabel(run)}</span>
                        <span>{run.error}</span>
                      </span>
                    </div>
                  </li>
                );
              }
              const action = ACTION_OF_STATUS[run.status];
              return (
                <li key={run.id}>
                  <div className="run-row">
                    <span className="run-id">{run.id}</span>
                    <span className="run-meta">
                      <span>{summaryLabel(run)}</span>
                      <span>{phaseLabel(run.phase)}</span>
                    </span>
                    <span className="run-actions">
                      <button
                        type="button"
                        className="button"
                        aria-current={run.id === currentRunId ? "true" : undefined}
                        aria-label={`Open run ${run.id}`}
                        onClick={() => onSelectRun(run.id)}
                      >
                        Open
                      </button>
                      {action !== undefined && (
                        <button
                          type="button"
                          className="button"
                          aria-label={`${action.label} run ${run.id}`}
                          disabled={busy === run.id}
                          onClick={() => void runAction(run.id, action.action)}
                        >
                          {action.label}
                        </button>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
