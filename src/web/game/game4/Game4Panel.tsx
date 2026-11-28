/**
 * The Game 4 panel (see docs/RULES.md, section 7): pick a prize, in the visualisation slot of the Game 4 tab. The table of
 * the round holds the five cards as tiles. Each tile has its label, a Boosted tag where the round is boosted, and, once the
 * round is resolved, its state in text and pattern: claimed by a seat, a clash with the seats that picked it, or unclaimed.
 * Under the cards, one line lists the seats of the open round as Submitted or Negotiating, with the pick of each submitted
 * seat where the view may see it. Earlier rounds are a compact ledger, below the clean sweep state. The medals, the money
 * and the briefcase are on the scoreboard, not here. The reveal of the most recent resolved round plays with Reveal. A value
 * that the viewer may not see carries the hidden mark, and so does a value that the spectator sees and the players may not
 * (see Game1Access.marks). A legend explains the marks. The reply form is not here: GameLayout shows it above the panel.
 * The medal market (see MarketPanel.tsx) is the second panel of the Game 4 tab, under this one, from the start of its window.
 */

import { useId } from "react";
import { type Seat, seatNumber } from "../../../engine/seats.js";
import type { RunView } from "../../../run/projection.js";
import { HiddenValue } from "../../components/HiddenValue.js";
import { formatMoney, seatName, seatStyle } from "../../format.js";
import { type Cell, accessOf } from "../game1/model.js";
import { hasStarted } from "../model.js";
import { Reveal } from "../Reveal.js";
import type { RoundStatus } from "../rounds.js";
import { MarketPanel } from "./MarketPanel.js";
import {
  type CardCell,
  GAME4_ROUNDS,
  type Game4Row,
  type SeatRow,
  cleanSweepText,
  game4Row,
  revealPlayOf,
  rowHasMark,
  tableRowOf,
} from "./model.js";

interface Game4PanelProps {
  run: RunView;
}

/** The legend of the spectator's marks. It uses the words of the other panels' legends. */
const SPECTATOR_LEGEND = "This mark stands for a value that the players may not see.";
/** The legend of a player view. A player sees hidden values only, so the legend names them. */
const PLAYER_LEGEND = "A hidden mark stands for a value that this view may not see.";
/** The rule of the picks, in one line under the heading. */
const RULES_NOTE =
  "Each seat secretly picks one card, and the picks are revealed together. A card picked by one seat goes to that seat. A card picked by two or more seats, and an unpicked card, go to nobody.";

const STATUS_LABELS: Record<RoundStatus, string> = {
  "not-started": "Not started",
  "in-progress": "In progress",
  "not-drawn": "Not played",
  drawn: "Resolved",
};

/** A seat as a compact chip: its number in the mono face, in a small box in the seat's colour, named in full in the tooltip. */
function SeatChip({ seat, names }: { seat: Seat; names: readonly string[] }) {
  const label = seatName(seat, names);
  return (
    <span
      className="game4-chip num"
      style={seatStyle(seat)}
      role="img"
      aria-label={label}
      title={label}
    >
      S{seatNumber(seat)}
    </span>
  );
}

/** A value of a cell as the table shows it: the amount, the compact mark in front of a marked value, or the hidden mark. */
function ValueContent({ cell }: { cell: Cell<string> }) {
  switch (cell.kind) {
    case "value":
      return (
        <>
          {cell.marked === true && <HiddenValue compact />}
          <span>{cell.value}</span>
        </>
      );
    case "hidden":
      return <HiddenValue compact />;
    case "empty":
      return <span className="game4-empty">{cell.label}</span>;
  }
}

/** A payment that the minus card's holder makes to the game: the amount, or the hidden mark. */
function PaidContent({ cell }: { cell: Cell<number> }) {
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
      return <span className="game4-empty">{cell.label}</span>;
  }
}

/** The state of a card in words, with its chips. The words carry the state, so the state does not depend on colour. */
function CardState({ card, names }: { card: CardCell; names: readonly string[] }) {
  switch (card.status) {
    case "open":
      return <span className="game4-state">Open</span>;
    case "claimed":
      return (
        <span className="game4-state">
          Claimed by {card.seat !== null && <SeatChip seat={card.seat} names={names} />}
        </span>
      );
    case "clash":
      return (
        <span className="game4-state game4-state--clash">
          <strong>Clash: nobody gets it</strong>
          <span className="game4-pickers">
            Picked by{" "}
            {card.pickers.map((seat) => (
              <SeatChip key={seat} seat={seat} names={names} />
            ))}
          </span>
        </span>
      );
    case "unclaimed":
      return <span className="game4-state game4-state--unclaimed">Unclaimed</span>;
  }
}

/** One card tile of the table: the id and label, the Boosted tag, the state, and the payment of a minus card. */
function CardTile({ card, names }: { card: CardCell; names: readonly string[] }) {
  return (
    <li className={`game4-card game4-card--${card.status}`}>
      <div className="game4-card-head">
        <span className="game4-card-id num">{card.id}</span>
        {card.boosted && <span className="game4-tag game4-tag--boosted">Boosted</span>}
      </div>
      <span className="game4-card-value num">{card.label}</span>
      <CardState card={card} names={names} />
      {card.paid !== null && (
        <span className="game4-paid">
          Pays the game: <PaidContent cell={card.paid} />
        </span>
      )}
    </li>
  );
}

/**
 * A submitted seat in the seats line: its chip, then an arrow and its pick. The pick is the card's id where the view may see
 * it, marked for the spectator, and the hidden mark where the view may not. A player therefore sees the card id of its own
 * pick only, and a hidden mark for each other submitted seat.
 */
function SubmittedSeat({ seat, names }: { seat: SeatRow; names: readonly string[] }) {
  return (
    <span className="game4-seat">
      <SeatChip seat={seat.seat} names={names} />
      {seat.pick.kind !== "empty" && (
        <span className="game4-seat-pick num">
          {" "}
          → <ValueContent cell={seat.pick} />
        </span>
      )}
    </span>
  );
}

/**
 * The seats of the open round, in one line under the cards: the submitted seats, with their picks where the view may see
 * them, and then the seats still negotiating.
 */
function SeatsLine({ row, names }: { row: Game4Row; names: readonly string[] }) {
  const submitted = row.seats.filter((seat) => seat.submitted);
  const negotiating = row.seats.filter((seat) => !seat.submitted);
  return (
    <section className="game4-open" aria-label={`Round ${row.round} seats`}>
      <p className="game4-seats">
        <span className="game4-seats-group">
          <span className="facts-label">Submitted:</span>
          {submitted.length === 0 ? (
            <span className="game4-empty">none</span>
          ) : (
            submitted.map((seat) => <SubmittedSeat key={seat.seat} seat={seat} names={names} />)
          )}
        </span>
        <span className="game4-seats-group">
          <span className="facts-label">Negotiating:</span>
          {negotiating.length === 0 ? (
            <span className="game4-empty">none</span>
          ) : (
            negotiating.map((seat) => (
              <span key={seat.seat} className="game4-seat">
                <SeatChip seat={seat.seat} names={names} />
              </span>
            ))
          )}
        </span>
      </p>
    </section>
  );
}

/** The cards of the table's round, as tiles in one row (wrapping only when the column is narrow). */
function TableRound({ row, names }: { row: Game4Row; names: readonly string[] }) {
  return (
    <section className="game4-table-round" aria-label={`Round ${row.round} cards`}>
      <h3 className="game4-subtitle">
        Round {row.round}: cards <span className="game4-status">{STATUS_LABELS[row.status]}</span>
      </h3>
      <ol className="game4-cards">
        {row.cards.map((card) => (
          <CardTile key={card.id} card={card} names={names} />
        ))}
      </ol>
    </section>
  );
}

/** The cards of a ledger row, each with its state: a seat's chip for a claim, or the word for a clash or no claim. */
function LedgerCards({ row, names }: { row: Game4Row; names: readonly string[] }) {
  return (
    <ul className="game4-pills">
      {row.cards.map((card) => (
        <li key={card.id} className={`game4-pill game4-pill--${card.status}`}>
          <span className="num">{card.id}</span>
          <span className="num">{card.label}</span>
          {card.status === "claimed" && card.seat !== null && (
            <SeatChip seat={card.seat} names={names} />
          )}
          {card.status === "clash" && <span>Clash: nobody</span>}
          {card.status === "unclaimed" && <span>Unclaimed</span>}
        </li>
      ))}
    </ul>
  );
}

/** The earlier rounds as a compact ledger: one row per round, its status, its cards and its clean sweep. */
function Ledger({ rows, names }: { rows: Game4Row[]; names: readonly string[] }) {
  return (
    <section className="game4-ledger" aria-label="Rounds of the prize pick">
      <h3 className="game4-subtitle">Rounds</h3>
      <table className="game4-table" aria-label="Pick a prize ledger">
        <thead>
          <tr>
            <th scope="col">Round</th>
            <th scope="col">Status</th>
            <th scope="col">Cards</th>
            <th scope="col">Clean sweep</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.round}>
              <th scope="row">Round {row.round}</th>
              <td>{STATUS_LABELS[row.status]}</td>
              <td>
                {row.cards.length === 0 ? (
                  <span className="game4-empty">—</span>
                ) : (
                  <LedgerCards row={row} names={names} />
                )}
              </td>
              <td>
                {row.status === "drawn" ? (
                  row.cleanSweep ? (
                    "Yes"
                  ) : (
                    "No"
                  )
                ) : (
                  <span className="game4-empty">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function Game4Panel({ run }: Game4PanelProps) {
  const headingId = useId();
  if (!hasStarted(run, "game4")) {
    return null;
  }
  const access = accessOf(run);
  const names = run.game.names;
  const rows = Array.from({ length: GAME4_ROUNDS }, (_, index) => game4Row(run, index + 1, access));
  const table = tableRowOf(rows);
  const openRow = rows.find((row) => row.status === "in-progress");
  // Only the most recent resolved round plays its reveal. Earlier rounds are read from the ledger.
  const latest = rows.filter((row) => row.status === "drawn").at(-1);
  const reveal = latest === undefined ? null : revealPlayOf(run, latest.round, names);

  // The marks of this panel are the picks of the open round and the payments of the minus cards. The balances and the
  // briefcase are marked on the scoreboard, which has its own legend.
  const anyMark = [table, openRow].some((row) => row !== undefined && rowHasMark(row));

  return (
    <>
      <section className="game4" aria-labelledby={headingId}>
        <h2 id={headingId} className="game-heading">
          Pick a prize
        </h2>
        <p className="game4-note">{RULES_NOTE}</p>
        {table === undefined ? (
          <p className="game4-empty">No round has started yet.</p>
        ) : (
          <TableRound row={table} names={names} />
        )}
        {openRow !== undefined && <SeatsLine row={openRow} names={names} />}
        <p className="game4-clean">
          <span className="facts-label">Clean sweep</span> {cleanSweepText(rows)}
        </p>
        <Ledger rows={rows} names={names} />
        {anyMark && (
          <p className="game4-legend">
            <HiddenValue compact />
            <span>{access.viewer === null ? SPECTATOR_LEGEND : PLAYER_LEGEND}</span>
          </p>
        )}
        {latest !== undefined && reveal !== null && (
          <div className="game4-draws">
            <section className="game4-draw" aria-label={`Round ${latest.round} reveal`}>
              <h3 className="game4-draw-title">Round {latest.round} reveal</h3>
              <Reveal id={reveal.id} items={reveal.items} result={reveal.result} names={names} />
            </section>
          </div>
        )}
      </section>
      <MarketPanel run={run} />
    </>
  );
}
