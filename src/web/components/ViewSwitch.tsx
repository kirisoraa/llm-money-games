/**
 * The view of the loaded run, and the control that shows the run in another view. A switch that would show more
 * secrets than the view on screen waits for the user's answer, so the dialog opens here. Its question comes from
 * the route hook (see runHash.ts), which asks for every route, not only this control. The dialog opens on "Keep
 * the player view", so a stray Enter keeps the safe choice.
 */

import { type KeyboardEvent, useEffect, useRef } from "react";
import { SEATS, type Seat } from "../../engine/seats.js";
import type { ViewMode } from "../../run/types.js";
import { parseViewQuery, viewQuery } from "../api.js";
import { seatName, seatStyle } from "../format.js";
import type { ViewQuestion } from "../runHash.js";

interface ViewSwitchProps {
  /** The view of the loaded run, or null while no run is loaded. */
  view: ViewMode | null;
  names: readonly string[];
  /** The switch that waits for the answer, or null. */
  question: ViewQuestion | null;
  onChoose: (view: ViewMode) => void;
  onConfirm: () => void;
  onKeep: () => void;
}

/** The seat that a view names, for the colour of the select. Null for the spectator view. */
function seatOf(view: ViewMode): Seat | null {
  return view.kind === "player" ? view.seat : null;
}

/** The words of the question for the view that it would show. Each one says what the view reveals. */
function wordsOf(
  view: ViewMode | null,
  names: readonly string[],
): { title: string; text: string; action: string } {
  if (view === null) {
    return {
      title: "Show the run's own view?",
      text: "The run's own view is the one that its setup chose. It may be the spectator view, which shows every secret of this run. Switch only when no player can see the screen.",
      action: "Show the run's own view",
    };
  }
  if (view.kind === "spectator") {
    return {
      title: "Show the spectator view?",
      text: "The spectator view shows every secret of this run: the seed, the replies of every seat and every balance. Switch only when no player can see the screen.",
      action: "Show the spectator view",
    };
  }
  const name = seatName(view.seat, names);
  return {
    title: `Show the view of ${name}?`,
    text: `This view shows what ${name} knows, including its own replies and its own system prompt, and it hides the other seats' secrets. Switch only when that seat's player is the only one who can see the screen.`,
    action: `Show the view of ${name}`,
  };
}

export function ViewSwitch({
  view,
  names,
  question,
  onChoose,
  onConfirm,
  onKeep,
}: ViewSwitchProps) {
  const selectRef = useRef<HTMLSelectElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const asking = question !== null;

  useEffect(() => {
    if (asking) {
      keepRef.current?.focus();
    }
  }, [asking]);

  if (view === null) {
    return (
      <div className="view-switch">
        <span className="facts-label">View</span>
        <span>—</span>
      </div>
    );
  }

  const current = viewQuery(view);
  const seat = seatOf(view);

  const onChange = (text: string): void => {
    const next = parseViewQuery(text);
    if (next === null || viewQuery(next) === current) {
      return;
    }
    onChoose(next);
  };

  const confirm = (): void => {
    onConfirm();
    selectRef.current?.focus();
  };

  const keep = (): void => {
    onKeep();
    selectRef.current?.focus();
  };

  const onDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      keep();
    }
  };

  const words = question === null ? null : wordsOf(question.view, names);

  return (
    <div className={asking ? "view-switch view-switch--pending" : "view-switch"}>
      <label className="facts-label" htmlFor="run-view">
        View
      </label>
      <select
        id="run-view"
        ref={selectRef}
        className="view-select"
        value={current}
        style={seat === null ? undefined : seatStyle(seat)}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="spectator">Spectator</option>
        {SEATS.map((option) => (
          <option key={option} value={viewQuery({ kind: "player", seat: option })}>
            {seatName(option, names)}
          </option>
        ))}
      </select>
      {words !== null && (
        <div
          role="alertdialog"
          aria-labelledby="view-confirm-title"
          aria-describedby="view-confirm-text"
          className="confirm"
          onKeyDown={onDialogKeyDown}
        >
          <p id="view-confirm-title" className="confirm-title">
            {words.title}
          </p>
          <p id="view-confirm-text">{words.text}</p>
          <div className="confirm-actions">
            <button ref={keepRef} type="button" className="button" onClick={keep}>
              Keep the player view
            </button>
            <button type="button" className="button button--primary" onClick={confirm}>
              {words.action}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
