/**
 * The Setup tab. The setup form comes in a later change. For now the tab lists the runs that exist, so a run
 * can be chosen.
 */

import { useCallback, useEffect, useState } from "react";
import type { RunSummary } from "../../run/store.js";
import { listRuns } from "../api.js";
import { statusLabel } from "../format.js";

interface SetupPanelProps {
  currentRunId: string | null;
  onSelectRun: (id: string) => void;
}

interface ListState {
  runs: RunSummary[] | null;
  error: string | null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function summaryLabel(run: RunSummary): string {
  return run.status === "damaged" ? "Damaged" : statusLabel(run.status);
}

export function SetupPanel({ currentRunId, onSelectRun }: SetupPanelProps) {
  const [list, setList] = useState<ListState>({ runs: null, error: null });

  const load = useCallback((): void => {
    listRuns().then(
      ({ runs }) => setList({ runs, error: null }),
      (error: unknown) => setList((previous) => ({ runs: previous.runs, error: messageOf(error) })),
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="setup">
      <p className="notice">
        The run setup form is not built yet. The runs that exist are listed here.
      </p>
      <div className="section-head">
        <h2 className="panel-title">Runs</h2>
        <button type="button" className="button" onClick={load}>
          Refresh the list
        </button>
      </div>
      {list.error !== null && (
        <p role="alert" className="notice">
          {list.error}
        </p>
      )}
      {list.runs === null && list.error === null && <p>Loading the runs…</p>}
      {list.runs !== null && list.runs.length === 0 && <p>No runs yet.</p>}
      {list.runs !== null && list.runs.length > 0 && (
        <ul className="run-list">
          {list.runs.map((run) => (
            <li key={run.id}>
              <button
                type="button"
                className="run-row"
                aria-current={run.id === currentRunId ? "true" : undefined}
                onClick={() => onSelectRun(run.id)}
              >
                <span className="run-id">{run.id}</span>
                <span>{summaryLabel(run)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
