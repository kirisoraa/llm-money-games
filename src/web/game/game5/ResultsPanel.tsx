/**
 * The final results of the run (see docs/RULES.md, section 10.3): one row per player, with the net change of each segment,
 * the final balance and the medals. The projection gives the rows only once the run has finished (run.results), so every
 * viewer sees the same table, and nothing in it is a secret. Each row's segment changes add up to its final balance. The
 * highest final balance carries the word "Highest" under its amount, with the signal accent. A tie marks every top
 * balance. The table scrolls inside its own box, so a narrow column never scrolls the page sideways.
 */

import { useId } from "react";
import type { FinalResult, SegmentId } from "../../../engine/results.js";
import { seatLabel, seatNumber } from "../../../engine/seats.js";
import { formatMoney, seatStyle } from "../../format.js";

interface ResultsPanelProps {
  results: readonly FinalResult[];
}

/** The segment columns, in the order they are played (see RULES.md, section 10.3). */
const SEGMENT_COLUMNS: readonly { id: SegmentId; label: string }[] = [
  { id: "game1", label: "Game 1" },
  { id: "game2", label: "Game 2" },
  { id: "game3", label: "Game 3" },
  { id: "game4", label: "Game 4" },
  { id: "market", label: "Medal market" },
  { id: "game5", label: "Game 5" },
];

/** The name of a player, or the seat's label when the name is blank. */
function nameOf(row: FinalResult): string {
  return row.name.trim() === "" ? seatLabel(row.seat) : row.name;
}

export function ResultsPanel({ results }: ResultsPanelProps) {
  const headingId = useId();
  // Negative infinity makes an empty table mark nothing; a tie gives the same top balance to each of its rows.
  const highest = results.reduce(
    (top, row) => Math.max(top, row.finalBalance),
    Number.NEGATIVE_INFINITY,
  );

  return (
    <section className="game5-results" aria-labelledby={headingId}>
      <h2 id={headingId} className="game-heading">
        Final results
      </h2>
      <p className="game5-note">
        Each segment shows the net change of a player&apos;s balance. Game 5 includes the final
        discussion, and Game 3 counts the stack added to the banked balance.
      </p>
      <div className="game5-results-scroll">
        <table className="game5-results-table" aria-label="Final results by player">
          <thead>
            <tr>
              <th scope="col">Seat</th>
              <th scope="col">Player</th>
              {SEGMENT_COLUMNS.map((column) => (
                <th key={column.id} scope="col" className="cell-num">
                  {column.label}
                </th>
              ))}
              <th scope="col" className="cell-num">
                Final balance
              </th>
              <th scope="col" className="cell-num">
                Medals
              </th>
            </tr>
          </thead>
          <tbody>
            {results.map((row) => {
              const isHighest = row.finalBalance === highest;
              return (
                <tr key={row.seat} className={isHighest ? "game5-results-top" : undefined}>
                  <td>
                    <span
                      className="game5-chip num"
                      style={seatStyle(row.seat)}
                      title={seatLabel(row.seat)}
                    >
                      S{seatNumber(row.seat)}
                    </span>
                  </td>
                  <th scope="row">{nameOf(row)}</th>
                  {SEGMENT_COLUMNS.map((column) => (
                    <td key={column.id} className="cell-num num">
                      {formatMoney(row.segments[column.id])}
                    </td>
                  ))}
                  <td className="cell-num">
                    <span className="game5-results-final">
                      <span className="num">{formatMoney(row.finalBalance)}</span>
                      {isHighest && (
                        <span className="tag tag--signal game5-results-tag">Highest</span>
                      )}
                    </span>
                  </td>
                  <td className="cell-num num">{row.medals}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
