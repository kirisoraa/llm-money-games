import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runOf } from "../__fixtures__/runView.js";
import {
  ALL_ROUNDS,
  CLASH_LOG,
  CLASH_ROUND_1,
  LOG,
  RESOLVED_FOR_SEAT_2,
  RESOLVED_ROUNDS,
  ROUND_2_DONE_PHASE,
  SEAT_2_ROUNDS,
  game4Run,
} from "./__fixtures__/cards.js";
import { MARKET_LOG } from "./__fixtures__/market.js";
import { Game4Panel } from "./Game4Panel.js";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

/** The tiles of the table's round, in card order. */
function cards(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(".game4-card"));
}

/** The tile of one card of the table's round. */
function cardById(container: HTMLElement, id: string): HTMLElement {
  const card = cards(container).find(
    (tile) => tile.querySelector(".game4-card-id")?.textContent === id,
  );
  if (card === undefined) {
    throw new Error(`The table has no card ${id}.`);
  }
  return card;
}

/** The row of the ledger for one round. */
function ledgerRow(container: HTMLElement, round: number): HTMLTableRowElement {
  const row = Array.from(
    container.querySelectorAll<HTMLTableRowElement>(".game4-ledger tbody tr"),
  ).find((tr) => tr.querySelector("th")?.textContent === `Round ${round}`);
  if (row === undefined) {
    throw new Error(`The ledger has no row for round ${round}.`);
  }
  return row;
}

/** The clean sweep cell of the ledger row of one round: the last cell of the row. */
function cleanSweepCell(container: HTMLElement, round: number): string {
  const cells = ledgerRow(container, round).querySelectorAll("td");
  return cells[cells.length - 1]?.textContent ?? "";
}

/**
 * The entries of one group of the seats line, as their text: the chip, then the arrow and the pick where the view shows
 * one. A hidden pick is the arrow and the mark, with no text.
 */
function seatEntries(container: HTMLElement, group: "Submitted:" | "Negotiating:"): string[] {
  const groups = Array.from(container.querySelectorAll(".game4-seats-group"));
  const found = groups.find((item) => item.querySelector(".facts-label")?.textContent === group);
  return Array.from(found?.querySelectorAll(".game4-seat") ?? []).map((seat) =>
    (seat.textContent ?? "").trim(),
  );
}

/** The labels of the seat chips in an element, which are their accessible names. */
function chipNames(element: Element): string[] {
  return Array.from(element.querySelectorAll(".game4-chip")).map(
    (chip) => chip.getAttribute("aria-label") ?? "",
  );
}

describe("Game4Panel: the spectator", () => {
  it("shows nothing before the run reaches Game 4", () => {
    const { container } = render(<Game4Panel run={runOf({ status: "idle" })} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows the five cards of the open round, with Boosted on the one card that the round boosts", () => {
    const { container } = render(
      <Game4Panel run={game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS })} />,
    );
    expect(container.querySelector(".game4-table-round")?.getAttribute("aria-label")).toBe(
      "Round 3 cards",
    );
    expect(cards(container)).toHaveLength(5);
    expect(
      cards(container).map((card) => card.querySelector(".game4-card-value")?.textContent),
    ).toEqual(["$1,000", "$250", "$0", "1 medal", "1 medal"]);
    const boosted = container.querySelectorAll(".game4-tag--boosted");
    expect(boosted).toHaveLength(1);
    expect(boosted[0]?.textContent).toBe("Boosted");
    expect(cardById(container, "A").querySelector(".game4-tag--boosted")?.textContent).toBe(
      "Boosted",
    );
    // The open round's cards are open: no claim, clash or unclaimed state.
    expect(cardById(container, "A").textContent).toContain("Open");
    expect(container.querySelector(".game4-card--claimed")).toBeNull();
  });

  it("shows the seats of the open round in one line: the submitted seats with their picks, marked, then the negotiating seats", () => {
    const { container } = render(
      <Game4Panel run={game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS })} />,
    );
    expect(container.querySelectorAll(".game4-open")).toHaveLength(1);
    expect(seatEntries(container, "Submitted:")).toEqual(["S1 → A", "S2 → B", "S3 → C"]);
    expect(seatEntries(container, "Negotiating:")).toEqual(["S4", "S5"]);
    // The spectator's three picks of the open round are marked, since the players may not see them.
    expect(container.querySelectorAll(".game4-seats .hidden-value--compact")).toHaveLength(3);
    expect(
      screen.getByText("This mark stands for a value that the players may not see."),
    ).toBeTruthy();
  });

  it("names the clean sweeps and what they boost, in the clean sweep line", () => {
    const { container } = render(
      <Game4Panel run={game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS })} />,
    );
    expect(container.querySelector(".game4-clean")?.textContent).toBe(
      "Clean sweep Round 1 was a clean sweep, so round 2 is boosted. Round 2 was a clean sweep, so round 3 is boosted.",
    );
  });

  it("shows the earlier rounds as a ledger, with the status and the clean sweep of each", () => {
    const { container } = render(
      <Game4Panel run={game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS })} />,
    );
    expect(ledgerRow(container, 1).textContent).toContain("Resolved");
    expect(cleanSweepCell(container, 1)).toBe("Yes");
    expect(ledgerRow(container, 3).textContent).toContain("In progress");
    // The ledger names each card's state with its words: the claim by a seat, not a colour alone.
    expect(ledgerRow(container, 2).querySelectorAll(".game4-pill")).toHaveLength(5);
    expect(
      ledgerRow(container, 2).querySelector(".game4-pill--claimed .game4-chip")?.textContent,
    ).toBe("S1");
  });

  it("leaves the medals, the money and the briefcase to the scoreboard, so the panel repeats none of them", () => {
    const { container } = render(
      <Game4Panel run={game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS })} />,
    );
    expect(container.querySelector(".game4-money")).toBeNull();
    expect(container.querySelector(".game4-briefcase")).toBeNull();
    expect(container.textContent).not.toContain("Briefcase");
    expect(container.textContent).not.toContain("Medals and money");
    // Only the ledger is a table now: the seats are in one line.
    expect(container.querySelectorAll(".game4-table")).toHaveLength(1);
  });

  it("plays the reveal of the most recent resolved round only, keyed to its reveal entry", () => {
    const { container } = render(
      <Game4Panel run={game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS })} />,
    );
    const draws = container.querySelectorAll(".game4-draw");
    expect(draws).toHaveLength(1);
    const latest = draws[0];
    expect(latest?.getAttribute("aria-label")).toBe("Round 2 reveal");
    expect(
      Array.from(latest?.querySelectorAll(".reveal-value") ?? []).map((value) => value.textContent),
    ).toEqual([
      "Picked A ($500)",
      "Picked B ($250)",
      "Picked D (-$100)",
      "Picked C ($0)",
      "Picked E (1 medal)",
    ]);
    const reveal = LOG.find(
      (item) => item.round === 2 && item.body.type === "gm" && item.body.tag === "reveal",
    );
    expect(sessionStorage.getItem(`reveal:fixture-run:${reveal?.id}`)).toBe("played");
    expect(latest?.querySelector(".reveal-result")?.textContent).toContain(
      "D (-$100) goes to Seat 3 · Cid.",
    );
  });

  it("plays no reveal for the open round", () => {
    const { container } = render(
      <Game4Panel run={game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS })} />,
    );
    expect(container.querySelector('[aria-label="Round 3 reveal"]')).toBeNull();
  });

  it("shows the payment of a minus card with the mark, while the run goes on", () => {
    const { container } = render(
      <Game4Panel
        run={game4Run({
          view: { kind: "spectator" },
          rounds: RESOLVED_ROUNDS,
          phase: ROUND_2_DONE_PHASE,
        })}
      />,
    );
    const paid = cardById(container, "D").querySelector(".game4-paid");
    expect(paid?.textContent).toBe("Pays the game: $100.00");
    expect(paid?.querySelector(".hidden-value--compact")).not.toBeNull();
  });

  it("shows the payment without the mark, and no legend, once the run has ended", () => {
    const { container } = render(
      <Game4Panel
        run={game4Run({
          view: { kind: "spectator" },
          rounds: RESOLVED_ROUNDS,
          phase: ROUND_2_DONE_PHASE,
          finished: true,
        })}
      />,
    );
    expect(cardById(container, "D").querySelector(".game4-paid")?.textContent).toBe(
      "Pays the game: $100.00",
    );
    expect(container.querySelector(".game4-paid .hidden-value--compact")).toBeNull();
    expect(container.querySelector(".game4-legend")).toBeNull();
  });
});

describe("Game4Panel: a seat while the run goes on", () => {
  it("shows the seat its own pick, and only a hidden mark for the other submitted picks", () => {
    const { container } = render(
      <Game4Panel run={game4Run({ view: { kind: "player", seat: 1 }, rounds: SEAT_2_ROUNDS })} />,
    );
    // The seat is seat 2 (index 1): its own pick B is shown, and the picks of seats 1 and 3 are hidden.
    expect(seatEntries(container, "Submitted:")).toEqual(["S1 →", "S2 → B", "S3 →"]);
    expect(seatEntries(container, "Negotiating:")).toEqual(["S4", "S5"]);
    expect(container.querySelector(".game4-seats")?.textContent).not.toContain("A");
    expect(container.querySelector(".game4-seats")?.textContent).not.toContain("C");
    // The two picks the seat may not see are marked, and the legend says that the mark is hidden from this view.
    expect(container.querySelectorAll(".game4-seats .hidden-value--compact")).toHaveLength(2);
    expect(
      screen.getByText("A hidden mark stands for a value that this view may not see."),
    ).toBeTruthy();
    expect(container.querySelector('[aria-label="Round 3 reveal"]')).toBeNull();
  });

  it("hides the payment of the minus card from a seat that did not pay it", () => {
    const { container } = render(
      <Game4Panel
        run={game4Run({
          view: { kind: "player", seat: 1 },
          rounds: RESOLVED_FOR_SEAT_2,
          phase: ROUND_2_DONE_PHASE,
        })}
      />,
    );
    const paid = cardById(container, "D").querySelector(".game4-paid");
    expect(paid?.textContent).toBe("Pays the game: ");
    expect(paid?.querySelector(".hidden-value--compact")).not.toBeNull();
    expect(container.querySelector(".game4-legend")).not.toBeNull();
  });

  it("shows the payer the amount it pays, with no mark", () => {
    const { container } = render(
      <Game4Panel
        run={game4Run({
          view: { kind: "player", seat: 2 },
          rounds: RESOLVED_ROUNDS,
          phase: ROUND_2_DONE_PHASE,
        })}
      />,
    );
    const paid = cardById(container, "D").querySelector(".game4-paid");
    expect(paid?.textContent).toBe("Pays the game: $100.00");
    expect(paid?.querySelector(".hidden-value--compact")).toBeNull();
  });

  it("shows which seat picked which card once the round is resolved, with no mark on the picks", () => {
    const { container } = render(
      <Game4Panel
        run={game4Run({
          view: { kind: "player", seat: 1 },
          rounds: RESOLVED_FOR_SEAT_2,
          phase: ROUND_2_DONE_PHASE,
        })}
      />,
    );
    expect(container.querySelector(".game4-open")).toBeNull();
    expect(chipNames(cardById(container, "B"))).toEqual(["Seat 2 · Ben"]);
    expect(cardById(container, "B").querySelector(".game4-state")?.textContent).toBe(
      "Claimed by S2",
    );
  });
});

describe("Game4Panel: a clash and an unpicked card", () => {
  const run = () =>
    game4Run({
      view: { kind: "spectator" },
      rounds: [CLASH_ROUND_1],
      phase: ROUND_2_DONE_PHASE,
      log: CLASH_LOG,
    });

  it("names a clash with its pickers, and an unpicked card as unclaimed, with a pattern and words", () => {
    const { container } = render(<Game4Panel run={run()} />);
    expect(container.querySelectorAll(".game4-card--clash")).toHaveLength(2);
    expect(container.querySelectorAll(".game4-card--unclaimed")).toHaveLength(2);
    expect(container.querySelectorAll(".game4-card--claimed")).toHaveLength(1);
    const clash = cardById(container, "A");
    expect(clash.textContent).toContain("Clash: nobody gets it");
    expect(chipNames(clash)).toEqual(["Seat 1 · Ann", "Seat 2 · Ben"]);
    expect(cardById(container, "B").textContent).toContain("Unclaimed");
    expect(chipNames(cardById(container, "C"))).toEqual(["Seat 3 · Cid"]);
  });

  it("shows the table's round as the latest resolved round, and its ledger without a clean sweep", () => {
    const { container } = render(<Game4Panel run={run()} />);
    expect(container.querySelector(".game4-table-round")?.getAttribute("aria-label")).toBe(
      "Round 1 cards",
    );
    expect(cleanSweepCell(container, 1)).toBe("No");
    // A clash pill names the clash in words, and the tile names it in full.
    expect(
      Array.from(ledgerRow(container, 1).querySelectorAll(".game4-pill--clash")).map(
        (pill) => pill.lastElementChild?.textContent,
      ),
    ).toEqual(["Clash: nobody", "Clash: nobody"]);
    expect(ledgerRow(container, 2).textContent).toContain("Not started");
    expect(ledgerRow(container, 3).querySelector(".game4-empty")?.textContent).toBe("—");
  });

  it("plays the reveal of the clash round, with its outcome in words", () => {
    const { container } = render(<Game4Panel run={run()} />);
    const result = container.querySelector(".game4-draw .reveal-result");
    expect(result?.textContent).toContain("A ($250) clashes: nobody gets it.");
    expect(result?.textContent).toContain("B ($100) is unclaimed.");
    expect(result?.textContent).toContain("Not a clean sweep.");
  });
});

describe("Game4Panel: the medal market", () => {
  it("shows the medal market under the Game 4 panel once the market has started", () => {
    const { container } = render(
      <Game4Panel
        run={game4Run({
          view: { kind: "spectator" },
          rounds: RESOLVED_ROUNDS,
          phase: { game: "market", round: null, discussion: null },
          log: MARKET_LOG,
        })}
      />,
    );
    expect(screen.getByRole("heading", { name: "Pick a prize" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Medal market" })).toBeTruthy();
    expect(container.querySelectorAll(".market-line")).toHaveLength(4);
  });

  it("shows no medal market while the game is still before the market", () => {
    const { container } = render(
      <Game4Panel run={game4Run({ view: { kind: "spectator" }, rounds: ALL_ROUNDS })} />,
    );
    expect(container.querySelector(".market")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Medal market" })).toBeNull();
  });
});
