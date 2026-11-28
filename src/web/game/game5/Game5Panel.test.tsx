import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ACCEPTED_RECORD,
  CAR_RECORD,
  HOLDER,
  LAST_REJECTED_RECORD,
  REJECTED_THEN_NEGOTIATING_RECORD,
  VOTE_OPEN_RECORD,
  game5Run,
  holderRecord,
  negotiationPhase,
  votePhase,
  voterRecord,
} from "./__fixtures__/ultimatum.js";
import { Game5Panel } from "./Game5Panel.js";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

const SPECTATOR_LEGEND = "This mark stands for a value that the players may not see.";
const PLAYER_LEGEND = "A hidden mark stands for a value that this view may not see.";

/** The split of the latest binding proposal: the text of each seat's amount, where the view shows one. */
function proposalAmounts(container: HTMLElement): string[] {
  const section = container.querySelector<HTMLElement>('section[aria-label="Binding proposal 1"]');
  return Array.from(section?.querySelectorAll(".game5-split-amount") ?? []).map(
    (item) => item.textContent ?? "",
  );
}

/** The number of hidden marks in the panel's values, which leaves out the legend's own mark. */
function hiddenMarks(container: HTMLElement): number {
  return Array.from(container.querySelectorAll(".hidden-value--compact")).filter(
    (mark) => mark.closest(".game5-legend") === null,
  ).length;
}

describe("Game5Panel: the spectator", () => {
  it("shows nothing before Game 5 starts", () => {
    const { container } = render(<Game5Panel run={game5Run(null, { phase: votePhase() })} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows the briefcase, its holder, the attempt out of three, and the turns left", () => {
    const { container } = render(<Game5Panel run={game5Run(VOTE_OPEN_RECORD)} />);
    expect(screen.getByRole("heading", { name: "The ultimatum" })).toBeTruthy();
    expect(container.textContent).toContain("$5,000.00");
    expect(container.textContent).toContain("1 of 3");
    expect(container.textContent).toContain("Turns left");
    expect(container.textContent).toContain("8");
    // The holder's chip names the seat in full, with the seat's number.
    expect(
      container.querySelector<HTMLElement>(".game5-holder .game5-chip")?.getAttribute("aria-label"),
    ).toBe("Seat 3 · Cid");
  });

  it("shows every amount of the proposal, each with the mark, and the votes", () => {
    const { container } = render(<Game5Panel run={game5Run(VOTE_OPEN_RECORD)} />);
    expect(proposalAmounts(container)).toEqual([
      "$1,000.00",
      "$1,000.00",
      "$2,000.00",
      "$500.00",
      "$500.00",
    ]);
    // Five marked amounts, and the three votes that are cast. The vote not yet cast has no mark.
    expect(hiddenMarks(container)).toBe(8);
    expect(container.querySelector('ul[aria-label="Votes"]')).not.toBeNull();
    expect(container.textContent).toContain("No vote yet");
  });

  it("shows the spectator legend, and the public draft split without a mark", () => {
    const { container } = render(<Game5Panel run={game5Run(VOTE_OPEN_RECORD)} />);
    expect(screen.getByText(SPECTATOR_LEGEND)).toBeTruthy();
    const draft = container.querySelector<HTMLElement>('section[aria-label="Draft split"]');
    expect(draft?.querySelectorAll(".hidden-value--compact").length).toBe(0);
    expect(draft?.textContent).toContain("$1,500.00");
  });
});

describe("Game5Panel: the holder", () => {
  it("shows the whole split without a mark, and no votes", () => {
    const run = game5Run(holderRecord(VOTE_OPEN_RECORD), {
      view: { kind: "player", seat: HOLDER },
    });
    const { container } = render(<Game5Panel run={run} />);
    expect(proposalAmounts(container)).toEqual([
      "$1,000.00",
      "$1,000.00",
      "$2,000.00",
      "$500.00",
      "$500.00",
    ]);
    expect(hiddenMarks(container)).toBe(0);
    expect(container.querySelector('ul[aria-label="Votes"]')).toBeNull();
    expect(screen.queryByText(PLAYER_LEGEND)).toBeNull();
    expect(screen.queryByText(SPECTATOR_LEGEND)).toBeNull();
  });

  it("shows no turns left of the vote, which the holder does not take part in", () => {
    const run = game5Run(holderRecord(VOTE_OPEN_RECORD), {
      view: { kind: "player", seat: HOLDER },
      phase: votePhase(2, 10),
    });
    const { container } = render(<Game5Panel run={run} />);
    expect(container.textContent).not.toContain("Turns left");
  });
});

describe("Game5Panel: a voter", () => {
  it("shows only its own amount, with the hidden mark for each other seat", () => {
    const run = game5Run(voterRecord(VOTE_OPEN_RECORD, 0), {
      view: { kind: "player", seat: 0 },
    });
    const { container } = render(<Game5Panel run={run} />);
    const section = container.querySelector<HTMLElement>(
      'section[aria-label="Binding proposal 1"]',
    );
    expect(section?.querySelectorAll(".game5-split-amount")).toHaveLength(5);
    expect(proposalAmounts(container)[0]).toBe("$1,000.00");
    expect(hiddenMarks(container)).toBe(4);
    expect(screen.getByText(PLAYER_LEGEND)).toBeTruthy();
  });

  it("shows no vote and no other seat's vote while the run goes on", () => {
    const run = game5Run(voterRecord(VOTE_OPEN_RECORD, 0), {
      view: { kind: "player", seat: 0 },
    });
    const { container } = render(<Game5Panel run={run} />);
    expect(container.querySelector('ul[aria-label="Votes"]')).toBeNull();
    expect(container.textContent).not.toContain("Accept");
    expect(container.textContent).not.toContain("Reject");
  });
});

describe("Game5Panel: the outcome", () => {
  it("plays the car as a clear 'took the car' result", () => {
    const { container } = render(<Game5Panel run={game5Run(CAR_RECORD, { phase: votePhase() })} />);
    const outcome = container.querySelector<HTMLElement>('section[aria-label="Game 5 outcome"]');
    expect(outcome?.textContent).toContain("Cid took the car");
    expect(outcome?.textContent).toContain("$5,000.00");
    expect(container.textContent).toContain(
      "The holder took the car, so no binding proposal was made.",
    );
    expect(container.textContent).not.toContain("No binding proposal yet.");
  });

  it("names an accepted proposal, and a last rejection with the end of the game", () => {
    const { container, unmount } = render(<Game5Panel run={game5Run(ACCEPTED_RECORD)} />);
    expect(container.querySelector('section[aria-label="Game 5 outcome"]')?.textContent).toContain(
      "is accepted",
    );
    unmount();
    const rejected = render(<Game5Panel run={game5Run(LAST_REJECTED_RECORD)} />);
    expect(
      rejected.container.querySelector('section[aria-label="Game 5 outcome"]')?.textContent,
    ).toContain("No proposals remain");
  });

  it("names the new negotiation after a rejection, and shows the open attempt", () => {
    const { container } = render(
      <Game5Panel run={game5Run(REJECTED_THEN_NEGOTIATING_RECORD, { phase: votePhase() })} />,
    );
    expect(container.querySelector('section[aria-label="Game 5 outcome"]')?.textContent).toContain(
      "A new negotiation starts",
    );
    expect(container.textContent).toContain("2 of 3");
  });
});

describe("Game5Panel: the line of the open vote", () => {
  const SPECTATOR_LINE = "The four other players are voting on binding proposal 1 of 3.";
  const VOTER_LINE = "You and the three other voters are voting on binding proposal 1 of 3.";

  it("reads the four other players for the spectator", () => {
    const { container } = render(<Game5Panel run={game5Run(VOTE_OPEN_RECORD)} />);
    expect(container.querySelector(".game5-status")?.textContent).toBe(SPECTATOR_LINE);
  });

  it("reads the four other players for the holder, who does not vote", () => {
    const run = game5Run(holderRecord(VOTE_OPEN_RECORD), {
      view: { kind: "player", seat: HOLDER },
    });
    const { container } = render(<Game5Panel run={run} />);
    expect(container.textContent).toContain(SPECTATOR_LINE);
    expect(container.textContent).not.toContain("You and the three other voters");
  });

  it("reads 'You and the three other voters' for a voter", () => {
    const run = game5Run(voterRecord(VOTE_OPEN_RECORD, 0), {
      view: { kind: "player", seat: 0 },
    });
    const { container } = render(<Game5Panel run={run} />);
    expect(container.textContent).toContain(VOTER_LINE);
    expect(container.textContent).not.toContain("The four other players are voting");
  });

  it("names no vote line while the negotiation is open", () => {
    const run = game5Run(REJECTED_THEN_NEGOTIATING_RECORD, {
      view: { kind: "player", seat: 0 },
      phase: negotiationPhase(),
    });
    const { container } = render(<Game5Panel run={run} />);
    expect(container.textContent).not.toContain("voting on binding proposal");
    expect(container.textContent).toContain("Attempt 2 of 3 is in negotiation.");
  });
});
