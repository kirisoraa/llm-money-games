/**
 * The tests of the balance chart: the figure and its caption, the lines of the known seats and where they end,
 * the checkbox for the maximum, the money axis of a run that has not started, and the `Show the numbers` table.
 * The runs are built with the shared projection fixture, so every value is plain data (see
 * src/web/game/__fixtures__/runView.ts).
 */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_RULES } from "../../engine/config.js";
import { formatMoney } from "../../engine/money.js";
import type { Seat } from "../../engine/seats.js";
import { SEATS, seatNumber } from "../../engine/seats.js";
import type { GameId, LogEntry, MoneyReason } from "../../engine/types.js";
import { formatMoneyShort } from "../charts/format.js";
import { entry, runOf } from "../game/__fixtures__/runView.js";
import { cumulativeMaxima, runMaximum } from "../stats/maxima.js";
import { BalanceChart } from "./BalanceChart.js";

/** One money entry of the log, between two seats or between the game and a seat. */
function money(
  id: number,
  game: GameId,
  from: Seat | "game",
  to: Seat | "game",
  amount: number,
  reason: MoneyReason = "prize",
): LogEntry {
  return entry(id, game, { type: "money", amount, from, to, reason });
}

/**
 * A finished run with one payment in each of the four paid segments: Ann $450, Ben $1,000 after a gift to Cid,
 * Cid $50, Dee $700 and Eve $300.
 */
const LOG: LogEntry[] = [
  money(1, "game1", "game", 0, 45000),
  money(2, "game1", "game", 1, 100000),
  money(3, "game2", 1, 2, 5000, "gift"),
  money(4, "game4", "game", 3, 70000),
  money(5, "game5", "game", 4, 30000),
];

const BALANCES = [45000, 95000, 5000, 70000, 30000];

/** The most one player could win over the whole run, in cents. */
const MAXIMUM = runMaximum(DEFAULT_RULES);

/** The most one player could win by the end of the market band, in cents: the market pays nothing. */
const MAXIMUM_AT_MARKET = cumulativeMaxima(DEFAULT_RULES).market;

/**
 * A finished run with one more event than `LOG`: Game 5 pays Cid $5,000, so the run has briefcase money
 * and the balance at the end of the market differs from the final one.
 */
const CROP_LOG: LogEntry[] = [...LOG, money(6, "game5", "game", 2, 500000)];

const CROP_BALANCES = [45000, 95000, 505000, 70000, 30000];

/** The balances of every seat at the end of the market: the Game 5 money is not banked yet. */
const CROP_MARKET_BALANCES = [45000, 95000, 5000, 70000, 0];

afterEach(() => {
  cleanup();
});

/** The chart of one run, with the plot box read from the band rules it draws. */
function renderChart(run: ReturnType<typeof runOf>): {
  container: HTMLElement;
  plot: { left: number; right: number };
} {
  const view = render(<BalanceChart run={run} />);
  const rules = Array.from(view.container.querySelectorAll("line.step-chart-rule")).filter(
    (rule) => rule.getAttribute("x1") === rule.getAttribute("x2"),
  );
  const xs = rules.map((rule) => Number(rule.getAttribute("x1")));
  return { container: view.container, plot: { left: Math.min(...xs), right: Math.max(...xs) } };
}

/** The finished run of the fixture above, in the spectator view. */
function finishedRun(): ReturnType<typeof runOf> {
  return runOf({ finished: true, log: LOG, balances: BALANCES });
}

/** The x coordinates of the points of one drawn line. */
function lineXs(container: HTMLElement, id: string): number[] {
  return coordinates(container, id, 1);
}

/** The y coordinates of the points of one drawn line. */
function lineYs(container: HTMLElement, id: string): number[] {
  return coordinates(container, id, 2);
}

/** Compares the x coordinates of a line with the expected ones, to the pixel the path is drawn with. */
function expectXs(actual: readonly number[], expected: readonly number[]): void {
  const toPixels = (values: readonly number[]) =>
    values.map((value) => Math.round(value * 100) / 100);
  expect(toPixels(actual)).toEqual(toPixels(expected));
}

/** One coordinate of every point of a drawn path: `slot` is 1 for x and 2 for y. */
function coordinates(container: HTMLElement, id: string, slot: number): number[] {
  const path = container.querySelector(`path[data-series-id="${id}"]`);
  if (path === null) {
    throw new Error(`The chart draws no line with the series id ${id}.`);
  }
  return (path.getAttribute("d") ?? "")
    .split(/(?=[ML])/)
    .map((command) => Number(command.trim().split(/\s+/)[slot]));
}

/** The y tick labels of the chart, in the order they are drawn. */
function tickLabels(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("text.step-chart-tick")).map(
    (node) => node.textContent ?? "",
  );
}

/** The direct labels at the right end of the lines, in the order they are drawn. */
function endLabels(container: HTMLElement): (string | null)[] {
  return Array.from(container.querySelectorAll("text.step-chart-end")).map(
    (node) => node.textContent,
  );
}

/** The `Show the numbers` disclosure of the chart. */
function numbers(container: HTMLElement): HTMLElement {
  const details = container.querySelector("details");
  if (details === null) {
    throw new Error("The chart has no `Show the numbers` disclosure.");
  }
  return details;
}

/** The cells of one row of the numbers table, after the seat cell, for the seat of that internal index. */
function numberRow(container: HTMLElement, seat: Seat): string[] {
  const table = numbers(container).querySelector("table");
  const label = `Seat ${seatNumber(seat)}`;
  const row = within(table as HTMLElement)
    .getAllByRole("row")
    .find((candidate) => (candidate.querySelector("th")?.textContent ?? "").startsWith(label));
  if (row === undefined) {
    throw new Error(`The numbers table has no row for ${label}.`);
  }
  return Array.from(row.children)
    .slice(1)
    .map((cell) => cell.textContent ?? "");
}

/** The checkbox for the maximum line. */
function maximumBox(): HTMLInputElement {
  return screen.getByRole("checkbox", {
    name: "Show the most one player could win",
  }) as HTMLInputElement;
}

/** The checkbox that stops the chart before the briefcase money. */
function cropBox(): HTMLInputElement {
  return screen.getByRole("checkbox", {
    name: "Stop before the briefcase money",
  }) as HTMLInputElement;
}

/** The text of the band labels of the chart, in the order they are drawn. */
function bandLabels(container: HTMLElement): (string | null)[] {
  return Array.from(container.querySelectorAll("text.step-chart-band")).map(
    (node) => node.textContent,
  );
}

/** The top of the y axis, in dollars, read from the last tick label. */
function axisTopDollars(container: HTMLElement): number {
  return Number((tickLabels(container).at(-1) ?? "").replace(/[^\d]/g, ""));
}

/** The finished run with briefcase money: CROP_LOG, in the spectator view. */
function briefcaseRun(): ReturnType<typeof runOf> {
  return runOf({ finished: true, log: CROP_LOG, balances: CROP_BALANCES });
}

describe("BalanceChart: the figure", () => {
  it("wraps the chart in a figure with its caption", () => {
    const { container } = renderChart(finishedRun());
    const figure = container.querySelector("figure");
    expect(figure).toBeTruthy();
    const caption = figure?.querySelector("figcaption");
    expect(caption?.textContent).toContain("Balance over the run");
    expect(caption?.textContent).toContain(
      "Banked money after every payment and gift. Game 3 stacks count when they are banked.",
    );
    // The chart sits in the figure and the numbers table is under it, in the same section.
    expect(figure?.querySelector("svg.step-chart")).toBeTruthy();
    const section = numbers(container).closest("section");
    expect(section).toBeTruthy();
    expect(section?.querySelector("figure")).toBe(figure);
  });

  it("names every seat's current balance in the accessible description of the chart", () => {
    const { container } = renderChart(finishedRun());
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("role")).toBe("img");
    expect(svg?.getAttribute("aria-label")).toBe(
      BALANCES.map(
        (balance, seat) =>
          `Seat ${seat + 1} · ${["Ann", "Ben", "Cid", "Dee", "Eve"][seat]} ${formatMoneyShort(balance)}`,
      ).join(", "),
    );
  });

  it("ends every line at the right edge at the seat's final balance, with its labels apart", () => {
    const { container, plot } = renderChart(finishedRun());
    for (const seat of [0, 1, 2, 3, 4]) {
      // Every band of a finished run is finished, so each line runs to the right edge of the plot.
      expect(lineXs(container, `seat-${seat}`).at(-1)).toBeCloseTo(plot.right, 2);
    }
    expect(endLabels(container)).toEqual([
      `1 ${formatMoneyShort(45000)}`,
      `2 ${formatMoneyShort(95000)}`,
      `3 ${formatMoneyShort(5000)}`,
      `4 ${formatMoneyShort(70000)}`,
      `5 ${formatMoneyShort(30000)}`,
    ]);
    // The labels do not overlap: every seat's label sits on its own row.
    const ys = Array.from(container.querySelectorAll("text.step-chart-end")).map((node) =>
      Number(node.getAttribute("y")),
    );
    expect(new Set(ys).size).toBe(ys.length);
  });

  it("draws no line for a seat whose balance the viewer does not know", () => {
    const { container } = renderChart(
      runOf({ view: { kind: "player", seat: 1 }, log: LOG, balances: BALANCES }),
    );
    expect(container.querySelector('path[data-series-id="seat-1"]')).toBeTruthy();
    for (const seat of [0, 2, 3, 4]) {
      expect(container.querySelector(`path[data-series-id="seat-${seat}"]`)).toBeNull();
    }
    expect(container.querySelectorAll("path.step-chart-line")).toHaveLength(1);
    // The tab's notice says why; the chart itself names only the seat the viewer knows.
    expect(container.querySelector("svg")?.getAttribute("aria-label")).toBe(
      `Seat 2 · Ben ${formatMoneyShort(95000)}`,
    );
  });
});

describe("BalanceChart: the maximum", () => {
  it("leaves the checkbox off by default and draws no maximum line", () => {
    const { container } = renderChart(finishedRun());
    expect(maximumBox().checked).toBe(false);
    expect(container.querySelector('path[data-series-id="maximum"]')).toBeNull();
    expect(container.querySelectorAll("path.step-chart-line")).toHaveLength(5);
  });

  it("draws a dashed ink maximum line with its label when the checkbox is on", () => {
    const { container } = renderChart(finishedRun());
    fireEvent.click(maximumBox());

    expect(container.querySelectorAll("path.step-chart-line")).toHaveLength(6);
    const maximum = container.querySelector('path[data-series-id="maximum"]');
    expect(maximum?.getAttribute("class")).toContain("step-chart-line--dashed");
    expect(maximum?.getAttribute("style")).toContain("var(--color-ink)");
    expect(endLabels(container)).toContain(`Maximum ${formatMoneyShort(MAXIMUM)}`);
    // The y domain reaches the maximum, so the top tick is at or above it.
    const top = Number((tickLabels(container).at(-1) ?? "").replace(/[^\d]/g, ""));
    expect(top).toBeGreaterThanOrEqual(MAXIMUM / 100);
  });

  it("stops the maximum line inside the current band of an unfinished run", () => {
    const { container, plot } = renderChart(
      runOf({
        phase: { game: "market", round: 1, discussion: null },
        log: LOG,
        balances: BALANCES,
      }),
    );
    fireEvent.click(maximumBox());
    // The market band is the current one, so the line stops inside it and never reaches the Game 5 band.
    expect(Math.max(...lineXs(container, "maximum"))).toBeLessThan(plot.right);
    // The market pays nothing, so the maximum at the market is the maximum at the end of Game 4.
    expect(endLabels(container)).toContain(`Maximum ${formatMoneyShort(MAXIMUM_AT_MARKET)}`);
  });
});

describe("BalanceChart: a run that has not started", () => {
  it("draws the bands, the axis from $0 to $100 and the seats flat at $0, merged into one label", () => {
    const { container, plot } = renderChart(runOf({ balances: [0, 0, 0, 0, 0] }));
    // The money floor keeps the ticks whole: without it a flat domain of zeros would ask for fractional cents,
    // which formatMoneyShort rejects.
    expect(tickLabels(container)).toEqual(["$0", "$25", "$50", "$75", "$100"]);
    expect(container.querySelectorAll("path.step-chart-line")).toHaveLength(5);
    for (const seat of [0, 1, 2, 3, 4]) {
      const ys = lineYs(container, `seat-${seat}`);
      expect(ys.every((y) => y === ys[0])).toBe(true);
      // Nothing is banked in the band the run is in, so each line is the flat $0 baseline of that band: it
      // runs from the left edge to the band's right edge and no further, because the other bands are unreached.
      const width = (plot.right - plot.left) / 6;
      expectXs(lineXs(container, `seat-${seat}`), [plot.left, plot.left + width]);
    }
    // All five seats end at $0, so they share one direct label: their numbers joined with " · ", then the
    // value (the chart merges the series that end at the same value).
    expect(endLabels(container)).toEqual(["1 · 2 · 3 · 4 · 5  $0"]);
  });
});

describe("BalanceChart: the crop before the briefcase money", () => {
  it("shows the checkbox, off by default, when the run has Game 5 money", () => {
    const { container } = renderChart(briefcaseRun());
    expect(cropBox().checked).toBe(false);
    // With the crop off, the chart is the one the whole run draws: six bands and the final balances.
    expect(bandLabels(container)).toEqual([
      "Game 1",
      "Game 2",
      "Game 3",
      "Game 4",
      "Market",
      "Game 5",
    ]);
    expect(endLabels(container)).toContain(`3 ${formatMoneyShort(505000)}`);
  });

  it("hides the checkbox for a run in the market window, before any briefcase money", () => {
    // The market fixture: the run sits in the market window, so it has no Game 5 event yet.
    const { container } = renderChart(
      runOf({
        phase: { game: "market", round: 1, discussion: null },
        log: [money(1, "game1", "game", 0, 45000)],
        balances: [45000, 0, 0, 0, 0],
      }),
    );
    expect(
      within(container).queryByRole("checkbox", { name: "Stop before the briefcase money" }),
    ).toBeNull();
  });

  it("hides the checkbox for a run in Game 3, before any briefcase money", () => {
    // The Game 3 fixture: stack gifts move stack money, not balances, and Game 5 is far away.
    const { container } = renderChart(
      runOf({ phase: { game: "game3", round: 2, discussion: null } }),
    );
    expect(
      within(container).queryByRole("checkbox", { name: "Stop before the briefcase money" }),
    ).toBeNull();
  });

  it("crops the chart to the five bands before Game 5 when the checkbox is on", () => {
    const { container, plot } = renderChart(briefcaseRun());
    fireEvent.click(cropBox());

    // Five band labels, and no Game 5 label.
    expect(bandLabels(container)).toEqual(["Game 1", "Game 2", "Game 3", "Game 4", "Market"]);
    // The Market band counts as finished, so every line runs to its right edge.
    for (const seat of [0, 1, 2, 3, 4]) {
      expect(lineXs(container, `seat-${seat}`).at(-1)).toBeCloseTo(plot.right, 2);
    }
    // Cid ends at his balance after the market, $50, not at the $5,050 he holds after the briefcase.
    expect(endLabels(container)).toContain(`3 ${formatMoneyShort(5000)}`);
    expect(endLabels(container)).not.toContain(`3 ${formatMoneyShort(505000)}`);
    // The accessible description names the values the cropped chart draws: the market balances.
    expect(container.querySelector("svg")?.getAttribute("aria-label")).toBe(
      CROP_MARKET_BALANCES.map(
        (balance, seat) =>
          `Seat ${seat + 1} · ${["Ann", "Ben", "Cid", "Dee", "Eve"][seat]} ${formatMoneyShort(balance)}`,
      ).join(", "),
    );
  });

  it("keeps the y axis below the briefcase money when the crop is on", () => {
    const { container } = renderChart(briefcaseRun());
    fireEvent.click(cropBox());
    // The money up to the end of the market tops out at Ben's $950, so the axis stops below $2,000
    // instead of reaching the $5,050 Cid holds after the briefcase, and the lines fill the plot height.
    expect(axisTopDollars(container)).toBeLessThan(2000);
  });

  it("stops the maximum line at the end of the Market band when both checkboxes are on", () => {
    const { container, plot } = renderChart(briefcaseRun());
    fireEvent.click(cropBox());
    fireEvent.click(maximumBox());

    const maximum = container.querySelector('path[data-series-id="maximum"]');
    expect(maximum).toBeTruthy();
    expect(maximum?.getAttribute("class")).toContain("step-chart-line--dashed");
    // The line runs to the right edge of the Market band and ends at the maximum before the briefcase.
    expect(Math.max(...lineXs(container, "maximum"))).toBeCloseTo(plot.right, 2);
    expect(endLabels(container)).toContain(`Maximum ${formatMoneyShort(MAXIMUM_AT_MARKET)}`);
    // The y domain holds the maximum before the briefcase, but not the $9,995 of the whole run.
    expect(axisTopDollars(container)).toBeGreaterThanOrEqual(MAXIMUM_AT_MARKET / 100);
    expect(axisTopDollars(container)).toBeLessThan(MAXIMUM / 100);
  });

  it("keeps all six segments in the numbers table when the crop is on", () => {
    const { container } = renderChart(briefcaseRun());
    fireEvent.click(cropBox());
    const table = numbers(container).querySelector("table") as HTMLElement;
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((node) => node.textContent),
    ).toEqual(["Seat", "Game 1", "Game 2", "Game 3", "Game 4", "Market", "Game 5"]);
    // Cid's Game 5 cell still holds the briefcase money the chart leaves out: his $50 from the market
    // plus the $5,000 the briefcase pays him.
    expect(numberRow(container, 2).at(-1)).toBe(formatMoney(505000));
  });
});

describe("BalanceChart: the numbers table", () => {
  it("lists the seats as rows and the segments as columns", () => {
    const { container } = renderChart(finishedRun());
    expect(numbers(container).querySelector("summary")?.textContent).toBe("Show the numbers");
    const table = numbers(container).querySelector("table") as HTMLElement;
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((node) => node.textContent),
    ).toEqual(["Seat", "Game 1", "Game 2", "Game 3", "Game 4", "Market", "Game 5"]);
    // One header row and one row per seat.
    expect(within(table).getAllByRole("row")).toHaveLength(6);
  });

  it("matches the standings balances in the last column of a finished run", () => {
    const { container } = renderChart(finishedRun());
    for (const seat of SEATS) {
      const cells = numberRow(container, seat);
      expect(cells).toHaveLength(6);
      expect(cells.at(-1)).toBe(formatMoney(BALANCES[seat] ?? 0));
    }
    // The other columns hold the balance at the end of each segment: Ben wins $1,000 in Game 1 and gives
    // $50 away in Game 2, and holds $950 to the end.
    expect(numberRow(container, 1)).toEqual([
      formatMoney(100000),
      ...[95000, 95000, 95000, 95000, 95000].map(formatMoney),
    ]);
    // Dee is paid in Game 4, so she holds nothing before it.
    expect(numberRow(container, 3)).toEqual([
      ...[0, 0, 0].map(formatMoney),
      ...[70000, 70000, 70000].map(formatMoney),
    ]);
  });

  it("shows a dash for a segment the run has not reached", () => {
    const { container } = renderChart(
      runOf({ log: [money(1, "game1", "game", 0, 45000)], balances: BALANCES }),
    );
    // Game 1 is the current band, and the run has reached it; the other five segments hold no money yet.
    expect(numberRow(container, 0)).toEqual([formatMoney(45000), ...Array(5).fill("—")]);
  });

  it("shows the hidden mark in every cell of a seat the viewer may not see", () => {
    const { container } = renderChart(
      runOf({
        view: { kind: "player", seat: 1 },
        log: LOG,
        balances: BALANCES,
        phase: { game: "game5", round: 1, discussion: null },
      }),
    );
    const details = numbers(container);
    expect(details.querySelectorAll("tbody tr")).toHaveLength(5);
    // Four hidden seats, six cells each: the mark stands in for the money of every segment.
    expect(details.querySelectorAll(".hidden-value")).toHaveLength(4 * 6);
    expect(numberRow(container, 1)).toEqual([
      formatMoney(100000),
      ...[95000, 95000, 95000, 95000, 95000].map(formatMoney),
    ]);
  });
});
