/**
 * The money each seat earned in each game, as small multiples (docs/DESIGN.md, section 9): six
 * `BarPanel` columns, one per segment, with the values of `segmentEarnings` — the net change of each
 * banked balance in each segment — against the most one player could win from the game's own prizes, as
 * `segmentMaxima`. A segment the run has not reached shows "Not played yet" instead of its columns. The
 * market pays nothing, so its panel has no maximum line and its note says so.
 *
 * The panels sit in a grid of three columns from 80rem and two from 48rem, each with the segment's full
 * name as its title and its `MAXIMUM_NOTES` sentence in the muted colour; the title, the note and the
 * chart of the panels in one grid row are aligned rows of the grid, so their charts start at the same
 * height. Under the grid sits a `Show the numbers` disclosure: seats as rows, segments as columns, and
 * cells such as "$300 of $900 (33.3%)" — the amount, the maximum and the share of it — except for the
 * market, which shows the amount only. A segment the run has not reached shows an em dash in every cell,
 * as the balance chart's table does. A seat the viewer may not see shows the compact hidden mark in its
 * slot and its cells.
 */

import { DEFAULT_RULES } from "../../engine/config.js";
import type { SegmentId } from "../../engine/index.js";
import { SEATS } from "../../engine/seats.js";
import type { RunView } from "../../run/projection.js";
import { BarPanel } from "../charts/BarPanel.js";
import { formatMoneyShort } from "../charts/format.js";
import { HiddenValue } from "../components/HiddenValue.js";
import { SeatLabel } from "../components/SeatLabel.js";
import {
  SEGMENTS,
  SEGMENT_LABELS,
  SEGMENT_SHORT_LABELS,
  reachedSegments,
  segmentEarnings,
} from "../stats/ledger.js";
import { MAXIMUM_NOTES, segmentMaxima } from "../stats/maxima.js";

interface GameEarningsProps {
  run: RunView;
}

/** One table cell: the amount, and with a maximum the maximum and the share of it, or the hidden mark. */
function earningsCell(value: number | null, maximum: number | null) {
  if (value === null) {
    // A seat whose balance the viewer does not know: the same mark as in the standings.
    return <HiddenValue compact />;
  }
  if (maximum === null) {
    // The market pays nothing: the amount is the whole story.
    return <span className="num">{formatMoneyShort(value)}</span>;
  }
  const share = ((value / maximum) * 100).toFixed(1);
  return (
    <span className="num">
      {`${formatMoneyShort(value)} of ${formatMoneyShort(maximum)} (${share}%)`}
    </span>
  );
}

export function GameEarnings({ run }: GameEarningsProps) {
  const earnings = segmentEarnings(run);
  const maxima = segmentMaxima(DEFAULT_RULES);
  const reached = reachedSegments(run);

  return (
    <section className="viz-section viz-game-earnings">
      <figure className="viz-chart">
        <figcaption className="viz-chart-caption">
          <span className="viz-chart-title">Money per game</span>
          <span className="viz-chart-line">
            Net change of each banked balance in each game, against the most one player could win
            from it.
          </span>
        </figcaption>
        <div className="viz-earnings-grid">
          {SEGMENTS.map((segment: SegmentId) => (
            <section className="viz-panel" key={segment}>
              <h3 className="viz-panel-title">{SEGMENT_LABELS[segment]}</h3>
              <p className="viz-panel-note">{MAXIMUM_NOTES[segment]}</p>
              <BarPanel
                name={SEGMENT_SHORT_LABELS[segment]}
                values={earnings[segment]}
                maximum={maxima[segment]}
                played={reached.includes(segment)}
              />
            </section>
          ))}
        </div>
      </figure>
      <details className="viz-chart-numbers">
        <summary>Show the numbers</summary>
        <div className="viz-scroll">
          <table className="viz-table">
            <thead>
              <tr>
                <th scope="col">Seat</th>
                {SEGMENTS.map((segment) => (
                  <th key={segment} scope="col" className="cell-num">
                    {SEGMENT_SHORT_LABELS[segment]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SEATS.map((seat, index) => (
                <tr key={seat}>
                  <th scope="row">
                    <SeatLabel seat={seat} names={run.game.names} />
                  </th>
                  {SEGMENTS.map((segment) =>
                    reached.includes(segment) ? (
                      <td key={segment} className="cell-num">
                        {earningsCell(earnings[segment][index] ?? null, maxima[segment])}
                      </td>
                    ) : (
                      // A segment the run has not reached: the panel says "Not played yet", so the cell does too.
                      <td key={segment} className="cell-num">
                        —
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
