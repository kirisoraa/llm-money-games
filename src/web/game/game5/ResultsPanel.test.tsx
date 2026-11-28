import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { FinalResult, SegmentId } from "../../../engine/results.js";
import { ResultsPanel } from "./ResultsPanel.js";

afterEach(() => {
  cleanup();
});

/** A result row, with the segment changes in cents. */
function row(
  seat: number,
  name: string,
  segments: Record<SegmentId, number>,
  medals: number,
): FinalResult {
  const finalBalance = Object.values(segments).reduce((sum, value) => sum + value, 0);
  return { seat: seat as FinalResult["seat"], name, segments, finalBalance, medals };
}

/**
 * Five players. Ann and Cid both end at $2,650.00, so they share the highest balance. Ben and Dee have the other balances,
 * and Ben has a negative change in two segments.
 */
const RESULTS: FinalResult[] = [
  row(
    0,
    "Ann",
    { game1: 150000, game2: -25000, game3: 0, game4: 40000, market: 0, game5: 100000 },
    1,
  ),
  row(
    1,
    "Ben",
    { game1: -50000, game2: 0, game3: 100000, game4: 0, market: 5000, game5: -20000 },
    0,
  ),
  row(2, "Cid", { game1: 0, game2: 0, game3: 0, game4: 0, market: 0, game5: 265000 }, 2),
  row(3, "", { game1: 0, game2: 25000, game3: 0, game4: 0, market: 0, game5: 0 }, 0),
  row(4, "Eve", { game1: 30000, game2: 0, game3: 0, game4: 0, market: 0, game5: 0 }, 0),
];

/** The cents of a money text, such as "$1,234.56" or "-$250.00". */
function centsOf(text: string): number {
  const match = /^(-?)\$([\d,]+)\.(\d{2})$/.exec(text.trim());
  if (match === null) {
    throw new Error(`Not a money text: ${text}`);
  }
  const dollars = Number(match[2]?.replaceAll(",", ""));
  const cents = dollars * 100 + Number(match[3]);
  return match[1] === "-" ? -cents : cents;
}

/**
 * The rows of the table: each row's cells, as text, in column order. A cell with a number in it gives the number, so the
 * word of the highest balance is left out.
 */
function rowsOf(container: HTMLElement): string[][] {
  return Array.from(container.querySelectorAll("tbody tr")).map((tr) =>
    Array.from(
      tr.querySelectorAll("th, td"),
      (cell) => cell.querySelector(".num")?.textContent ?? cell.textContent ?? "",
    ),
  );
}

describe("ResultsPanel", () => {
  it("shows the heading, the table and one row per player, in seat order", () => {
    const { container } = render(<ResultsPanel results={RESULTS} />);
    expect(screen.getByRole("heading", { name: "Final results" })).toBeTruthy();
    expect(screen.getByRole("table", { name: "Final results by player" })).toBeTruthy();
    expect(container.querySelectorAll("tbody tr")).toHaveLength(5);
    expect(Array.from(container.querySelectorAll("thead th"), (cell) => cell.textContent)).toEqual([
      "Seat",
      "Player",
      "Game 1",
      "Game 2",
      "Game 3",
      "Game 4",
      "Medal market",
      "Game 5",
      "Final balance",
      "Medals",
    ]);
  });

  it("shows each segment's change, the final balance and the medals of a row", () => {
    const { container } = render(<ResultsPanel results={RESULTS} />);
    const [ann, ben] = rowsOf(container);
    expect(ann).toEqual([
      "S1",
      "Ann",
      "$1,500.00",
      "-$250.00",
      "$0.00",
      "$400.00",
      "$0.00",
      "$1,000.00",
      "$2,650.00",
      "1",
    ]);
    expect(ben?.slice(2, 8)).toEqual([
      "-$500.00",
      "$0.00",
      "$1,000.00",
      "$0.00",
      "$50.00",
      "-$200.00",
    ]);
  });

  it("makes each row's segment changes add up to its final balance", () => {
    const { container } = render(<ResultsPanel results={RESULTS} />);
    for (const cells of rowsOf(container)) {
      const segments = cells.slice(2, 8).map(centsOf);
      const final = centsOf(cells[8] ?? "");
      expect(segments.reduce((sum, value) => sum + value, 0)).toBe(final);
    }
  });

  it("marks the highest final balance in words, and marks each balance that ties for it", () => {
    const { container } = render(<ResultsPanel results={RESULTS} />);
    const tops = Array.from(container.querySelectorAll("tbody tr.game5-results-top")).map(
      (tr) => tr.querySelector("th")?.textContent,
    );
    expect(tops).toEqual(["Ann", "Cid"]);
    const tags = Array.from(container.querySelectorAll(".game5-results-tag"));
    expect(tags).toHaveLength(2);
    expect(tags.every((tag) => tag.classList.contains("tag--signal"))).toBe(true);
    expect(tags.map((tag) => tag.textContent)).toEqual(["Highest", "Highest"]);
  });

  it("names a player with a blank name by the seat", () => {
    const { container } = render(<ResultsPanel results={RESULTS} />);
    expect(rowsOf(container)[3]?.[1]).toBe("Seat 4");
  });

  it("sets the money columns right-aligned, in tabular figures", () => {
    const { container } = render(<ResultsPanel results={RESULTS} />);
    // Each row has six segment changes, the final balance and the medals: eight right-aligned numeric cells.
    const numeric = Array.from(container.querySelectorAll("tbody td.cell-num"));
    expect(numeric.length).toBe(5 * 8);
    for (const cell of numeric) {
      expect(cell.classList.contains("num") || cell.querySelector(".num") !== null).toBe(true);
    }
  });
});
