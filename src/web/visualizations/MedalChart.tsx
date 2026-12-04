/**
 * The medals of every seat over the run, as a step line chart with one band per segment
 * (docs/DESIGN.md, section 9). It reuses the generic `StepLineChart`: six equal bands labelled with
 * the short segment names, a hairline rule at every band edge, and one line per seat in its seat
 * colour. The medal lines start at 0 and hold each seat's total until the next medal entry: a prize
 * lifts a line and a trade in the medal window moves one line down and one up. Medals are public,
 * so every seat draws a line, even in a player view of an unfinished run.
 *
 * The y axis takes its ticks from `niceTicks` with whole steps — `StepLineChart` already snaps to
 * integer ticks — and the labels are plain counts, not money. Under the chart sits a
 * `Show the numbers` disclosure with the medals at the end of each reached segment, so nothing is
 * only in the drawing. When the briefcase has been awarded, a short line under the chart names its
 * holder with the seat's label.
 */

import type { SegmentId } from "../../engine/index.js";
import { SEATS, type Seat, seatNumber } from "../../engine/seats.js";
import type { RunView } from "../../run/projection.js";
import {
  type StepBand,
  type StepPoint,
  type StepSeries,
  StepLineChart,
} from "../charts/StepLineChart.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { seatName, seatColor } from "../format.js";
import {
  SEGMENTS,
  SEGMENT_SHORT_LABELS,
  type Timeline,
  medalTimeline,
  reachedSegments,
  segmentOf,
} from "../stats/ledger.js";

interface MedalChartProps {
  run: RunView;
}

/**
 * The bands of the x axis: one per segment, with the short names as the labels. A band the run has
 * not reached stays empty and shows its label in the muted colour. The current band is the segment
 * of the phase, and there is none once the run is finished, because every band is then finished.
 */
function bandsOf(run: RunView): StepBand[] {
  const reached = reachedSegments(run);
  const current = run.game.finished ? null : segmentOf(run.game.phase.game);
  return SEGMENTS.map((segment) => ({
    label: SEGMENT_SHORT_LABELS[segment],
    reached: reached.includes(segment),
    current: segment === current,
  }));
}

/**
 * The events of one seat as the points of its line: the seat's medal total after each medal entry,
 * in the band the entry belongs to. Medals are public, so every event is known to every viewer.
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

/** The seat lines of the chart, one per seat: the medals are public, so all five seats draw. */
function seatSeriesOf(run: RunView, timeline: Timeline): StepSeries[] {
  return SEATS.map((seat) => ({
    id: `seat-${seat}`,
    name: seatName(seat, run.game.names),
    // The direct label carries the seat number next to the value, as DESIGN.md 9.2 asks.
    endLabel: `${seatNumber(seat)}`,
    color: seatColor(seat),
    points: pointsOfSeat(timeline, seat),
  }));
}

/**
 * The medals of one seat at the end of each segment, in the order of `SEGMENTS`. A reached segment
 * without an event of its own carries the total of the last segment that has one, so a run that has
 * not started shows 0 for Game 1. An unreached segment is null: nothing has been earned in it.
 */
function medalsBySegment(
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

export function MedalChart({ run }: MedalChartProps) {
  const timeline = medalTimeline(run);
  const reached = reachedSegments(run);
  const bands = bandsOf(run);
  const series = seatSeriesOf(run, timeline);
  const medals = SEATS.map((seat) => medalsBySegment(timeline, seat, reached));
  const award = run.game.games.briefcaseAward;

  return (
    <section className="viz-section viz-medal-chart">
      <figure className="viz-chart">
        <figcaption className="viz-chart-caption">
          <span className="viz-chart-title">Medals over the run</span>
          <span className="viz-chart-line">
            The player with the most medals after the trading window holds the briefcase.
          </span>
        </figcaption>
        <StepLineChart bands={bands} series={series} formatTick={(value) => String(value)} />
        {award !== null && (
          <p className="viz-briefcase-line">
            The briefcase is held by <SeatLabel seat={award.holder} names={run.game.names} />.
          </p>
        )}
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
                const row = medals[index] ?? [];
                return (
                  <tr key={seat}>
                    <th scope="row">
                      <SeatLabel seat={seat} names={run.game.names} />
                    </th>
                    {SEGMENTS.map((segment, column) => {
                      const value = row[column] ?? null;
                      return (
                        <td key={segment} className="cell-num">
                          {value === null ? (
                            // A segment the run has not reached: nothing has been earned in it yet.
                            "—"
                          ) : (
                            <span className="num">{value}</span>
                          )}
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
