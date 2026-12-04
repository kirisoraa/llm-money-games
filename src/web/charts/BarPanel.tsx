/**
 * A small column chart of one panel's money values (docs/DESIGN.md, section 9): five columns, one per
 * seat, each in its seat's colour, drawn at the width `useElementWidth` reports and the height of the
 * `--chart-small-height` token. The GameEarnings grid draws one of these per segment.
 *
 * The y domain runs from min(0, lowest value) up to the largest of the highest value, the panel's maximum
 * and $100 (MIN_AXIS_TOP), and the domain ends snap to integer ticks from `niceTicks`: a money axis must
 * never ask `formatMoneyShort` for a fractional number of cents, and a flat axis of all zeroes still
 * reaches $100 instead of a domain of cents. A hairline rule marks zero, so a seat that paid money away
 * draws its column under the line with its value under the column. The maximum, when the panel has one,
 * is a dashed ink line across the panel with its label at the right end, and the gutter for that label
 * is reserved only then: the market's columns use the full width of the panel. A seat the viewer may not
 * see gets no column: its slot shows the compact hidden mark just above the zero line, where a column
 * would start, hidden from assistive technology because the aria-label already names the seat as hidden.
 *
 * The measured frame is always rendered, also for the `Not played yet` state, because `useElementWidth`
 * attaches its observer only when the element exists at the first effect (see its feedback).
 */

import { useRef } from "react";
import type { Cents } from "../../engine/money.js";
import { SEATS, type Seat, seatNumber } from "../../engine/seats.js";
import { HiddenValue } from "../components/HiddenValue.js";
import { seatColor } from "../format.js";
import { formatMoneyShort } from "./format.js";
import { linearScale, niceTicks } from "./scale.js";
import { useElementWidth } from "./useElementWidth.js";

/**
 * The chart height in pixels: the token `--chart-small-height: 12rem` (tokens.css) at the 16px root
 * size that base.css sets. It must be changed together with that token, like CHART_HEIGHT_PX of the
 * balance chart.
 */
export const CHART_SMALL_HEIGHT_PX = 192;

/**
 * The smallest top of the money axis, in cents: $100. Over an all-zero panel (the market often is) a
 * smaller top would give fractional ticks that `formatMoneyShort` rejects as cents.
 */
const MIN_AXIS_TOP = 10000;

/** The number of ticks the domain snaps to; the count is only the raw step's guide. */
const TICK_COUNT = 4;

/** The room above the topmost drawn thing, so a column or the max line at the top is not cut off. */
const PLOT_TOP = 16;
/** The bottom of the plot: the seat numbers and the labels under negative columns get rows below it. */
const PLOT_BOTTOM = CHART_SMALL_HEIGHT_PX - 36;
/** The baseline row of the seat numbers under the columns. */
const SEAT_LABEL_Y = CHART_SMALL_HEIGHT_PX - 8;
/**
 * The room at the right of the plot, for the max line's label such as "Max $6,000". It is reserved only
 * when the panel has a maximum, so the market panel's columns reach the full width of the frame.
 */
const MAX_GUTTER = 96;
/** The gap between a value label above a column and the top of the column, and the baseline drop below
 * a negative column, so the label clears the column and the seat row below the plot. */
const VALUE_GAP = 5;
const NEGATIVE_LABEL_DROP = 14;
/** The width of a column as a fraction of its slot, so columns do not touch. */
const COLUMN_RATIO = 0.56;

export interface BarPanelProps {
  /** The value of each seat, in seat order. A null value is a seat the viewer may not see. */
  values: (Cents | null)[];
  /** The most one player could win in this panel, or null when the panel pays nothing (the market). */
  maximum: Cents | null;
  /** False for a segment the run has not reached: no columns, just "Not played yet". */
  played?: boolean;
  /** The name of the panel in the accessible description, for example "Game 1". */
  name: string;
}

/** One column slot: where the column sits and what it draws. */
interface Slot {
  seat: Seat;
  /** The value of the slot, or null when the seat is hidden. */
  value: Cents | null;
  /** The x of the column's centre. */
  centerX: number;
  /** The width of the column. */
  barWidth: number;
}

/** The geometry of one panel for one width. */
interface PanelLayout {
  /** The y pixel of a value. */
  y: (value: number) => number;
  /** The y pixel of the zero line. */
  zeroY: number;
  slots: Slot[];
  plotLeft: number;
  plotRight: number;
  /** The y pixel of the maximum line, or null when the panel has no maximum. */
  maxLineY: number | null;
}

/** One number for an SVG attribute, with the noise of the binary floats cut off. */
function px(value: number): string {
  return String(Number(value.toFixed(2)));
}

/** The layout of the panel: the domain, the five slots and the max line's y. */
function layoutPanel(values: (Cents | null)[], maximum: Cents | null, width: number): PanelLayout {
  const known: Cents[] = [];
  for (const value of values) {
    if (value !== null) {
      known.push(value);
    }
  }
  const lowest = Math.min(0, ...known);
  const top = Math.max(MIN_AXIS_TOP, maximum ?? 0, ...known);
  // Integer ticks, as every money axis needs: formatMoneyShort rejects a fractional cent.
  const ticks = niceTicks(lowest, top, TICK_COUNT, { integer: true });
  const low = ticks[0] ?? lowest;
  const high = ticks[ticks.length - 1] ?? top;
  const y = linearScale([low, high], [PLOT_BOTTOM, PLOT_TOP]);

  const plotLeft = 0;
  // The gutter for the max label only when the panel has one; without a maximum there is nothing to label.
  const gutter = maximum === null ? 0 : MAX_GUTTER;
  const plotRight = Math.max(plotLeft + 1, width - gutter);
  const slotWidth = (plotRight - plotLeft) / SEATS.length;
  const barWidth = slotWidth * COLUMN_RATIO;
  const slots: Slot[] = SEATS.map((seat, index) => ({
    seat,
    value: values[index] ?? null,
    centerX: plotLeft + (index + 0.5) * slotWidth,
    barWidth,
  }));

  return {
    y,
    zeroY: y(0),
    slots,
    plotLeft,
    plotRight,
    maxLineY: maximum === null ? null : y(maximum),
  };
}

/** The accessible description of the panel: every seat by number, with its value or the hidden mark. */
function describePanel(name: string, values: (Cents | null)[]): string {
  const parts = values.map((value, index) => {
    const seat = `Seat ${seatNumber(SEATS[index] ?? 0)}`;
    return value === null ? `${seat} hidden from players` : `${seat} ${formatMoneyShort(value)}`;
  });
  return `${name}, money earned per seat: ${parts.join(", ")}.`;
}

export function BarPanel({ values, maximum, played = true, name }: BarPanelProps) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useElementWidth(frame);

  if (!played) {
    // The measured frame is still rendered, so the observer is attached at mount like every other state.
    return (
      <div className="bar-panel-frame bar-panel-frame--empty" ref={frame}>
        <p className="bar-panel-not-played">Not played yet</p>
      </div>
    );
  }

  const model = layoutPanel(values, maximum, width);

  return (
    <div className="bar-panel-frame" ref={frame}>
      <svg
        className="bar-chart"
        role="img"
        aria-label={describePanel(name, values)}
        width={px(width)}
        height={CHART_SMALL_HEIGHT_PX}
        viewBox={`0 0 ${px(width)} ${CHART_SMALL_HEIGHT_PX}`}
      >
        <line
          className="bar-chart-rule"
          x1={px(model.plotLeft)}
          x2={px(model.plotRight)}
          y1={px(model.zeroY)}
          y2={px(model.zeroY)}
        />
        {model.slots.map((slot) => {
          if (slot.value === null) {
            // A hidden seat draws no column; its slot gets the hidden mark over the chart.
            return null;
          }
          const topY = Math.min(model.y(slot.value), model.zeroY);
          return (
            <rect
              key={`column-${slot.seat}`}
              data-seat={slot.seat}
              className="bar-chart-column"
              x={px(slot.centerX - slot.barWidth / 2)}
              y={px(topY)}
              width={px(slot.barWidth)}
              height={px(Math.abs(model.y(slot.value) - model.zeroY))}
              style={{ fill: seatColor(slot.seat) }}
            />
          );
        })}
        {model.slots.map((slot) => {
          if (slot.value === null) {
            return null;
          }
          // A positive value sits above its column, a negative one under it; zero sits above the zero line.
          const labelY =
            slot.value < 0
              ? model.y(slot.value) + NEGATIVE_LABEL_DROP
              : model.y(slot.value) - VALUE_GAP;
          return (
            <text
              key={`value-${slot.seat}`}
              className="bar-chart-value num"
              x={px(slot.centerX)}
              y={px(labelY)}
              textAnchor="middle"
            >
              {formatMoneyShort(slot.value)}
            </text>
          );
        })}
        {model.maxLineY !== null && maximum !== null && (
          <>
            <line
              className="bar-chart-max"
              x1={px(model.plotLeft)}
              x2={px(model.plotRight)}
              y1={px(model.maxLineY)}
              y2={px(model.maxLineY)}
            />
            <text
              className="bar-chart-max-label num"
              x={px(model.plotRight + 8)}
              y={px(model.maxLineY + 4)}
            >
              {`Max ${formatMoneyShort(maximum)}`}
            </text>
          </>
        )}
        {model.slots.map((slot) => (
          <text
            key={`seat-${slot.seat}`}
            className="bar-chart-seat num"
            x={px(slot.centerX)}
            y={px(SEAT_LABEL_Y)}
            textAnchor="middle"
          >
            {seatNumber(slot.seat)}
          </text>
        ))}
      </svg>
      {model.slots.map((slot) => {
        if (slot.value !== null) {
          return null;
        }
        // The SVG's aria-label already names the seat as hidden, so the mark stays out of the tree.
        return (
          <span
            key={`hidden-${slot.seat}`}
            className="bar-panel-hidden"
            aria-hidden="true"
            style={{ left: `${px(slot.centerX)}px`, top: `${px(model.zeroY)}px` }}
          >
            <HiddenValue compact />
          </span>
        );
      })}
    </div>
  );
}
