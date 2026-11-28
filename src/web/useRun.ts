/**
 * The live state of one run, in the view that is asked for. The hook loads the projection, subscribes to the
 * run's server-sent events, and reloads the projection on every update. A lost stream reconnects with a growing
 * delay, and the projection is reloaded after each reconnect, so no change is missed while the stream was down.
 * A change of view reloads the projection, and the last projection stays on screen until the new one arrives.
 */

import { useEffect, useState } from "react";
import type { RunView } from "../run/projection.js";
import type { ViewMode } from "../run/types.js";
import { ApiError, eventsUrl, getRun, parseViewQuery, viewQuery } from "./api.js";

/** The first delay before a reconnect, in milliseconds. */
export const BACKOFF_START_MS = 500;
/** The longest delay between two reconnects, in milliseconds. */
export const BACKOFF_MAX_MS = 10_000;

/** The state that the hook exposes. `run` is the last projection that loaded, in the view that is asked for. */
export interface RunState {
  run: RunView | null;
  loading: boolean;
  error: string | null;
}

/** The state that the hook keeps, with the id of the run that it belongs to. */
interface LoadState extends RunState {
  runId: string | null;
}

/** The delay after a failed connection: double the last one, up to the maximum. */
export function nextBackoff(delayMs: number): number {
  return Math.min(delayMs * 2, BACKOFF_MAX_MS);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The live state of the run with the given id, in the given view. The view null means the run's own view. With a
 * null id, nothing is loaded. A run that does not exist (404) stops the stream instead of retrying it.
 */
export function useRun(id: string | null, view: ViewMode | null = null): RunState {
  const [state, setState] = useState<LoadState>({
    runId: null,
    run: null,
    loading: false,
    error: null,
  });
  // The view is compared by its query value, so an equal view never restarts the stream.
  const viewKey = view === null ? "" : viewQuery(view);

  useEffect(() => {
    if (id === null) {
      return;
    }
    const query = viewKey === "" ? undefined : (parseViewQuery(viewKey) ?? undefined);

    let active = true;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delayMs = BACKOFF_START_MS;
    let hasOpened = false;
    let requestCount = 0;
    setState((previous) =>
      previous.runId === id
        ? { ...previous, loading: true, error: null }
        : { runId: id, run: null, loading: true, error: null },
    );

    const stop = (): void => {
      active = false;
      clearTimeout(timer);
      source?.close();
      source = null;
    };

    // Only the answer to the latest request may change the state, so a slow old answer cannot win.
    const refresh = async (): Promise<void> => {
      requestCount += 1;
      const current = requestCount;
      try {
        const run = await getRun(id, query);
        if (active && current === requestCount) {
          setState({ runId: id, run, loading: false, error: null });
        }
      } catch (error) {
        if (!active || current !== requestCount) {
          return;
        }
        setState((previous) => ({
          runId: id,
          run: previous.runId === id ? previous.run : null,
          loading: false,
          error: messageOf(error),
        }));
        if (error instanceof ApiError && error.status === 404) {
          stop();
        }
      }
    };

    const connect = (): void => {
      const next = new EventSource(eventsUrl(id));
      source = next;
      next.addEventListener("open", () => {
        delayMs = BACKOFF_START_MS;
        if (hasOpened) {
          void refresh();
        }
        hasOpened = true;
      });
      next.addEventListener("update", () => {
        void refresh();
      });
      next.addEventListener("error", () => {
        next.close();
        if (source === next) {
          source = null;
        }
        if (!active) {
          return;
        }
        setState((previous) => ({
          ...previous,
          error: "The live connection was lost. Trying again.",
        }));
        timer = setTimeout(connect, delayMs);
        delayMs = nextBackoff(delayMs);
      });
    };

    void refresh();
    connect();
    return stop;
  }, [id, viewKey]);

  // A projection of another run is never shown: while the id is new, the state is loading.
  if (id === null) {
    return { run: null, loading: false, error: null };
  }
  if (state.runId !== id) {
    return { run: null, loading: true, error: null };
  }
  return { run: state.run, loading: state.loading, error: state.error };
}
