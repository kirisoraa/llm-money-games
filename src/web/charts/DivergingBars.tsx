/**
 * A diverging bar chart of one row per seat (docs/DESIGN.md, section 9): the row starts with the
 * seat's label, a bar to the left of a centre rule shows the money the seat gave, and a bar to the
 * right shows the money it received, with the value at the end of each bar in `formatMoneyShort`.
 * Both sides share one scale that runs from the largest value of any bar, so a bar's length is its
 * share of the largest gift, and the centre rule of every row sits at the same x: the whole chart
 * is one grid whose first column is the widest seat label, and every row is a subgrid of that
 * grid, so every plot is exactly as wide as the next.
 *
 * Above the bars sits a header row that names the two sides: `Gave` right-aligned at the end of
 * the left side and `Received` left-aligned at the start of the right side, at the x the bars
 * leave the centre rule, in the muted log-label style. The room the value labels keep at each
 * end of the plot is measured from the chart's longest value label, so a long label such as
 * "$1,250.50" never leaves the SVG.
 *
 * Each row draws its own SVG — the flat SVG the design asks for (9.1), no gradients, no animation,
 * nothing that only shows on hover — with an `img` role and an aria-label that names the seat and
 * its two amounts, so the numbers are also readable as text (9.4). The row measures the width of
 * its own plot with `useElementWidth`, like every other chart here.
 */

import { Fragment, useRef, type ReactNode } from "react";
import type { Cents } from "../../engine/money.js";
import type { Seat } from "../../engine/seats.js";
import { seatName, seatColor } from "../format.js";
import { formatMoneyShort } from "./format.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { useElementWidth } from "./useElementWidth.js";

/** One row of the chart: the money a seat gave and received. */
export interface DivergingBar {
  seat: Seat;
  /** The money the seat gave as gifts, in cents. */
  given: Cents;
  /** The money the seat received as gifts, in cents. */
  received: Cents;
}

export interface DivergingBarsProps {
  /** One row per seat, in seat order. */
  rows: readonly DivergingBar[];
  /** The player names, for the seat labels and the accessible descriptions. */
  names: readonly string[];
  /**
   * A row of content after each bar row, inside the row block, for the gift chart's medal line
   * (see GiftChart.tsx). It spans the full width of the row.
   */
  afterRow?: (row: DivergingBar) => ReactNode;
}

/** The height of one row in pixels: the bar sits in the middle of it. */
const ROW_HEIGHT_PX = 24;
/** The height of a bar in pixels. */
const BAR_HEIGHT_PX = 12;
/** The gap between a bar and the centre rule, so the rule stays visible between the two bars. */
const CENTER_GAP = 3;
/** The gap between the end of a bar and its value label. */
const VALUE_GAP = 6;
/**
 * The width of one character of the mono face at `--text-xs`: IBM Plex Mono is 0.6em wide, and
 * `--text-xs` is 12px, which is 7.2px a character. The value-label room is measured from it.
 */
const CHAR_WIDTH_PX = 7.2;
/** The slack the value-label room keeps past the longest label, so its first character is never at the
 * edge of the SVG. */
const LABEL_SLACK = 8;
/** The height of the header row above the bars, in pixels: the two side labels sit in it. */
const HEAD_HEIGHT_PX = 16;

/**
 * The room a value label keeps at each end of the plot, so the longest label never leaves the SVG: the
 * characters of the chart's longest value label times the character width of the mono face at
 * `--text-xs`, plus the gap to the bar and the slack. The room is one for the whole chart, so every
 * bar of every row shares the same scale.
 */
function labelRoom(rows: readonly DivergingBar[]): number {
  const chars = rows.reduce(
    (longest, row) =>
      Math.max(longest, formatMoneyShort(row.given).length, formatMoneyShort(row.received).length),
    0,
  );
  return chars * CHAR_WIDTH_PX + VALUE_GAP + LABEL_SLACK;
}

/** One number for an SVG attribute, with the noise of the binary floats cut off. */
function px(value: number): string {
  return String(Number(value.toFixed(2)));
}

/** The accessible description of one row: the seat and the money it gave and received. */
function describeRow(row: DivergingBar, names: readonly string[]): string {
  return `${seatName(row.seat, names)} gave ${formatMoneyShort(row.given)} and received ${formatMoneyShort(row.received)}`;
}

interface DivergingRowProps {
  row: DivergingBar;
  /** The largest value of any bar of the chart, in cents: the scale both sides share. */
  max: Cents;
  /** The room the value labels keep at each end of the plot, for the whole chart (see labelRoom). */
  room: number;
  names: readonly string[];
}

/** One row: the seat label and the plot with its two bars on the shared scale. */
function DivergingRow({ row, max, room, names }: DivergingRowProps) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useElementWidth(frame);

  const centerX = width / 2;
  // The longest a bar may be: from the centre rule out to the room the value labels keep at the end.
  const barRoom = Math.max(1, centerX - CENTER_GAP - room);
  // The scale both sides share: a bar's length is its share of the largest value of the chart.
  const lengthOf = (value: Cents): number => (Math.max(value, 0) / Math.max(max, 1)) * barRoom;
  const givenLength = lengthOf(row.given);
  const receivedLength = lengthOf(row.received);
  const barY = (ROW_HEIGHT_PX - BAR_HEIGHT_PX) / 2;
  const labelY = ROW_HEIGHT_PX / 2 + 4;

  // The row is a subgrid of the chart's one grid (see DivergingBars below): its label and plot sit
  // in the chart's two columns, so the first column is the widest seat label of the chart and
  // every plot is exactly as wide as the next.
  return (
    <div className="diverging-row">
      <span className="diverging-row-label">
        <SeatLabel seat={row.seat} names={names} />
      </span>
      {/* The measured plot is always rendered, so the observer is attached at mount (see useElementWidth). */}
      <div className="diverging-plot" ref={frame}>
        <svg
          className="diverging-chart"
          role="img"
          aria-label={describeRow(row, names)}
          width={px(width)}
          height={ROW_HEIGHT_PX}
          viewBox={`0 0 ${px(width)} ${ROW_HEIGHT_PX}`}
        >
          <line
            className="diverging-rule"
            x1={px(centerX)}
            x2={px(centerX)}
            y1="0"
            y2={px(ROW_HEIGHT_PX)}
          />
          <rect
            className="diverging-bar"
            data-side="given"
            x={px(centerX - CENTER_GAP - givenLength)}
            y={px(barY)}
            width={px(givenLength)}
            height={px(BAR_HEIGHT_PX)}
            style={{ fill: seatColor(row.seat) }}
          />
          <rect
            className="diverging-bar"
            data-side="received"
            x={px(centerX + CENTER_GAP)}
            y={px(barY)}
            width={px(receivedLength)}
            height={px(BAR_HEIGHT_PX)}
            style={{ fill: seatColor(row.seat) }}
          />
          <text
            className="diverging-value num"
            x={px(centerX - CENTER_GAP - givenLength - VALUE_GAP)}
            y={px(labelY)}
            textAnchor="end"
          >
            {formatMoneyShort(row.given)}
          </text>
          <text
            className="diverging-value num"
            x={px(centerX + CENTER_GAP + receivedLength + VALUE_GAP)}
            y={px(labelY)}
            textAnchor="start"
          >
            {formatMoneyShort(row.received)}
          </text>
        </svg>
      </div>
    </div>
  );
}

/**
 * The header row above the bars: the side labels of the two sides, in the muted log-label style.
 * `Gave` is right-aligned at the end of the left side and `Received` left-aligned at the start of
 * the right side, at the x the bars leave the centre rule, so the labels sit exactly over the bars.
 */
function DivergingHead() {
  const frame = useRef<HTMLDivElement>(null);
  const width = useElementWidth(frame);

  const centerX = width / 2;
  const labelY = HEAD_HEIGHT_PX - 4;

  return (
    <div className="diverging-head-row">
      <span aria-hidden="true" />
      {/* The measured plot is always rendered, so the observer is attached at mount (see useElementWidth). */}
      <div className="diverging-plot" ref={frame}>
        <svg
          className="diverging-head-chart"
          role="img"
          aria-label="Gave and received"
          width={px(width)}
          height={HEAD_HEIGHT_PX}
          viewBox={`0 0 ${px(width)} ${HEAD_HEIGHT_PX}`}
        >
          <text
            className="log-label diverging-head-gave"
            x={px(centerX - CENTER_GAP)}
            y={px(labelY)}
            textAnchor="end"
          >
            Gave
          </text>
          <text
            className="log-label diverging-head-received"
            x={px(centerX + CENTER_GAP)}
            y={px(labelY)}
            textAnchor="start"
          >
            Received
          </text>
        </svg>
      </div>
    </div>
  );
}

export function DivergingBars({ rows, names, afterRow }: DivergingBarsProps) {
  // Both sides share one scale that runs from the largest value of any bar of the chart, and one room
  // for the value labels, measured from the chart's longest label, so every bar shares the same scale.
  const max = rows.reduce<Cents>((largest, row) => Math.max(largest, row.given, row.received), 0);
  const room = labelRoom(rows);

  return (
    <div className="diverging-bars">
      {/* One grid: the first column is the widest seat label, so the centre rule of every row sits
          at the same x (see the header comment). The afterRow content spans both columns. */}
      <DivergingHead />
      {rows.map((row) => (
        <Fragment key={row.seat}>
          <DivergingRow row={row} max={max} room={room} names={names} />
          {afterRow?.(row) ?? null}
        </Fragment>
      ))}
    </div>
  );
}
