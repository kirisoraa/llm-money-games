/**
 * The pure parts of the game views: which games a tab shows, the status of each seat, the order of the chat and
 * reasoning items, the announcements of new log entries, and the labels of the phase. Nothing here touches the
 * DOM, so the rules can be tested without the browser. The input is always a projection (RunView), so every
 * value here is already what the viewer may see.
 */

import type { Seat } from "../../engine/seats.js";
import type {
  DiscussionKind,
  DiscussionState,
  GameId,
  LogBody,
  LogEntry,
  PendingRequest,
  Phase,
} from "../../engine/types.js";
import type { PlayerSetupView, RunView } from "../../run/projection.js";
import type { AttemptRecord, TurnRecord } from "../../run/types.js";
import { formatMoney, seatName } from "../format.js";
import { type TabId, tabForPhase } from "../tabs.js";

/** The tabs that show a game: every tab except the setup tab. */
export type GameTab = Exclude<TabId, "setup">;

/** Every game phase, in the order the game plays them. */
export const GAME_ORDER: readonly GameId[] = [
  "game1",
  "game2",
  "game3",
  "game4",
  "market",
  "game5",
  "final",
];

/** The phases that a game tab shows. The medal market is part of Game 4, and the final results are part of Game 5. */
export function gamesOfTab(tab: GameTab): GameId[] {
  return GAME_ORDER.filter((game) => tabForPhase(game) === tab);
}

/** The position of a phase in the game order. */
function orderOf(game: GameId): number {
  return GAME_ORDER.indexOf(game);
}

/**
 * True when a game tab's game has started. A run that is not started has started no game. Otherwise the game has
 * started when the run has reached its first phase.
 */
export function hasStarted(run: RunView, tab: GameTab): boolean {
  if (run.status === "idle") {
    return false;
  }
  const first = Math.min(...gamesOfTab(tab).map(orderOf));
  return orderOf(run.game.phase.game) >= first;
}

/**
 * The status of one seat, as the scoreboard shows it. `voting` and `talking` are the statuses of the participants of an
 * open discussion, for a viewer outside it (see outsideDiscussionOf): they name no speaker and no progress.
 */
export type SeatStatus =
  "thinking" | "waiting-human" | "submitted" | "done" | "idle" | "error" | "voting" | "talking";

/** The label of each seat status. */
export const SEAT_STATUS_LABELS: Record<SeatStatus, string> = {
  thinking: "Thinking",
  "waiting-human": "Waiting for a person",
  submitted: "Submitted",
  done: "Done",
  idle: "Idle",
  error: "Error",
  voting: "Voting",
  talking: "Talking",
};

/** The player's type, as the scoreboard shows it: the model, the person, or the mock strategy. */
export function playerTypeLabel(player: PlayerSetupView | undefined): string {
  if (player === undefined) {
    return "—";
  }
  switch (player.kind) {
    case "llm":
      return `Model ${player.llm.model}`;
    case "human":
      return "Person";
    case "mock":
      return `Mock, ${player.strategy}`;
  }
}

/** True when the log has a submission from the seat in the phase's game and round. */
function submittedThisRound(run: RunView, seat: Seat): boolean {
  const { game, round } = run.game.phase;
  return run.game.log.some(
    (entry) =>
      entry.body.type === "submitted" &&
      entry.body.seat === seat &&
      entry.game === game &&
      entry.round === round,
  );
}

/**
 * True when the seat is a person whom the run waits for. Only the status `waiting-human` means the wait: a paused,
 * stopped or failed run shows the person's seat as it shows a model's seat, so the wait is never claimed falsely.
 */
export function isWaitingForPerson(run: RunView, seat: Seat): boolean {
  return run.status === "waiting-human" && run.setup.players[seat]?.kind === "human";
}

/**
 * The request that a person must answer, when this tab shows its game. The projection names the pending request to the
 * spectator and to the seat that it asks, so the reply form appears for both of them. The form is shown whatever the run's
 * status, and it takes a reply only while the run waits for a person (see HumanTurnForm).
 */
export function personRequestOf(run: RunView, games: readonly GameId[]): PendingRequest | null {
  const pending = run.game.pending;
  if (pending === null || !games.includes(pending.game)) {
    return null;
  }
  return run.setup.players[pending.seat]?.kind === "human" ? pending : null;
}

/**
 * The open discussion, when the viewer is a seat that does not take part in it. A viewer outside the discussion must
 * not learn who speaks, how many turns are used, or which participant has finished: the holder is outside a Game 5
 * vote, for example. Null for the spectator, when no discussion is open, when the viewer takes part, and once the run
 * has finished (a finished run shows everything, see projection.ts).
 */
export function outsideDiscussionOf(run: RunView): DiscussionState | null {
  const discussion = run.game.phase.discussion;
  const { view } = run;
  if (discussion === null || view.kind === "spectator" || run.game.finished) {
    return null;
  }
  return discussion.participants.includes(view.seat) ? null : discussion;
}

/**
 * The status of a seat. An error of the seat comes first. For a viewer outside the open discussion, each participant
 * shows the discussion's word (Voting or Talking) and nothing more (see outsideDiscussionOf). Then the seat that must
 * reply now (a person waits while the run is waiting for one, otherwise a seat that is asked is thinking while the run
 * runs), then the seats of the discussion that have finished: submitted in this round, or done. A seat that is not
 * asked and has finished nothing is idle. A finished run shows every seat as done.
 */
export function seatStatus(run: RunView, seat: Seat): SeatStatus {
  if (run.status === "error" && run.error !== null && run.error.seat === seat) {
    return "error";
  }
  const outside = outsideDiscussionOf(run);
  if (outside !== null && outside.participants.includes(seat)) {
    return outside.kind === "vote" ? "voting" : "talking";
  }
  if (run.activeSeat === seat) {
    if (isWaitingForPerson(run, seat)) {
      return "waiting-human";
    }
    return run.status === "running" ? "thinking" : "idle";
  }
  if (run.game.finished) {
    return "done";
  }
  const discussion = run.game.phase.discussion;
  if (discussion === null || !discussion.finished.includes(seat)) {
    return "idle";
  }
  return submittedThisRound(run, seat) ? "submitted" : "done";
}

/** The label of a discussion kind. */
const DISCUSSION_LABELS: Record<DiscussionKind, string> = {
  "pre-choice": "Discussion before the choice",
  "post-round": "Discussion after the round",
  market: "Medal market",
  negotiation: "Negotiation",
  vote: "Vote on the split",
  final: "Final discussion",
};

/** The label of a discussion kind, for example "Discussion before the choice". */
export function discussionLabel(kind: DiscussionKind): string {
  return DISCUSSION_LABELS[kind];
}

/** The title of a phase. The medal market and the final results name the game they belong to. */
export function phaseTitle(phase: Phase): string {
  switch (phase.game) {
    case "game1":
      return "Game 1 · Prize draw";
    case "game2":
      return "Game 2 · Lowest unique bid";
    case "game3":
      return "Game 3 · Magic Money Machine";
    case "game4":
      return "Game 4 · Pick a prize";
    case "market":
      return "Game 4 · Medal market";
    case "game5":
      return "Game 5 · The ultimatum";
    case "final":
      return "Game 5 · Final results";
  }
}

/** The briefcase holder when it is known: the seat that won the medal market or, later, the Game 5 holder. */
export function briefcaseHolder(run: RunView): Seat | null {
  return run.game.games.briefcaseAward?.holder ?? run.game.games.game5?.holder ?? null;
}

/**
 * The first sentence of a gamemaster text, and the rest after it. A sentence ends at a full stop, an exclamation mark
 * or a question mark that is followed by a space or the end of the text, so a figure such as `$300.00` does not end
 * one. A text with no such end is all first sentence, and the rest is empty.
 */
export function splitFirstSentence(text: string): { first: string; rest: string } {
  const trimmed = text.trim();
  const end = /^[\s\S]*?[.!?](?=\s|$)/.exec(trimmed);
  if (end === null) {
    return { first: trimmed, rest: "" };
  }
  return { first: end[0], rest: trimmed.slice(end[0].length).trim() };
}

/** The elapsed time as `m:ss`, or `h:mm:ss` from one hour. Negative and NaN times read as zero. */
export function formatElapsed(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const ss = seconds.toString().padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${ss}`;
  }
  return `${minutes}:${ss}`;
}

/** One item of the chat: a log entry, or the reasoning of one attempt, placed under its turn. */
export type ChatItem =
  | { kind: "entry"; key: string; sortAt: number; entry: LogEntry }
  | {
      kind: "reasoning";
      key: string;
      sortAt: number;
      turn: TurnRecord;
      attemptNumber: number;
      text: string;
    };

/**
 * The chat of the given games, in order. A log entry sits at its id. The turn's reasoning sits after the entries that
 * the turn wrote: before the first entry of the next turn in the list, or at the end for the last turn. A turn's
 * entries run from its logCursor up to the next turn's logCursor (see TurnRecord). A player view lacks the other
 * seats' turns, so the next turn can be one of those, and then the entries of the hidden turns stay in this span.
 */
export function chatItems(run: RunView, games: readonly GameId[]): ChatItem[] {
  const shown = new Set<GameId>(games);
  const items: ChatItem[] = [];
  run.turns.forEach((turn, position) => {
    if (!shown.has(turn.request.game)) {
      return;
    }
    const following = run.turns[position + 1];
    const sortAt = following === undefined ? Number.POSITIVE_INFINITY : following.logCursor - 0.5;
    turn.attempts.forEach((attempt: AttemptRecord, index) => {
      if (attempt.reasoning === null) {
        return;
      }
      items.push({
        kind: "reasoning",
        key: `reasoning-${turn.index}-${index}`,
        sortAt,
        turn,
        attemptNumber: index + 1,
        text: attempt.reasoning,
      });
    });
  });
  for (const entry of run.game.log) {
    if (shown.has(entry.game)) {
      items.push({ kind: "entry", key: `entry-${entry.id}`, sortAt: entry.id, entry });
    }
  }
  // The sort is stable, so reasoning items that share a place keep the order of their turns.
  return items.sort((a, b) => {
    if (a.sortAt === b.sortAt) {
      return 0;
    }
    return a.sortAt < b.sortAt ? -1 : 1;
  });
}

/** The name of a party in a transfer: the game, or a seat with its name. */
function partyName(party: Seat | "game" | "removed", names: readonly string[]): string {
  if (party === "game") {
    return "The game";
  }
  if (party === "removed") {
    return "the removed pool";
  }
  return seatName(party, names);
}

/**
 * The text that the announcer reads for one log entry, or null when the entry is not announced. The announcer
 * speaks submissions, reveals, results and transfers. A result is read as it is written, since it is a full sentence.
 * A private result is never read: it is for one seat only.
 */
export function announcementOf(entry: LogEntry, names: readonly string[]): string | null {
  const body: LogBody = entry.body;
  switch (body.type) {
    case "submitted":
      return `${seatName(body.seat, names)} submitted a choice.`;
    case "money":
      return `${partyName(body.from, names)} sent ${formatMoney(body.amount)} to ${partyName(body.to, names)}.`;
    case "medals": {
      const count = body.count === 1 ? "1 medal" : `${body.count} medals`;
      return `${partyName(body.from, names)} sent ${count} to ${partyName(body.to, names)}.`;
    }
    case "gm":
      if (body.tag === "reveal") {
        return `Reveal: ${body.text}`;
      }
      return body.tag === "result" ? body.text : null;
    default:
      return null;
  }
}

/**
 * The announcements that follow a watermark, the id of the last entry that was announced. With no watermark yet,
 * nothing is announced: the log that is already there is the baseline. The new watermark is the last id of the log.
 */
export function announcementsAfter(
  log: readonly LogEntry[],
  names: readonly string[],
  watermark: number | null,
): { messages: string[]; watermark: number } {
  const last = log.at(-1)?.id ?? -1;
  if (watermark === null) {
    return { messages: [], watermark: last };
  }
  const messages: string[] = [];
  for (const entry of log) {
    if (entry.id > watermark) {
      const text = announcementOf(entry, names);
      if (text !== null) {
        messages.push(text);
      }
    }
  }
  return { messages, watermark: Math.max(watermark, last) };
}
