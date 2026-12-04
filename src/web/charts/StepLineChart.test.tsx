/**
 * The tests of the step line chart: the bands, the placement of the events in their bands, the end of a line in
 * a running run, the money axis and the direct labels. The series that end at the same value share one label, their
 * numbers joined with " · " each in its own colour, then the value; the labels are pushed apart and kept inside
 * the plot, never below the bottom of the SVG. Every chart is drawn at the fallback width, because jsdom has no
 * ResizeObserver (see useElementWidth.ts); one test installs a stub observer to check the width wiring and that
 * the measured container exists at mount (see the chart feedback in docs/DESIGN.md, section 9).
 */

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHART_HEIGHT_PX, type StepBand, type StepSeries, StepLineChart } from "./StepLineChart.js";
import { linearScale, niceTicks } from "./scale.js";
import { FALLBACK_WIDTH } from "./useElementWidth.js";

/** A point of a drawn path. */
interface Point {
  x: number;
  y: number;
}

/** The plot box of a rendered chart, read from the rules it draws, in pixels. */
interface PlotBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * A ResizeObserver stand-in: jsdom has no ResizeObserver, so tests install it as the global and deliver
 * observations by hand with report().
 */
class StubResizeObserver {
  static instances: StubResizeObserver[] = [];

  observed: Element[] = [];

  constructor(private readonly callback: ResizeObserverCallback) {
    StubResizeObserver.instances.push(this);
  }

  observe(element: Element): void {
    this.observed.push(element);
  }

  unobserve(): void {}

  disconnect(): void {}

  /** Delivers one observation with the given content width. */
  report(width: number): void {
    const entry = { contentRect: { width } } as unknown as ResizeObserverEntry;
    this.callback([entry], this);
  }
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The points of a path attribute, in the order the path draws them. */
function pathPoints(path: string): Point[] {
  return path.split(/(?=[ML])/).map((command) => {
    const [, x, y] = command.trim().split(/\s+/);
    return { x: Number(x), y: Number(y) };
  });
}

/** One band of the x axis, reached and finished unless it says otherwise. */
function band(label: string, options: { reached?: boolean; current?: boolean } = {}): StepBand {
  return {
    label,
    reached: options.reached ?? true,
    current: options.current ?? false,
  };
}

/** One series: its id, and its events as [band, value] pairs. */
function series(id: string, points: readonly (readonly [number, number])[]): StepSeries {
  return {
    id,
    name: id,
    endLabel: id,
    color: "var(--color-ink)",
    points: points.map(([band, value]) => ({ band, value })),
  };
}

/** The plot box of a rendered chart, from its horizontal grid lines and its vertical band rules. */
function plotOf(container: HTMLElement): PlotBox {
  const rules = Array.from(container.querySelectorAll("line.step-chart-rule"));
  const verticals = rules.filter((rule) => rule.getAttribute("x1") === rule.getAttribute("x2"));
  const horizontals = rules.filter((rule) => rule.getAttribute("y1") === rule.getAttribute("y2"));
  const xs = verticals.map((rule) => Number(rule.getAttribute("x1")));
  const ys = horizontals.map((rule) => Number(rule.getAttribute("y1")));
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

/** Renders one chart and returns its container with the plot box read from the rules it draws. */
function chart(
  bands: readonly StepBand[],
  seriesList: readonly StepSeries[],
  minTop = 0,
): { container: HTMLElement; plot: PlotBox } {
  const { container } = render(<StepLineChart bands={bands} series={seriesList} minTop={minTop} />);
  return { container, plot: plotOf(container) };
}

/** The x of the k-th event of a band that starts at `left` and is `width` wide. */
function eventX(left: number, width: number, index: number, count: number): number {
  return left + ((index + 1) / (count + 1)) * width;
}

/** One coordinate of every point of a drawn line: `slot` is 1 for x and 2 for y. */
function coordinates(container: HTMLElement, id: string, slot: number): number[] {
  const path = container.querySelector(`path[data-series-id="${id}"]`);
  expect(path, `the chart draws no line with the series id ${id}`).toBeTruthy();
  return pathPoints(path?.getAttribute("d") ?? "").map((point) => (slot === 1 ? point.x : point.y));
}

/** The x coordinates of the points of a rendered line, by its series id. */
function lineXs(container: HTMLElement, id: string): number[] {
  return coordinates(container, id, 1);
}

/** The y coordinates of the points of a rendered line, by its series id. */
function lineYs(container: HTMLElement, id: string): number[] {
  return coordinates(container, id, 2);
}

/** Compares the x coordinates of a line with the expected ones, to the pixel the path is drawn with. */
function expectXs(actual: readonly number[], expected: readonly number[]): void {
  const toPixels = (values: readonly number[]) =>
    values.map((value) => Math.round(value * 100) / 100);
  expect(toPixels(actual)).toEqual(toPixels(expected));
}

/** The text of the y tick labels, in the order they are drawn. */
function tickLabels(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("text.step-chart-tick")).map(
    (node) => node.textContent ?? "",
  );
}

describe("StepLineChart: the bands", () => {
  it("draws one band per entry, with a rule at every band edge", () => {
    const bands = [band("Game 1"), band("Game 2"), band("Game 3")];
    const { container, plot } = chart(bands, []);
    const rules = Array.from(container.querySelectorAll("line.step-chart-rule")).filter(
      (rule) => rule.getAttribute("x1") === rule.getAttribute("x2"),
    );
    const xs = rules.map((rule) => Math.round(Number(rule.getAttribute("x1"))));
    const width = (plot.right - plot.left) / bands.length;
    // A rule at every edge: the left edge, the two edges between the bands and the right edge.
    expect(xs).toEqual([0, 1, 2, 3].map((edge) => Math.round(plot.left + edge * width)));
    // The label of a band sits under its own band, in the middle of it.
    const labels = Array.from(container.querySelectorAll("text.step-chart-band"));
    expect(labels.map((node) => node.textContent)).toEqual(["Game 1", "Game 2", "Game 3"]);
    expect(labels.map((node) => Math.round(Number(node.getAttribute("x"))))).toEqual(
      [0, 1, 2].map((index) => Math.round(plot.left + (index + 0.5) * width)),
    );
  });

  it("mutes the label of a band the run has not reached", () => {
    const { container } = chart(
      [band("Game 1"), band("Game 2"), band("Game 3", { reached: false })],
      [],
    );
    const labels = Array.from(container.querySelectorAll("text.step-chart-band"));
    expect(labels).toHaveLength(3);
    expect(labels[0]?.getAttribute("class")).not.toContain("--muted");
    expect(labels[1]?.getAttribute("class")).not.toContain("--muted");
    expect(labels[2]?.getAttribute("class")).toContain("step-chart-band--muted");
  });

  it("always renders the measured container, also when there is nothing to draw", () => {
    const container = chart([band("Game 1")], []).container;
    expect(container.querySelector("div.step-chart-frame")).toBeTruthy();
    expect(container.querySelector("svg.step-chart")).toBeTruthy();
  });
});

describe("StepLineChart: the events", () => {
  it("places the events of a band evenly, at (k + 1) / (n + 1) of its width", () => {
    // Three events in the first band and one in the second.
    const { container, plot } = chart(
      [band("Game 1"), band("Game 2")],
      [
        series("a", [
          [0, 10000],
          [0, 20000],
          [0, 30000],
          [1, 40000],
        ]),
      ],
    );
    const width = (plot.right - plot.left) / 2;
    // Each event is one step: the line runs to the x of the event at the old value, then steps to the new one.
    expectXs(lineXs(container, "a"), [
      plot.left,
      eventX(plot.left, width, 0, 3),
      eventX(plot.left, width, 0, 3),
      eventX(plot.left, width, 1, 3),
      eventX(plot.left, width, 1, 3),
      eventX(plot.left, width, 2, 3),
      eventX(plot.left, width, 2, 3),
      // The first band is finished, so the line runs to its right edge before the second band's event.
      plot.left + width,
      eventX(plot.left + width, width, 0, 1),
      eventX(plot.left + width, width, 0, 1),
      plot.right,
    ]);
  });

  it("holds the value of a series until its next event", () => {
    const { container, plot } = chart(
      [band("Game 1")],
      [
        series("a", [
          [0, 10000],
          [0, 50000],
        ]),
      ],
    );
    const points = pathPoints(
      container.querySelector('path[data-series-id="a"]')?.getAttribute("d") ?? "",
    );
    // The line starts at the left edge at the value it starts from, and every step is one vertical pair at one x.
    expect(points[0]?.x).toBeCloseTo(plot.left, 2);
    expect(points[0]?.y).toBe(points[1]?.y);
    expect(points[2]?.y).toBe(points[3]?.y);
    expect(points[1]?.y).not.toBe(points[2]?.y);
    expect(points[1]?.x).toBe(points[2]?.x);
  });

  it("runs to the right edge of every finished band", () => {
    const { container, plot } = chart(
      [band("Game 1"), band("Game 2")],
      [
        series("a", [
          [0, 10000],
          [1, 40000],
        ]),
      ],
    );
    const width = (plot.right - plot.left) / 2;
    const first = eventX(plot.left, width, 0, 1);
    const second = eventX(plot.left + width, width, 0, 1);
    // The first band holds its value to its own right edge, and the last band runs to the plot's right edge.
    expectXs(lineXs(container, "a"), [
      plot.left,
      first,
      first,
      plot.left + width,
      second,
      second,
      plot.right,
    ]);
  });

  it("ends the line at the last event of the current band, and never past it", () => {
    const { container, plot } = chart(
      [band("Game 1"), band("Game 2"), band("Game 3", { current: true, reached: true })],
      [
        series("a", [
          [0, 10000],
          [1, 20000],
          [2, 30000],
        ]),
      ],
    );
    const width = (plot.right - plot.left) / 3;
    const xs = lineXs(container, "a");
    const last = eventX(plot.left + width * 2, width, 0, 1);
    // The two finished bands run to their right edges; the current band stops at its one event.
    expect(xs.at(-1)).toBeCloseTo(last, 2);
    expect(Math.max(...xs)).toBeCloseTo(last, 2);
    expect(last).toBeLessThan(plot.right);
    // Nothing is drawn past the last event of the current band.
    expectXs(xs, [
      plot.left,
      eventX(plot.left, width, 0, 1),
      eventX(plot.left, width, 0, 1),
      plot.left + width,
      eventX(plot.left + width, width, 0, 1),
      eventX(plot.left + width, width, 0, 1),
      plot.left + width * 2,
      last,
      last,
    ]);
  });

  it("draws the flat $0 baseline of a run that has drawn nothing yet", () => {
    // A run in its first band with nothing banked: the line would end where it starts, so it still runs across
    // the band at $0 instead of drawing nothing at all, and it stops at the band's right edge.
    const { container, plot } = chart(
      [band("Game 1", { current: true }), band("Game 2", { reached: false })],
      [series("a", [])],
    );
    const width = (plot.right - plot.left) / 2;
    expectXs(lineXs(container, "a"), [plot.left, plot.left + width]);
    const ys = lineYs(container, "a");
    expect(ys.every((y) => y === ys[0])).toBe(true);
  });

  it("ends the line at the left edge of a current band that has no event", () => {
    const { container, plot } = chart(
      [band("Game 1"), band("Game 2", { current: true, reached: true })],
      [series("a", [[0, 10000]])],
    );
    const width = (plot.right - plot.left) / 2;
    const xs = lineXs(container, "a");
    const first = eventX(plot.left, width, 0, 1);
    // Game 1 is finished, so its line runs to its right edge, and that edge is the left edge of the current
    // band, which holds no event: the line ends there and stops.
    expectXs(xs, [plot.left, first, first, plot.left + width]);
    expect(Math.max(...xs)).toBeCloseTo(plot.left + width, 2);
    expect(plot.left + width).toBeLessThan(plot.right);
  });

  it("draws nothing in a band the run has not reached", () => {
    const { container, plot } = chart(
      [
        band("Game 1"),
        band("Game 2", { current: true, reached: true }),
        band("Game 3", { reached: false }),
      ],
      [series("a", [[1, 10000]])],
    );
    const width = (plot.right - plot.left) / 3;
    const xs = lineXs(container, "a");
    const second = eventX(plot.left + width, width, 0, 1);
    // The band before the current one is finished and runs to its right edge, and the current band stops at
    // its one event: nothing is drawn in the unreached band.
    expectXs(xs, [plot.left, plot.left + width, second, second]);
    expect(Math.max(...xs)).toBeCloseTo(second, 2);
  });
});

describe("StepLineChart: the y axis", () => {
  it("uses whole money ticks with one grid line each", () => {
    const { container } = chart([band("Game 1")], [series("a", [[0, 137400]])], 0);
    const labels = tickLabels(container);
    // Every tick is a whole number of dollars, so formatMoneyShort never sees a fractional cent.
    for (const label of labels) {
      expect(label).toMatch(/^\$\d[\d,]*$/);
    }
    // An axis of about five ticks. The nice step shapes give five to seven grid lines for a money domain, and
    // five for the fixtures; a request of five would give up to eight.
    expect(labels.length).toBeGreaterThanOrEqual(5);
    expect(labels.length).toBeLessThanOrEqual(7);
    const top = Number((labels.at(-1) ?? "").replace(/[^\d]/g, ""));
    expect(top).toBeGreaterThanOrEqual(1374);
    const gridLines = Array.from(container.querySelectorAll("line.step-chart-rule")).filter(
      (rule) => rule.getAttribute("x1") !== rule.getAttribute("x2"),
    );
    expect(gridLines.length).toBe(labels.length);
  });

  it("draws $0 to $100 for a run that has not started, instead of throwing", () => {
    // The money floor of the chart: a domain of nothing but zeros must not ask for fractional cents.
    const { container } = chart([band("Game 1")], [series("a", [])], 10000);
    expect(tickLabels(container)).toEqual(["$0", "$25", "$50", "$75", "$100"]);
  });

  it("lifts the domain to the top tick when a value is above the minimum top", () => {
    const { container } = chart([band("Game 1")], [series("a", [[0, 250000]])], 10000);
    const labels = tickLabels(container);
    expect(labels[0]).toBe("$0");
    expect(labels.at(-1)).toBe("$2,500");
  });
});

describe("StepLineChart: the direct labels", () => {
  it("names every series with the value at the end of its line, in its own colour", () => {
    const list: StepSeries[] = [
      {
        ...series("a", [[0, 45000]]),
        name: "Seat 1 · Ann",
        endLabel: "1",
        color: "var(--seat-1)",
      },
      { ...series("b", [[0, 100000]]), name: "Seat 2 · Ben", endLabel: "2" },
    ];
    const { container, plot } = chart([band("Game 1"), band("Game 2")], list);
    const labels = Array.from(container.querySelectorAll("text.step-chart-end"));
    expect(labels.map((node) => node.textContent)).toEqual(["1 $450", "2 $1,000"]);
    // The colour is the seat's own, and the label sits in the right gutter, past the last band rule.
    expect(labels[0]?.getAttribute("style")).toContain("var(--seat-1)");
    for (const label of labels) {
      expect(Number(label.getAttribute("x"))).toBeGreaterThan(plot.right);
    }
    // The accessible description names every series with the value at the end of its line.
    expect(container.querySelector("svg")?.getAttribute("aria-label")).toBe(
      "Seat 1 · Ann $450, Seat 2 · Ben $1,000",
    );
  });

  it("merges the series that end at the same value into one label", () => {
    const list: StepSeries[] = ["1", "2", "3"].map((endLabel, index) => ({
      ...series(`s${index}`, [[0, 0]]),
      endLabel,
      color: `var(--seat-${index + 1})`,
    }));
    const { container } = chart([band("Game 1")], list);
    // The three seats that end at 0 share one label: their numbers joined with " · ", then the value.
    const labels = Array.from(container.querySelectorAll("text.step-chart-end"));
    expect(labels).toHaveLength(1);
    expect(labels[0]?.textContent).toBe("1 · 2 · 3  $0");
    // Every seat number sits in its own colour.
    const fills = Array.from(labels[0]?.querySelectorAll("tspan") ?? []).map((node) =>
      node.getAttribute("style"),
    );
    expect(fills).toEqual([
      expect.stringContaining("var(--seat-1)"),
      expect.stringContaining("var(--seat-2)"),
      expect.stringContaining("var(--seat-3)"),
    ]);
  });

  it("keeps the label of three series at the bottom of the axis inside the SVG", () => {
    // The medal chart's case: three seats end at 0, the bottom of the axis, where the pushed labels used to
    // fall below the bottom of the SVG and get cut off. The three share one label, which stays inside the
    // plot: its baseline sits on the bottom tick, and the SVG is never shorter than the label.
    const list: StepSeries[] = ["1", "2", "3"].map((endLabel, index) => ({
      ...series(`s${index}`, [[0, 0]]),
      endLabel,
    }));
    const { container, plot } = chart([band("Game 1")], list);
    const labels = Array.from(container.querySelectorAll("text.step-chart-end"));
    expect(labels).toHaveLength(1);
    const y = Number(labels[0]?.getAttribute("y"));
    expect(y).toBeGreaterThanOrEqual(plot.top);
    expect(y).toBeLessThanOrEqual(CHART_HEIGHT_PX);
  });

  it("pushes the labels apart when the lines end at close values", () => {
    // Values close together would put their labels on the same row; the stack keeps the gap between them
    // and stays inside the plot.
    const list: StepSeries[] = [50000, 50100, 50200].map((value, index) =>
      series(`s${index}`, [[0, value]]),
    );
    const { container, plot } = chart([band("Game 1")], list);
    const ys = Array.from(container.querySelectorAll("text.step-chart-end")).map((node) =>
      Number(node.getAttribute("y")),
    );
    expect(ys).toHaveLength(3);
    const sorted = [...ys].sort((a, b) => a - b);
    // No two labels share a row: every gap is more than the height of a line box at --text-sm, so that no
    // two labels overlap, and the stack stays inside the plot.
    for (let i = 1; i < sorted.length; i++) {
      expect((sorted[i] ?? 0) - (sorted[i - 1] ?? 0)).toBeGreaterThanOrEqual(20);
    }
    expect(sorted[0]).toBeGreaterThanOrEqual(plot.top);
    expect(sorted.at(-1) ?? 0).toBeLessThanOrEqual(plot.bottom);
  });

  it("keeps the top label on the top tick when the labels at the bottom collide", () => {
    // The regression of the whole-group lift: a label at the top of the axis and two labels with close
    // values at the bottom. Pushing the bottom pair apart runs the stack past the bottom edge, but only
    // the labels that collide move: the top label keeps its own row, and nothing leaves the plot.
    const list: StepSeries[] = [150000, 100, 200].map((value, index) =>
      series(`s${index}`, [[0, value]]),
    );
    const { container, plot } = chart([band("Game 1")], list);
    const ys = Array.from(container.querySelectorAll("text.step-chart-end")).map((node) =>
      Number(node.getAttribute("y")),
    );
    expect(ys).toHaveLength(3);
    // The series that ends at the top tick — $1,500, the value whose y is the top grid line — keeps its y.
    expect(ys[0]).toBeCloseTo(plot.top, 2);
    // Every label stays inside the plot, so none is cut off by the edge of the SVG.
    for (const y of ys) {
      expect(y).toBeGreaterThanOrEqual(plot.top);
      expect(y).toBeLessThanOrEqual(plot.bottom);
    }
  });

  it("keeps labels that do not collide on their target row", () => {
    // The other half of the regression: a label whose row is free does not move with the rest of the
    // stack. Three well-spread end values each keep the y their own value sits at.
    const list: StepSeries[] = [0, 70000, 140000].map((value, index) =>
      series(`s${index}`, [[0, value]]),
    );
    const { container, plot } = chart([band("Game 1")], list);
    // The chart's own axis: the ticks over the drawn values, and the plot maps them to its top and bottom.
    const ticks = niceTicks(0, 140000, 4, { integer: true });
    const y = linearScale([ticks[0] ?? 0, ticks.at(-1) ?? 1], [plot.bottom, plot.top]);
    const ys = Array.from(container.querySelectorAll("text.step-chart-end")).map((node) =>
      Number(node.getAttribute("y")),
    );
    expect(ys).toHaveLength(3);
    expect(ys[0]).toBeCloseTo(y(0), 2);
    expect(ys[1]).toBeCloseTo(y(70000), 2);
    expect(ys[2]).toBeCloseTo(y(140000), 2);
  });

  it("spreads a stack taller than the plot evenly between the top and the bottom", () => {
    // Fifteen series ending at fifteen values one cent apart: fifteen labels, which cannot keep a 20px
    // gap inside the 272px plot. The stack is then taller than the plot, and every label gets an even
    // share of it, from the top edge to the bottom edge, so none is cut off.
    const list: StepSeries[] = Array.from({ length: 15 }, (_, index) =>
      series(`s${index}`, [[0, index]]),
    );
    const { container, plot } = chart([band("Game 1")], list);
    const ys = Array.from(container.querySelectorAll("text.step-chart-end")).map((node) =>
      Number(node.getAttribute("y")),
    );
    expect(ys).toHaveLength(15);
    const sorted = [...ys].sort((a, b) => a - b);
    const even = (plot.bottom - plot.top) / 14;
    expect(sorted[0]).toBeCloseTo(plot.top, 2);
    expect(sorted.at(-1) ?? 0).toBeCloseTo(plot.bottom, 2);
    for (let i = 0; i < sorted.length; i++) {
      expect(sorted[i]).toBeCloseTo(plot.top + i * even, 2);
    }
  });
});

describe("StepLineChart: the width", () => {
  beforeEach(() => {
    StubResizeObserver.instances = [];
  });

  it("draws at the width the observer reports, on the container it observes at mount", () => {
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    const { container } = render(<StepLineChart bands={[band("Game 1")]} series={[]} />);
    const observer = StubResizeObserver.instances[0];
    expect(observer).toBeDefined();
    // The measured container is the frame the chart renders, even with no series to draw, so the observer
    // is attached at mount.
    expect(observer?.observed).toEqual([container.querySelector("div.step-chart-frame")]);
    const svg = container.querySelector("svg.step-chart");
    expect(svg?.getAttribute("width")).toBe(String(FALLBACK_WIDTH));

    act(() => {
      observer?.report(900);
    });
    expect(container.querySelector("svg.step-chart")?.getAttribute("width")).toBe("900");
    // The plot grows with the width, and the right gutter stays where the end labels are: it is the 136px the
    // chart keeps for the widest direct label, and the plot keeps most of the width for the bands.
    expect(plotOf(container).right).toBe(900 - 136);
    expect(plotOf(container).right - plotOf(container).left).toBeGreaterThan(400);
  });
});
