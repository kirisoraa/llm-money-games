import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { engineRequest } from "./__fixtures__/engineRequests.js";
import { entry, humanPlayer, llmPlayer, NAMES, runOf, turn } from "./__fixtures__/runView.js";
import { GameLayout } from "./GameLayout.js";

afterEach(() => {
  cleanup();
});

/** The players of a run: the seat of the request is a person's when `person` is set, and the other seats are models. */
function playersSeating(seat: number, person: boolean) {
  return NAMES.map((name, index) =>
    person && index === seat ? humanPlayer(name) : llmPlayer(name),
  );
}

describe("GameLayout", () => {
  it("asks for a run when none is open", () => {
    render(<GameLayout tab="game1" run={null} />);
    expect(
      screen.getByText("No run is open. Open a run in the Setup tab to see this game."),
    ).toBeTruthy();
    expect(document.querySelector(".game-visual")).toBeNull();
  });

  it("says the run is loading while the selected run loads, in plain text, and not that no run is open", () => {
    render(<GameLayout tab="game1" run={null} loading />);
    expect(
      screen.getByText("The run is loading. The game appears here once it has loaded."),
    ).toBeTruthy();
    // The app's notice is the one live region of the load, so the game tab adds no role.
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/No run is open/)).toBeNull();
  });

  it("shows the error state when the selected run fails to load, with the message and no second alert", () => {
    const { container } = render(
      <GameLayout tab="game1" run={null} error='Run "abc" does not exist.' />,
    );
    expect(screen.getByRole("heading", { name: "The run could not be loaded" })).toBeTruthy();
    expect(screen.getByText('Run "abc" does not exist.')).toBeTruthy();
    expect(screen.queryByText(/No run is open/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(container.querySelector(".game-visual")).toBeNull();
  });

  it("keeps the shown run while a new view loads, and does not show the load state", () => {
    render(<GameLayout tab="game1" run={runOf()} loading error={null} />);
    expect(screen.getByRole("heading", { name: "Scoreboard" })).toBeTruthy();
    expect(screen.queryByText(/The run is loading/)).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says a game has not started, with an empty visualisation slot, when the run has not reached it", () => {
    const { container } = render(<GameLayout tab="game3" run={runOf()} />);
    expect(screen.getByText("This game has not started yet.")).toBeTruthy();
    const slot = container.querySelector(".game-visual");
    expect(slot).toBeTruthy();
    expect(slot?.childNodes).toHaveLength(0);
    expect(screen.getByText("Nothing has been said or done in this game yet.")).toBeTruthy();
  });

  it("puts the game's own view in the visualisation slot, and leaves the slot empty without one", () => {
    const { container, rerender } = render(
      <GameLayout tab="game1" run={runOf()} visual={<p>The draw view</p>} />,
    );
    expect(container.querySelector(".game-visual")?.textContent).toBe("The draw view");
    rerender(<GameLayout tab="game1" run={runOf()} />);
    expect(container.querySelector(".game-visual")?.childNodes).toHaveLength(0);
  });

  it("places the top band, the visualisation and the side as the three areas of the game grid, in that order", () => {
    const { container } = render(<GameLayout tab="game1" run={runOf()} />);
    const areas = Array.from(container.querySelector(".game")?.children ?? []).map(
      (child) => child.className,
    );
    // The stylesheet names these three areas (game.css); the order is the order of the stacked layout.
    expect(areas).toEqual(["game-top", "game-main", "game-side"]);
  });

  it("places the final results in the top band under the scoreboard, and not in the visualisation slot", () => {
    const { container } = render(
      <GameLayout
        tab="game5"
        run={runOf({ status: "finished" })}
        visual={<p>The ultimatum view</p>}
        results={<p>The final results</p>}
      />,
    );
    const top = container.querySelector(".game-top");
    expect(top?.lastElementChild?.textContent).toBe("The final results");
    expect(top?.lastElementChild?.previousElementSibling?.querySelector("h2")?.textContent).toBe(
      "Scoreboard",
    );
    expect(container.querySelector(".game-visual")?.textContent).toBe("The ultimatum view");
  });

  it("shows no results before the run has finished", () => {
    const { container } = render(<GameLayout tab="game5" run={runOf()} />);
    expect(
      container.querySelector(".game-top")?.lastElementChild?.querySelector("h2")?.textContent,
    ).toBe("Scoreboard");
  });

  it("says a game has not started when the run is idle, and where to start the run", () => {
    render(<GameLayout tab="game1" run={runOf({ status: "idle" })} />);
    expect(
      screen.getByText(/This game has not started yet\. Start the run in the Setup tab\./),
    ).toBeTruthy();
  });

  it("shows the phase, the scoreboard, the controls and the chat of a started game, with no notice", () => {
    const run = runOf({
      log: [entry(0, "game1", { type: "gm", text: "The draw starts.", tag: "phase" })],
      turns: [turn({ index: 0, seat: 0, game: "game1", cursor: 0, reasoning: ["Some thoughts."] })],
    });
    const { container } = render(<GameLayout tab="game1" run={run} />);

    expect(screen.queryByText("This game has not started yet.")).toBeNull();
    expect(screen.getByRole("heading", { name: "Scoreboard" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Chat and reasoning" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    expect(screen.getByText("The draw starts.", { exact: false })).toBeTruthy();
    expect(container.querySelector("details.reasoning")).toBeTruthy();
    expect(container.querySelector(".game-visual")).toBeTruthy();
  });

  it("uses the market's entries in the Game 4 tab", () => {
    const run = runOf({
      phase: { game: "market", round: null, discussion: null },
      log: [entry(0, "market", { type: "gm", text: "The market opens.", tag: "phase" })],
    });
    render(<GameLayout tab="game4" run={run} />);
    expect(screen.getByText("The market opens.", { exact: false })).toBeTruthy();
    expect(screen.queryByText("This game has not started yet.")).toBeNull();
  });

  it("shows a person's reply form directly under the phase banner, in the tab of its game only", () => {
    const { request: pending } = engineRequest("pre-choice");
    const run = runOf({
      status: "waiting-human",
      pending,
      activeSeat: pending.seat,
      players: playersSeating(pending.seat, true),
    });
    const { container, unmount } = render(<GameLayout tab="game1" run={run} />);
    const form = container.querySelector("form.human-turn-form");
    expect(form).toBeTruthy();
    // The form sits directly under the phase banner, before the controls and the scoreboard.
    const top = container.querySelector(".game-top");
    expect(Array.from(top?.children ?? []).map((child) => child.className)).toEqual([
      "phase-banner",
      "game-section human-turn",
      "run-controls",
      "game-section",
    ]);
    expect(container.querySelector(".game-visual")?.childNodes).toHaveLength(0);
    unmount();

    const other = render(<GameLayout tab="game3" run={run} />);
    expect(other.container.querySelector("form.human-turn-form")).toBeNull();
    other.unmount();
  });

  it("does not show the reply form for a request of a model seat", () => {
    const { request: pending } = engineRequest("pre-choice");
    const { container } = render(
      <GameLayout
        tab="game1"
        run={runOf({
          status: "running",
          pending,
          activeSeat: pending.seat,
          players: playersSeating(pending.seat, false),
        })}
      />,
    );
    expect(container.querySelector("form.human-turn-form")).toBeNull();
    expect(container.querySelector(".game-visual")?.childNodes).toHaveLength(0);
  });
});
