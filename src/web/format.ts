/**
 * Small helpers for the web app: money, seat names, seat colours and status labels. A colour is returned as
 * a reference to a custom property of tokens.css, never as a colour value, so the colours live only there.
 * This file imports only pure engine helpers, which are safe in the browser.
 */

import type { CSSProperties } from "react";
import { formatMoney } from "../engine/money.js";
import { type Seat, seatNumber } from "../engine/seats.js";
import type { RunStatus } from "../run/types.js";

export { formatMoney };

/** The text that marks a value the viewer may not see. It is the same everywhere (see DESIGN.md). */
export const HIDDEN_LABEL = "Hidden from players";

/** The seat's number and name, for example "Seat 2 · Ben". The name is left out when it is blank. */
export function seatName(seat: Seat, names: readonly string[]): string {
  const number = seatNumber(seat);
  const name = (names[seat] ?? "").trim();
  return name === "" ? `Seat ${number}` : `Seat ${number} · ${name}`;
}

/** The player colour of a seat, as a reference to its token, for example "var(--seat-2)". */
export function seatColor(seat: Seat): string {
  return `var(--seat-${seatNumber(seat)})`;
}

/** The inline style that gives a seat's element its player colour through the --seat-color property. */
export function seatStyle(seat: Seat): CSSProperties {
  return { "--seat-color": seatColor(seat) } as CSSProperties;
}

const STATUS_LABELS: Record<RunStatus, string> = {
  idle: "Not started",
  running: "Running",
  "waiting-human": "Waiting for a person",
  paused: "Paused",
  error: "Error",
  finished: "Finished",
  stopped: "Stopped",
};

/** The readable label of a run status. */
export function statusLabel(status: RunStatus): string {
  return STATUS_LABELS[status];
}

/** True while a run is live: it is playing, or it waits for a person. Live runs get the signal accent. */
export function isLiveStatus(status: RunStatus): boolean {
  return status === "running" || status === "waiting-human";
}
