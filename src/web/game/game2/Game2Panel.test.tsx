import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Game2RoundView } from "../../../engine/view.js";
import { discussion, runOf } from "../__fixtures__/runView.js";
import { LOG, SEAT2_ROUNDS, SPECTATOR_ROUNDS, gameTwoRun } from "./__fixtures__/picks.js";
import { Game2Panel } from "./Game2Panel.js";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

/** The ledger table. */
function ledger(): HTMLElement {
  return screen.getByRole("table", { name: "Lowest unique bid ledger" });
}

/** The cells of the ledger row of a round: the multiplier, the five numbers, then the result. */
function roundCells(table: HTMLElement, round: number): HTMLTableCellElement[] {
  const row = Array.from(table.querySelectorAll("tbody tr")).find(
    (tr) => tr.querySelector("th")?.textContent === `Round ${round}`,
  );
  if (row === undefined) {
    throw new Error(`The ledger has no row for round ${round}.`);
  }
  return Array.from(row.querySelectorAll("td"));
}

/** The cell of a number in a round. The multiplier is the first cell, so the number n is at index n. */
function numberCell(table: HTMLElement, round: number, number: number): HTMLTableCellElement {
  const cell = roundCells(table, round)[number];
  if (cell === undefined) {
    throw new Error(`The ledger has no number ${number}.`);
  }
  return cell;
}

/** The full labels of the seat chips in a cell, which are their accessible names. */
function chipNames(cell: HTMLElement): string[] {
  return Array.from(cell.querySelectorAll(".game2-chip")).map(
    (chip) => chip.getAttribute("aria-label") ?? "",
  );
}

/** The text of each row of the submissions table of the open round: the seat, the status and the pick. */
function submissionRows(container: HTMLElement): string[][] {
  const section = container.querySelector(".game2-open");
  return Array.from(section?.querySelectorAll("tbody tr") ?? []).map((tr) =>
    Array.from(tr.querySelectorAll("th, td")).map((cell) => (cell.textContent ?? "").trim()),
  );
}

describe("Game2Panel: the spectator", () => {
  it("shows nothing before the run reaches Game 2", () => {
    const { container } = render(<Game2Panel run={runOf({ status: "idle" })} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows each round's multiplier and the result, and places the seats in their number columns", () => {
    render(
      <Game2Panel run={gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS })} />,
    );
    const table = ledger();
    const round1 = roundCells(table, 1);
    expect(round1[0]?.textContent).toBe("$20.00");
    // The result is the winner's chip and the prize, and the words of the outcome are in the reveal.
    expect(round1.at(-1)?.querySelector(".game2-result-win")?.textContent).toBe("S5$20.00");
    expect(chipNames(round1.at(-1) as HTMLElement)).toEqual(["Seat 5 · Eve"]);
    // The unique winning number 1 names its winner, the clash of 3 names both seats that picked it.
    expect(numberCell(table, 1, 1).querySelector(".game2-tag--winner")?.textContent).toBe(
      "Winning number",
    );
    expect(chipNames(numberCell(table, 1, 1))).toEqual(["Seat 5 · Eve"]);
    expect(numberCell(table, 1, 2).querySelector(".game2-tag--clash")).toBeNull();
    expect(numberCell(table, 1, 3).querySelector(".game2-tag--clash")?.textContent).toBe("Clash");
    expect(chipNames(numberCell(table, 1, 3))).toEqual(["Seat 1 · Ann", "Seat 2 · Ben"]);
    expect(chipNames(numberCell(table, 1, 2))).toEqual(["Seat 3 · Cid"]);
    expect(chipNames(numberCell(table, 1, 5))).toEqual(["Seat 4 · Dee"]);
    expect(numberCell(table, 1, 4).textContent).toBe("");
    // The chips show the seat number, and the full label is the tooltip too.
    expect(numberCell(table, 1, 1).querySelector(".game2-chip")?.textContent).toBe("S5");
    expect(numberCell(table, 1, 1).querySelector(".game2-chip")?.getAttribute("title")).toBe(
      "Seat 5 · Eve",
    );
    expect(table.querySelectorAll(".game2-tag--winner")).toHaveLength(1);
    // Round 1 has one clash (3), and round 2 has two (2 and 4).
    expect(table.querySelectorAll(".game2-tag--clash")).toHaveLength(3);
  });

  it("names a round without a unique number as nobody winning, with its multiplier", () => {
    render(
      <Game2Panel run={gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS })} />,
    );
    const cells = roundCells(ledger(), 2);
    expect(cells[0]?.textContent).toBe("$50.00");
    expect(cells.at(-1)?.textContent).toBe("No unique number: nobody wins");
  });

  it("lays out one row per round: the multiplier, the five numbers as columns, and the result", () => {
    render(
      <Game2Panel run={gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS })} />,
    );
    const table = ledger();
    expect(table.querySelectorAll("tbody tr")).toHaveLength(3);
    // The header has the round, the multiplier, the five numbers and the result.
    expect(table.querySelectorAll("thead th")).toHaveLength(8);
    // A row has the multiplier, the five numbers and the result, after the round's own header cell.
    expect(roundCells(table, 3)).toHaveLength(7);
  });

  it("shows the open round's seats as submitted or waiting, with the picks the spectator sees, marked", () => {
    const { container } = render(
      <Game2Panel run={gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS })} />,
    );
    expect(container.querySelector(".game2-open")?.getAttribute("aria-label")).toBe(
      "Round 3 submissions",
    );
    expect(submissionRows(container)).toEqual([
      ["Seat 1 · Ann", "Submitted", "1"],
      ["Seat 2 · Ben", "Submitted", "2"],
      ["Seat 3 · Cid", "Submitted", "4"],
      ["Seat 4 · Dee", "Waiting", "—"],
      ["Seat 5 · Eve", "Waiting", "—"],
    ]);
    // The spectator's three picks of the open round are marked, since the players may not see them.
    expect(container.querySelectorAll(".game2-open .hidden-value--compact")).toHaveLength(3);
    expect(
      screen.getByText("This mark stands for a value that the players may not see."),
    ).toBeTruthy();
  });

  it("plays the reveal of the most recent resolved round only, keyed to its reveal entry", () => {
    const { container } = render(
      <Game2Panel run={gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS })} />,
    );
    // Round 2 is the latest resolved round. Round 1 has a reveal in the log, but it appears only in the grid.
    const draws = container.querySelectorAll(".game2-draw");
    expect(draws).toHaveLength(1);
    const latest = draws[0];
    expect(latest?.getAttribute("aria-label")).toBe("Round 2 reveal");
    expect(latest?.querySelector(".game2-draw-title")?.textContent).toBe("Round 2 reveal");
    expect(
      Array.from(latest?.querySelectorAll(".reveal-value") ?? []).map((value) => value.textContent),
    ).toEqual(["Picked 2", "Picked 2", "Picked 4", "Picked 4", "Picked 4"]);
    expect(latest?.querySelector(".reveal-result")?.textContent).toBe(
      "No unique number: nobody wins",
    );
    expect(sessionStorage.getItem("reveal:fixture-run:14")).toBe("played");
    expect(sessionStorage.getItem("reveal:fixture-run:6")).toBeNull();
  });

  it("plays no reveal for an earlier round when the latest resolved round has no reveal in the log", () => {
    const { container } = render(
      <Game2Panel
        run={gameTwoRun({
          view: { kind: "spectator" },
          rounds: SPECTATOR_ROUNDS,
          log: LOG.filter(
            (item) => item.round !== 2 || item.body.type !== "gm" || item.body.tag !== "reveal",
          ),
        })}
      />,
    );
    expect(container.querySelector(".game2-draws")).toBeNull();
    // The grid still names round 1's winner.
    expect(roundCells(ledger(), 1).at(-1)?.querySelector(".game2-result-win")).not.toBeNull();
  });

  it("plays no reveal for the open round", () => {
    const { container } = render(
      <Game2Panel run={gameTwoRun({ view: { kind: "spectator" }, rounds: SPECTATOR_ROUNDS })} />,
    );
    expect(container.querySelector('[aria-label="Round 3 reveal"]')).toBeNull();
  });
});

describe("Game2Panel: a seat while the run goes on", () => {
  const run = gameTwoRun({ view: { kind: "player", seat: 1 }, rounds: SEAT2_ROUNDS });

  it("never shows another seat's pick of the open round, but shows which seats have submitted", () => {
    const { container } = render(<Game2Panel run={run} />);
    expect(submissionRows(container)).toEqual([
      ["Seat 1 · Ann", "Submitted", ""],
      ["Seat 2 · Ben", "Submitted", "2"],
      ["Seat 3 · Cid", "Submitted", ""],
      ["Seat 4 · Dee", "Waiting", "—"],
      ["Seat 5 · Eve", "Waiting", "—"],
    ]);
    // The two hidden picks are marked, and the view says that the mark is hidden from this view.
    expect(container.querySelectorAll(".game2-open .hidden-value--compact")).toHaveLength(2);
    expect(
      screen.getByText("A hidden mark stands for a value that this view may not see."),
    ).toBeTruthy();
    // The open round has no reveal, so no pick of the open round is played for the seat.
    expect(container.querySelector('[aria-label="Round 3 reveal"]')).toBeNull();
  });

  it("shows the picks and the outcome of the resolved rounds to every viewer, without marks", () => {
    const { container } = render(<Game2Panel run={run} />);
    const table = ledger();
    expect(numberCell(table, 1, 1).querySelector(".game2-tag--winner")).not.toBeNull();
    expect(roundCells(table, 2).at(-1)?.textContent).toBe("No unique number: nobody wins");
    expect(table.querySelectorAll(".hidden-value")).toHaveLength(0);
    // The reveal of the most recent resolved round plays for the seat as it does for the spectator.
    expect(container.querySelectorAll(".game2-draw")).toHaveLength(1);
    expect(container.querySelector(".game2-draw-title")?.textContent).toBe("Round 2 reveal");
  });
});

describe("Game2Panel: the status of rounds", () => {
  it("names a round that has not started as not started, with no open round and no reveal", () => {
    const { container } = render(
      <Game2Panel run={gameTwoRun({ view: { kind: "spectator" }, rounds: [], log: [] })} />,
    );
    expect(roundCells(ledger(), 1).at(-1)?.textContent).toBe("Not started");
    expect(container.querySelector(".game2-open")).toBeNull();
    expect(container.querySelector(".game2-draws")).toBeNull();
  });

  it("names the round in progress as in progress, with its submissions", () => {
    const open: Game2RoundView[] = [
      {
        round: 1,
        numbers: [2, null, null, null, null],
        winner: null,
        winningNumber: null,
        prize: 0,
        resolved: false,
      },
    ];
    const { container } = render(
      <Game2Panel
        run={gameTwoRun({
          view: { kind: "spectator" },
          rounds: open,
          log: [],
          phase: { game: "game2", round: 1, discussion: discussion() },
        })}
      />,
    );
    expect(roundCells(ledger(), 1).at(-1)?.textContent).toBe("In progress");
    expect(container.querySelector(".game2-open")?.getAttribute("aria-label")).toBe(
      "Round 1 submissions",
    );
  });
});
