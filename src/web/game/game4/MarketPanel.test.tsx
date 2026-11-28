import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { runOf } from "../__fixtures__/runView.js";
import {
  DRAW_TIE_AWARD,
  MARKET_LOG,
  MARKET_TRANSFER_AMOUNTS,
  MONEY_TIE_AWARD,
  NO_TIE_AWARD,
  marketRun,
} from "./__fixtures__/market.js";
import { MarketPanel } from "./MarketPanel.js";

const ADAPTATION = "Adaptation: tie-break not in the original show";

afterEach(() => {
  cleanup();
});

/** The ledger lines of the transfers, in order. */
function transferLines(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(".market-line"));
}

/** The amount of each transfer line, in order. */
function amounts(container: HTMLElement): string[] {
  return transferLines(container).map(
    (line) => line.querySelector(".ledger-amount")?.textContent ?? "",
  );
}

/** The two parties of each transfer line, as their seat labels (the giver, then the receiver). */
function parties(container: HTMLElement): string[][] {
  return transferLines(container).map((line) =>
    Array.from(line.querySelectorAll(".seat")).map((seat) => seat.textContent ?? ""),
  );
}

/** The done status of each seat, in seat order. */
function doneStatuses(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll(".market-seat-done")).map(
    (status) => status.textContent ?? "",
  );
}

/** The rows of the medal standings, in seat order. */
function standings(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(".market-standing"));
}

describe("MarketPanel: the window", () => {
  it("shows nothing before the run reaches the market", () => {
    const { container } = render(
      <MarketPanel
        run={runOf({ phase: { game: "game4", round: 3, discussion: null }, status: "running" })}
      />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("shows the open window with its turns left, and each seat's done status", () => {
    const { container } = render(<MarketPanel run={marketRun({ turnLimit: 15, turnsUsed: 4 })} />);
    expect(screen.getByRole("heading", { name: "Medal market" })).toBeTruthy();
    expect(container.querySelector(".market-status")?.textContent).toBe(
      "Window Open, 11 turns left",
    );
    // Seats 2 and 4 have a done entry, and the others are still trading.
    expect(doneStatuses(container)).toEqual(["Not done", "Done", "Not done", "Done", "Not done"]);
  });

  it("names the turns that are left in words, and says so when the window has no limit", () => {
    const { container } = render(<MarketPanel run={marketRun({ turnLimit: 15, turnsUsed: 14 })} />);
    expect(container.querySelector(".market-status")?.textContent).toBe("Window Open, 1 turn left");
    const unlimited = render(<MarketPanel run={marketRun({ turnLimit: null })} />);
    expect(unlimited.container.querySelector(".market-status")?.textContent).toBe(
      "Window Open, with no turn limit",
    );
  });

  it("lists the transfers of the window in log order, as ledger lines with the seats and the amounts", () => {
    const { container } = render(<MarketPanel run={marketRun({})} />);
    expect(transferLines(container)).toHaveLength(MARKET_TRANSFER_AMOUNTS.length);
    expect(amounts(container)).toEqual([...MARKET_TRANSFER_AMOUNTS]);
    expect(parties(container)).toEqual([
      ["Seat 1 · Ann", "Seat 2 · Ben"],
      ["Seat 3 · Cid", "Seat 1 · Ann"],
      ["Seat 1 · Ann", "Seat 5 · Eve"],
      ["Seat 5 · Eve", "Seat 3 · Cid"],
    ]);
  });

  it("lists no transfer of the Game 4 entries, nor of the messages and the gamemaster text", () => {
    const { container } = render(<MarketPanel run={marketRun({})} />);
    expect(container.textContent).not.toContain("$25.00");
    expect(container.textContent).not.toContain("Shall we trade?");
    expect(container.textContent).not.toContain("Medal trading window.");
  });

  it("says that no transfer has been made while the window has none", () => {
    const log = MARKET_LOG.filter(
      (entry) => entry.body.type !== "money" && entry.body.type !== "medals",
    );
    const { container } = render(<MarketPanel run={marketRun({ log })} />);
    expect(container.querySelector(".market-empty")?.textContent).toBe("No transfers yet.");
    expect(transferLines(container)).toHaveLength(0);
  });

  it("shows no standings and no tie-break while the window is open", () => {
    const { container } = render(<MarketPanel run={marketRun({ award: null })} />);
    expect(container.querySelector(".market-standings")).toBeNull();
    expect(screen.queryByText(ADAPTATION)).toBeNull();
  });

  it("shows the same transfers and done statuses to a seat, since the window is public", () => {
    const spectator = render(<MarketPanel run={marketRun({})} />);
    const seat = render(<MarketPanel run={marketRun({ view: { kind: "player", seat: 1 } })} />);
    expect(amounts(seat.container)).toEqual(amounts(spectator.container));
    expect(parties(seat.container)).toEqual(parties(spectator.container));
    expect(doneStatuses(seat.container)).toEqual(doneStatuses(spectator.container));
    // Nothing in the window is hidden from a seat, so the panel carries no mark for any view.
    expect(seat.container.querySelector(".hidden-value")).toBeNull();
    expect(spectator.container.querySelector(".hidden-value")).toBeNull();
  });
});

describe("MarketPanel: the window after it closes", () => {
  it("counts a seat done only by its done entry once the window has closed", () => {
    const { container } = render(
      <MarketPanel run={marketRun({ open: false, award: NO_TIE_AWARD })} />,
    );
    expect(container.querySelector(".market-status")?.textContent).toBe("Window Closed");
    expect(doneStatuses(container)).toEqual(["Not done", "Done", "Not done", "Done", "Not done"]);
  });

  it("shows the medal standings with the briefcase holder highlighted, and no tie-break when the medals did not tie", () => {
    const { container } = render(
      <MarketPanel run={marketRun({ open: false, award: NO_TIE_AWARD })} />,
    );
    const rows = standings(container);
    expect(rows).toHaveLength(5);
    // The medal count is the row's own mono span; the seat number sits inside the seat label.
    expect(rows.map((row) => row.querySelector(":scope > .num")?.textContent)).toEqual([
      "3 medals",
      "1 medal",
      "0 medals",
      "0 medals",
      "2 medals",
    ]);
    const holder = rows.filter((row) => row.classList.contains("market-standing--holder"));
    expect(holder).toHaveLength(1);
    expect(holder[0]?.textContent).toContain("Seat 1 · Ann");
    expect(holder[0]?.textContent).toContain("Holds the briefcase");
    expect(holder[0]?.getAttribute("aria-current")).toBe("true");
    expect(container.textContent).toContain("No tie on medals: Seat 1 · Ann has the most.");
    expect(screen.queryByText(ADAPTATION)).toBeNull();
  });

  it("labels a tie-break that the banked money decided as an adaptation, and names the stage", () => {
    const { container } = render(
      <MarketPanel run={marketRun({ open: false, award: MONEY_TIE_AWARD })} />,
    );
    expect(screen.getByText(ADAPTATION)).toBeTruthy();
    const note = container.querySelector(".market-adaptation .market-note")?.textContent ?? "";
    expect(note).toBe(
      "Seat 2 · Ben and Seat 3 · Cid tied on medals. Seat 3 · Cid had the most banked money among them, so Seat 3 · Cid holds the briefcase.",
    );
    // The holder is the seat that the money decided, and no amount of money is printed.
    expect(standings(container)[2]?.classList.contains("market-standing--holder")).toBe(true);
    expect(note).not.toContain("$");
  });

  it("labels a tie-break that a seeded random draw decided as an adaptation, and names the draw", () => {
    const { container } = render(
      <MarketPanel run={marketRun({ open: false, award: DRAW_TIE_AWARD })} />,
    );
    expect(screen.getByText(ADAPTATION)).toBeTruthy();
    const note = container.querySelector(".market-adaptation .market-note")?.textContent ?? "";
    expect(note).toBe(
      "Seat 2 · Ben, Seat 3 · Cid and Seat 4 · Dee tied on medals, and Seat 3 · Cid and Seat 4 · Dee tied on banked money, so a seeded random draw between them decided the holder of the briefcase.",
    );
    expect(standings(container)[3]?.classList.contains("market-standing--holder")).toBe(true);
  });
});
