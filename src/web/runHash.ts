/**
 * The selected run id, kept in the URL hash as `#run=<id>`. The hash is read on load and on every change, so
 * the back and forward buttons and a shared link select the same run.
 */

import { useCallback, useEffect, useState } from "react";

/** The run id in a hash such as `#run=2026-01-31-1530-abcd`, or null when the hash names no run. */
export function runIdFromHash(hash: string): string | null {
  const text = hash.startsWith("#") ? hash.slice(1) : hash;
  const id = new URLSearchParams(text).get("run");
  return id === null || id.trim() === "" ? null : id.trim();
}

/** The hash that selects a run. */
export function hashForRun(id: string): string {
  return `#run=${encodeURIComponent(id)}`;
}

/** The selected run id and a setter. The setter writes the hash, and the state follows the hash. */
export function useRunId(): [string | null, (id: string) => void] {
  const [runId, setRunId] = useState<string | null>(() => runIdFromHash(window.location.hash));

  useEffect(() => {
    const onChange = (): void => setRunId(runIdFromHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  const select = useCallback((id: string): void => {
    window.location.hash = hashForRun(id);
  }, []);

  return [runId, select];
}
