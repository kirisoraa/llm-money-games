/**
 * The banked balance of every seat over the run, as a step line chart with one band per segment
 * (docs/DESIGN.md, section 9). It reuses the generic `StepLineChart`: six equal bands labelled with the short
 * segment names, a hairline rule at every band edge, and one line per seat in its seat colour. A seat the
 * viewer may not see gets no line at all, because the tab's notice already says what stays hidden. Under the
 * chart sits a `Show the numbers` disclosure with the same numbers as a table, so nothing is only in the
 * drawing. The checkbox draws the most one player could win, as a dashed ink line, and lifts the y domain to
 * include it.
 *
 * The money values come from `balanceTimeline`, which starts every seat at 0 and holds each total until the
 * next event, and the reached bands from `reachedSegments`. Game 3 stack gifts move stack money, not banked
 * balances, so the caption says that Game 3 stacks count only when they are banked.
 */

import { useState } from "react";
import { DEFAULT_RULES } from "../../engine/config.js";
import type { SegmentId } from "../../engine/index.js";
import { SEATS, type Seat, seatNumber } from "../../engine/seats.js";
import type { RunView } from "../../run/projection.js";
import {
  type StepBand,
  type StepPoint,
  type StepSeries,
  StepLineChart,
} from "../charts/StepLineChart.js";
import { HiddenValue } from "../components/HiddenValue.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { formatMoney, seatName, seatColor } from "../format.js";
import {
  SEGMENTS,
  SEGMENT_SHORT_LABELS,
  type Timeline,
  balanceTimeline,
  moneyKnown,
  reachedSegments,
  segmentOf,
} from "../stats/ledger.js";
import { cumulativeMaxima } from "../stats/maxima.js";

/**
 * The smallest top of the money axis, in cents: $100. `niceTicks` over a flat domain of zero returns
 * fractional cents that `formatMoneyShort` rejects, so the domain always reaches this top. A run that has not
 * started then draws the ticks $0 to $100 (see the chart feedback in docs/DESIGN.md, section 9).
 */
const MIN_AXIS_TOP = 10000;

interface BalanceChartProps {
  run: RunView;
}

/**
 * The bands of the x axis: one per segment, with the short names as the labels. A band the run has not
 * reached stays empty and shows its label in the muted colour. The current band is the segment of the phase,
 * and there is none once the run is finished, because every band is then finished.
 */
function bandsOf(run: RunView, reached: readonly SegmentId[]): StepBand[] {
  const current = run.game.finished ? null : segmentOf(run.game.phase.game);
  return SEGMENTS.map((segment) => ({
    label: SEGMENT_SHORT_LABELS[segment],
    reached: reached.includes(segment),
    current: segment === current,
  }));
}

/**
 * The events of one known seat as the points of its line: the value of the seat after each event, in the
 * band that the event belongs to. A seat the viewer may not see has no points, so it gets no line.
 */
function pointsOfSeat(timeline: Timeline, seat: Seat): StepPoint[] {
  const points: StepPoint[] = [];
  for (const event of timeline.events) {
    const value = event.values[seat];
    if (value === null || value === undefined) {
      continue;
    }
    points.push({ band: SEGMENTS.indexOf(event.segment), value });
  }
  return points;
}

/** The seat lines of the chart, one per seat whose balance the viewer knows. */
function seatSeriesOf(run: RunView, timeline: Timeline, known: readonly boolean[]): StepSeries[] {
  const lines: StepSeries[] = [];
  for (const [index, isKnown] of known.entries()) {
    const seat: Seat | undefined = SEATS[index];
    if (seat === undefined || !isKnown) {
      continue;
    }
    lines.push({
      id: `seat-${seat}`,
      name: seatName(seat, run.game.names),
      // The direct label carries the seat number next to the value, as DESIGN.md 9.2 asks.
      endLabel: `${seatNumber(seat)}`,
      color: seatColor(seat),
      points: pointsOfSeat(timeline, seat),
    });
  }
  return lines;
}

/** The most one player could win, as a dashed ink line with one point per segment. */
function maximumSeries(): StepSeries {
  const maxima = cumulativeMaxima(DEFAULT_RULES);
  return {
    id: "maximum",
    name: "The most one player could win",
    endLabel: "Maximum",
    color: "var(--color-ink)",
    dashed: true,
    points: SEGMENTS.map((segment, band) => ({ band, value: maxima[segment] })),
  };
}

/**
 * The balance of one seat at the end of each segment, in the order of `SEGMENTS`. A reached segment without an
 * event of its own carries the balance of the last segment that has one, so a run that has not started shows
 * $0 for Game 1. An unreached segment is null: nothing has been banked in it.
 */
function balancesBySegment(
  timeline: Timeline,
  seat: Seat,
  reached: readonly SegmentId[],
): (number | null)[] {
  const ends = new Map<SegmentId, number>();
  for (const event of timeline.events) {
    const value = event.values[seat];
    if (value !== null && value !== undefined) {
      ends.set(event.segment, value);
    }
  }
  const result: (number | null)[] = [];
  let carried = 0;
  for (const segment of SEGMENTS) {
    if (!reached.includes(segment)) {
      result.push(null);
      continue;
    }
    const own: number | undefined = ends.get(segment);
    if (own !== undefined) {
      carried = own;
    }
    result.push(carried);
  }
  return result;
}

export function BalanceChart({ run }: BalanceChartProps) {
  const [showMaximum, setShowMaximum] = useState(false);
  const timeline = balanceTimeline(run);
  const reached = reachedSegments(run);
  const known = moneyKnown(run);
  const bands = bandsOf(run, reached);
  const series = showMaximum
    ? [...seatSeriesOf(run, timeline, known), maximumSeries()]
    : seatSeriesOf(run, timeline, known);
  const balances = SEATS.map((seat) =>
    known[seat] === true ? balancesBySegment(timeline, seat, reached) : null,
  );

  return (
    <section className="viz-section viz-balance-chart">
      <figure className="viz-chart">
        <figcaption className="viz-chart-caption">
          <span className="viz-chart-title">Balance over the run</span>
          <span className="viz-chart-line">
            Banked money after every payment and gift. Game 3 stacks count when they are banked.
          </span>
        </figcaption>
        <label className="checkbox viz-chart-toggle">
          <input
            type="checkbox"
            checked={showMaximum}
            onChange={(event) => setShowMaximum(event.target.checked)}
          />
          <span>Show the most one player could win</span>
        </label>
        <StepLineChart bands={bands} series={series} minTop={MIN_AXIS_TOP} />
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
              {SEATS.map((seat, index) => {
                const row = balances[index] ?? null;
                return (
                  <tr key={seat}>
                    <th scope="row">
                      <SeatLabel seat={seat} names={run.game.names} />
                    </th>
                    {SEGMENTS.map((segment, column) => {
                      const value = row?.[column] ?? null;
                      if (row === null) {
                        // A seat whose balance the viewer does not know: the same mark as in the standings.
                        return (
                          <td key={segment} className="cell-num">
                            <HiddenValue compact />
                          </td>
                        );
                      }
                      if (value === null) {
                        // A segment the run has not reached: nothing has been banked in it yet.
                        return (
                          <td key={segment} className="cell-num">
                            —
                          </td>
                        );
                      }
                      return (
                        <td key={segment} className="cell-num">
                          <span className="num">{formatMoney(value)}</span>
                        </td>
                      );
                    })}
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
