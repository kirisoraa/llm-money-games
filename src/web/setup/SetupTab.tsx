/**
 * The Setup tab: the saved runs first, so a run can be opened, started or resumed, then the form of a new run. The
 * form creates a run and opens it once it has started (see SetupForm). A created run reloads the list at once,
 * even when its start fails. The list reloads while the tab is shown.
 */

import { useState } from "react";
import { RunList } from "./RunList.js";
import { SetupForm } from "./SetupForm.js";

interface SetupTabProps {
  /** Whether the tab is shown. */
  active: boolean;
  currentRunId: string | null;
  onSelectRun: (id: string) => void;
}

export function SetupTab({ active, currentRunId, onSelectRun }: SetupTabProps) {
  const [savedCount, setSavedCount] = useState(0);

  return (
    <div className="setup">
      <RunList
        active={active}
        refreshKey={savedCount}
        currentRunId={currentRunId}
        onSelectRun={onSelectRun}
      />
      <section aria-labelledby="new-run-title" className="setup-section">
        <h2 id="new-run-title" className="panel-title">
          New run
        </h2>
        <SetupForm onRunSaved={() => setSavedCount((count) => count + 1)} onCreated={onSelectRun} />
      </section>
    </div>
  );
}
