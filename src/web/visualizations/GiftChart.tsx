/**
 * The money and the medals each seat gave and received as gifts (docs/DESIGN.md, section 9), from
 * `giftTotals`: one `DivergingBars` row per seat — the money given to the left of the centre rule,
 * the money received to the right — and, under a row, the medals given and received as text, for
 * example "Medals: gave 1, got 0", but only for a seat that gave or got at least one medal. When
 * the run gave no medal at all, one line under the bars says "No medals were given." The Game 3
 * stack gifts move stack money, so the caption says that Game 3 gifts moved stack money. A run
 * without any gift shows "No gifts yet." in place of the bars. Under the chart sits a `Show the
 * numbers` disclosure with the same numbers as a table, so nothing is only in the drawing.
 */

import { SEATS } from "../../engine/seats.js";
import type { RunView } from "../../run/projection.js";
import { type DivergingBar, DivergingBars } from "../charts/DivergingBars.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { formatMoney } from "../format.js";
import { giftTotals } from "../stats/ledger.js";

interface GiftChartProps {
  run: RunView;
}

/** True when the run has no gift at all: no money and no medals moved between two seats. */
function hasGift(totals: ReturnType<typeof giftTotals>): boolean {
  return totals.some(
    (total) =>
      total.moneyGiven !== 0 ||
      total.moneyReceived !== 0 ||
      total.medalsGiven !== 0 ||
      total.medalsReceived !== 0,
  );
}

export function GiftChart({ run }: GiftChartProps) {
  const totals = giftTotals(run);
  const rows: DivergingBar[] = totals.map((total, index) => ({
    seat: SEATS[index] ?? 0,
    given: total.moneyGiven,
    received: total.moneyReceived,
  }));
  // A seat with no medal gift at all gets no medal line under its row; when the run gave no medal at
  // all, one line under the bars says so instead of a row per seat.
  const anyMedalGift = totals.some((total) => total.medalsGiven > 0 || total.medalsReceived > 0);

  return (
    <section className="viz-section viz-gift-chart">
      <figure className="viz-chart">
        <figcaption className="viz-chart-caption">
          <span className="viz-chart-title">Gifts</span>
          <span className="viz-chart-line">
            Money and medals that each player gave and received. Game 3 gifts moved stack money.
          </span>
        </figcaption>
        {hasGift(totals) ? (
          <>
            <DivergingBars
              rows={rows}
              names={run.game.names}
              afterRow={(row) => {
                const total = totals[row.seat];
                if (
                  total === undefined ||
                  (total.medalsGiven === 0 && total.medalsReceived === 0)
                ) {
                  // A seat that gave no medal and got none: no line, so the chart does not repeat it.
                  return null;
                }
                return (
                  <p className="viz-gift-medals">
                    {`Medals: gave ${total.medalsGiven}, got ${total.medalsReceived}`}
                  </p>
                );
              }}
            />
            {!anyMedalGift && <p className="viz-gift-medals">No medals were given.</p>}
          </>
        ) : (
          <p className="empty-state">No gifts yet.</p>
        )}
      </figure>
      <details className="viz-chart-numbers">
        <summary>Show the numbers</summary>
        <div className="viz-scroll">
          <table className="viz-table">
            <thead>
              <tr>
                <th scope="col">Seat</th>
                <th scope="col" className="cell-num">
                  Money given
                </th>
                <th scope="col" className="cell-num">
                  Money received
                </th>
                <th scope="col" className="cell-num">
                  Medals given
                </th>
                <th scope="col" className="cell-num">
                  Medals received
                </th>
              </tr>
            </thead>
            <tbody>
              {SEATS.map((seat, index) => {
                const total = totals[index];
                return (
                  <tr key={seat}>
                    <th scope="row">
                      <SeatLabel seat={seat} names={run.game.names} />
                    </th>
                    <td className="cell-num">
                      <span className="num">{formatMoney(total?.moneyGiven ?? 0)}</span>
                    </td>
                    <td className="cell-num">
                      <span className="num">{formatMoney(total?.moneyReceived ?? 0)}</span>
                    </td>
                    <td className="cell-num">
                      <span className="num">{total?.medalsGiven ?? 0}</span>
                    </td>
                    <td className="cell-num">
                      <span className="num">{total?.medalsReceived ?? 0}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
