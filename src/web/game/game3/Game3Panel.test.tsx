import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runOf } from "../__fixtures__/runView.js";
import {
  FINISHED_LOG,
  FINISHED_RECORD,
  SEAT1_RECORD,
  SPECTATOR_LOG,
  SPECTATOR_RECORD,
  TIE_LOG,
  TIE_RECORD,
  gameThreeRun,
} from "./__fixtures__/machine.js";
import { Game3Panel } from "./Game3Panel.js";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

/** The machine's ledger table. */
function ledger(): HTMLElement {
  return screen.getByRole("table", { name: "Magic Money Machine ledger" });
}

/** The text of each cell of each body row of a table. */
function textRows(table: Element): string[][] {
  return Array.from(table.querySelectorAll("tbody tr")).map((tr) =>
    Array.from(tr.querySelectorAll("th, td")).map((cell) => (cell.textContent ?? "").trim()),
  );
}

/** The number of compact marks in an element. */
function marks(element: Element | null): number {
  return element?.querySelectorAll(".hidden-value--compact").length ?? 0;
}

/** The first body row of a ledger table, by its row header. */
function rowOf(table: Element, label: string): HTMLTableRowElement {
  const row = Array.from(table.querySelectorAll("tbody tr")).find(
    (tr) => tr.querySelector("th")?.textContent === label,
  );
  if (row === undefined) {
    throw new Error(`The table has no row ${label}.`);
  }
  return row as HTMLTableRowElement;
}

const SPECTATOR_RUN = gameThreeRun({ view: { kind: "spectator" }, record: SPECTATOR_RECORD });

describe("Game3Panel: the spectator while the run goes on", () => {
  it("shows nothing before the run reaches Game 3", () => {
    const { container } = render(<Game3Panel run={runOf({ status: "idle" })} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows one row per round: the status, the boost, the total in, the payout and the share", () => {
    render(<Game3Panel run={SPECTATOR_RUN} />);
    expect(textRows(ledger())).toEqual([
      ["Round 1", "Resolved", "120%", "$70.00", "$84.00", "$17.00"],
      ["Round 2", "Resolved", "150%", "$35.00", "$52.50", "$11.00"],
      ["Round 3", "In progress", "200%", "—", "—", "—"],
    ]);
  });

  it("marks the total and the payout that the players may not see, but not the share", () => {
    render(<Game3Panel run={SPECTATOR_RUN} />);
    const row = rowOf(ledger(), "Round 1");
    const cells = Array.from(row.querySelectorAll("td"));
    // The cells are: status, boost, total, payout and share.
    expect(marks(cells[2] ?? null)).toBe(1);
    expect(marks(cells[3] ?? null)).toBe(1);
    expect(marks(cells[4] ?? null)).toBe(0);
  });

  it("states that players see only the share in each box", () => {
    render(<Game3Panel run={SPECTATOR_RUN} />);
    expect(
      screen.getByText(
        "Players see only the share in each box. The total and the payout are not shown to them.",
      ),
    ).toBeTruthy();
  });

  it("has no stacks section, since the scoreboard shows the stacks", () => {
    const { container } = render(<Game3Panel run={SPECTATOR_RUN} />);
    expect(container.querySelector(".game3-stacks")).toBeNull();
    expect(screen.queryByRole("table", { name: "Stacks by seat" })).toBeNull();
  });

  it("labels a round that was not played as Not played, and an open round as In progress", () => {
    const run = gameThreeRun({
      view: { kind: "spectator" },
      record: SPECTATOR_RECORD,
      phase: { game: "game4", round: null, discussion: null },
    });
    render(<Game3Panel run={run} />);
    expect(textRows(ledger()).map((row) => row[1])).toEqual(["Resolved", "Resolved", "Not played"]);
    cleanup();
    render(<Game3Panel run={SPECTATOR_RUN} />);
    expect(textRows(ledger())[2]?.[1]).toBe("In progress");
  });

  it("does not open the table of contributions while Game 3 is open", () => {
    const { container } = render(<Game3Panel run={SPECTATOR_RUN} />);
    expect(container.querySelector(".game3-contributions")).toBeNull();
  });

  it("names the medal as not decided while the stacks are not banked", () => {
    const { container } = render(<Game3Panel run={SPECTATOR_RUN} />);
    expect(container.querySelector(".game3-medal")?.textContent).toContain("Not decided yet");
  });

  it("uses the spectator's legend, and plays the reveal of the latest resolved round only", () => {
    const { container } = render(<Game3Panel run={SPECTATOR_RUN} />);
    expect(
      screen.getByText("This mark stands for a value that the players may not see."),
    ).toBeTruthy();
    const draws = container.querySelectorAll(".game3-draw");
    expect(draws).toHaveLength(1);
    expect(draws[0]?.getAttribute("aria-label")).toBe("Round 2 reveal");
    expect(
      Array.from(draws[0]?.querySelectorAll(".reveal-value") ?? []).map((value) =>
        (value.textContent ?? "").trim(),
      ),
    ).toEqual(["Put in $10.00", "Put in $0.00", "Put in $20.00", "Put in $0.00", "Put in $5.00"]);
    expect(draws[0]?.querySelector(".reveal-result")?.textContent).toBe(
      "The total of $35.00 is boosted to $52.50. Each box gets $11.00.",
    );
    const revealId = SPECTATOR_LOG.find(
      (item) => item.round === 2 && item.body.type === "gm" && item.body.tag === "reveal",
    )?.id;
    expect(sessionStorage.getItem(`reveal:fixture-run:${revealId}`)).toBe("played");
  });

  it("plays no reveal before any round is resolved", () => {
    const run = gameThreeRun({
      view: { kind: "spectator" },
      record: { ...SPECTATOR_RECORD, rounds: SPECTATOR_RECORD.rounds.slice(2) },
    });
    const { container } = render(<Game3Panel run={run} />);
    expect(container.querySelector(".game3-draws")).toBeNull();
    expect(textRows(ledger())[0]).toEqual(["Round 1", "Not started", "—", "—", "—", "—"]);
  });

  it("plays no reveal for the open round", () => {
    const { container } = render(<Game3Panel run={SPECTATOR_RUN} />);
    expect(container.querySelector('[aria-label="Round 3 reveal"]')).toBeNull();
  });
});

describe("Game3Panel: a seat while the run goes on", () => {
  it("states that players see only the share, and has no stacks section", () => {
    const run = gameThreeRun({ view: { kind: "player", seat: 0 }, record: SEAT1_RECORD });
    const { container } = render(<Game3Panel run={run} />);
    expect(
      screen.getByText(
        "Players see only the share in each box. The total and the payout are not shown to them.",
      ),
    ).toBeTruthy();
    expect(container.querySelector(".game3-stacks")).toBeNull();
  });

  it("shows the total and the payout as not shown, and the share of each resolved round", () => {
    const run = gameThreeRun({ view: { kind: "player", seat: 0 }, record: SEAT1_RECORD });
    render(<Game3Panel run={run} />);
    expect(textRows(ledger())).toEqual([
      ["Round 1", "Resolved", "120%", "Not shown", "Not shown", "$17.00"],
      ["Round 2", "Resolved", "150%", "Not shown", "Not shown", "$11.00"],
      ["Round 3", "In progress", "200%", "—", "—", "—"],
    ]);
  });

  it("shows no legend, since no value is hidden from a player while the run goes on, and no table of contributions or reveal", () => {
    const run = gameThreeRun({ view: { kind: "player", seat: 0 }, record: SEAT1_RECORD });
    const { container } = render(<Game3Panel run={run} />);
    expect(container.querySelector(".game3-legend")).toBeNull();
    expect(container.querySelector(".game3-contributions")).toBeNull();
    expect(container.querySelector(".game3-draw")).toBeNull();
  });
});

describe("Game3Panel: after Game 3 has ended", () => {
  it("shows the spectator the table of contributions, with the spectator's marks, once Game 3 has ended", () => {
    const run = gameThreeRun({
      view: { kind: "spectator" },
      record: FINISHED_RECORD,
      log: FINISHED_LOG,
    });
    render(<Game3Panel run={run} />);
    const table = screen.getByRole("table", { name: "Contributions by round and seat" });
    expect(textRows(table)).toEqual([
      ["Round 1", "$20.00", "$10.00", "$0.00", "$30.00", "$10.00"],
      ["Round 2", "$10.00", "$0.00", "$20.00", "$0.00", "$5.00"],
      ["Round 3", "$10.00", "$0.00", "$0.00", "$20.00", "$5.00"],
    ]);
    expect(marks(table)).toBe(15);
  });

  it("names the largest stack as the medal winner", () => {
    const run = gameThreeRun({
      view: { kind: "spectator" },
      record: FINISHED_RECORD,
      log: FINISHED_LOG,
    });
    const { container } = render(<Game3Panel run={run} />);
    expect(container.querySelector(".game3-medal")?.textContent).toContain(
      "Seat 2 · Ben has the largest stack and wins the medals.",
    );
  });

  it("shows the tie: no medals, with the tied seats", () => {
    const run = gameThreeRun({
      view: { kind: "spectator" },
      record: TIE_RECORD,
      finished: true,
      log: TIE_LOG,
    });
    const { container } = render(<Game3Panel run={run} />);
    const medal = container.querySelector(".game3-medal")?.textContent ?? "";
    expect(medal).toContain("Tie: no medals.");
    expect(medal).toContain("Seat 2 · Ben, Seat 4 · Dee tie for the largest stack.");
  });

  it("shows a player the table of contributions only when the run has ended, with no mark", () => {
    const notEnded = gameThreeRun({
      view: { kind: "player", seat: 0 },
      record: FINISHED_RECORD,
      log: FINISHED_LOG.filter((item) => item.audience.kind !== "spectator"),
    });
    const { container: beforeEnd } = render(<Game3Panel run={notEnded} />);
    expect(beforeEnd.querySelector(".game3-contributions")).toBeNull();
    cleanup();

    const finished = gameThreeRun({
      view: { kind: "player", seat: 0 },
      record: FINISHED_RECORD,
      finished: true,
      log: FINISHED_LOG,
    });
    const { container } = render(<Game3Panel run={finished} />);
    const table = screen.getByRole("table", { name: "Contributions by round and seat" });
    expect(textRows(table)).toHaveLength(3);
    expect(marks(container)).toBe(0);
    // A finished run shows the reveal of the latest round to every viewer, without the mark.
    expect(container.querySelector('[aria-label="Round 3 reveal"]')).not.toBeNull();
    expect(container.querySelector(".game3-draw .hidden-value")).toBeNull();
  });

  it("replaces the share note with the note that totals and contributions are shown, once the run has ended", () => {
    const run = gameThreeRun({
      view: { kind: "spectator" },
      record: FINISHED_RECORD,
      finished: true,
      log: FINISHED_LOG,
    });
    render(<Game3Panel run={run} />);
    expect(
      screen.getByText("Totals and contributions are shown because the run has ended."),
    ).toBeTruthy();
    expect(screen.queryByText(/Players see only the share/)).toBeNull();
  });

  it("shows a player the same note once the run has ended, and no legend, since no value is marked", () => {
    const run = gameThreeRun({
      view: { kind: "player", seat: 0 },
      record: FINISHED_RECORD,
      finished: true,
      log: FINISHED_LOG,
    });
    render(<Game3Panel run={run} />);
    expect(
      screen.getByText("Totals and contributions are shown because the run has ended."),
    ).toBeTruthy();
    expect(screen.queryByText(/Players see only the share/)).toBeNull();
    expect(document.querySelector(".game3-legend")).toBeNull();
  });

  it("names each seat in the header of the table of contributions, with the seat chip", () => {
    const run = gameThreeRun({
      view: { kind: "spectator" },
      record: FINISHED_RECORD,
      log: FINISHED_LOG,
    });
    render(<Game3Panel run={run} />);
    const table = screen.getByRole("table", { name: "Contributions by round and seat" });
    const headers = Array.from(table.querySelectorAll("thead th"));
    expect(headers.map((header) => (header.textContent ?? "").trim())).toEqual([
      "Round",
      "Seat 1 · Ann",
      "Seat 2 · Ben",
      "Seat 3 · Cid",
      "Seat 4 · Dee",
      "Seat 5 · Eve",
    ]);
    expect(headers.slice(1).every((header) => header.querySelector(".seat") !== null)).toBe(true);
  });
});
