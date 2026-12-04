/**
 * The tests of the small column chart: the five columns and their seat numbers, the domain with a
 * negative value and the column under the zero line, the hidden slot, the maximum line and its label,
 * the gutter the maximum's label reserves, the all-zero market panel and the `Not played yet` state.
 */

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SEATS } from "../../engine/seats.js";
import { BarPanel } from "./BarPanel.js";

afterEach(() => {
  cleanup();
});

/** The column rects of a rendered panel. */
function columns(container: HTMLElement): Element[] {
  return Array.from(container.querySelectorAll("rect.bar-chart-column"));
}

/** The zero line of a rendered panel, as its y pixel. */
function zeroY(container: HTMLElement): number {
  const rule = container.querySelector("line.bar-chart-rule");
  if (rule === null) {
    throw new Error("The panel draws no zero line.");
  }
  return Number(rule.getAttribute("y1"));
}

/** The text nodes of one class of a rendered panel. */
function texts(container: HTMLElement, className: string): string[] {
  return Array.from(container.querySelectorAll(`text.${className}`)).map((node) =>
    (node.textContent ?? "").trim(),
  );
}

describe("BarPanel: the columns", () => {
  it("draws one column per seat with the seat numbers under them", () => {
    const view = render(
      <BarPanel name="Game 1" values={[10000, 20000, 30000, 40000, 50000]} maximum={null} />,
    );
    expect(columns(view.container)).toHaveLength(5);
    expect(texts(view.container, "bar-chart-seat")).toEqual(["1", "2", "3", "4", "5"]);
    // The value of each column sits above the column in the short money form.
    expect(texts(view.container, "bar-chart-value")).toEqual([
      "$100",
      "$200",
      "$300",
      "$400",
      "$500",
    ]);
  });

  it("draws every column in its seat colour", () => {
    const view = render(
      <BarPanel name="Game 1" values={[10000, 20000, 30000, 40000, 50000]} maximum={null} />,
    );
    const fills = columns(view.container).map((column) => column.getAttribute("style") ?? "");
    expect(fills[0]).toContain("var(--seat-1)");
    expect(fills[4]).toContain("var(--seat-5)");
  });

  it("names the panel and every value in the aria-label", () => {
    const view = render(<BarPanel name="Game 1" values={[30000, null, 0, 0, 0]} maximum={null} />);
    const svg = view.container.querySelector("svg");
    expect(svg?.getAttribute("role")).toBe("img");
    expect(svg?.getAttribute("aria-label")).toBe(
      "Game 1, money earned per seat: Seat 1 $300, Seat 2 hidden from players, Seat 3 $0, Seat 4 $0, Seat 5 $0.",
    );
  });
});

describe("BarPanel: the domain", () => {
  it("draws a negative value as a column under the zero line, with its value under the column", () => {
    const view = render(
      <BarPanel name="Game 4" values={[50000, -20000, 0, 10000, 30000]} maximum={100000} />,
    );
    const zero = zeroY(view.container);
    // The zero line sits above the bottom of the plot: the domain reaches below zero.
    const bottom = Number(view.container.querySelector("svg")?.getAttribute("height"));
    expect(zero).toBeLessThan(bottom);
    // The negative column starts at the zero line and runs down from it.
    const negative = columns(view.container)[1];
    expect(negative?.getAttribute("y")).toBe(String(zero));
    expect(Number(negative?.getAttribute("height"))).toBeGreaterThan(0);
    // Its value sits under the column, below the zero line.
    const label = Array.from(view.container.querySelectorAll("text.bar-chart-value")).find(
      (node) => (node.textContent ?? "").trim() === "-$200",
    );
    expect(label).toBeDefined();
    expect(Number(label?.getAttribute("y"))).toBeGreaterThan(zero);
  });

  it("draws an all-zero market panel without a maximum and without fractional cents", () => {
    // The market pays nothing and is often all $0: the panel must not ask formatMoneyShort for cents.
    const view = render(<BarPanel name="Market" values={[0, 0, 0, 0, 0]} maximum={null} />);
    expect(columns(view.container)).toHaveLength(5);
    expect(view.container.querySelector("line.bar-chart-max")).toBeNull();
    expect(texts(view.container, "bar-chart-seat")).toEqual(["1", "2", "3", "4", "5"]);
    // The domain still reaches $100, so the zero line is not at the top of the plot.
    const zero = zeroY(view.container);
    expect(zero).toBeGreaterThan(0);
  });
});

describe("BarPanel: the hidden slot", () => {
  it("draws no column for a null value and shows the compact hidden mark in its slot", () => {
    const view = render(<BarPanel name="Game 1" values={[null, 10000, 0, 0, 0]} maximum={null} />);
    expect(columns(view.container)).toHaveLength(4);
    expect(view.container.querySelector('rect.bar-chart-column[data-seat="0"]')).toBeNull();
    const mark = view.container.querySelector(".hidden-value--compact");
    expect(mark).not.toBeNull();
    expect(mark?.getAttribute("role")).toBe("img");
    expect(mark?.getAttribute("aria-label")).toBe("Hidden from players");
    // The known seats keep their columns and their numbers.
    expect(texts(view.container, "bar-chart-seat")).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("places the hidden mark at its slot's centre just above the zero line, out of the a11y tree", () => {
    const view = render(<BarPanel name="Game 1" values={[null, 10000, 0, 0, 0]} maximum={null} />);
    const slots = view.container.querySelectorAll(".bar-panel-hidden");
    // Only the hidden seat gets a mark: the four known seats keep their columns alone.
    expect(slots).toHaveLength(1);
    const slot = slots[0];
    expect(slot).not.toBeNull();
    // The SVG's aria-label already names the seat as hidden, so the mark is hidden from the tree too.
    expect(slot?.getAttribute("aria-hidden")).toBe("true");
    // The mark sits at the zero line, where a column would start, not at half the panel height.
    const zero = zeroY(view.container);
    expect(zero).toBeGreaterThan(0);
    expect(slot?.getAttribute("style")).toContain(`top: ${zero}px`);
    // Its centre x is inside the first slot, not the middle of the frame.
    const left = Number(slot?.getAttribute("style")?.match(/left: ([\d.]+)px/)?.[1]);
    const width = Number(view.container.querySelector("svg")?.getAttribute("width"));
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(width / SEATS.length);
  });
});

describe("BarPanel: the maximum line", () => {
  it("draws the maximum as a dashed line labeled at its right end", () => {
    const view = render(<BarPanel name="Game 1" values={[30000, 0, 0, 0, 0]} maximum={90000} />);
    expect(view.container.querySelector("line.bar-chart-max")).not.toBeNull();
    const label = view.container.querySelector("text.bar-chart-max-label");
    expect((label?.textContent ?? "").trim()).toBe("Max $900");
    // The label sits at the right end of the line, past the plot.
    const line = view.container.querySelector("line.bar-chart-max");
    expect(Number(label?.getAttribute("x"))).toBeGreaterThan(Number(line?.getAttribute("x2")));
  });

  it("labels a six-thousand-dollar maximum as $6,000", () => {
    const view = render(<BarPanel name="Game 5" values={[600000, 0, 0, 0, 0]} maximum={600000} />);
    expect(
      (view.container.querySelector("text.bar-chart-max-label")?.textContent ?? "").trim(),
    ).toBe("Max $6,000");
  });

  it("draws no maximum line when the panel has none", () => {
    const view = render(<BarPanel name="Market" values={[0, 0, 0, 0, 0]} maximum={null} />);
    expect(view.container.querySelector("line.bar-chart-max")).toBeNull();
    expect(view.container.querySelector("text.bar-chart-max-label")).toBeNull();
  });
});

describe("BarPanel: the gutter for the maximum", () => {
  /** The right edge of the last column, in pixels. */
  function lastColumnRight(container: HTMLElement): number {
    const rects = columns(container);
    const last = rects[rects.length - 1];
    if (last === undefined) {
      throw new Error("The panel draws no columns.");
    }
    return Number(last.getAttribute("x")) + Number(last.getAttribute("width"));
  }

  it("reserves the max label's gutter only when the panel has a maximum", () => {
    // With a maximum the columns stop short of the frame, leaving room for the label at the right end.
    const withMax = render(<BarPanel name="Game 1" values={[0, 0, 0, 0, 0]} maximum={90000} />);
    const width = Number(withMax.container.querySelector("svg")?.getAttribute("width"));
    expect(lastColumnRight(withMax.container)).toBeLessThan(width * 0.85);
    // The market panel has no maximum and no label: its columns use the full width of the frame.
    const market = render(<BarPanel name="Market" values={[0, 0, 0, 0, 0]} maximum={null} />);
    expect(lastColumnRight(market.container)).toBeGreaterThan(width * 0.9);
  });
});

describe("BarPanel: the not played state", () => {
  it("shows Not played yet instead of the columns and keeps the measured frame", () => {
    const view = render(
      <BarPanel name="Game 5" values={[0, 0, 0, 0, 0]} maximum={600000} played={false} />,
    );
    expect(view.container.textContent).toContain("Not played yet");
    // The measured container is still the first element, so the width observer has an element to watch.
    expect(view.container.firstElementChild?.classList.contains("bar-panel-frame")).toBe(true);
    expect(view.container.querySelector("svg")).toBeNull();
    expect(view.container.querySelector("line.bar-chart-max")).toBeNull();
  });
});
