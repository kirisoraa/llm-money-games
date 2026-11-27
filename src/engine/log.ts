/**
 * The append-only log (see docs/RULES.md, section 2.11 and docs/ARCHITECTURE.md, section 4).
 * Each entry has an audience, and a view shows an entry only to the audience it names.
 * These functions change the state they are given, so callers pass a draft copy.
 */

import type { Seat } from "./seats.js";
import type { Audience, GameState, GmTag, LogBody, LogEntry } from "./types.js";

/** Adds an entry to the log. Its id is the number of entries before it. */
export function appendLog(state: GameState, entry: Omit<LogEntry, "id">): LogEntry {
  const full: LogEntry = { ...entry, id: state.log.length };
  state.log.push(full);
  return full;
}

/**
 * Adds a gamemaster message for the current game and round. The message is public unless
 * the audience says otherwise.
 */
export function gmMessage(
  state: GameState,
  text: string,
  tag: GmTag,
  audience: Audience = { kind: "public" },
): LogEntry {
  const body: LogBody = { type: "gm", text, tag };
  return appendLog(state, {
    game: state.phase.game,
    round: state.phase.round,
    audience,
    body,
  });
}

/**
 * True when the viewer may see the entry. The spectator sees everything. A seat sees
 * public entries and seat entries that list it. A seat never sees spectator entries.
 */
export function canSee(entry: LogEntry, viewer: Seat | "spectator"): boolean {
  if (viewer === "spectator") {
    return true;
  }
  const { audience } = entry;
  switch (audience.kind) {
    case "public":
      return true;
    case "seats":
      return audience.seats.includes(viewer);
    case "spectator":
      return false;
  }
}
