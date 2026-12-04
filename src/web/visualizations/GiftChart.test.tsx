/**
 * The tests of the gift chart: the figure and its caption, the bar rows with the medal line under
 * each one — only under the rows of the seats that gave or got a medal — the one line under the bars
 * when the run gave no medal, the `No gifts yet.` state of a run without any gift, and the
 * `Show the numbers` table. The runs are built with the shared projection fixture, so every value is
 * plain data (see src/web/game/__fixtures__/runView.ts).
 */

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { formatMoney } from "../../engine/money.js";
import type { GameId, LogEntry } from "../../engine/types.js";
import { entry, runOf } from "../game/__fixtures__/runView.js";
import { GiftChart } from "./GiftChart.js";

afterEach(() => {
  cleanup();
});

/** One money gift between two seats, including a Game 3 stack gift. */
function moneyGift(
  id: number,
  game: GameId,
  from: 0 | 1 | 2 | 3 | 4,
  to: 0 | 1 | 2 | 3 | 4,
  amount: number,
): LogEntry {
  return entry(id, game, { type: "money", amount, from, to, reason: "gift" });
}

/** One medal gift between two seats. */
function medalGift(
  id: number,
  game: GameId,
  from: 0 | 1 | 2 | 3 | 4,
  to: 0 | 1 | 2 | 3 | 4,
  count: number,
): LogEntry {
  return entry(id, game, { type: "medals", from, to, count, reason: "gift" });
}

/**
 * A finished run with three gifts: Ann gives Ben $20 in Game 1, Dee gives Ann 1 medal in the market
 * and Ben gives Cid a $50 Game 3 stack gift.
 */
const GIFTED = runOf({
  finished: true,
  log: [
    moneyGift(1, "game1", 0, 1, 2000),
    medalGift(2, "market", 3, 0, 1),
    moneyGift(3, "game3", 1, 2, 5000),
  ],
});

/** A finished run without any gift: prizes only, which are not gifts. */
const UNGIFTED = runOf({
  finished: true,
  log: [entry(1, "game1", { type: "money", amount: 45000, from: "game", to: 0, reason: "prize" })],
});

/** A finished run with money gifts only: no medal was given in it. */
const MONEY_GIFTS = runOf({
  finished: true,
  log: [moneyGift(1, "game1", 0, 1, 2000)],
});

/** The `Show the numbers` disclosure of the chart. */
function numbers(container: HTMLElement): HTMLElement {
  const details = container.querySelector("details");
  if (details === null) {
    throw new Error("The chart has no `Show the numbers` disclosure.");
  }
  return details;
}

describe("GiftChart: the figure", () => {
  it("wraps the bars in a figure with its caption and line", () => {
    const { container } = render(<GiftChart run={GIFTED} />);
    const figure = container.querySelector("figure");
    const caption = figure?.querySelector("figcaption");
    expect(caption?.textContent).toContain("Gifts");
    expect(caption?.textContent).toContain(
      "Money and medals that each player gave and received. Game 3 gifts moved stack money.",
    );
  });

  it("draws one bar row per seat", () => {
    const { container } = render(<GiftChart run={GIFTED} />);
    const labels = Array.from(container.querySelectorAll(".diverging-row-label"));
    expect(labels).toHaveLength(5);
    // Ann gave $20 and received 1 medal; Dee gave nothing in money but 1 medal; Ben gave a $50 stack gift.
    expect(labels[0]?.textContent).toBe("Seat 1 · Ann");
    expect(labels[4]?.textContent).toBe("Seat 5 · Eve");
  });
});

describe("GiftChart: the medals", () => {
  it("shows the medal line only under the rows of the seats that gave or got a medal", () => {
    const { container } = render(<GiftChart run={GIFTED} />);
    // Dee gave Ann 1 medal; the other three seats neither gave nor got a medal, so they have no line.
    const medalLines = Array.from(container.querySelectorAll(".viz-gift-medals"));
    expect(medalLines).toHaveLength(2);
    expect(medalLines[0]?.textContent).toBe("Medals: gave 0, got 1");
    expect(medalLines[1]?.textContent).toBe("Medals: gave 1, got 0");
    // Each line sits under the row of the seat it belongs to: Ann's row is followed by hers, and the rows
    // of Ben, Cid and Eve have no line.
    const rows = Array.from(container.querySelectorAll(".diverging-row"));
    expect(rows[0]?.nextElementSibling?.textContent).toBe("Medals: gave 0, got 1");
    expect(rows[1]?.nextElementSibling?.classList.contains("viz-gift-medals")).toBe(false);
    expect(rows[2]?.nextElementSibling?.classList.contains("viz-gift-medals")).toBe(false);
    expect(rows[3]?.nextElementSibling?.textContent).toBe("Medals: gave 1, got 0");
  });

  it("shows one line under the bars when the run gave no medal", () => {
    const { container } = render(<GiftChart run={MONEY_GIFTS} />);
    // The bars are there; the one line under them says that no medal was given, and no row has a line.
    expect(container.querySelector("svg.diverging-chart")).toBeTruthy();
    const medalLines = Array.from(container.querySelectorAll(".viz-gift-medals"));
    expect(medalLines).toHaveLength(1);
    expect(medalLines[0]?.textContent).toBe("No medals were given.");
    const bars = container.querySelector(".diverging-bars");
    expect(bars?.nextElementSibling).toBe(medalLines[0]);
  });
});

describe("GiftChart: the empty state", () => {
  it("shows No gifts yet. in place of the bars when the run has no gift", () => {
    const { container } = render(<GiftChart run={UNGIFTED} />);
    expect(screen.getByText("No gifts yet.")).toBeTruthy();
    expect(container.querySelector("svg.diverging-chart")).toBeNull();
    expect(container.querySelector(".diverging-row-label")).toBeNull();
  });
});

describe("GiftChart: the numbers table", () => {
  it("lists the seats as rows and the money and medals columns", () => {
    const { container } = render(<GiftChart run={GIFTED} />);
    expect(numbers(container).querySelector("summary")?.textContent).toBe("Show the numbers");
    const table = numbers(container).querySelector("table") as HTMLElement;
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((node) => node.textContent),
    ).toEqual(["Seat", "Money given", "Money received", "Medals given", "Medals received"]);
    expect(within(table).getAllByRole("row")).toHaveLength(6);
  });

  it("shows what each seat gave and received, with the Game 3 stack gift counted", () => {
    const { container } = render(<GiftChart run={GIFTED} />);
    const rows = within(numbers(container).querySelector("table") as HTMLElement).getAllByRole(
      "row",
    );
    const cellsOf = (seat: number): string[] => {
      const row = rows.find((candidate) =>
        (candidate.querySelector("th")?.textContent ?? "").startsWith(`Seat ${seat}`),
      );
      if (row === undefined) {
        throw new Error(`The table has no row for Seat ${seat}.`);
      }
      return Array.from(row.children)
        .slice(1)
        .map((cell) => (cell.textContent ?? "").trim());
    };
    // Ann gave Ben $20; Ben gave Cid the $50 Game 3 stack gift; Dee gave Ann 1 medal.
    expect(cellsOf(1)).toEqual([formatMoney(2000), formatMoney(0), "0", "1"]);
    expect(cellsOf(2)).toEqual([formatMoney(5000), formatMoney(2000), "0", "0"]);
    expect(cellsOf(3)).toEqual([formatMoney(0), formatMoney(5000), "0", "0"]);
    expect(cellsOf(4)).toEqual([formatMoney(0), formatMoney(0), "1", "0"]);
  });
});
