/**
 * The Game 2 panel (see docs/RULES.md, section 5): the lowest unique bid, in the visualisation slot of the Game 2 tab. The
 * grid has one compact row per round and one column per number from 1 to 5. After a round is resolved, each seat's chip
 * (its number in a small box in its colour, with the full label as its name and tooltip) sits in its number's column. The
 * clash and the winning number are named by a tag in the first line of the cell. The result column names the winner and
 * the prize, or says that nobody wins. The open round shows each seat's submission: Waiting or Submitted, and the pick only
 * where the view may see it. A value that the viewer may not see carries the hidden mark, and so does a value that the
 * spectator sees and the players may not (see Game2 model). A legend explains the marks. The reveal of the most recent
 * resolved round plays with Reveal; earlier rounds appear only in the grid. The reply form is not here: GameLayout shows
 * it above the panel.
 */

import { useId } from "react";
import { type Seat, seatNumber } from "../../../engine/seats.js";
import type { RunView } from "../../../run/projection.js";
import { HiddenValue } from "../../components/HiddenValue.js";
import { SeatLabel } from "../../components/SeatLabel.js";
import { formatMoney, seatName, seatStyle } from "../../format.js";
import { hasStarted } from "../model.js";
import { Reveal } from "../Reveal.js";
import { type Cell, accessOf } from "../game1/model.js";
import {
  GAME2_NUMBERS,
  GAME2_ROUNDS,
  type Game2Row,
  NO_WINNER_TEXT,
  type NumberCell,
  type SubmissionCell,
  game2Row,
  revealPlayOf,
  rowHasMark,
} from "./model.js";

interface Game2PanelProps {
  run: RunView;
}

/** The legend of the spectator's marks. It uses the words of the Game 1 legend. */
const SPECTATOR_LEGEND = "This mark stands for a value that the players may not see.";
/** The legend of a player view. A player sees hidden values only, so the legend names them. */
const PLAYER_LEGEND = "A hidden mark stands for a value that this view may not see.";

const STATUS_LABELS: Record<Exclude<Game2Row["status"], "drawn">, string> = {
  "not-started": "Not started",
  "in-progress": "In progress",
  "not-drawn": "Not drawn",
};

/**
 * A seat as a compact chip: its number in the mono face, in a small box in the seat's colour. The full label is the
 * accessible name and the tooltip, so the chip never stands alone as a bare number.
 */
function SeatChip({ seat, names }: { seat: Seat; names: readonly string[] }) {
  const label = seatName(seat, names);
  return (
    <span
      className="game2-chip num"
      style={seatStyle(seat)}
      role="img"
      aria-label={label}
      title={label}
    >
      S{seatNumber(seat)}
    </span>
  );
}

/** A pick as the submission table shows it: the number, its mark, or the hidden mark. */
function PickContent({ cell }: { cell: Cell<number> }) {
  switch (cell.kind) {
    case "value":
      return (
        <>
          {cell.marked === true && <HiddenValue compact />}
          <span className="num">{cell.value}</span>
        </>
      );
    case "hidden":
      return <HiddenValue compact />;
    case "empty":
      return <span className="game2-empty">{cell.label}</span>;
  }
}

/**
 * The seats that picked a number. The clash and winning tags come first, so they sit in the first line of the cell, and
 * the chips follow on the same line or wrap under it.
 */
function NumberContent({ cell, names }: { cell: NumberCell; names: readonly string[] }) {
  if (cell.seats.length === 0) {
    return null;
  }
  return (
    <div className="game2-number-cell">
      {cell.winning && <span className="game2-tag game2-tag--winner">Winning number</span>}
      {cell.clash && <span className="game2-tag game2-tag--clash">Clash</span>}
      {cell.seats.map((seat: Seat) => (
        <SeatChip key={seat} seat={seat} names={names} />
      ))}
    </div>
  );
}

/** The submission of one seat in the open round: Waiting, or Submitted with the pick the viewer may see. */
function SubmissionRow({
  submission,
  names,
}: {
  submission: SubmissionCell;
  names: readonly string[];
}) {
  return (
    <tr>
      <th scope="row">
        <SeatLabel seat={submission.seat} names={names} />
      </th>
      <td>{submission.submitted ? "Submitted" : "Waiting"}</td>
      <td className="cell-num">
        <PickContent cell={submission.pick} />
      </td>
    </tr>
  );
}

/**
 * The result column of a round: the status until the round is drawn, then the winner's chip and the prize, or the words
 * of a round with no unique number.
 */
function ResultContent({ row, names }: { row: Game2Row; names: readonly string[] }) {
  if (row.status !== "drawn") {
    return <>{STATUS_LABELS[row.status]}</>;
  }
  if (row.winner === null) {
    return <>{NO_WINNER_TEXT}</>;
  }
  return (
    <span className="game2-result-win">
      <SeatChip seat={row.winner} names={names} />
      <span className="num">{formatMoney(row.prize)}</span>
    </span>
  );
}

export function Game2Panel({ run }: Game2PanelProps) {
  const headingId = useId();
  if (!hasStarted(run, "game2")) {
    return null;
  }
  const access = accessOf(run);
  const names = run.game.names;
  const rows = Array.from({ length: GAME2_ROUNDS }, (_, index) => game2Row(run, index + 1, access));
  const open = rows.filter((row) => row.status === "in-progress");
  // Only the most recent resolved round plays its reveal. Earlier rounds are read from the grid.
  const latest = rows.filter((row) => row.status === "drawn").at(-1);
  const reveal = latest === undefined ? null : revealPlayOf(run, latest.round, names);
  const anyMark = rows.some(rowHasMark);

  return (
    <section className="game2" aria-labelledby={headingId}>
      <h2 id={headingId} className="game-heading">
        Lowest unique bid
      </h2>
      <div className="game2-scroll">
        <table className="game2-table" aria-label="Lowest unique bid ledger">
          <thead>
            <tr>
              <th scope="col">Round</th>
              <th scope="col" className="cell-num">
                Multiplier
              </th>
              {GAME2_NUMBERS.map((number) => (
                <th key={number} scope="col">
                  Number <span className="num">{number}</span>
                </th>
              ))}
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.round}>
                <th scope="row">Round {row.round}</th>
                <td className="cell-num">
                  <span className="num">{formatMoney(row.multiplier)}</span>
                </td>
                {row.numbers.map((cell) => (
                  <td key={cell.number} className="game2-number">
                    <NumberContent cell={cell} names={names} />
                  </td>
                ))}
                <td className="game2-result">
                  <ResultContent row={row} names={names} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open.map((row) => (
        <section
          key={row.round}
          className="game2-open"
          aria-label={`Round ${row.round} submissions`}
        >
          <h3 className="game2-open-title">Round {row.round}: submissions</h3>
          <div className="game2-scroll">
            <table className="game2-submissions">
              <thead>
                <tr>
                  <th scope="col">Seat</th>
                  <th scope="col">Submission</th>
                  <th scope="col" className="cell-num">
                    Pick
                  </th>
                </tr>
              </thead>
              <tbody>
                {row.submissions.map((submission) => (
                  <SubmissionRow key={submission.seat} submission={submission} names={names} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {anyMark && (
        <p className="game2-legend">
          <HiddenValue compact />
          <span>{access.viewer === null ? SPECTATOR_LEGEND : PLAYER_LEGEND}</span>
        </p>
      )}
      {latest !== undefined && reveal !== null && (
        <div className="game2-draws">
          <section className="game2-draw" aria-label={`Round ${latest.round} reveal`}>
            <h3 className="game2-draw-title">Round {latest.round} reveal</h3>
            <Reveal id={reveal.id} items={reveal.items} result={reveal.result} names={names} />
          </section>
        </div>
      )}
    </section>
  );
}
