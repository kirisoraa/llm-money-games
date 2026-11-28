import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HIDDEN_LABEL } from "../format.js";
import { runOf, discussion, entry } from "./__fixtures__/runView.js";
import { Scoreboard } from "./Scoreboard.js";

afterEach(() => {
  cleanup();
});

function rows(): HTMLElement[] {
  return within(screen.getByRole("table")).getAllByRole("row").slice(1);
}

/** The cells of one row: the seat, the player, the money, the stack when shown, the medals and the status. */
function cellsOf(row: HTMLElement): string[] {
  return Array.from(row.querySelectorAll("th, td"), (cell) => cell.textContent ?? "");
}

/** The compact hidden marks of the table. Each has the label as its accessible name, and no visible text. */
function marks(): HTMLElement[] {
  return within(screen.getByRole("table")).queryAllByRole("img", { name: HIDDEN_LABEL });
}

describe("Scoreboard", () => {
  it("shows every seat's money and medals to the spectator, in tabular, right-aligned cells", () => {
    render(<Scoreboard run={runOf({ medals: [0, 2, 1, 0, 0] })} />);

    expect(rows()).toHaveLength(5);
    expect(cellsOf(rows()[0] as HTMLElement)).toEqual([
      "Seat 1 · Ann",
      "Model fixture-model",
      "$1,000.00",
      "0",
      "Idle",
    ]);
    expect(cellsOf(rows()[1] as HTMLElement)[2]).toBe("$200.00");

    const money = within(rows()[0] as HTMLElement).getByText("$1,000.00");
    expect(money.classList.contains("num")).toBe(true);
    expect(money.closest("td")?.classList.contains("cell-num")).toBe(true);
  });

  it("puts the compact mark before a marked amount, so the amount stays at the right of its cell", () => {
    render(<Scoreboard run={runOf()} />);

    const cell = within(rows()[0] as HTMLElement).getAllByRole("cell")[1] as HTMLElement;
    expect(cell.classList.contains("cell-num")).toBe(true);
    const value = cell.querySelector(".cell-value");
    const [first, last] = [value?.firstElementChild, value?.lastElementChild];
    expect(first?.classList.contains("hidden-value--compact")).toBe(true);
    expect(last?.textContent).toBe("$1,000.00");
  });

  it("marks each balance the spectator sees and players cannot, with the compact hidden treatment", () => {
    render(<Scoreboard run={runOf()} />);

    // Five balances, each with the same HiddenValue element that the hidden values carry.
    expect(document.querySelectorAll(".scoreboard-table .hidden-value")).toHaveLength(5);
    expect(document.querySelectorAll(".scoreboard-table .hidden-value--compact")).toHaveLength(5);
    expect(marks()).toHaveLength(5);
    // The marks are not tab stops: the legend explains them, and ten extra stops would hurt keyboard use.
    for (const mark of marks()) {
      expect(mark.hasAttribute("tabindex")).toBe(false);
    }
    expect(document.querySelectorAll(".scoreboard-table [tabindex]")).toHaveLength(0);
  });

  it("explains the mark in one legend line under the table, with the full label", () => {
    const { container } = render(<Scoreboard run={runOf()} />);

    const legend = container.querySelector(".scoreboard-legend");
    expect(legend).not.toBeNull();
    expect(legend?.querySelectorAll(".hidden-value:not(.hidden-value--compact)")).toHaveLength(1);
    expect(within(legend as HTMLElement).getByText(HIDDEN_LABEL)).toBeTruthy();
    // The label is in the legend only: the table cells carry the compact mark, with no text.
    expect(screen.getAllByText(HIDDEN_LABEL)).toHaveLength(1);
    expect(container.querySelector(".scoreboard-table")?.textContent).not.toContain(HIDDEN_LABEL);
  });

  it("shows balances without the mark when they are public, since the players see them too", () => {
    // The run setup decides the visibility, so a public run is the same run with the setup changed.
    const run = runOf();
    const { container } = render(
      <Scoreboard run={{ ...run, setup: { ...run.setup, balanceVisibility: "public" } }} />,
    );

    expect(marks()).toHaveLength(0);
    expect(screen.queryByText(HIDDEN_LABEL)).toBeNull();
    expect(container.querySelector(".scoreboard-legend")).toBeNull();
    expect(cellsOf(rows()[0] as HTMLElement)[2]).toBe("$1,000.00");
  });

  it("shows balances without the mark once the run is finished, since every viewer sees them then", () => {
    const { container } = render(<Scoreboard run={runOf({ finished: true })} />);
    expect(marks()).toHaveLength(0);
    expect(container.querySelector(".scoreboard-legend")).toBeNull();
    expect(cellsOf(rows()[0] as HTMLElement)[2]).toBe("$1,000.00");
  });

  it("gives the hidden treatment to a balance that the viewer may not see, and no amount", () => {
    const run = runOf({ balances: [null, null, null, null, null] });
    render(<Scoreboard run={run} />);

    expect(marks()).toHaveLength(5);
    expect(cellsOf(rows()[0] as HTMLElement)[2]).toBe("");
    expect(screen.getAllByRole("img", { name: HIDDEN_LABEL })[0]?.closest("td")?.textContent).toBe(
      "",
    );
  });

  it("shows every stack to the spectator, each with the hidden treatment, since players cannot see them", () => {
    const run = runOf({
      game3Stacks: [16100, 6700, 16900, 8800, 7000],
      phase: { game: "game3", round: 2, discussion: discussion() },
    });
    render(<Scoreboard run={run} />);

    expect(screen.getByRole("columnheader", { name: "Stack" })).toBeTruthy();
    // The five stacks and the five balances, which are private too, each carry the mark.
    expect(marks()).toHaveLength(10);
    expect(cellsOf(rows()[0] as HTMLElement)[3]).toBe("$161.00");
    expect(cellsOf(rows()[4] as HTMLElement)[3]).toBe("$70.00");
    expect(cellsOf(rows()[0] as HTMLElement)[2]).toBe("$1,000.00");
  });

  it("shows only the viewer's own stack and balance in a player view, and hides the others", () => {
    const run = runOf({
      view: { kind: "player", seat: 0 },
      balances: [100000, null, null, null, null],
      game3Stacks: [16100, null, null, null, null],
      phase: { game: "game3", round: 2, discussion: discussion() },
    });
    render(<Scoreboard run={run} />);

    // The other four balances and the other four stacks are hidden. The viewer's own stack has no mark.
    expect(marks()).toHaveLength(8);
    expect(cellsOf(rows()[0] as HTMLElement)).toEqual([
      "Seat 1 · Ann",
      "Model fixture-model",
      "$1,000.00",
      "$161.00",
      "0",
      "Idle",
    ]);
    expect(cellsOf(rows()[1] as HTMLElement)[2]).toBe("");
  });

  it("has no stack column outside Game 3", () => {
    render(<Scoreboard run={runOf()} />);
    expect(screen.queryByRole("columnheader", { name: "Stack" })).toBeNull();
  });

  it("highlights the speaker and gives the status of each seat", () => {
    const run = runOf({
      status: "running",
      activeSeat: 1,
      phase: {
        game: "game1",
        round: 1,
        discussion: discussion({ finished: [0] }),
      },
      log: [entry(0, "game1", { type: "submitted", seat: 0 })],
    });
    render(<Scoreboard run={run} />);

    const speaker = rows()[1] as HTMLElement;
    expect(speaker.getAttribute("aria-current")).toBe("true");
    expect(speaker.classList.contains("scoreboard-row--speaker")).toBe(true);
    expect(within(speaker).getByText("Thinking").classList.contains("speaker-highlight")).toBe(
      true,
    );
    expect(cellsOf(rows()[0] as HTMLElement)[4]).toBe("Submitted");
    expect(cellsOf(rows()[2] as HTMLElement)[4]).toBe("Idle");
    expect(rows()[0]?.getAttribute("aria-current")).toBeNull();
  });

  it("shows each voter as voting to the holder outside the vote, with no speaker and no progress", () => {
    const run = runOf({
      view: { kind: "player", seat: 2 },
      status: "running",
      activeSeat: 1,
      phase: {
        game: "game5",
        round: null,
        discussion: discussion({
          kind: "vote",
          participants: [0, 1, 3, 4],
          deciders: [0, 1, 3, 4],
          finished: [0],
        }),
      },
      log: [entry(0, "game5", { type: "submitted", seat: 0 }, { round: null })],
    });
    render(<Scoreboard run={run} />);

    expect(cellsOf(rows()[0] as HTMLElement)[4]).toBe("Voting");
    expect(cellsOf(rows()[1] as HTMLElement)[4]).toBe("Voting");
    expect(cellsOf(rows()[2] as HTMLElement)[4]).toBe("Idle");
    expect(cellsOf(rows()[3] as HTMLElement)[4]).toBe("Voting");
    expect(screen.queryByText("Thinking")).toBeNull();
    expect(document.querySelector('[aria-current="true"]')).toBeNull();
    expect(document.querySelector(".speaker-highlight")).toBeNull();
  });

  it("shows a voter its own vote room's statuses, with the speaker highlight", () => {
    const run = runOf({
      view: { kind: "player", seat: 0 },
      status: "running",
      activeSeat: 1,
      phase: {
        game: "game5",
        round: null,
        discussion: discussion({
          kind: "vote",
          participants: [0, 1, 3, 4],
          deciders: [0, 1, 3, 4],
          finished: [0],
        }),
      },
      log: [entry(0, "game5", { type: "submitted", seat: 0 }, { round: null })],
    });
    render(<Scoreboard run={run} />);

    expect(cellsOf(rows()[0] as HTMLElement)[4]).toBe("Submitted");
    expect(cellsOf(rows()[1] as HTMLElement)[4]).toBe("Thinking");
    expect(rows()[1]?.getAttribute("aria-current")).toBe("true");
  });

  it("names the holder of the briefcase when it is known, and says it is not known before", () => {
    const { rerender } = render(<Scoreboard run={runOf()} />);
    expect(screen.getByText(/holder not known yet/)).toBeTruthy();

    rerender(<Scoreboard run={runOf({ briefcaseHolder: 3 })} />);
    expect(screen.getByText(/held by Seat 4 · Dee/)).toBeTruthy();
    expect(screen.getByText("$5,000.00")).toBeTruthy();
  });
});
