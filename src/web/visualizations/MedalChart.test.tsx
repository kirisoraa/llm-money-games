/**
 * The tests of the medal chart: the figure and its caption, the lines and where they end — the last
 * medal value of each seat equals the Medals column of the standings — the briefcase holder line
 * when the briefcase has been awarded, and the `Show the numbers` table with its per-segment
 * medals. The seats that end at the same medal total share one direct label, their seat numbers
 * joined with " · ". The runs are built with the shared projection fixture, so every value is plain
 * data (see src/web/game/__fixtures__/runView.ts).
 */

import { cleanup, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Seat } from "../../engine/seats.js";
import { SEATS, seatNumber } from "../../engine/seats.js";
import type { GameId, LogEntry } from "../../engine/types.js";
import { entry, runOf } from "../game/__fixtures__/runView.js";
import { MedalChart } from "./MedalChart.js";

afterEach(() => {
  cleanup();
});

/** One medals entry of the log: a prize to a seat or a trade between two seats. */
function medals(
  id: number,
  game: GameId,
  from: Seat | "game",
  to: Seat | "removed",
  count: number,
  reason: "prize" | "gift" = "prize",
): LogEntry {
  return entry(id, game, { type: "medals", from, to, count, reason });
}

/**
 * A finished run with medals in three bands: Ann wins 2 in Game 1, Ann trades 1 to Ben in the
 * market and Dee wins 3 in Game 5. The standings medals are the totals of these entries.
 */
const MEDALS = [1, 1, 0, 3, 0];
const FINISHED_LOG: LogEntry[] = [
  medals(1, "game1", "game", 0, 2),
  medals(2, "market", 0, 1, 1, "gift"),
  medals(3, "game5", "game", 3, 3),
];

const FINISHED = runOf({ finished: true, log: FINISHED_LOG, medals: MEDALS });

/** The finished run with Seat 3 as the briefcase holder. */
const AWARDED = runOf({ finished: true, log: FINISHED_LOG, medals: MEDALS, briefcaseHolder: 2 });

/** The direct labels at the right end of the lines, in the order they are drawn. */
function endLabels(container: HTMLElement): (string | null)[] {
  return Array.from(container.querySelectorAll("text.step-chart-end")).map(
    (node) => node.textContent,
  );
}

/** The x coordinates of the points of one drawn line. */
function lineXs(container: HTMLElement, id: string): number[] {
  const path = container.querySelector(`path[data-series-id="${id}"]`);
  if (path === null) {
    throw new Error(`The chart draws no line with the series id ${id}.`);
  }
  return (path.getAttribute("d") ?? "")
    .split(/(?=[ML])/)
    .map((command) => Number(command.trim().split(/\s+/)[1]));
}

/** The vertical band rules of the chart, as the x coordinates of their edges. */
function plotEdges(container: HTMLElement): { left: number; right: number } {
  const rules = Array.from(container.querySelectorAll("line.step-chart-rule")).filter(
    (rule) => rule.getAttribute("x1") === rule.getAttribute("x2"),
  );
  const xs = rules.map((rule) => Number(rule.getAttribute("x1")));
  return { left: Math.min(...xs), right: Math.max(...xs) };
}

/** The `Show the numbers` disclosure of the chart. */
function numbers(container: HTMLElement): HTMLElement {
  const details = container.querySelector("details");
  if (details === null) {
    throw new Error("The chart has no `Show the numbers` disclosure.");
  }
  return details;
}

/** The cells of one row of the numbers table, after the seat cell, for the seat of that index. */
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
    .map((cell) => (cell.textContent ?? "").trim());
}

describe("MedalChart: the figure", () => {
  it("wraps the chart in a figure with its caption and line", () => {
    const { container } = render(<MedalChart run={FINISHED} />);
    const figure = container.querySelector("figure");
    expect(figure).toBeTruthy();
    const caption = figure?.querySelector("figcaption");
    expect(caption?.textContent).toContain("Medals over the run");
    expect(caption?.textContent).toContain(
      "The player with the most medals after the trading window holds the briefcase.",
    );
    // The chart's SVG has an img role and names every seat with its medal total (DESIGN.md 9.4).
    const svg = container.querySelector("svg.step-chart");
    expect(svg?.getAttribute("role")).toBe("img");
    expect(svg?.getAttribute("aria-label")).toBe(
      "Seat 1 · Ann 1, Seat 2 · Ben 1, Seat 3 · Cid 0, Seat 4 · Dee 3, Seat 5 · Eve 0",
    );
  });

  it("draws one integer-ticked line per seat, ending at the seat's medal total", () => {
    const { container } = render(<MedalChart run={FINISHED} />);
    expect(container.querySelectorAll("path.step-chart-line")).toHaveLength(5);
    // The direct labels carry the seat numbers and the medal total at the end of the lines: seats 1 and
    // 2 end at 1 medal, seats 3 and 5 at 0, seat 4 at 3, and the seats that end at the same value share
    // one label, their numbers joined with " · ", each in its own seat colour.
    expect(endLabels(container)).toEqual(["1 · 2  1", "3 · 5  0", "4 3"]);
    // The ticks are whole medal counts, not money.
    const ticks = Array.from(container.querySelectorAll("text.step-chart-tick")).map(
      (node) => node.textContent,
    );
    expect(ticks.every((tick) => /^\d+$/.test(tick ?? ""))).toBe(true);
    // In a finished run every band is finished, so each line ends at the right edge of the plot.
    const { right } = plotEdges(container);
    for (const seat of SEATS) {
      expect(lineXs(container, `seat-${seat}`).at(-1)).toBeCloseTo(right, 2);
    }
  });

  it("keeps the last medal value of each seat equal to the standings' Medals column", () => {
    // The same run the tab's standings table reads: the log totals and the standings agree. The labels
    // merge the seats that end at the same value: the seat numbers before the value map to it.
    const { container } = render(<MedalChart run={FINISHED} />);
    const bySeat = new Map<number, number>();
    for (const label of endLabels(container)) {
      const text = label ?? "";
      const at = text.lastIndexOf(" ");
      const value = Number(text.slice(at + 1));
      for (const seat of text.slice(0, at).split(" · ").map(Number)) {
        bySeat.set(seat, value);
      }
    }
    expect(Object.fromEntries(bySeat)).toEqual(
      Object.fromEntries(FINISHED.game.medals.map((medals, index) => [index + 1, medals])),
    );
    // The numbers table agrees with the standings too: the last reached column holds the total.
    for (const seat of SEATS) {
      const cells = numberRow(container, seat);
      expect(Number(cells.at(-1))).toBe(MEDALS[seat] ?? 0);
    }
  });
});

describe("MedalChart: the briefcase holder", () => {
  it("names the holder under the chart when the briefcase has been awarded", () => {
    const { container } = render(<MedalChart run={AWARDED} />);
    const line = container.querySelector(".viz-briefcase-line");
    expect(line).toBeTruthy();
    // The holder is named with the seat's label: number, colour mark and name.
    expect(line?.textContent).toContain("The briefcase is held by");
    expect(line?.textContent).toContain("Seat 3 · Cid");
    expect(line?.querySelector(".seat-mark")).toBeTruthy();
  });

  it("shows no holder line while the briefcase has not been awarded", () => {
    const { container } = render(<MedalChart run={FINISHED} />);
    expect(container.querySelector(".viz-briefcase-line")).toBeNull();
  });
});

describe("MedalChart: the numbers table", () => {
  it("lists the seats as rows and the segments as columns", () => {
    const { container } = render(<MedalChart run={FINISHED} />);
    expect(numbers(container).querySelector("summary")?.textContent).toBe("Show the numbers");
    const table = numbers(container).querySelector("table") as HTMLElement;
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((node) => node.textContent),
    ).toEqual(["Seat", "Game 1", "Game 2", "Game 3", "Game 4", "Market", "Game 5"]);
    expect(within(table).getAllByRole("row")).toHaveLength(6);
  });

  it("shows the medals at the end of each segment, carried between the segments without events", () => {
    const { container } = render(<MedalChart run={FINISHED} />);
    // Ann wins 2 in Game 1, trades 1 away in the market, and holds 1 to the end.
    expect(numberRow(container, 0)).toEqual(["2", "2", "2", "2", "1", "1"]);
    // Dee wins her 3 in Game 5 and holds them there.
    expect(numberRow(container, 3)).toEqual(["0", "0", "0", "0", "0", "3"]);
  });

  it("shows a dash for a segment the run has not reached", () => {
    // A run in the Game 1 discussion: only Game 1 is reached, the other five segments hold nothing.
    const { container } = render(
      <MedalChart run={runOf({ log: [medals(1, "game1", "game", 0, 2)] })} />,
    );
    expect(numberRow(container, 0)).toEqual(["2", "—", "—", "—", "—", "—"]);
    expect(numberRow(container, 1)).toEqual(["0", "—", "—", "—", "—", "—"]);
  });
});
