/**
 * The tests of the Visualizations tab: the states with no run, the standings of a loaded run, the hidden balances
 * of a player view and the update of a running one. The runs are built with the shared projection fixture, so
 * every value is plain data (see src/web/game/__fixtures__/runView.ts).
 */

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_RULES } from "../../engine/config.js";
import { formatMoney } from "../../engine/money.js";
import { entry, runOf } from "../game/__fixtures__/runView.js";
import { runMaximum } from "../stats/maxima.js";
import { VisualizationsTab } from "./VisualizationsTab.js";

/** The most one player can win from the game's own prizes, in cents. */
const MAXIMUM = runMaximum(DEFAULT_RULES);

afterEach(() => {
  cleanup();
});

/** The standings table of the tab. */
function standings(): HTMLElement {
  return screen.getByRole("table", { name: "Standings" });
}

/**
 * A finished run with two prizes in the log: Ann wins $450 in Game 1 and Dee $700 in Game 4. The standings and
 * the balance chart of the tab show the same money.
 */
const CHART_RUN = runOf({
  finished: true,
  log: [
    entry(1, "game1", { type: "money", amount: 45000, from: "game", to: 0, reason: "prize" }),
    entry(2, "game4", { type: "money", amount: 70000, from: "game", to: 3, reason: "prize" }),
  ],
  balances: [45000, 0, 0, 70000, 0],
});

/** The cells of the seat row with the given seat number, in column order: Seat, Player, Balance, Share, Medals. */
function seatRow(table: HTMLElement, seat: number): Element[] {
  const row = within(table)
    .getAllByRole("row")
    .find((candidate) =>
      (candidate.querySelector("th")?.textContent ?? "").startsWith(`Seat ${seat}`),
    );
  if (row === undefined) {
    throw new Error(`The standings have no row for Seat ${seat}.`);
  }
  return Array.from(row.children);
}

describe("VisualizationsTab: no run", () => {
  it("says no run is open when no run is loaded", () => {
    render(<VisualizationsTab run={null} />);
    expect(
      screen.getByText("No run is open. Open a run in the Setup tab to see the visualizations."),
    ).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Standings" })).toBeNull();
  });

  it("says the run is loading while the selected run loads, in plain text", () => {
    render(<VisualizationsTab run={null} loading />);
    const text = screen.getByText("The run is loading. The charts appear here once it has loaded.");
    // The app's notice at the top is the one live region for the load, so this text is plain.
    expect(text.closest("[role='status']")).toBeNull();
  });

  it("names the failed load of the selected run", () => {
    render(<VisualizationsTab run={null} error='Run "abc" does not exist.' />);
    expect(screen.getByRole("heading", { name: "The run could not be loaded" })).toBeTruthy();
    expect(screen.getByText('Run "abc" does not exist.')).toBeTruthy();
    expect(screen.queryByText(/No run is open/)).toBeNull();
  });
});

describe("VisualizationsTab: a loaded run", () => {
  it("shows the heading, the intro line and the seat legend", () => {
    render(<VisualizationsTab run={runOf()} />);
    expect(screen.getByRole("heading", { name: "Visualizations" })).toBeTruthy();
    expect(
      screen.getByText(
        "Charts of the banked money and medals of each player. They update while the run runs.",
      ),
    ).toBeTruthy();
    const legend = screen.getByRole("list", { name: "Seats" });
    expect(within(legend).getAllByRole("listitem")).toHaveLength(5);
    expect(legend.textContent).toContain("Model fixture-model");
    expect(legend.textContent).toContain("Mock, random");
    expect(legend.textContent).toContain("Person");
  });

  it("shows each seat's balance, its share of the maximum and its medals", () => {
    render(
      <VisualizationsTab
        run={runOf({ balances: [99950, 0, 12345, 40000, 500000], medals: [1, 0, 2, 0, 3] })}
      />,
    );
    const table = standings();
    // $999.50 is exactly one tenth of the maximum, so its share is 10.0%.
    const seat1 = seatRow(table, 1);
    expect(seat1[2]?.textContent).toBe(formatMoney(99950));
    expect(seat1[3]?.textContent).toBe("10.0%");
    expect(seat1[4]?.textContent).toBe("1");
    // The other seats show their own balances and medals too, with no hidden mark for the spectator.
    const seat5 = seatRow(table, 5);
    expect(seat5[2]?.textContent).toBe(formatMoney(500000));
    expect(seat5[3]?.textContent).toBe(`${((500000 / MAXIMUM) * 100).toFixed(1)}%`);
    expect(seat5[4]?.textContent).toBe("3");
    expect(table.querySelectorAll(".hidden-value")).toHaveLength(0);
    // The note under the table names the maximum, built from the rules.
    const note = screen.getByText(/The most one player could win from the game's own prizes is/);
    expect(note.textContent).toBe(
      `The most one player could win from the game's own prizes is ${formatMoney(MAXIMUM)}.`,
    );
  });

  it("hides the other seats' balances in a player view of an unfinished run with private balances", () => {
    render(
      <VisualizationsTab
        run={runOf({
          view: { kind: "player", seat: 1 },
          balances: [null, 250000, null, null, null],
        })}
      />,
    );
    expect(screen.getByText("Other players' money stays hidden until the run ends.")).toBeTruthy();
    expect(screen.queryByText(/money history stays hidden/)).toBeNull();
    const table = standings();
    // Seat 2 keeps its own balance.
    const seat2 = seatRow(table, 2);
    expect(seat2[2]?.textContent).toBe(formatMoney(250000));
    expect(seat2[3]?.textContent).toBe(`${((250000 / MAXIMUM) * 100).toFixed(1)}%`);
    // The other seats show the hidden mark in the balance and the share cells, and no number.
    for (const seat of [1, 3, 4, 5]) {
      const cells = seatRow(table, seat);
      expect(cells[2]?.querySelectorAll(".hidden-value")).toHaveLength(1);
      expect(cells[2]?.textContent).toBe("");
      expect(cells[3]?.querySelectorAll(".hidden-value")).toHaveLength(1);
      expect(cells[3]?.textContent).toBe("");
    }
  });

  it("says the money history stays hidden with public balances, and shows every balance", () => {
    render(
      <VisualizationsTab
        run={runOf({
          view: { kind: "player", seat: 1 },
          balanceVisibility: "public",
          balances: [100000, 250000, 300000, 40000, 50000],
        })}
      />,
    );
    expect(
      screen.getByText(
        "Other players' money history stays hidden until the run ends. Their current balances are public.",
      ),
    ).toBeTruthy();
    // The private-money notice must not appear: the standings show every balance, so it would say the opposite.
    expect(screen.queryByText(/money stays hidden/)).toBeNull();
    const table = standings();
    expect(table.querySelectorAll(".hidden-value")).toHaveLength(0);
    const seat3 = seatRow(table, 3);
    expect(seat3[2]?.textContent).toBe(formatMoney(300000));
    expect(seat3[3]?.textContent).toBe(`${((300000 / MAXIMUM) * 100).toFixed(1)}%`);
  });

  it("shows no money notice for the spectator, whatever the balances' visibility", () => {
    render(<VisualizationsTab run={runOf()} />);
    expect(screen.queryByText(/stays hidden until the run ends/)).toBeNull();
  });

  it("shows no money notice for a finished run, even in a player view", () => {
    render(
      <VisualizationsTab run={runOf({ view: { kind: "player", seat: 1 }, finished: true })} />,
    );
    expect(screen.queryByText(/stays hidden until the run ends/)).toBeNull();
  });

  it("draws the balance chart in .viz-charts, under the standings", () => {
    const { container } = render(<VisualizationsTab run={CHART_RUN} />);
    const charts = container.querySelector("div.viz-charts");
    expect(charts).toBeTruthy();
    // The chart is a figure with its caption, and the standings table sits before it.
    const figure = charts?.querySelector("figure");
    expect(figure).toBeTruthy();
    expect(figure?.querySelector("figcaption")?.textContent).toContain("Balance over the run");
    expect(container.querySelector(".visualizations > .viz-section")).toBeTruthy();
  });

  it("draws the money per game grid in .viz-charts after the balance chart", () => {
    const { container } = render(<VisualizationsTab run={CHART_RUN} />);
    const charts = container.querySelector("div.viz-charts");
    const balance = charts?.querySelector(".viz-balance-chart");
    const earnings = charts?.querySelector(".viz-game-earnings");
    expect(balance).toBeTruthy();
    expect(earnings).toBeTruthy();
    // The money per game grid is the section after the balance chart.
    const children = Array.from(charts?.children ?? []);
    expect(children.indexOf(balance as Element)).toBeLessThan(
      children.indexOf(earnings as Element),
    );
    expect(earnings?.textContent).toContain("Money per game");
  });

  it("matches the standings balances in the last column of the chart's numbers table", () => {
    const { container } = render(<VisualizationsTab run={CHART_RUN} />);
    const table = container.querySelector("div.viz-charts table") as HTMLElement;
    for (const seat of [1, 2, 3, 4, 5]) {
      const standingsBalance = seatRow(standings(), seat)[2]?.textContent ?? "";
      const row = within(table)
        .getAllByRole("row")
        .find((candidate) =>
          (candidate.querySelector("th")?.textContent ?? "").startsWith(`Seat ${seat}`),
        );
      const cells = Array.from(row?.children ?? []);
      // The last column is the balance at the end of the last segment, which is the seat's balance.
      expect(cells.at(-1)?.textContent).toBe(standingsBalance);
    }
  });

  it("shows the new balance when the run updates", () => {
    const { rerender } = render(
      <VisualizationsTab run={runOf({ balances: [100000, 0, 0, 0, 0] })} />,
    );
    expect(seatRow(standings(), 1)[2]?.textContent).toBe(formatMoney(100000));

    rerender(<VisualizationsTab run={runOf({ balances: [250000, 0, 0, 0, 0] })} />);
    const seat1 = seatRow(standings(), 1);
    expect(seat1[2]?.textContent).toBe(formatMoney(250000));
    expect(seat1[3]?.textContent).toBe(`${((250000 / MAXIMUM) * 100).toFixed(1)}%`);
  });
});
