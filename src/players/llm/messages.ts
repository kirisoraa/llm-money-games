/**
 * Chat messages for one LLM seat (see docs/RULES.md, section 2, and docs/ARCHITECTURE.md, section 4).
 * The prompt is built in a fixed order, so that each earlier message stays byte-identical as the run
 * grows. This lets the server reuse its prompt cache. Every log entry is shown only to the seat that
 * may see it (see canSee in the engine), and a hidden value is written as `hidden`. This file does no
 * I/O.
 */

import {
  type LogEntry,
  type PendingRequest,
  type PlayerView,
  type Seat,
  canSee,
} from "../../engine/index.js";
import { renderEntry, renderRequest, renderStatus } from "./render.js";

/** One chat message as the model receives it. */
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * One accepted turn of this seat, in order. `logCursor` is the log id that follows the last entry
 * the seat had seen when it was asked: the entries with ids below it are shown. The next turn shows
 * the entries from that cursor on. `requestText` is the text of the request it answered, and
 * `replyText` is the reply the engine accepted.
 */
export interface HistoryTurn {
  logCursor: number;
  requestText: string;
  replyText: string;
}

export interface BuildMessagesInput {
  systemPrompt: string;
  view: PlayerView;
  request: PendingRequest;
  history: HistoryTurn[];
}

/** The visible entries with ids in [from, to), in log order. */
function entriesBetween(view: PlayerView, seat: Seat, from: number, to: number): LogEntry[] {
  return view.log.filter((entry) => entry.id >= from && entry.id < to && canSee(entry, seat));
}

/** Joins the non-empty blocks with a blank line. */
function joinBlocks(blocks: string[]): string {
  return blocks.filter((block) => block !== "").join("\n\n");
}

/**
 * Builds the messages for one seat's next reply: the system prompt, then for each accepted turn of
 * the seat the entries it had not seen with that turn's request and reply, and last the entries it
 * has not seen yet with the status and the open request. Throws a RangeError when the view is not
 * a seat's, when the request is for another seat, or when the cursors are not whole numbers in
 * order.
 */
export function buildMessages(input: BuildMessagesInput): ChatMessage[] {
  const { systemPrompt, view, request, history } = input;
  const { viewer } = view;
  if (viewer === "spectator") {
    throw new RangeError("Prompts are built for a seat, not for the spectator.");
  }
  if (request.seat !== viewer) {
    throw new RangeError(
      `The request is for Seat ${request.seat + 1}, but the view is for Seat ${viewer + 1}.`,
    );
  }

  const messages: ChatMessage[] = [{ role: "system", content: systemPrompt }];
  let cursor = 0;
  for (const [index, turn] of history.entries()) {
    if (!Number.isSafeInteger(turn.logCursor) || turn.logCursor < cursor) {
      throw new RangeError(
        `history[${index}].logCursor must be a whole number of at least ${cursor}, got ${turn.logCursor}.`,
      );
    }
    const entries = entriesBetween(view, viewer, cursor, turn.logCursor);
    messages.push({
      role: "user",
      content: joinBlocks([entriesText(entries, view, viewer), turn.requestText]),
    });
    messages.push({ role: "assistant", content: turn.replyText });
    cursor = turn.logCursor;
  }

  const remaining = entriesBetween(view, viewer, cursor, Number.POSITIVE_INFINITY);
  messages.push({
    role: "user",
    content: joinBlocks([
      entriesText(remaining, view, viewer),
      renderStatus(view),
      renderRequest(request, view),
    ]),
  });
  return messages;
}

function entriesText(entries: LogEntry[], view: PlayerView, seat: Seat): string {
  return entries.map((entry) => renderEntry(entry, view.names, seat)).join("\n");
}
