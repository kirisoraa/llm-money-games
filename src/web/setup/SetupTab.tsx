/**
 * The Setup tab: saved runs beside subscription sign-in (stacked on narrow screens), with the new-run form
 * below. The form opens a new run once it has started (see SetupForm). A created run reloads the list at once,
 * even when its start fails. The list reloads while the tab is shown.
 */

import { useCallback, useState } from "react";
import { RunList } from "./RunList.js";
import { Subscriptions } from "./Subscriptions.js";
import { SetupForm } from "./SetupForm.js";

interface SetupTabProps {
  /** Whether the tab is shown. */
  active: boolean;
  currentRunId: string | null;
  onSelectRun: (id: string) => void;
}

export function SetupTab({ active, currentRunId, onSelectRun }: SetupTabProps) {
  const [savedCount, setSavedCount] = useState(0);

  const [providerRevision, setProviderRevision] = useState(0);
  const refreshProviders = useCallback(() => setProviderRevision((revision) => revision + 1), []);

  return (
    <div className="setup">
      <div className="setup-top">
        <RunList
          active={active}
          refreshKey={savedCount}
          currentRunId={currentRunId}
          onSelectRun={onSelectRun}
        />
        <Subscriptions active={active} onChanged={refreshProviders} />
      </div>
      <SetupForm
        providerRevision={providerRevision}
        onRunSaved={() => setSavedCount((count) => count + 1)}
        onCreated={onSelectRun}
      />
    </div>
  );
}
