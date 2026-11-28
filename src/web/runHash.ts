/**
 * The selected run and the view it is shown in, kept in the URL hash: `#run=<id>`, or `#run=<id>&view=seat-2`
 * when the user chose a view. Without a view, the run's own view applies (its setup.viewMode). The hash is read
 * on load and on every change, so the back and forward buttons and a shared link select the same run and view.
 *
 * A switch that would show more secrets than the view on screen waits for the user's answer before anything is
 * fetched (see needsViewConfirmation). The URL may already name the new view while the question is open, and
 * Keep puts the previous hash back.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewMode } from "../run/types.js";
import { parseViewQuery, viewQuery } from "./api.js";

/** The run id in a hash such as `#run=2026-01-31-1530-abcd`, or null when the hash names no run. */
export function runIdFromHash(hash: string): string | null {
  const text = hash.startsWith("#") ? hash.slice(1) : hash;
  const id = new URLSearchParams(text).get("run");
  return id === null || id.trim() === "" ? null : id.trim();
}

/** The view that the hash names, or null when it names none or names an unknown one. */
export function viewFromHash(hash: string): ViewMode | null {
  const text = hash.startsWith("#") ? hash.slice(1) : hash;
  return parseViewQuery(new URLSearchParams(text).get("view"));
}

/** The hash that selects a run, and the view of the run when one is given. */
export function hashForRun(id: string, view?: ViewMode | null): string {
  const base = `#run=${encodeURIComponent(id)}`;
  return view === undefined || view === null ? base : `${base}&view=${viewQuery(view)}`;
}

/** A run and the view it is asked for. A null view means the run's own view. */
export interface RunRoute {
  runId: string | null;
  view: ViewMode | null;
}

/** The route of a hash. A hash that names no run names no view either. */
export function routeOfHash(hash: string): RunRoute {
  const runId = runIdFromHash(hash);
  return { runId, view: runId === null ? null : viewFromHash(hash) };
}

/** Whether two routes select the same run in the same view. */
export function sameRoute(a: RunRoute, b: RunRoute): boolean {
  if (a.runId !== b.runId) {
    return false;
  }
  if (a.view === null || b.view === null) {
    return a.view === b.view;
  }
  return viewQuery(a.view) === viewQuery(b.view);
}

/**
 * Whether a switch from the view on screen to the next view needs the user's confirmation first. A player view
 * shows the secrets of its seat, and the spectator view shows every secret of the run. So a switch away from a
 * player view asks when it goes to the spectator view, to another seat, or to the run's own view (which may be the
 * spectator view). Nothing on screen, or the spectator view on screen, asks nothing.
 */
export function needsViewConfirmation(shown: ViewMode | null, next: ViewMode | null): boolean {
  if (shown === null || shown.kind === "spectator") {
    return false;
  }
  if (next === null) {
    return true;
  }
  return next.kind === "spectator" || next.seat !== shown.seat;
}

/** A switch that waits for the user's answer. `view` is the view that the switch would show. */
export interface ViewQuestion {
  view: ViewMode | null;
}

/** The question as the hook keeps it: the run that it is about, and the view that it would show. */
interface PendingRoute {
  runId: string;
  view: ViewMode | null;
}

/** The selected run, its chosen view (null for the run's own view), and the actions that change them. */
export interface RunSelection {
  runId: string | null;
  view: ViewMode | null;
  /** The switch that waits for the answer, or null. The view on screen stays until the answer. */
  question: ViewQuestion | null;
  /**
   * Selects a run. Opening the run that is already shown keeps its view, and another run opens in its own view.
   */
  selectRun: (id: string) => void;
  /** Shows the selected run in another view. A switch that needs confirmation waits for the answer. */
  selectView: (view: ViewMode) => void;
  /** Answers the question with "show": the view changes. */
  confirmQuestion: () => void;
  /** Answers the question with "keep": the view stays, and the hash goes back to the shown route. */
  keepQuestion: () => void;
  /** Reports the view on screen, so that a switch can be checked against it. */
  reportShownView: (view: ViewMode | null) => void;
}

/**
 * The selected run and view. The committed route is the one the app shows. A hash change to another run commits
 * at once. A change within the same run that needs confirmation waits as a question, and commits only when the
 * user confirms.
 */
export function useRunSelection(): RunSelection {
  const [committed, setCommitted] = useState<RunRoute>(() => routeOfHash(window.location.hash));
  const [question, setQuestion] = useState<PendingRoute | null>(null);
  // Event handlers read these refs, so they see the latest committed route and the view on screen.
  const committedRef = useRef(committed);
  const shownRef = useRef<ViewMode | null>(null);

  const commit = useCallback((route: RunRoute): void => {
    committedRef.current = route;
    setCommitted(route);
    setQuestion(null);
  }, []);

  useEffect(() => {
    const onChange = (): void => {
      const next = routeOfHash(window.location.hash);
      const current = committedRef.current;
      if (sameRoute(next, current)) {
        setQuestion(null);
        return;
      }
      if (
        next.runId !== null &&
        next.runId === current.runId &&
        needsViewConfirmation(shownRef.current, next.view)
      ) {
        setQuestion({ runId: next.runId, view: next.view });
        return;
      }
      commit(next);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, [commit]);

  const selectRun = useCallback((id: string): void => {
    const current = committedRef.current;
    if (id === current.runId) {
      setQuestion(null);
      if (!sameRoute(routeOfHash(window.location.hash), current)) {
        window.history.replaceState(null, "", hashForRun(id, current.view));
      }
      return;
    }
    window.location.hash = hashForRun(id);
  }, []);

  const selectView = useCallback(
    (view: ViewMode): void => {
      const runId = committedRef.current.runId;
      if (runId === null) {
        return;
      }
      if (needsViewConfirmation(shownRef.current, view)) {
        setQuestion({ runId, view });
        return;
      }
      const next: RunRoute = { runId, view };
      commit(next);
      if (!sameRoute(routeOfHash(window.location.hash), next)) {
        window.location.hash = hashForRun(runId, view);
      }
    },
    [commit],
  );

  const confirmQuestion = useCallback((): void => {
    if (question === null) {
      return;
    }
    commit(question);
    if (!sameRoute(routeOfHash(window.location.hash), question)) {
      window.location.hash = hashForRun(question.runId, question.view);
    }
  }, [question, commit]);

  const keepQuestion = useCallback((): void => {
    const current = committedRef.current;
    setQuestion(null);
    if (current.runId !== null && !sameRoute(routeOfHash(window.location.hash), current)) {
      window.history.replaceState(null, "", hashForRun(current.runId, current.view));
    }
  }, []);

  const reportShownView = useCallback((view: ViewMode | null): void => {
    shownRef.current = view;
  }, []);

  return {
    runId: committed.runId,
    view: committed.view,
    question: question === null ? null : { view: question.view },
    selectRun,
    selectView,
    confirmQuestion,
    keepQuestion,
    reportShownView,
  };
}
