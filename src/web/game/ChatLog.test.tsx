import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HIDDEN_LABEL } from "../format.js";
import { entry, runOf, turn } from "./__fixtures__/runView.js";
import { ChatLog } from "./ChatLog.js";

afterEach(() => {
  cleanup();
});

/** The scroll region of the log. */
function scrollRegion(): HTMLElement {
  const region = document.querySelector<HTMLElement>(".chat-scroll");
  if (region === null) {
    throw new Error("The chat log has no scroll region.");
  }
  return region;
}

/** Gives the region the sizes that a browser would give it, and a scroll position that the test can move. */
function measure(
  region: HTMLElement,
  sizes: { scrollHeight: number; clientHeight: number; scrollTop: number },
) {
  Object.defineProperty(region, "scrollHeight", { value: sizes.scrollHeight, configurable: true });
  Object.defineProperty(region, "clientHeight", { value: sizes.clientHeight, configurable: true });
  Object.defineProperty(region, "scrollTop", {
    value: sizes.scrollTop,
    writable: true,
    configurable: true,
  });
}

const games = ["game1"] as const;

describe("ChatLog", () => {
  it("shows the gamemaster, the player messages and the submissions of the game", () => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "gm", text: "The prize is $300.00.", tag: "rules" }),
        entry(1, "game1", { type: "message", seat: 1, text: "Good luck." }),
        entry(2, "game1", { type: "submitted", seat: 1 }),
        entry(3, "game2", { type: "gm", text: "A later game.", tag: "rules" }),
      ],
    });
    render(<ChatLog run={run} games={games} />);

    expect(screen.getByText("Gamemaster").textContent).toBe("Gamemaster");
    expect(screen.getByText("The prize is $300.00.", { exact: false })).toBeTruthy();
    expect(screen.getByText("Good luck.")).toBeTruthy();
    expect(document.querySelector(".log-speaker .seat")?.textContent).toBe("Seat 2 · Ben");
    expect(screen.getByText(/submitted a choice/)).toBeTruthy();
    expect(screen.queryByText("A later game.", { exact: false })).toBeNull();
  });

  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])("shares columns with marks=%s and toggles=%s", (hasMarks, hasToggles) => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "gm", text: "Public.", tag: "phase" }),
        entry(
          1,
          "game1",
          { type: "message", seat: 2, text: "Output." },
          hasMarks ? { audience: { kind: "seats", seats: [2] } } : {},
        ),
      ],
      turns: [
        ...(hasToggles
          ? [turn({ index: 0, seat: 2, game: "game1", cursor: 1, reasoning: ["Inline."] })]
          : []),
        turn({ index: 1, seat: 3, game: "game1", cursor: 2, reasoning: ["Standalone."] }),
      ],
    });
    const style = document.createElement("style");
    style.textContent = readFileSync("src/web/styles/game.css", "utf8");
    document.head.append(style);
    try {
      render(<ChatLog run={run} games={games} />);
      const list = screen.getByRole("list");
      expect(list.classList.contains("chat-items--marks")).toBe(hasMarks);
      expect(getComputedStyle(list).gridTemplateColumns).toBe(
        `${hasMarks ? "auto " : ""}minmax(0px, 1fr) auto`,
      );
      for (const row of Array.from(list.children)) {
        expect(getComputedStyle(row).gridColumn).toBe("1 / -1");
        expect(getComputedStyle(row).gridTemplateColumns).toBe("subgrid");
      }
      const entries = list.querySelectorAll(".chat-entry");
      expect(entries).toHaveLength(2);
      expect(getComputedStyle(entries[0]!).gridColumn).toBe("-3 / -1");
      expect(getComputedStyle(entries[1]!).gridColumn).toBe(hasToggles ? "-3 / -2" : "-3 / -1");
      for (const entry of entries) {
        expect(getComputedStyle(entry).gridRow).toBe("1");
      }
      if (hasMarks) {
        expect(getComputedStyle(screen.getByRole("img", { name: HIDDEN_LABEL })).gridColumn).toBe(
          "1",
        );
      }
      if (hasToggles) {
        const toggle = screen.getByRole("button", { name: "Reasoning of Seat 3 · Cid" });
        const aside = toggle.closest(".chat-aside")!;
        expect(aside.previousElementSibling).toBe(entries[1]);
        expect(getComputedStyle(aside).gridColumn).toBe("-2");
        expect(getComputedStyle(aside).gridRow).toBe("1");
        fireEvent.click(toggle);
        expect(
          getComputedStyle(screen.getByText("Inline.").closest(".reasoning-inline")!).gridColumn,
        ).toBe("1 / -1");
      }
      expect(getComputedStyle(screen.getByText(/^Reasoning ·/).parentElement!).gridColumn).toBe(
        "1 / -1",
      );
    } finally {
      style.remove();
    }
  });

  it("collapses a long rules entry to its first sentence, with a disclosure for the full rules", () => {
    const rules =
      "Game 1: Prize draw, round 1 of 5. The prizes are $300.00, $400.00. Each player enters tickets.";
    const run = runOf({
      log: [
        entry(0, "game1", { type: "gm", text: rules, tag: "rules" }),
        entry(1, "game1", { type: "gm", text: "The draw starts. Good luck.", tag: "phase" }),
      ],
    });
    const { container } = render(<ChatLog run={run} games={games} />);

    const disclosure = container.querySelector("details.rules-full") as HTMLDetailsElement;
    expect(disclosure).toBeTruthy();
    expect(disclosure.open).toBe(false);
    expect(disclosure.querySelector("summary")?.textContent).toBe("Show the full rules");
    // The first sentence is shown; the rest is inside the disclosure.
    const line = container.querySelector(".log-rules > .log-text");
    expect(line?.textContent).toBe("Gamemaster Game 1: Prize draw, round 1 of 5.");
    expect(disclosure.textContent).toContain("The prizes are $300.00, $400.00.");

    fireEvent.click(disclosure.querySelector("summary") as HTMLElement);
    expect(disclosure.open).toBe(true);

    // Other gamemaster entries stay expanded, with no disclosure.
    expect(screen.getByText("The draw starts. Good luck.", { exact: false })).toBeTruthy();
    expect(container.querySelectorAll("details.rules-full")).toHaveLength(1);
  });

  it("shows money and medal transfers as ledger lines, with the amount right-aligned", () => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "money", from: 0, to: "game", amount: 12345, reason: "bank" }),
        entry(1, "game1", { type: "medals", from: "game", to: 2, count: 1, reason: "prize" }),
      ],
      turns: [turn({ index: 0, seat: 0, game: "game1", cursor: 0, reasoning: ["Banking."] })],
    });
    render(<ChatLog run={run} games={games} />);

    const amount = screen.getByText("$123.45");
    expect(amount.classList.contains("ledger-amount")).toBe(true);
    expect(amount.classList.contains("num")).toBe(true);
    expect(screen.getByText("1 medal")).toBeTruthy();
    const [money, medals] = screen.getAllByRole("listitem");
    expect(
      Array.from(money!.querySelector(".ledger")!.children, (cell) => cell.textContent),
    ).toEqual(["Seat 1 · Ann", "$123.45", "The game"]);
    expect(medals!.querySelector(".ledger")?.children).toHaveLength(3);
    const moneyAside = money!.querySelector(".chat-entry + .chat-aside");
    expect(moneyAside?.children[0]).toBe(
      within(money!).getByText("banked", { selector: ".log-label" }),
    );
    expect(moneyAside?.children[1]).toBe(
      within(money!).getByRole("button", { name: "Reasoning of Seat 1 · Ann" }),
    );
    expect(medals!.querySelector(".chat-entry + .chat-aside > .log-label")?.textContent).toBe(
      "prize",
    );
    // The game receives the money and is the source of the medal.
    expect(screen.getAllByText("The game")).toHaveLength(2);
  });

  it("marks a private entry with the hidden treatment to the spectator, and as private to a seat", () => {
    const log = [
      entry(
        0,
        "game1",
        { type: "choice", seat: 0, choice: { kind: "tickets", tickets: 7 } },
        {
          audience: { kind: "seats", seats: [0] },
        },
      ),
    ];
    const { unmount } = render(<ChatLog run={runOf({ log })} games={games} />);
    expect(screen.getByRole("img", { name: HIDDEN_LABEL })).toBeTruthy();
    expect(screen.getByText(/chose 7 tickets/)).toBeTruthy();
    unmount();

    render(<ChatLog run={runOf({ log, view: { kind: "player", seat: 0 } })} games={games} />);
    expect(screen.queryByRole("img", { name: HIDDEN_LABEL })).toBeNull();
    expect(screen.queryByText(HIDDEN_LABEL)).toBeNull();
    // A seat's own entry that is not a gamemaster line says that only the seat sees it.
    expect(screen.getByText("Only you see this")).toBeTruthy();
    expect(screen.queryByText("To you")).toBeNull();
    expect(screen.queryByText(/^Private/)).toBeNull();
  });

  it("puts the compact mark first in its entry, on the line of the seat label, and lets it take the focus", () => {
    const log = [
      entry(
        0,
        "game1",
        { type: "message", seat: 1, text: "Only for us." },
        { audience: { kind: "seats", seats: [1] } },
      ),
    ];
    render(<ChatLog run={runOf({ log })} games={games} />);

    const row = document.querySelector<HTMLElement>(".chat-item--marked");
    expect(row).toBeTruthy();
    const mark = row?.firstElementChild as HTMLElement;
    expect(mark.classList.contains("hidden-value--compact")).toBe(true);
    expect(mark.tabIndex).toBe(0);
    // The mark is in its own column, and the entry, with the seat label, is the next one on the same row.
    expect(mark.nextElementSibling?.classList.contains("chat-entry")).toBe(true);
    expect(row?.querySelector(".chat-entry .seat")?.textContent).toBe("Seat 2 · Ben");
  });

  it("explains the mark in one legend line above the log, only when the chat shows a mark", () => {
    const log = [
      entry(
        0,
        "game1",
        { type: "choice", seat: 0, choice: { kind: "tickets", tickets: 7 } },
        { audience: { kind: "seats", seats: [0] } },
      ),
    ];
    const { unmount } = render(<ChatLog run={runOf({ log })} games={games} />);
    const legend = document.querySelector(".chat-head .chat-legend");
    expect(legend).toBeTruthy();
    expect(legend?.querySelector(".hidden-value")).toBeTruthy();
    expect(within(legend as HTMLElement).getByText(HIDDEN_LABEL)).toBeTruthy();
    // The legend sits above the log, and the log follows it.
    expect(document.querySelector(".chat-head")?.nextElementSibling?.className).toBe("chat-scroll");
    unmount();

    // A player sees the same entry as a text label, not a mark, so there is no legend.
    render(<ChatLog run={runOf({ log, view: { kind: "player", seat: 0 } })} games={games} />);
    expect(document.querySelector(".chat-legend")).toBeNull();
  });

  it("keeps a standalone disclosure when the turn has no output line", () => {
    const run = runOf({
      log: [entry(0, "game1", { type: "gm", text: "Round 1.", tag: "phase" })],
      turns: [turn({ index: 0, seat: 2, game: "game1", cursor: 0, reasoning: ["Hmm."] })],
    });
    const { container } = render(<ChatLog run={run} games={games} />);
    const block = container.querySelector("details.reasoning") as HTMLDetailsElement;
    expect(block.open).toBe(false);
    expect(block.querySelector("summary")?.textContent).toBe(
      "Reasoning · Seat 3 · Cid · attempt 1",
    );
    fireEvent.click(block.querySelector("summary") as HTMLElement);
    expect(block.open).toBe(true);
    expect(block.querySelector("pre")?.textContent).toBe("Hmm.");
    expect(screen.queryByText("opens the model's reasoning for that line.")).toBeNull();
  });

  it("opens and closes inline attempts via a focusable native button in the aside", () => {
    const run = runOf({
      log: [
        entry(
          0,
          "game1",
          { type: "message", seat: 2, text: "Let me see." },
          {
            audience: { kind: "seats", seats: [2] },
          },
        ),
      ],
      turns: [
        turn({
          index: 0,
          seat: 2,
          game: "game1",
          cursor: 0,
          reasoning: ["Weighing the odds.", "Trying again."],
          failures: ["invalid"],
        }),
      ],
    });
    render(<ChatLog run={run} games={games} />);
    const row = screen.getByRole("listitem");
    const name = "Reasoning of Seat 3 · Cid";
    const toggle = within(row).getByRole("button", { name });
    expect(toggle).toBeInstanceOf(HTMLButtonElement);
    expect(toggle.getAttribute("type")).toBe("button");
    expect(toggle.getAttribute("title")).toBe(name);
    expect(row.children[0]?.getAttribute("aria-label")).toBe(HIDDEN_LABEL);
    expect(row.children[1]?.textContent).toContain("Let me see.");
    expect(row.children[2]).toBe(toggle.closest(".chat-aside"));
    expect(toggle.textContent).toBe("Reasoning ▸");
    expect(toggle.classList.contains("log-label")).toBe(true);
    expect(document.querySelector(".chat-legend .log-label")?.textContent).toBe(toggle.textContent);
    const panel = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(panel?.parentElement).toBe(row);
    expect(panel?.hidden).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getAllByText("opens the model's reasoning for that line.")).toHaveLength(1);

    toggle.focus();
    expect(document.activeElement).toBe(toggle);
    // jsdom does not synthesize the native click from Enter/Space. detail: 0 models keyboard activation.
    fireEvent.click(toggle, { detail: 0 });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel?.hidden).toBe(false);
    expect(within(row).getByText("Attempt 1 · rejected")).toBeTruthy();
    expect(within(row).getByText("Attempt 2")).toBeTruthy();
    expect(within(row).getByText("Weighing the odds.")).toBeTruthy();
    expect(within(row).getByText("Trying again.")).toBeTruthy();
    fireEvent.click(toggle, { detail: 0 });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(panel?.hidden).toBe(true);
  });

  it("explains the toggle in the player view and omits the label for a single attempt", () => {
    const run = runOf({
      view: { kind: "player", seat: 2 },
      log: [entry(0, "game1", { type: "submitted", seat: 2 })],
      turns: [turn({ index: 0, seat: 2, game: "game1", cursor: 0, reasoning: ["Thinking"] })],
    });
    render(<ChatLog run={run} games={games} />);
    expect(screen.getAllByText("opens the model's reasoning for that line.")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Reasoning of Seat 3 · Cid" }));
    expect(screen.getByText("Thinking")).toBeTruthy();
    expect(screen.queryByText(/^Attempt /)).toBeNull();
  });

  it("names the scroll region of the log with the heading, as a log that can take the focus", () => {
    render(<ChatLog run={runOf()} games={games} />);
    const region = screen.getByRole("log", { name: "Chat and reasoning" });
    expect(region.classList.contains("chat-scroll")).toBe(true);
    expect(region.getAttribute("tabindex")).toBe("0");
  });

  it("says nothing has happened in a game without entries", () => {
    render(<ChatLog run={runOf()} games={games} />);
    expect(screen.getByText("Nothing has been said or done in this game yet.")).toBeTruthy();
  });

  it("keeps the newest entry in view, and offers to jump back once the user scrolls up", () => {
    const run = runOf({
      log: [entry(0, "game1", { type: "message", seat: 0, text: "First." })],
    });
    const { rerender } = render(<ChatLog run={run} games={games} />);
    const region = scrollRegion();
    measure(region, { scrollHeight: 1000, clientHeight: 300, scrollTop: 700 });

    // At the end of the log, a new entry brings the newest one into view.
    rerender(
      <ChatLog
        run={runOf({
          log: [...run.game.log, entry(1, "game1", { type: "message", seat: 1, text: "Second." })],
        })}
        games={games}
      />,
    );
    expect(region.scrollTop).toBe(1000);
    expect(screen.queryByRole("button", { name: "Jump to latest" })).toBeNull();

    // The user scrolls up: the list stays where it is, and the control appears.
    measure(region, { scrollHeight: 1000, clientHeight: 300, scrollTop: 200 });
    fireEvent.scroll(region);
    expect(screen.getByRole("button", { name: "Jump to latest" })).toBeTruthy();

    rerender(
      <ChatLog
        run={runOf({
          log: [...run.game.log, entry(2, "game1", { type: "message", seat: 2, text: "Third." })],
        })}
        games={games}
      />,
    );
    expect(region.scrollTop).toBe(200);

    fireEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
    expect(region.scrollTop).toBe(1000);
    expect(screen.queryByRole("button", { name: "Jump to latest" })).toBeNull();
  });
});

describe("ChatLog: the recipients of a gamemaster entry", () => {
  const boxEmpty = "Your box is empty. You did not win round 1.";

  /** The text of the first gamemaster line of the log. */
  function gamemasterLine(container: HTMLElement): HTMLElement {
    const line = container.querySelector<HTMLElement>(".chat-entry .log-text");
    if (line === null) {
      throw new Error("The log has no gamemaster line.");
    }
    return line;
  }

  it("names the seat of a private gamemaster entry after the label, in the seat colour, to the spectator", () => {
    const run = runOf({
      log: [
        entry(
          0,
          "game1",
          { type: "gm", text: boxEmpty, tag: "result" },
          { audience: { kind: "seats", seats: [1] } },
        ),
      ],
    });
    const { container } = render(<ChatLog run={run} games={games} />);

    const line = gamemasterLine(container);
    expect(line.textContent).toBe(`Gamemaster to Seat 2 · Ben ${boxEmpty}`);
    const seat = line.querySelector<HTMLElement>(".seat");
    expect(seat?.textContent).toBe("Seat 2 · Ben");
    expect(seat?.style.getPropertyValue("--seat-color")).toBe("var(--seat-2)");
    // The entry keeps the hidden mark that the spectator sees for every private entry.
    expect(screen.getByRole("img", { name: HIDDEN_LABEL })).toBeTruthy();
  });

  it("lists every recipient of a gamemaster entry, separated by commas", () => {
    const run = runOf({
      log: [
        entry(
          0,
          "game1",
          { type: "gm", text: boxEmpty, tag: "result" },
          { audience: { kind: "seats", seats: [1, 3] } },
        ),
      ],
    });
    const { container } = render(<ChatLog run={run} games={games} />);

    expect(gamemasterLine(container).textContent).toBe(
      `Gamemaster to Seat 2 · Ben, Seat 4 · Dee ${boxEmpty}`,
    );
  });

  it("names the recipients of a rules entry too, with the rules in the disclosure", () => {
    const run = runOf({
      log: [
        entry(
          0,
          "game1",
          { type: "gm", text: "First sentence. The rest of the rules.", tag: "rules" },
          { audience: { kind: "seats", seats: [2] } },
        ),
      ],
    });
    const { container } = render(<ChatLog run={run} games={games} />);

    expect(gamemasterLine(container).textContent).toBe(
      "Gamemaster to Seat 3 · Cid First sentence.",
    );
    expect(container.querySelector("details.rules-full")?.textContent).toContain(
      "The rest of the rules.",
    );
  });

  it("shows the recipients to a viewer of a finished run, who sees every entry", () => {
    const run = runOf({
      finished: true,
      view: { kind: "player", seat: 0 },
      log: [
        entry(
          0,
          "game1",
          { type: "gm", text: boxEmpty, tag: "result" },
          { audience: { kind: "seats", seats: [1] } },
        ),
      ],
    });
    const { container } = render(<ChatLog run={run} games={games} />);

    expect(gamemasterLine(container).textContent).toBe(`Gamemaster to Seat 2 · Ben ${boxEmpty}`);
    // The recipients are the only label, so the Private label does not repeat them.
    expect(screen.queryByText(/^Private/)).toBeNull();
  });

  it("keeps the Private label with the names of a finished run's private entry that is not a gamemaster line", () => {
    const run = runOf({
      finished: true,
      view: { kind: "player", seat: 0 },
      log: [
        entry(
          0,
          "game1",
          { type: "choice", seat: 1, choice: { kind: "tickets", tickets: 4 } },
          { audience: { kind: "seats", seats: [1] } },
        ),
      ],
    });
    render(<ChatLog run={run} games={games} />);

    expect(screen.getByText("Private · Seat 2 · Ben")).toBeTruthy();
  });

  it("says to you after the gamemaster label of a seat's own entry while the run goes on, and names no recipients", () => {
    const run = runOf({
      view: { kind: "player", seat: 1 },
      log: [
        entry(
          0,
          "game1",
          { type: "gm", text: boxEmpty, tag: "result" },
          { audience: { kind: "seats", seats: [1] } },
        ),
      ],
    });
    const { container } = render(<ChatLog run={run} games={games} />);

    expect(gamemasterLine(container).textContent).toBe(`Gamemaster to you ${boxEmpty}`);
    expect(screen.queryByText(/^Private/)).toBeNull();
    expect(screen.queryByText(/Seat 2 · Ben/)).toBeNull();
  });

  it("names the other recipients after to you, for a seat that shares a gamemaster entry while the run goes on", () => {
    const run = runOf({
      view: { kind: "player", seat: 1 },
      log: [
        entry(
          0,
          "game1",
          { type: "gm", text: boxEmpty, tag: "result" },
          { audience: { kind: "seats", seats: [1, 3] } },
        ),
      ],
    });
    const { container } = render(<ChatLog run={run} games={games} />);

    expect(gamemasterLine(container).textContent).toBe(
      `Gamemaster to you, Seat 4 · Dee ${boxEmpty}`,
    );
    expect(screen.queryByText(/^Private/)).toBeNull();
  });

  it("labels a seat's own entry that is not a gamemaster line as only the seat sees it, without to you", () => {
    const run = runOf({
      view: { kind: "player", seat: 1 },
      log: [
        entry(
          0,
          "game1",
          { type: "choice", seat: 1, choice: { kind: "tickets", tickets: 4 } },
          { audience: { kind: "seats", seats: [1] } },
        ),
      ],
    });
    const { container } = render(<ChatLog run={run} games={games} />);

    expect(screen.getByText("Only you see this")).toBeTruthy();
    expect(container.textContent).not.toContain("to you");
  });

  it("names the other seats that share a seat's private entry that is not a gamemaster line", () => {
    const run = runOf({
      view: { kind: "player", seat: 1 },
      log: [
        entry(
          0,
          "game1",
          { type: "message", seat: 3, text: "Let us split it." },
          { audience: { kind: "seats", seats: [1, 3] } },
        ),
      ],
    });
    render(<ChatLog run={run} games={games} />);

    expect(screen.getByText("Only you and Seat 4 · Dee see this")).toBeTruthy();
    expect(screen.queryByText("Only you see this")).toBeNull();
  });

  it("adds no recipients to a public gamemaster entry", () => {
    const run = runOf({
      log: [entry(0, "game1", { type: "gm", text: "The draw starts.", tag: "phase" })],
    });
    const { container } = render(<ChatLog run={run} games={games} />);

    expect(gamemasterLine(container).textContent).toBe("Gamemaster The draw starts.");
  });
});
