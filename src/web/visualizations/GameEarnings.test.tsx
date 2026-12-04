/**
 * The tests of the money per game grid: the figure and its caption, the six panels with their titles and
 * notes, the maximum lines, the `Not played yet` state of the segments a run has not reached, and the
 * `Show the numbers` table with its "$300 of $900 (33.3%)" cells, the market cells that show the amount
 * only and the em dashes of the segments a run has not reached. The runs are built with the shared
 * projection fixture, so every value is plain data (see src/web/game/__fixtures__/runView.ts).
 */

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_RULES } from "../../engine/config.js";
import type { SegmentId } from "../../engine/index.js";
import type { GameId, LogEntry, MoneyReason } from "../../engine/types.js";
import { discussion, entry, runOf } from "../game/__fixtures__/runView.js";
import { formatMoneyShort } from "../charts/format.js";
import { SEGMENTS, SEGMENT_LABELS, SEGMENT_SHORT_LABELS } from "../stats/ledger.js";
import { segmentMaxima } from "../stats/maxima.js";
import { GameEarnings } from "./GameEarnings.js";

afterEach(() => {
  cleanup();
});

/** One money entry of the log, between two seats or between the game and a seat. */
function money(
  id: number,
  game: GameId,
  from: 0 | 1 | 2 | 3 | 4 | "game",
  to: 0 | 1 | 2 | 3 | 4 | "game",
  amount: number,
  reason: MoneyReason = "prize",
): LogEntry {
  return entry(id, game, { type: "money", amount, from, to, reason });
}

const GAME4_MAX = segmentMaxima(DEFAULT_RULES).game4 ?? 0;

/**
 * A finished run with three payments: Ann wins $300 in Game 1, Dee pays the $200 minus card to the game
 * in Game 4, and Ben wins $1,000 in Game 5. Ann's final balance is the sum of her six panel values.
 */
const LOG: LogEntry[] = [
  money(1, "game1", "game", 0, 30000),
  money(2, "game4", 3, "game", 20000),
  money(3, "game5", "game", 1, 100000),
];
const FINISHED = runOf({ finished: true, log: LOG, balances: [30000, 100000, 0, -20000, 0] });

/** A running Game 3: Game 4, the market and Game 5 are not reached yet. */
const GAME3 = runOf({ phase: { game: "game3", round: 2, discussion: discussion() } });

/** The panel section of one segment, found by its title. */
function panelOf(segment: SegmentId): HTMLElement {
  const title = screen.getByRole("heading", { name: SEGMENT_LABELS[segment] });
  const panel = title.closest("section.viz-panel");
  if (panel === null) {
    throw new Error(`The grid has no panel section for ${SEGMENT_LABELS[segment]}.`);
  }
  return panel as HTMLElement;
}

/** The cells of the seat row with the given seat number in the earnings table. */
function seatCells(seat: number): string[] {
  const table = screen.getByRole("table");
  const row = within(table)
    .getAllByRole("row")
    .find((candidate) =>
      (candidate.querySelector("th")?.textContent ?? "").startsWith(`Seat ${seat}`),
    );
  if (row === undefined) {
    throw new Error(`The earnings table has no row for Seat ${seat}.`);
  }
  return Array.from(row.children)
    .slice(1)
    .map((cell) => (cell.textContent ?? "").trim());
}

describe("GameEarnings: the figure", () => {
  it("wraps the grid in a figure with the caption and the line", () => {
    render(<GameEarnings run={FINISHED} />);
    const figure = screen.getByRole("figure");
    expect(figure.textContent).toContain("Money per game");
    expect(figure.textContent).toContain(
      "Net change of each banked balance in each game, against the most one player could win from it.",
    );
    // One panel per segment, titled with the segment's name and its maximum note.
    for (const segment of SEGMENTS) {
      expect(panelOf(segment)).toBeTruthy();
      expect(panelOf(segment).textContent).toContain(
        {
          game1: "One seat enters tickets alone and wins every prize in full.",
          game2:
            "One seat wins every round with the highest number while the other four clash on lower numbers.",
          game3:
            "One seat keeps its whole stack and takes every share while the other four put in the whole-dollar part of their stacks each round.",
          game4:
            "One seat takes the top cash card in every round while the other four make a clean sweep.",
          market: "The game pays nothing in the medal trading window.",
          game5: "The briefcase holder takes the car with the boosted briefcase bonus.",
        }[segment],
      );
    }
    expect(screen.queryAllByText("Not played yet")).toHaveLength(0);
  });

  it("gives every panel SVG an img role and an aria-label with the values", () => {
    render(<GameEarnings run={FINISHED} />);
    const svgs = Array.from(document.querySelectorAll("svg.bar-chart"));
    expect(svgs).toHaveLength(6);
    for (const svg of svgs) {
      expect(svg.getAttribute("role")).toBe("img");
      expect(svg.getAttribute("aria-label")).toContain("money earned per seat:");
    }
  });
});

describe("GameEarnings: the maxima", () => {
  it("shows the dashed maximum line with its label in the panels that have one", () => {
    render(<GameEarnings run={FINISHED} />);
    // Game 1's prizes sum to $900 and Game 5's briefcase with its bonus to $6,000.
    expect(within(panelOf("game1")).getByText("Max $900")).toBeTruthy();
    expect(within(panelOf("game5")).getByText("Max $6,000")).toBeTruthy();
    expect(panelOf("game1").querySelector("line.bar-chart-max")).not.toBeNull();
  });

  it("leaves the market panel without a maximum line and with the pays-nothing note", () => {
    render(<GameEarnings run={FINISHED} />);
    const market = panelOf("market");
    expect(market.querySelector("line.bar-chart-max")).toBeNull();
    expect(market.querySelector("text.bar-chart-max-label")).toBeNull();
    expect(market.textContent).toContain("The game pays nothing in the medal trading window.");
  });
});

describe("GameEarnings: the not played state", () => {
  it("shows Not played yet in the segments the run has not reached", () => {
    render(<GameEarnings run={GAME3} />);
    const notPlayed = screen.getAllByText("Not played yet");
    expect(notPlayed).toHaveLength(3);
    // Game 4, the market and Game 5 are the unreached segments; Game 1 to Game 3 keep their columns.
    for (const segment of ["game4", "market", "game5"] as const) {
      expect(within(panelOf(segment)).getByText("Not played yet")).toBeTruthy();
    }
    for (const segment of ["game1", "game2", "game3"] as const) {
      expect(within(panelOf(segment)).queryByText("Not played yet")).toBeNull();
    }
  });
});

describe("GameEarnings: the numbers table", () => {
  it("shows each seat's earnings against the maximum, and the sum of a seat's panels as its balance", () => {
    render(<GameEarnings run={FINISHED} />);
    // Ann won $300 of Game 1's $900 maximum: one third, shown with one decimal.
    const ann = seatCells(1);
    expect(ann[0]).toBe("$300 of $900 (33.3%)");
    // The market cell shows the amount only: the game pays nothing there.
    expect(ann[4]).toBe("$0");
    // Dee paid the minus card: a negative cell against Game 4's maximum.
    const dee = seatCells(4);
    expect(dee[3] ?? "").toBe(
      `-$200 of ${formatMoneyShort(GAME4_MAX)} (${((-20000 / GAME4_MAX) * 100).toFixed(1)}%)`,
    );
    // The six panel values of a seat sum to its final balance in the standings.
    const sumOf = (cells: string[]): number =>
      cells.reduce((total, cell) => {
        const amount = Number((cell.split(" of ")[0] ?? cell).replace(/[$,]/g, ""));
        return total + amount * 100;
      }, 0);
    expect(sumOf(ann)).toBe(30000);
    expect(sumOf(seatCells(2))).toBe(100000);
    expect(sumOf(dee)).toBe(-20000);
  });

  it("shows an em dash in every cell of a segment the run has not reached", () => {
    render(<GameEarnings run={GAME3} />);
    // Game 4, the market and Game 5 are not reached in this unfinished run: their panels say "Not
    // played yet", so their columns hold em dashes, as the balance chart's table does.
    for (const seat of [1, 2, 3, 4, 5]) {
      const cells = seatCells(seat);
      expect(cells[3]).toBe("—");
      expect(cells[4]).toBe("—");
      expect(cells[5]).toBe("—");
    }
    // The reached segments keep their cells: Game 1 against its $900 maximum, all still zero.
    expect(seatCells(1)[0]).toBe("$0 of $900 (0.0%)");
  });

  it("lists the seats as rows and the segments as columns", () => {
    render(<GameEarnings run={FINISHED} />);
    const table = screen.getByRole("table");
    const header = Array.from(table.querySelectorAll("thead th")).map((th) =>
      (th.textContent ?? "").trim(),
    );
    expect(header).toEqual(["Seat", ...SEGMENTS.map((segment) => SEGMENT_SHORT_LABELS[segment])]);
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(6);
    // Every seat row is one row header and six cells: the segments are real table cells, not loose text.
    const seatRow = rows[1] as HTMLTableRowElement;
    expect(seatRow.querySelectorAll("th")).toHaveLength(1);
    expect(seatRow.querySelectorAll("td")).toHaveLength(6);
  });
});
