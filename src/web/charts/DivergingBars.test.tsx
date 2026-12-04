/**
 * The tests of the diverging bars: each row starts with the seat's label, the given bar sits to the
 * left of the centre rule and the received bar to the right, both sides share one scale from the
 * largest value, the values sit at the bar ends in formatMoneyShort, and every row's SVG has an
 * img role and an aria-label. The header row above the bars names the two sides at the ends of the
 * left and the right side, in the muted log-label style. The geometry is computed for the fallback
 * width (640 px), as in jsdom where ResizeObserver does not exist (see useElementWidth.ts).
 */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { formatMoneyShort } from "./format.js";
import { DivergingBars, type DivergingBar } from "./DivergingBars.js";

afterEach(() => {
  cleanup();
});

const NAMES = ["Ann", "Ben", "Cid", "Dee", "Eve"];

/** The rows of the fixture: Ann gave $300 and received $100, Ben gave nothing and received $600. */
const ROWS: DivergingBar[] = [
  { seat: 0, given: 30000, received: 10000 },
  { seat: 1, given: 0, received: 60000 },
];

/** The fallback width the charts draw at in jsdom. */
const WIDTH = 640;
/** The x of the centre rule: the middle of the plot. */
const CENTER = WIDTH / 2;
/**
 * The room the value labels keep at each end of the plot: the chart's longest value label, four
 * characters, times the character width of the mono face at `--text-xs` (7.2px), plus the gap to the
 * bar and the slack (see DivergingBars.tsx).
 */
const ROOM = 4 * 7.2 + 6 + 8;
/** The room a bar may use from the centre rule to the value-label room at the end. */
const BAR_ROOM = CENTER - 3 - ROOM;

/** The bar of one side of one seat row, as its x and width in pixels. */
function barOf(row: number, side: "given" | "received"): { x: number; width: number } {
  const rows = document.querySelectorAll(".diverging-row-label");
  const label = rows[row];
  if (label === undefined) {
    throw new Error(`The chart has no row ${row}.`);
  }
  const plot = label.nextElementSibling;
  const rect = plot?.querySelector(`rect[data-side="${side}"]`);
  if (rect === null || rect === undefined) {
    throw new Error(`Row ${row} draws no ${side} bar.`);
  }
  return {
    x: Number(rect.getAttribute("x")),
    width: Number(rect.getAttribute("width")),
  };
}

describe("DivergingBars: the rows", () => {
  it("starts every row with the seat's label", () => {
    render(<DivergingBars rows={ROWS} names={NAMES} />);
    const labels = Array.from(document.querySelectorAll(".diverging-row-label"));
    expect(labels).toHaveLength(2);
    expect(labels[0]?.textContent).toBe("Seat 1 · Ann");
    expect(labels[1]?.textContent).toBe("Seat 2 · Ben");
  });

  it("gives every row's SVG an img role and an aria-label with the amounts", () => {
    render(<DivergingBars rows={ROWS} names={NAMES} />);
    const svgs = Array.from(document.querySelectorAll("svg.diverging-chart"));
    expect(svgs).toHaveLength(2);
    expect(svgs[0]?.getAttribute("role")).toBe("img");
    expect(svgs[0]?.getAttribute("aria-label")).toBe(
      `Seat 1 · Ann gave ${formatMoneyShort(30000)} and received ${formatMoneyShort(10000)}`,
    );
    expect(svgs[1]?.getAttribute("aria-label")).toBe(
      `Seat 2 · Ben gave ${formatMoneyShort(0)} and received ${formatMoneyShort(60000)}`,
    );
  });
});

describe("DivergingBars: the bars", () => {
  it("puts the given bar to the left of the centre rule and the received bar to the right", () => {
    render(<DivergingBars rows={ROWS} names={NAMES} />);
    const given = barOf(0, "given");
    const received = barOf(0, "received");
    // The given bar ends at the centre rule and runs left; the received bar starts at it and runs right.
    expect(given.x + given.width).toBeCloseTo(CENTER - 3, 2);
    expect(given.x).toBeLessThan(CENTER - 3);
    expect(received.x).toBeCloseTo(CENTER + 3, 2);
    expect(received.x + received.width).toBeGreaterThan(CENTER + 3);
    // The centre rule stands between the two bars of every row.
    const rules = Array.from(document.querySelectorAll("line.diverging-rule"));
    expect(rules).toHaveLength(2);
    for (const rule of rules) {
      expect(Number(rule.getAttribute("x1"))).toBeCloseTo(CENTER, 2);
    }
  });

  it("shares one scale from the largest value between the two sides", () => {
    render(<DivergingBars rows={ROWS} names={NAMES} />);
    // Ben received $600, the largest value of the chart: his received bar takes the whole room.
    const benReceived = barOf(1, "received");
    expect(benReceived.width).toBeCloseTo(BAR_ROOM, 2);
    // Ann gave $300, half of it: her given bar is exactly half as long, on the same scale.
    const annGiven = barOf(0, "given");
    expect(annGiven.width).toBeCloseTo(BAR_ROOM / 2, 2);
    // Ann received $100: a sixth of the largest value.
    expect(barOf(0, "received").width).toBeCloseTo(BAR_ROOM / 6, 2);
  });

  it("puts the value at the end of each bar, in formatMoneyShort", () => {
    render(<DivergingBars rows={ROWS} names={NAMES} />);
    const texts = (row: number): { x: number; text: string; anchor: string | null }[] => {
      const label = document.querySelectorAll(".diverging-row-label")[row];
      return Array.from(
        label?.nextElementSibling?.querySelectorAll("text.diverging-value") ?? [],
      ).map((node) => ({
        x: Number(node.getAttribute("x")),
        text: node.textContent ?? "",
        anchor: node.getAttribute("text-anchor"),
      }));
    };
    // Ann's row: $300 at the left end of the given bar, $100 at the right end of the received bar.
    const ann = texts(0);
    expect(ann.map((value) => value.text)).toEqual([
      formatMoneyShort(30000),
      formatMoneyShort(10000),
    ]);
    const given = barOf(0, "given");
    const received = barOf(0, "received");
    expect(ann[0]?.x).toBeCloseTo(given.x - 6, 2);
    expect(ann[0]?.anchor).toBe("end");
    expect(ann[1]?.x).toBeCloseTo(received.x + received.width + 6, 2);
    expect(ann[1]?.anchor).toBe("start");
    // Ben gave nothing: his $0 sits at the centre rule, and his $600 at the end of the long bar.
    const ben = texts(1);
    expect(ben.map((value) => value.text)).toEqual([formatMoneyShort(0), formatMoneyShort(60000)]);
    expect(ben[0]?.x).toBeCloseTo(CENTER - 3 - 6, 2);
    expect(ben[1]?.x).toBeCloseTo(CENTER + 3 + BAR_ROOM + 6, 2);
  });
});

describe("DivergingBars: the header", () => {
  it("names the two sides above the bars, at the ends of the left and the right side", () => {
    render(<DivergingBars rows={ROWS} names={NAMES} />);
    const head = document.querySelector(".diverging-head-row");
    const rows = Array.from(document.querySelectorAll(".diverging-row"));
    if (head === null) {
      throw new Error("The chart has no header row.");
    }
    // The header sits above the bar rows: the first row follows it in the document.
    expect(rows).toHaveLength(2);
    expect(
      head.compareDocumentPosition(rows[0] as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Both side labels are in the muted log-label style (the fill comes from visualizations.css).
    const gave = head.querySelector(".diverging-head-gave");
    const received = head.querySelector(".diverging-head-received");
    expect(gave?.textContent).toBe("Gave");
    expect(received?.textContent).toBe("Received");
    expect(gave?.classList.contains("log-label")).toBe(true);
    expect(received?.classList.contains("log-label")).toBe(true);

    // The labels sit where the bars leave the centre rule: "Gave" right-aligned at the end of the left
    // side and "Received" left-aligned at the start of the right side, at the centre gap on either side.
    const gaveText = head.querySelector("text.diverging-head-gave");
    const receivedText = head.querySelector("text.diverging-head-received");
    expect(Number(gaveText?.getAttribute("x"))).toBeCloseTo(CENTER - 3, 2);
    expect(gaveText?.getAttribute("text-anchor")).toBe("end");
    expect(Number(receivedText?.getAttribute("x"))).toBeCloseTo(CENTER + 3, 2);
    expect(receivedText?.getAttribute("text-anchor")).toBe("start");
    expect(head.querySelector("svg")?.getAttribute("role")).toBe("img");
  });
});

describe("DivergingBars: the afterRow slot", () => {
  it("renders the afterRow content after each bar row", () => {
    render(
      <DivergingBars
        rows={ROWS}
        names={NAMES}
        afterRow={(row) => <p className="viz-gift-medals">medals of seat {row.seat + 1}</p>}
      />,
    );
    const lines = screen.getAllByText(/medals of seat/);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.textContent).toBe("medals of seat 1");
    expect(lines[1]?.textContent).toBe("medals of seat 2");
  });
});
