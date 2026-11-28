/**
 * The Game 5 panel (see docs/RULES.md, section 9): the ultimatum, in the visualisation slot of the Game 5 tab. It shows the
 * briefcase and its holder, the attempt out of three and the turns left of the open discussion, the latest public draft
 * split, and the latest binding proposal. A proposal is private: the holder and the spectator see every amount, and another
 * player sees its own amount only. The spectator sees the votes of the four other players, and a player view of a run that
 * goes on shows the outcome alone. The outcome of the latest vote, or the car, plays with Reveal. The scoreboard keeps the
 * balances and the medals, so they are not repeated here. A value that the viewer may not see carries the hidden mark, and
 * so does a value that the spectator sees and the players may not. One legend explains the marks.
 */

import { useId } from "react";
import type { Cents } from "../../../engine/money.js";
import { type Seat, seatNumber } from "../../../engine/seats.js";
import type { RunView } from "../../../run/projection.js";
import { HiddenValue } from "../../components/HiddenValue.js";
import { formatMoney, seatName, seatStyle } from "../../format.js";
import { type Cell, accessOf } from "../game1/model.js";
import { hasStarted } from "../model.js";
import { Reveal } from "../Reveal.js";
import {
  GAME5_MAX_ATTEMPTS,
  GAME5_VOTES_REQUIRED,
  type ProposalPlay,
  type SeatAmount,
  type SeatVote,
  game5Model,
} from "./model.js";

interface Game5PanelProps {
  run: RunView;
}

/** The legend of the spectator's marks. It uses the words of the other panels' legends. */
const SPECTATOR_LEGEND = "This mark stands for a value that the players may not see.";
/** The legend of a player view. A player sees hidden values only, so the legend names them. */
const PLAYER_LEGEND = "A hidden mark stands for a value that this view may not see.";
/** The rule of the ultimatum, in one line under the heading. */
const RULES_NOTE = `The holder proposes a split of the briefcase, which the four other players vote on, or takes the car. A split passes with at least ${GAME5_VOTES_REQUIRED} accept votes, and the votes stay secret until the run ends.`;

/** A seat as a compact chip: its number in the mono face, in a small box in the seat's colour, named in full in the tooltip. */
function SeatChip({ seat, names }: { seat: Seat; names: readonly string[] }) {
  const label = seatName(seat, names);
  return (
    <span
      className="game5-chip num"
      style={seatStyle(seat)}
      role="img"
      aria-label={label}
      title={label}
    >
      S{seatNumber(seat)}
    </span>
  );
}

/** An amount of a split: the amount, with the compact mark in front of a marked amount, or the hidden mark alone. */
function AmountContent({ cell }: { cell: Cell<Cents> }) {
  switch (cell.kind) {
    case "value":
      return (
        <>
          {cell.marked === true && <HiddenValue compact />}
          <span className="num">{formatMoney(cell.value)}</span>
        </>
      );
    case "hidden":
      return <HiddenValue compact />;
    case "empty":
      return <span className="game5-empty">{cell.label}</span>;
  }
}

/** A vote: the word of the vote, with the compact mark in front of a marked vote, or the label of a vote not yet cast. */
function VoteContent({ cell }: { cell: Cell<boolean> }) {
  switch (cell.kind) {
    case "value":
      return (
        <>
          {cell.marked === true && <HiddenValue compact />}
          <span>{cell.value ? "Accept" : "Reject"}</span>
        </>
      );
    case "hidden":
      return <HiddenValue compact />;
    case "empty":
      return <span className="game5-empty">{cell.label}</span>;
  }
}

/** A five-seat row of amounts: each seat's chip, then its amount, in seat order. */
function SplitRow({
  amounts,
  names,
}: {
  amounts: readonly SeatAmount[];
  names: readonly string[];
}) {
  return (
    <ol className="game5-split">
      {amounts.map((item) => (
        <li key={item.seat} className="game5-split-item">
          <SeatChip seat={item.seat} names={names} />
          <span className="game5-split-amount">
            <AmountContent cell={item.amount} />
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The votes of the four voters on the latest proposal, in seat order. */
function VotesList({ votes, names }: { votes: readonly SeatVote[]; names: readonly string[] }) {
  return (
    <ul className="game5-votes" aria-label="Votes">
      {votes.map((item) => (
        <li key={item.seat} className="game5-vote">
          <SeatChip seat={item.seat} names={names} />
          <span className="game5-vote-word">
            <VoteContent cell={item.vote} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The line of the open vote, in the viewer's words. A voter is one of the four other players, so it reads "You and the three
 * other voters". The spectator and the holder, who does not vote, read "The four other players".
 */
function votingLine(attempt: number, maxAttempts: number, voter: boolean): string {
  const who = voter ? "You and the three other voters are" : "The four other players are";
  return `${who} voting on binding proposal ${attempt} of ${maxAttempts}.`;
}

/** The state of the latest proposal in words: its vote, or its outcome once the vote has closed. */
function proposalStatus(proposal: ProposalPlay): string {
  if (proposal.accepted === null) {
    return "Vote open";
  }
  return proposal.accepted ? "Accepted" : "Rejected";
}

export function Game5Panel({ run }: Game5PanelProps) {
  const headingId = useId();
  if (!hasStarted(run, "game5")) {
    return null;
  }
  const access = accessOf(run);
  const model = game5Model(run, access);
  if (model === null) {
    return null;
  }
  const names = run.game.names;
  const { proposal, draft, outcome, turnsLeft } = model;

  return (
    <section className="game5" aria-labelledby={headingId}>
      <h2 id={headingId} className="game-heading">
        The ultimatum
      </h2>
      <p className="game5-note">{RULES_NOTE}</p>
      <dl className="game5-facts">
        <div>
          <dt className="facts-label">Briefcase</dt>
          <dd className="num">{formatMoney(model.briefcase)}</dd>
        </div>
        <div>
          <dt className="facts-label">Holder</dt>
          <dd className="game5-holder">
            <SeatChip seat={model.holder} names={names} />
            <span>{seatName(model.holder, names)}</span>
          </dd>
        </div>
        <div>
          <dt className="facts-label">Attempt</dt>
          <dd className="num">
            {model.attempt} of {model.maxAttempts}
          </dd>
        </div>
        {turnsLeft !== null && (
          <div>
            <dt className="facts-label">Turns left</dt>
            <dd className="num">{turnsLeft.left === null ? "No limit" : turnsLeft.left}</dd>
          </div>
        )}
      </dl>
      {model.openStep === "negotiating" && (
        <p className="game5-status">
          Attempt {model.attempt} of {model.maxAttempts} is in negotiation.
        </p>
      )}
      {model.openStep === "voting" && (
        <p className="game5-status">
          {votingLine(
            model.attempt,
            model.maxAttempts,
            access.viewer !== null && access.viewer !== model.holder,
          )}
        </p>
      )}
      {draft !== null && (
        <section className="game5-block" aria-label="Draft split">
          <h3 className="game5-subtitle">
            Draft split <span className="game5-status">Public, not binding</span>
          </h3>
          <SplitRow
            amounts={draft.map((item) => ({
              seat: item.seat,
              amount: { kind: "value", value: item.amount },
            }))}
            names={names}
          />
        </section>
      )}
      {proposal !== null ? (
        <section className="game5-block" aria-label={`Binding proposal ${proposal.index}`}>
          <h3 className="game5-subtitle">
            Binding proposal {proposal.index} of {GAME5_MAX_ATTEMPTS}{" "}
            <span className="game5-status">{proposalStatus(proposal)}</span>
          </h3>
          <SplitRow amounts={proposal.amounts} names={names} />
          {proposal.votes !== null && <VotesList votes={proposal.votes} names={names} />}
        </section>
      ) : (
        <p className="game5-empty">
          {model.car
            ? "The holder took the car, so no binding proposal was made."
            : "No binding proposal yet."}
        </p>
      )}
      {outcome !== null && (
        <section className="game5-draw" aria-label="Game 5 outcome">
          <h3 className="game5-draw-title">Outcome</h3>
          <Reveal id={outcome.id} items={[]} result={outcome.result} names={names} />
        </section>
      )}
      {model.marked && (
        <p className="game5-legend">
          <HiddenValue compact />
          <span>{access.viewer === null ? SPECTATOR_LEGEND : PLAYER_LEGEND}</span>
        </p>
      )}
    </section>
  );
}
