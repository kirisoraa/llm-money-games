/**
 * The chat log of one tab's games. Gamemaster messages, player messages in the seat colour, money and medal transfers
 * as ledger lines, and private or spectator-only entries with the hidden treatment. The reasoning of each attempt is a
 * collapsed disclosure under its turn; it opens with Enter or Space, as a native summary does. The log stays at the
 * newest entry until the user scrolls up, and then a "Jump to latest" control appears.
 */

import { type UIEvent, useId, useLayoutEffect, useRef, useState } from "react";
import type { Seat } from "../../engine/seats.js";
import type { GameId, LogBody, LogEntry } from "../../engine/types.js";
import type { RunView } from "../../run/projection.js";
import { HiddenValue } from "../components/HiddenValue.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { formatMoney, seatName, seatStyle } from "../format.js";
import { type ChatItem, chatItems, splitFirstSentence } from "./model.js";

/** How close to the end, in pixels, still counts as being at the newest entry. */
const AT_END_PX = 24;

interface ChatLogProps {
  run: RunView;
  games: readonly GameId[];
}

const REASON_LABELS: Record<string, string> = {
  prize: "prize",
  gift: "gift",
  penalty: "penalty",
  stake: "stake",
  bank: "banked",
  briefcase: "briefcase",
};

/** One party of a transfer: the game, the removed pool, or a seat. */
function Party({ party, names }: { party: Seat | "game" | "removed"; names: readonly string[] }) {
  if (party === "game") {
    return <span>The game</span>;
  }
  if (party === "removed") {
    return <span>The removed pool</span>;
  }
  return <SeatLabel seat={party} names={names} />;
}

/** The text of a player's choice, as the log shows it. */
function choiceText(body: Extract<LogBody, { type: "choice" }>): string {
  const { choice } = body;
  switch (choice.kind) {
    case "tickets":
      return `${choice.tickets} tickets`;
    case "number":
      return `the number ${choice.number}`;
    case "contribution":
      return `a contribution of ${formatMoney(choice.amount)}`;
    case "prize":
      return `the prize ${choice.prizeId}`;
    case "vote":
      return choice.accept ? "to accept" : "to reject";
  }
}

/**
 * A gamemaster rules entry. The rules repeat every round and run long, so the entry shows its first sentence, and the
 * rest opens with a native disclosure (Enter and Space open it). A rules text of one sentence has nothing to collapse.
 */
function RulesText({ text }: { text: string }) {
  const { first, rest } = splitFirstSentence(text);
  if (rest === "") {
    return (
      <p className="log-text">
        <span className="log-label">Gamemaster</span> {text}
      </p>
    );
  }
  return (
    <div className="log-rules">
      <p className="log-text">
        <span className="log-label">Gamemaster</span> {first}
      </p>
      <details className="rules-full">
        <summary>Show the full rules</summary>
        <p className="log-text">{rest}</p>
      </details>
    </div>
  );
}

/** The body of one log entry, with the seat marks and the ledger layout that each kind needs. */
function EntryBody({ body, names }: { body: LogBody; names: readonly string[] }) {
  switch (body.type) {
    case "gm":
      return body.tag === "rules" ? (
        <RulesText text={body.text} />
      ) : (
        <p className="log-text">
          <span className="log-label">Gamemaster</span> {body.text}
        </p>
      );
    case "message":
      return (
        <div className="log-speaker">
          <SeatLabel seat={body.seat} names={names} />
          <p className="log-text">{body.text}</p>
        </div>
      );
    case "money":
      return (
        <div className="ledger">
          <span>
            <Party party={body.from} names={names} />
          </span>
          <span className="ledger-amount num">{formatMoney(body.amount)}</span>
          <span>
            <Party party={body.to} names={names} />
          </span>
          <span className="log-label">{REASON_LABELS[body.reason] ?? body.reason}</span>
        </div>
      );
    case "medals":
      return (
        <div className="ledger">
          <span>
            <Party party={body.from} names={names} />
          </span>
          <span className="ledger-amount num">
            {body.count} {body.count === 1 ? "medal" : "medals"}
          </span>
          <span>
            {body.to === "removed" ? "Removed from play" : <Party party={body.to} names={names} />}
          </span>
          <span className="log-label">{body.reason}</span>
        </div>
      );
    case "submitted":
      return (
        <p className="log-text">
          <SeatLabel seat={body.seat} names={names} /> submitted a choice.
        </p>
      );
    case "choice":
      return (
        <p className="log-text">
          <SeatLabel seat={body.seat} names={names} /> chose {choiceText(body)}.
        </p>
      );
    case "done":
      return (
        <p className="log-text">
          <SeatLabel seat={body.seat} names={names} /> is done.
        </p>
      );
    case "draft-split":
      return (
        <p className="log-text">
          <SeatLabel seat={body.seat} names={names} /> drafted a split:{" "}
          <span className="num">{body.split.map((amount) => formatMoney(amount)).join(", ")}</span>
        </p>
      );
  }
}

/**
 * One log entry. A private entry is marked: for the spectator, the compact mark sits before the first line, on the same
 * line as the seat label; for a seat, the entry says who may see it.
 */
function EntryRow({
  entry,
  names,
  spectator,
}: {
  entry: LogEntry;
  names: readonly string[];
  spectator: boolean;
}) {
  const isPrivate = entry.audience.kind !== "public";
  const marked = isPrivate && spectator;
  let classes = "chat-item";
  if (isPrivate) {
    classes += " chat-item--private";
  }
  if (marked) {
    classes += " chat-item--marked";
  }
  return (
    <li className={classes} data-entry-type={entry.body.type}>
      {marked && <HiddenValue compact focusable />}
      <div className="chat-entry">
        {isPrivate && !spectator && (
          <span className="log-label">
            Private
            {entry.audience.kind === "seats"
              ? ` · ${entry.audience.seats.map((seat) => seatName(seat, names)).join(", ")}`
              : ""}
          </span>
        )}
        <EntryBody body={entry.body} names={names} />
      </div>
    </li>
  );
}

/** The reasoning of one attempt, collapsed under its turn. The summary is the control, so Enter and Space open it. */
function ReasoningRow({
  turnSeat,
  attemptNumber,
  text,
  names,
}: {
  turnSeat: Seat;
  attemptNumber: number;
  text: string;
  names: readonly string[];
}) {
  return (
    <li className="chat-item chat-item--reasoning">
      <details className="reasoning" style={seatStyle(turnSeat)}>
        <summary>
          Reasoning · {seatName(turnSeat, names)} · attempt {attemptNumber}
        </summary>
        <pre className="reasoning-text">{text}</pre>
      </details>
    </li>
  );
}

export function ChatLog({ run, games }: ChatLogProps) {
  const headingId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  const items: ChatItem[] = chatItems(run, games);
  const spectator = run.view.kind === "spectator";
  const names = run.game.names;
  // The spectator sees the private entries with the compact mark, so the chat explains the mark once, at its top.
  const showsMark =
    spectator &&
    items.some((item) => item.kind === "entry" && item.entry.audience.kind !== "public");

  // Keeps the newest entry in view after every change, unless the user has scrolled up.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list !== null && atEnd) {
      list.scrollTop = list.scrollHeight;
    }
  });

  const onScroll = (event: UIEvent<HTMLDivElement>): void => {
    const list = event.currentTarget;
    setAtEnd(list.scrollHeight - list.scrollTop - list.clientHeight < AT_END_PX);
  };

  const jumpToLatest = (): void => {
    const list = listRef.current;
    if (list !== null) {
      list.scrollTop = list.scrollHeight;
    }
    setAtEnd(true);
  };

  return (
    <section className="game-section chat" aria-labelledby={headingId}>
      <div className="chat-head">
        <div className="section-head">
          <h2 id={headingId} className="game-heading">
            Chat and reasoning
          </h2>
          {!atEnd && (
            <button type="button" className="button" onClick={jumpToLatest}>
              Jump to latest
            </button>
          )}
        </div>
        {showsMark && (
          <p className="chat-legend">
            <HiddenValue />
            <span>A mark before an entry means that the players may not see it.</span>
          </p>
        )}
      </div>
      <div
        ref={listRef}
        className="chat-scroll"
        tabIndex={0}
        aria-labelledby={headingId}
        onScroll={onScroll}
      >
        {items.length === 0 ? (
          <p className="empty-state">Nothing has been said or done in this game yet.</p>
        ) : (
          <ol className="chat-items">
            {items.map((item) =>
              item.kind === "entry" ? (
                <EntryRow key={item.key} entry={item.entry} names={names} spectator={spectator} />
              ) : (
                <ReasoningRow
                  key={item.key}
                  turnSeat={item.turn.seat}
                  attemptNumber={item.attemptNumber}
                  text={item.text}
                  names={names}
                />
              ),
            )}
          </ol>
        )}
      </div>
    </section>
  );
}
