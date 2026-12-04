/**
 * A step line chart of one or more series over an ordered set of bands (docs/DESIGN.md, section 9). It is flat
 * SVG: hairline rules in the rule colour, no gradients, no animation and nothing that only shows on hover. The
 * medal chart reuses it.
 *
 * The x axis is one equal band per entry of `bands`, with a hairline rule at every band edge. A band the run has
 * not reached stays empty and shows its label in the muted colour. Each series starts at 0 at the left edge and
 * holds its value until the next event: in a band with n events, the k-th event (0-based) sits at
 * band + (k + 1) / (n + 1) of the band. A series runs to the right edge of every band it has finished. In the
 * current band of an unfinished run it stops at the last event of that band, or at the band's left edge when the
 * band holds no event, and it never reaches an unreached band. A line that would end where it starts — a run in
 * its first band with nothing banked yet — still draws its flat $0 baseline across that band, so the chart of a
 * run that has not started is never blank.
 *
 * The y axis takes about five ticks from `niceTicks` over the drawn values, in whole units, with hairline grid
 * lines in the rule colour and labels in the mono face. Every series gets a direct label in the right gutter,
 * its own `endLabel` and the value at the end of its line, in its own colour; labels that would overlap are
 * pushed apart. The chart measures its own width with `useElementWidth` and always renders the measured
 * container, so the observer is attached at mount and the fallback width is used until the first report.
 *
 * The drawing is plain React over pure numbers: every helper here is a function of its arguments, and the
 * component holds no state of its own.
 */

import { useRef } from "react";
import { formatMoneyShort } from "./format.js";
import { linearScale, niceTicks } from "./scale.js";
import { useElementWidth } from "./useElementWidth.js";

/**
 * The chart height in pixels. It is the token `--chart-height: 20rem` (tokens.css) at the 16px root size that
 * base.css sets, and it must be changed together with that token: the CSS sizes the SVG with the token, and the
 * pixel coordinates below are drawn for this many pixels.
 */
export const CHART_HEIGHT_PX = 320;

/**
 * The number of ticks the y axis asks `niceTicks` for. The count is the raw step the helper rounds to a nice
 * step, and the nice step it picks sits below that raw step, so asking for four gives an axis of five to
 * seven ticks, five on the fixtures: the axis of about five ticks the design asks for. Asking for five gives
 * up to eight on money data.
 */
const TICK_COUNT = 4;

/** The room at the left of the plot, for the y tick labels in the mono face. */
const AXIS_GUTTER = 72;
/**
 * The room at the right of the plot, for the direct label at the end of each line. It is sized for the widest
 * label the chart draws, "Maximum $9,995": fourteen characters of the mono face at `--text-sm`, which is
 * IBM Plex Mono at 8.4px a character, plus the gap to the rule. A narrower gutter clips the last characters.
 */
const END_GUTTER = 136;
/** The room above the topmost grid line, so that a line at the top tick is not cut off. */
const PLOT_TOP = 16;
/** The room below the bottom grid line, for the band labels. */
const PLOT_FOOT = 32;
/** The gap between an axis label and its rule, and between a line's end and its direct label. */
const LABEL_GAP = 8;
/** The row of the band labels below the plot, from the bottom grid line. */
const BAND_LABEL_ROW = 20;
/**
 * The least vertical distance between two direct labels, in pixels: a little more than the height of their
 * line box at `--text-sm`, so that two labels never overlap.
 */
const LABEL_ROW_GAP = 20;

/** One band of the x axis: one segment of a run, or one step of another ordered scale. */
export interface StepBand {
  /** The label under the band, for example "Game 1". */
  label: string;
  /** False for a band the run has not reached: the band stays empty and its label is muted. */
  reached: boolean;
  /**
   * True for the band the run is in now. In the current band of an unfinished run the lines stop at their last
   * event instead of running to the right edge.
   */
  current: boolean;
}

/** One event of a series: a value the series holds from its x on. */
export interface StepPoint {
  /** The band the event belongs to, 0-based, in the order of `bands`. */
  band: number;
  /** The value of the series from this event on. */
  value: number;
}

/** One drawn line. */
export interface StepSeries {
  /** A key for React and for the caller's own bookkeeping. */
  id: string;
  /** The name of the series in the chart's accessible description, for example "Seat 1 · Ann". */
  name: string;
  /** The text before the value in the direct label, for example "1" or "Maximum". */
  endLabel: string;
  /** The colour of the line and of its direct label: a CSS colour or a `var()` reference. */
  color: string;
  /** The events of the series, in the order they happen, each in the band it belongs to. */
  points: StepPoint[];
  /** True for a dashed line, as the maximum line is. */
  dashed?: boolean;
}

export interface StepLineChartProps {
  /** The bands of the x axis, in order. */
  bands: readonly StepBand[];
  /** The lines to draw, each with its colour and its events. */
  series: readonly StepSeries[];
  /**
   * The smallest top of the y domain. A money chart passes 10000 ($100), so a run that has not started, whose
   * values are all zero, draws the ticks $0 to $100 instead of a fractional domain of cents.
   */
  minTop?: number;
  /** The label of a y tick and of a direct label. It defaults to a money axis. */
  formatTick?: (value: number) => string;
}

/** The x of the k-th event of a band that holds `count` events. */
function eventX(bandLeft: number, bandWidth: number, index: number, count: number): number {
  return bandLeft + ((index + 1) / (count + 1)) * bandWidth;
}

/** The band edges of `count` bands: every edge, so the first and the last band are framed too. */
function bandEdges(count: number): number[] {
  const edges: number[] = [];
  for (let index = 0; index <= count; index++) {
    edges.push(index);
  }
  return edges;
}

/** The value of a series at the end of its line: the last event's value, or 0 with no event. */
function endValueOf(series: StepSeries): number {
  return series.points[series.points.length - 1]?.value ?? 0;
}

/** The events of a series, grouped by band, each group in the order of the events. */
function eventsByBand(points: readonly StepPoint[]): Map<number, StepPoint[]> {
  const groups = new Map<number, StepPoint[]>();
  for (const point of points) {
    const group = groups.get(point.band);
    if (group === undefined) {
      groups.set(point.band, [point]);
    } else {
      group.push(point);
    }
  }
  return groups;
}

/** One number for an SVG attribute, with the noise of the binary floats cut off. */
function px(value: number): string {
  return String(Number(value.toFixed(2)));
}

/**
 * Pushes values apart so that no two of them are closer than `gap`, then keeps the whole stack inside
 * [top, bottom]. The order of the values is kept: the result belongs to the same index as the input.
 */
function spread(values: readonly number[], gap: number, top: number, bottom: number): number[] {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const result: number[] = values.map(() => 0);
  // Pass 1: push each value down, in the order they come from the top, until every gap holds.
  let previous = Number.NEGATIVE_INFINITY;
  for (const item of order) {
    const value = Math.max(item.value, previous + gap);
    result[item.index] = value;
    previous = value;
  }
  // Pass 2: when the stack runs past the bottom, lift the whole stack; when it runs past the top, drop it.
  const lowest = result[order[order.length - 1]?.index ?? 0] ?? 0;
  if (lowest > bottom) {
    const shift = lowest - bottom;
    result.forEach((value, index) => {
      result[index] = value - shift;
    });
  }
  const highest = result[order[0]?.index ?? 0] ?? 0;
  if (highest < top) {
    const shift = top - highest;
    result.forEach((value, index) => {
      result[index] = value + shift;
    });
  }
  return result;
}

/** One drawn line: the series it draws and the path of its step line. */
interface LineLayout {
  series: StepSeries;
  path: string;
}

/** The geometry of the whole chart, computed once per render. */
interface ChartLayout {
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
  bandWidth: number;
  ticks: number[];
  /** The y pixel of a value. */
  y: (value: number) => number;
  lines: LineLayout[];
  /** The direct labels, pushed apart, in the order of the series. */
  labels: { id: string; text: string; color: string; x: number; y: number }[];
}

/** The path of one series, with the x and the end of its line. */
function linePath(
  series: StepSeries,
  bands: readonly StepBand[],
  geometry: { plotLeft: number; bandWidth: number },
  y: (value: number) => number,
): { path: string; endValue: number } {
  const groups = eventsByBand(series.points);
  const parts: string[] = [`M ${px(geometry.plotLeft)} ${px(y(0))}`];
  let cursor = geometry.plotLeft;
  let value = 0;

  for (let band = 0; band < bands.length; band++) {
    const step = bands[band];
    // An unreached band stops the line: nothing is drawn beyond it.
    if (step === undefined || !step.reached) {
      break;
    }
    const left = geometry.plotLeft + band * geometry.bandWidth;
    const right = left + geometry.bandWidth;
    const events = groups.get(band) ?? [];
    for (const [index, point] of events.entries()) {
      const x = eventX(left, geometry.bandWidth, index, events.length);
      parts.push(`L ${px(x)} ${px(y(value))}`, `L ${px(x)} ${px(y(point.value))}`);
      cursor = x;
      value = point.value;
    }
    if (step.current) {
      // The run is in this band: the line ends at the band's last event, or at the band's left edge.
      const last = events[events.length - 1];
      const end =
        last === undefined
          ? left
          : eventX(left, geometry.bandWidth, events.length - 1, events.length);
      // A line that ends where it starts draws nothing at all. That is a run in its first band with nothing
      // banked yet, which still shows its flat $0 baseline across the band, so the chart is never blank.
      const stop = parts.length > 1 && end <= cursor ? end : right;
      if (stop > cursor) {
        parts.push(`L ${px(stop)} ${px(y(value))}`);
      }
      break;
    }
    // A finished band: the line holds its value to the right edge of the band.
    if (right > cursor) {
      parts.push(`L ${px(right)} ${px(y(value))}`);
    }
    cursor = right;
  }

  return { path: parts.join(" "), endValue: value };
}

/** The layout of the chart for one width. */
function layoutChart(
  bands: readonly StepBand[],
  series: readonly StepSeries[],
  width: number,
  minTop: number,
  formatTick: (value: number) => string,
): ChartLayout {
  const plotLeft = AXIS_GUTTER;
  const plotRight = Math.max(plotLeft + 1, width - END_GUTTER);
  const plotTop = PLOT_TOP;
  const plotBottom = CHART_HEIGHT_PX - PLOT_FOOT;
  const bandWidth = (plotRight - plotLeft) / Math.max(bands.length, 1);

  const values: number[] = [];
  for (const line of series) {
    for (const point of line.points) {
      values.push(point.value);
    }
  }
  const top = Math.max(minTop, 0, ...values);
  // Integer ticks, as a money axis needs: formatMoneyShort rejects a value that is not a whole cent.
  const ticks = niceTicks(0, top, TICK_COUNT, { integer: true });
  const low = ticks[0] ?? 0;
  const high = ticks[ticks.length - 1] ?? low + 1;
  const y = linearScale([low, high], [plotBottom, plotTop]);

  const lines: LineLayout[] = [];
  const endYs: number[] = [];
  const endValues: number[] = [];
  for (const line of series) {
    const drawn = linePath(line, bands, { plotLeft, bandWidth }, y);
    lines.push({ series: line, path: drawn.path });
    endValues.push(drawn.endValue);
    endYs.push(y(drawn.endValue));
  }

  const ys = spread(endYs, LABEL_ROW_GAP, plotTop, plotBottom);
  const labels = series.map((line, index) => ({
    id: line.id,
    text: `${line.endLabel} ${formatTick(endValues[index] ?? 0)}`,
    color: line.color,
    x: plotRight + LABEL_GAP,
    y: ys[index] ?? plotBottom,
  }));

  return { plotLeft, plotRight, plotTop, plotBottom, bandWidth, ticks, y, lines, labels };
}

/** The accessible description of the chart: every series by name, with the value at the end of its line. */
function describeSeries(
  series: readonly StepSeries[],
  formatTick: (value: number) => string,
): string {
  return series.map((line) => `${line.name} ${formatTick(endValueOf(line))}`).join(", ");
}

export function StepLineChart({
  bands,
  series,
  minTop = 0,
  formatTick = formatMoneyShort,
}: StepLineChartProps) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useElementWidth(frame);
  const model = layoutChart(bands, series, width, minTop, formatTick);

  return (
    // The measured container is always rendered, even when nothing is drawn, so that useElementWidth
    // has an element to observe when its effect runs (its observer is attached only at mount).
    <div className="step-chart-frame" ref={frame}>
      <svg
        className="step-chart"
        role="img"
        aria-label={describeSeries(series, formatTick)}
        width={px(width)}
        height={CHART_HEIGHT_PX}
        viewBox={`0 0 ${px(width)} ${CHART_HEIGHT_PX}`}
      >
        {model.ticks.map((tick) => (
          <line
            key={`grid-${tick}`}
            className="step-chart-rule"
            x1={px(model.plotLeft)}
            x2={px(model.plotRight)}
            y1={px(model.y(tick))}
            y2={px(model.y(tick))}
          />
        ))}
        {bandEdges(bands.length).map((edge) => (
          <line
            key={`edge-${edge}`}
            className="step-chart-rule"
            x1={px(model.plotLeft + edge * model.bandWidth)}
            x2={px(model.plotLeft + edge * model.bandWidth)}
            y1={px(model.plotTop)}
            y2={px(model.plotBottom)}
          />
        ))}
        {model.ticks.map((tick) => (
          <text
            key={`tick-${tick}`}
            className="step-chart-tick num"
            x={px(model.plotLeft - LABEL_GAP)}
            y={px(model.y(tick) + 4)}
            textAnchor="end"
          >
            {formatTick(tick)}
          </text>
        ))}
        {bands.map((band, index) => (
          <text
            key={`band-${index}-${band.label}`}
            className={band.reached ? "step-chart-band" : "step-chart-band step-chart-band--muted"}
            x={px(model.plotLeft + (index + 0.5) * model.bandWidth)}
            y={px(model.plotBottom + BAND_LABEL_ROW)}
            textAnchor="middle"
          >
            {band.label}
          </text>
        ))}
        {model.lines.map((line) => (
          <path
            key={line.series.id}
            data-series-id={line.series.id}
            className={
              line.series.dashed === true
                ? "step-chart-line step-chart-line--dashed"
                : "step-chart-line"
            }
            d={line.path}
            style={{ stroke: line.series.color }}
          />
        ))}
        {model.labels.map((label) => (
          <text
            key={label.id}
            className="step-chart-end num"
            x={px(label.x)}
            y={px(label.y)}
            style={{ fill: label.color }}
          >
            {label.text}
          </text>
        ))}
      </svg>
    </div>
  );
}
