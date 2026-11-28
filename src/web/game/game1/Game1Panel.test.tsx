import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Game1RoundView } from "../../../engine/view.js";
import { entry, runOf } from "../__fixtures__/runView.js";
import {
  PRIVATE_LOG,
  SEAT1_ROUNDS,
  SEAT2_ROUNDS,
  SPECTATOR_LOG,
  SPECTATOR_ROUNDS,
  gameOneRun,
} from "./__fixtures__/draw.js";
import { Game1Panel } from "./Game1Panel.js";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

/** The ledger table. */
function ledger(): HTMLElement {
  return screen.getByRole("table", { name: "Prize draw ledger" });
}

/** The text of each cell of the row with the given header, in round order. */
function rowCells(table: HTMLElement, header: string): string[] {
  const row = Array.from(table.querySelectorAll("tbody tr")).find(
    (tr) => tr.querySelector("th")?.textContent === header,
  );
  if (row === undefined) {
    throw new Error(`The ledger has no row ${header}.`);
  }
  return Array.from(row.querySelectorAll("td")).map((cell) => (cell.textContent ?? "").trim());
}

/** The number of hidden marks in the row with the given header. */
function hiddenIn(table: HTMLElement, header: string): number {
  const row = Array.from(table.querySelectorAll("tbody tr")).find(
    (tr) => tr.querySelector("th")?.textContent === header,
  );
  return row?.querySelectorAll(".hidden-value").length ?? -1;
}

describe("Game1Panel: the spectator", () => {
  it("shows nothing before the run reaches Game 1", () => {
    const { container } = render(<Game1Panel run={runOf({ status: "idle" })} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows the prize, the status, the winner and the total of each round, and the result of each seat", () => {
    render(
      <Game1Panel
        run={gameOneRun({
          view: { kind: "spectator" },
          rounds: SPECTATOR_ROUNDS,
          log: SPECTATOR_LOG,
        })}
      />,
    );
    const table = ledger();
    // The prize is the advertised one of each round, and the payout is what the winner receives.
    expect(rowCells(table, "Prize")).toEqual(["$100.00", "$300.00", "$500.00"]);
    expect(rowCells(table, "Payout")).toEqual(["$5.00", "$75.00", "No prize"]);
    expect(rowCells(table, "Status")).toEqual(["Drawn", "Drawn", "Drawn"]);
    expect(rowCells(table, "Winner")).toEqual(["Seat 1 · Ann", "Seat 4 · Dee", "Nobody"]);
    expect(rowCells(table, "Total tickets")).toEqual(["20", "4", "0"]);
    expect(rowCells(table, "Seat 1 · Ann")).toEqual([
      "13 tickets Won",
      "0 tickets Lost",
      "0 tickets Lost",
    ]);
    expect(rowCells(table, "Seat 2 · Ben")).toEqual([
      "2 tickets Lost",
      "0 tickets Lost",
      "0 tickets Lost",
    ]);
    expect(rowCells(table, "Seat 4 · Dee")).toEqual([
      "5 tickets Lost",
      "4 tickets Won",
      "0 tickets Lost",
    ]);
  });

  it("marks every value that the players may not see, and explains the marks in the legend", () => {
    render(
      <Game1Panel
        run={gameOneRun({
          view: { kind: "spectator" },
          rounds: SPECTATOR_ROUNDS,
          log: SPECTATOR_LOG,
        })}
      />,
    );
    const table = ledger();
    // Seat 1's boxes, and its results in rounds 1 and 2, whose winners the players do not know.
    expect(hiddenIn(table, "Seat 1 · Ann")).toBe(5);
    expect(hiddenIn(table, "Total tickets")).toBe(3);
    expect(hiddenIn(table, "Payout")).toBe(2);
    expect(hiddenIn(table, "Winner")).toBe(2);
    // The advertised prize is public, and so is the winner of the final round.
    expect(hiddenIn(table, "Prize")).toBe(0);
    expect(hiddenIn(table, "Status")).toBe(0);
    // A mark is not text, so the values read as before.
    expect(rowCells(table, "Total tickets")).toEqual(["20", "4", "0"]);
    expect(
      screen.getByText("This mark stands for a value that the players may not see."),
    ).toBeTruthy();
  });

  it("marks the values of the spectator's draw, and not the reveal of a seat", () => {
    const { container } = render(
      <Game1Panel
        run={gameOneRun({
          view: { kind: "spectator" },
          rounds: SPECTATOR_ROUNDS,
          log: SPECTATOR_LOG,
        })}
      />,
    );
    const first = container.querySelector(".game1-draw");
    expect(first?.querySelectorAll(".reveal-value .hidden-value--compact")).toHaveLength(5);
    expect(first?.querySelector(".reveal-result .hidden-value--compact")).not.toBeNull();
  });

  it("names the medal winner under the heading, and says when nobody won it", () => {
    const { container } = render(
      <Game1Panel
        run={gameOneRun({
          view: { kind: "spectator" },
          rounds: SPECTATOR_ROUNDS,
          log: SPECTATOR_LOG,
        })}
      />,
    );
    expect(container.querySelector(".game1-medal")?.textContent).toBe(
      "Round 3 medalNobody won the medal: nobody entered tickets in this round.",
    );
  });

  it("names the winner of the medal when a seat won the final round", () => {
    const rounds = SPECTATOR_ROUNDS.map((round): Game1RoundView =>
      round.round === 3
        ? { ...round, tickets: [0, 0, 0, 0, 10], total: 10, winner: 4, prize: 50000 }
        : round,
    );
    const { container } = render(
      <Game1Panel run={gameOneRun({ view: { kind: "spectator" }, rounds, log: SPECTATOR_LOG })} />,
    );
    expect(container.querySelector(".game1-medal")?.textContent).toBe("Round 3 medalSeat 5 · Eve");
    expect(rowCells(ledger(), "Payout")[2]).toBe("$500.00");
  });

  it("plays each drawn round with Reveal: the box of each seat, then the winning seat and its prize", () => {
    const { container } = render(
      <Game1Panel
        run={gameOneRun({
          view: { kind: "spectator" },
          rounds: SPECTATOR_ROUNDS,
          log: SPECTATOR_LOG,
        })}
      />,
    );
    const draws = container.querySelectorAll(".game1-draw");
    expect(draws).toHaveLength(3);
    const first = draws[0];
    expect(first?.querySelector(".game1-draw-title")?.textContent).toBe("Round 1 draw");
    const values = Array.from(first?.querySelectorAll(".reveal-value") ?? []).map(
      (value) => value.textContent,
    );
    expect(values).toEqual(["13 tickets", "2 tickets", "0 tickets", "5 tickets", "0 tickets"]);
    expect(first?.querySelector(".reveal-result")?.textContent).toBe(
      "Seat 1 · Ann holds the winning ticket out of 20 and wins $5.00.",
    );
    // The reveal of the spectator is keyed to the spectator's log entry, so it plays once in the session.
    expect(sessionStorage.getItem("reveal:fixture-run:1")).toBe("played");
    expect(draws[2]?.querySelector(".reveal-result")?.textContent).toBe(
      "Nobody wins: no tickets were entered.",
    );
  });

  it("shows the open round of the run as in progress, with no draw to play", () => {
    const open = gameOneRun({
      view: { kind: "spectator" },
      rounds: [
        {
          round: 1,
          tickets: [4, null, null, null, null],
          total: 0,
          winner: null,
          prize: 0,
          resolved: false,
        },
      ],
      log: [],
    });
    const { container } = render(<Game1Panel run={open} />);
    const table = ledger();
    expect(rowCells(table, "Status")).toEqual(["In progress", "Not started", "Not started"]);
    expect(rowCells(table, "Winner")).toEqual(["Not drawn", "Not drawn", "Not drawn"]);
    expect(rowCells(table, "Seat 1 · Ann")).toEqual(["4 tickets —", "— —", "— —"]);
    // Seat 2 has not submitted, so its box reads Waiting, and seat 1 has its count.
    expect(rowCells(table, "Seat 2 · Ben")).toEqual(["Waiting —", "— —", "— —"]);
    expect(container.querySelector(".game1-draws")).toBeNull();
    expect(container.querySelector(".game1-medal")?.textContent).toBe(
      "Round 3 medalNot drawn yet.",
    );
  });

  it("reads Submitted with the hidden mark for each other seat that has submitted in the open round", () => {
    const open = gameOneRun({
      view: { kind: "player", seat: 2 },
      rounds: [
        {
          round: 1,
          tickets: [null, 3, null, null, null],
          total: 0,
          winner: null,
          prize: 0,
          resolved: false,
        },
      ],
      log: [
        entry(1, "game1", { type: "submitted", seat: 0 }),
        entry(2, "game1", { type: "submitted", seat: 1 }),
      ],
    });
    render(<Game1Panel run={open} />);
    const table = ledger();
    expect(rowCells(table, "Seat 1 · Ann")).toEqual(["Submitted —", "— —", "— —"]);
    expect(rowCells(table, "Seat 2 · Ben")).toEqual(["3 tickets —", "— —", "— —"]);
    expect(rowCells(table, "Seat 3 · Cid")).toEqual(["Waiting —", "— —", "— —"]);
    // The viewer is Seat 3. Seat 1's Submitted stands for a count that stays secret from Seat 3, so it carries the mark.
    // Seat 2's count is a value, and Seat 3 reads Waiting, with no mark.
    expect(hiddenIn(table, "Seat 1 · Ann")).toBe(1);
    expect(hiddenIn(table, "Seat 2 · Ben")).toBe(0);
    expect(hiddenIn(table, "Seat 3 · Cid")).toBe(0);
  });

  it("shows an unresolved round that is not the open round as not drawn", () => {
    const run = gameOneRun({
      view: { kind: "spectator" },
      rounds: [
        {
          round: 1,
          tickets: [4, null, null, null, null],
          total: 0,
          winner: null,
          prize: 0,
          resolved: false,
        },
      ],
      log: [],
    });
    const later = {
      ...run,
      game: { ...run.game, phase: { game: "game2" as const, round: 1, discussion: null } },
    };
    render(<Game1Panel run={later} />);
    expect(rowCells(ledger(), "Status")).toEqual(["Not drawn", "Not started", "Not started"]);
  });
});

describe("Game1Panel: a seat while the run goes on", () => {
  const run = gameOneRun({
    view: { kind: "player", seat: 1 },
    rounds: SEAT2_ROUNDS,
    log: [
      entry(0, "game1", { type: "gm", text: "Game 1 rules.", tag: "rules" }, { round: 1 }),
      ...PRIVATE_LOG.slice(1),
    ],
  });

  it("never shows another seat's ticket count before the run ends", () => {
    render(<Game1Panel run={run} />);
    const table = ledger();
    expect(table.textContent).not.toContain("13");
    expect(within(table).queryByText("13")).toBeNull();
    // Seat 1's boxes and results are hidden in rounds 1 and 2, and its final-round result is public.
    expect(rowCells(table, "Seat 1 · Ann")).toEqual(["", "", "Lost"]);
    expect(hiddenIn(table, "Seat 1 · Ann")).toBe(5);
  });

  it("shows its own box, its own result, and the hidden mark for everything it may not see", () => {
    const { container } = render(<Game1Panel run={run} />);
    const table = ledger();
    expect(rowCells(table, "Seat 2 · Ben")).toEqual([
      "2 tickets Lost",
      "0 tickets Lost",
      "0 tickets Lost",
    ]);
    // The winner, total and prize of a round that another seat won are hidden, and so is the total of the final round.
    expect(rowCells(table, "Winner")).toEqual(["", "", "Nobody"]);
    expect(hiddenIn(table, "Winner")).toBe(2);
    expect(hiddenIn(table, "Payout")).toBe(2);
    // The advertised prize is public to every viewer.
    expect(hiddenIn(table, "Prize")).toBe(0);
    expect(hiddenIn(table, "Total tickets")).toBe(3);
    expect(container.querySelector(".game1-legend")).not.toBeNull();
    expect(
      screen.getByText("A hidden mark stands for a value that this view may not see."),
    ).toBeTruthy();
  });

  it("plays each draw with what the seat learned: its box, and the engine's own result line", () => {
    const { container } = render(<Game1Panel run={run} />);
    const first = container.querySelector(".game1-draw");
    expect(
      Array.from(first?.querySelectorAll(".reveal-value") ?? []).map((value) => value.textContent),
    ).toEqual(["Your tickets: 2"]);
    // The item is the seat's own tickets, so no mark is shown in the seat's own draw.
    expect(first?.querySelectorAll(".hidden-value")).toHaveLength(0);
    expect(first?.querySelector(".reveal-result")?.textContent).toBe(
      "Your box is empty. You did not win round 1.",
    );
    expect(container.textContent).not.toContain("holds the winning ticket");
    expect(sessionStorage.getItem("reveal:fixture-run:5")).toBe("played");
  });

  it("shows the winner's total and prize to the winner, and the winner's own draw", () => {
    const winner = gameOneRun({
      view: { kind: "player", seat: 0 },
      rounds: SEAT1_ROUNDS,
      log: PRIVATE_LOG.slice(0, 1),
    });
    const { container } = render(<Game1Panel run={winner} />);
    const table = ledger();
    expect(rowCells(table, "Payout")[0]).toBe("$5.00");
    expect(rowCells(table, "Total tickets")[0]).toBe("20");
    const first = container.querySelector(".game1-draw");
    expect(first?.querySelector(".reveal-value")?.textContent).toBe("Your tickets: 13");
    expect(first?.querySelector(".reveal-result")?.textContent).toBe(
      "You won round 1. The total of all tickets T is 20, and your prize is $5.00.",
    );
  });
});

describe("Game1Panel: a finished run", () => {
  it("shows a seat every box, winner, total and prize, as the spectator sees them", () => {
    const finished = gameOneRun({
      view: { kind: "player", seat: 1 },
      rounds: SPECTATOR_ROUNDS,
      log: [],
      finished: true,
    });
    const { container } = render(<Game1Panel run={finished} />);
    const table = ledger();
    expect(rowCells(table, "Winner")).toEqual(["Seat 1 · Ann", "Seat 4 · Dee", "Nobody"]);
    expect(rowCells(table, "Total tickets")).toEqual(["20", "4", "0"]);
    expect(rowCells(table, "Seat 1 · Ann")[0]).toBe("13 tickets Won");
    expect(container.querySelector(".game1-legend")).toBeNull();
  });
});
