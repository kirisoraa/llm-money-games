/**
 * The chat log of one tab's games. Gamemaster messages, player messages in the seat colour, money and medal transfers
 * as ledger lines, and private or spectator-only entries with the hidden treatment. A gamemaster entry for some seats names
 * them, in the spectator view and in a finished run. The right-side aside holds ledger reasons and reasoning buttons.
 * Reasoning opens below its output line with a button, or in a
 * standalone disclosure if there is no output line. Both controls work with Enter and Space. The log stays at the
 * newest entry until the user scrolls up, and then a "Jump to latest" control appears.
 */

import { Fragment, type UIEvent, useId, useLayoutEffect, useRef, useState } from "react";
import type { Seat } from "../../engine/seats.js";
import type { GameId, LogBody, LogEntry } from "../../engine/types.js";
import type { RunView } from "../../run/projection.js";
import { HiddenValue } from "../components/HiddenValue.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { formatMoney, seatName, seatStyle } from "../format.js";
import { type ChatItem, type ReasoningAttempt, chatItems, splitFirstSentence } from "./model.js";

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
 * The label of a gamemaster entry. An entry with seats as its audience names them after the label, with their colours,
 * when the viewer may see who the recipients are (see EntryRow). A seat that reads its own private entry while the run
 * goes on sees "to you" after the label, then the other recipients of the entry, if there are any. Otherwise the label
 * stands alone.
 */
function GamemasterLabel({
  recipients,
  names,
  toYou,
}: {
  recipients: readonly Seat[] | null;
  names: readonly string[];
  toYou: boolean;
}) {
  const named = recipients ?? [];
  return (
    <>
      <span className="log-label">Gamemaster</span>
      {toYou && " to you"}
      {named.length > 0 && (
        <>
          {toYou ? ", " : " to "}
          {named.map((seat, index) => (
            <Fragment key={seat}>
              {index > 0 && ", "}
              <SeatLabel seat={seat} names={names} />
            </Fragment>
          ))}
        </>
      )}
    </>
  );
}

/**
 * A gamemaster rules entry. The rules repeat every round and run long, so the entry shows its first sentence, and the
 * rest opens with a native disclosure (Enter and Space open it). A rules text of one sentence has nothing to collapse.
 */
function RulesText({
  text,
  recipients,
  names,
  toYou,
}: {
  text: string;
  recipients: readonly Seat[] | null;
  names: readonly string[];
  toYou: boolean;
}) {
  const { first, rest } = splitFirstSentence(text);
  if (rest === "") {
    return (
      <p className="log-text">
        <GamemasterLabel recipients={recipients} names={names} toYou={toYou} /> {text}
      </p>
    );
  }
  return (
    <div className="log-rules">
      <p className="log-text">
        <GamemasterLabel recipients={recipients} names={names} toYou={toYou} /> {first}
      </p>
      <details className="rules-full">
        <summary>Show the full rules</summary>
        <p className="log-text">{rest}</p>
      </details>
    </div>
  );
}

/**
 * The body of one log entry, with the seat marks and the ledger layout that each kind needs. The recipients are the seats
 * that a gamemaster entry names, or null when the viewer does not show them.
 */
function EntryBody({
  body,
  names,
  recipients,
  toYou,
}: {
  body: LogBody;
  names: readonly string[];
  recipients: readonly Seat[] | null;
  toYou: boolean;
}) {
  switch (body.type) {
    case "gm":
      return body.tag === "rules" ? (
        <RulesText text={body.text} recipients={recipients} names={names} toYou={toYou} />
      ) : (
        <p className="log-text">
          <GamemasterLabel recipients={recipients} names={names} toYou={toYou} /> {body.text}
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
 * line as the seat label; for a seat, the entry says who may see it. The recipients of a gamemaster entry are shown to the
 * spectator and in a finished run (`showRecipients`). A seat in a run that is still going sees only the entries that
 * name it, and it names only the other recipients of those entries ("you" is its own seat). Reasoning, when attached,
 * opens across the full row below the entry.
 */
function EntryRow({
  entry,
  reasoning,
  names,
  spectator,
  viewer,
  showRecipients,
}: {
  entry: LogEntry;
  reasoning: readonly ReasoningAttempt[];
  names: readonly string[];
  spectator: boolean;
  viewer: Seat | null;
  showRecipients: boolean;
}) {
  const reasoningId = useId();
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const firstAttempt = reasoning[0];
  const isPrivate = entry.audience.kind !== "public";
  const marked = isPrivate && spectator;
  // A seat reads its own private entries as addressed to it while the run goes on. A finished run names the recipients.
  const toYou = isPrivate && !spectator && !showRecipients;
  // The seats that a gamemaster line names. A finished run and the spectator name every recipient. A seat that reads its
  // own entry while the run goes on names the other recipients, because "you" is its own seat.
  const seats = entry.audience.kind === "seats" ? entry.audience.seats : null;
  let recipients: readonly Seat[] | null = null;
  if (showRecipients) {
    recipients = seats;
  } else if (toYou && seats !== null) {
    recipients = seats.filter((seat) => seat !== viewer);
  }
  // A gamemaster line that names its recipients, or says "to you", carries the label itself, so no separate label follows.
  const labelInLine = entry.body.type === "gm" && (recipients !== null || toYou);
  const labelShown = isPrivate && !spectator && !labelInLine;
  // A seat's own entry that is not a gamemaster line says so: only the seat sees it while the run goes on. An entry that
  // other seats share, such as a Game 5 discussion, names them, because the seat is not the only one who sees it.
  const privateLabel = toYou
    ? onlyYouLabel(recipients, names)
    : `Private${
        entry.audience.kind === "seats"
          ? ` · ${entry.audience.seats.map((seat) => seatName(seat, names)).join(", ")}`
          : ""
      }`;
  let classes = "chat-item";
  if (isPrivate) {
    classes += " chat-item--private";
  }
  if (marked) {
    classes += " chat-item--marked";
  }
  const { body } = entry;
  const reason =
    body.type === "money"
      ? (REASON_LABELS[body.reason] ?? body.reason)
      : body.type === "medals"
        ? body.reason
        : null;
  const hasAside = reason !== null || firstAttempt !== undefined;
  if (hasAside) {
    classes += " chat-item--with-aside";
  }
  const toggleLabel = firstAttempt && `Reasoning of ${seatName(firstAttempt.seat, names)}`;
  return (
    <li className={classes} data-entry-type={entry.body.type}>
      {marked && <HiddenValue compact focusable />}
      <div className="chat-entry">
        {labelShown && <span className="log-label">{privateLabel}</span>}
        <EntryBody body={body} names={names} recipients={recipients} toYou={toYou} />
      </div>
      {hasAside && (
        <div className="chat-aside">
          {reason !== null && <span className="log-label">{reason}</span>}
          {firstAttempt !== undefined && (
            <button
              type="button"
              className="reasoning-toggle log-label"
              aria-expanded={reasoningOpen}
              aria-controls={reasoningId}
              aria-label={toggleLabel}
              title={toggleLabel}
              onClick={() => setReasoningOpen(!reasoningOpen)}
            >
              <ReasoningLabel />
            </button>
          )}
        </div>
      )}
      {firstAttempt !== undefined && (
        <div className="reasoning-inline" id={reasoningId} hidden={!reasoningOpen}>
          {reasoningOpen &&
            reasoning.map((attempt) => (
              <div key={attempt.key}>
                {reasoning.length > 1 && (
                  <span className="reasoning-attempt-label">
                    Attempt {attempt.attemptNumber}
                    {attempt.rejected && " · rejected"}
                  </span>
                )}
                <pre className="reasoning-text">{attempt.text}</pre>
              </div>
            ))}
        </div>
      )}
    </li>
  );
}

/** The toggle and its legend share the same visible label. */
function ReasoningLabel() {
  return (
    <>
      Reasoning{" "}
      <span className="reasoning-chevron" aria-hidden="true">
        ▸
      </span>
    </>
  );
}

/**
 * The label of a seat's own private entry that is not a gamemaster line, while the run goes on. The seat is the only one
 * who sees it, unless other seats share it, which the label then names.
 */
function onlyYouLabel(others: readonly Seat[] | null, names: readonly string[]): string {
  if (others === null || others.length === 0) {
    return "Only you see this";
  }
  return `Only you and ${others.map((seat) => seatName(seat, names)).join(", ")} see this`;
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
  const viewer = run.view.kind === "player" ? run.view.seat : null;
  // The spectator sees everything, and every viewer sees everything once the run is finished (see projection.ts).
  const showRecipients = spectator || run.game.finished;
  const names = run.game.names;
  // The spectator sees the private entries with the compact mark, so the chat explains the mark once, at its top.
  const hasMarks =
    spectator &&
    items.some((item) => item.kind === "entry" && item.entry.audience.kind !== "public");

  const hasToggles = items.some((item) => item.kind === "entry" && item.reasoning.length > 0);
  const listClasses = ["chat-items", hasMarks && "chat-items--marks"].filter(Boolean).join(" ");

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
        {hasMarks && (
          <p className="chat-legend">
            <HiddenValue />
            <span>A mark before an entry means that the players may not see it.</span>
          </p>
        )}
        {hasToggles && (
          <p className="chat-legend">
            <span className="log-label">
              <ReasoningLabel />
            </span>
            <span>opens the model's reasoning for that line.</span>
          </p>
        )}
      </div>
      <div
        ref={listRef}
        className="chat-scroll"
        role="log"
        tabIndex={0}
        aria-labelledby={headingId}
        onScroll={onScroll}
      >
        {items.length === 0 ? (
          <p className="empty-state">Nothing has been said or done in this game yet.</p>
        ) : (
          <ol className={listClasses}>
            {items.map((item) =>
              item.kind === "entry" ? (
                <EntryRow
                  key={item.key}
                  entry={item.entry}
                  reasoning={item.reasoning}
                  names={names}
                  spectator={spectator}
                  viewer={viewer}
                  showRecipients={showRecipients}
                />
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
