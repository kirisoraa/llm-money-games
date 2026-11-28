import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunView } from "../../run/projection.js";
import { discussion, runOf } from "./__fixtures__/runView.js";
import { PhaseBanner } from "./PhaseBanner.js";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-31T15:00:00.000Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("PhaseBanner", () => {
  it("shows the game, the round, the discussion and the turns used out of the limit", () => {
    render(
      <PhaseBanner
        run={runOf({
          phase: {
            game: "game3",
            round: 2,
            discussion: discussion({ kind: "post-round", turnsUsed: 4, turnLimit: 10 }),
          },
        })}
      />,
    );

    expect(screen.getByRole("heading", { name: "Game 3 · Magic Money Machine" })).toBeTruthy();
    expect(screen.getByText("Round 2")).toBeTruthy();
    expect(screen.getByText("Discussion after the round")).toBeTruthy();
    expect(screen.getByText("4 of 10")).toBeTruthy();
  });

  it("says when a discussion has no turn limit", () => {
    render(
      <PhaseBanner
        run={runOf({
          phase: { game: "game1", round: 1, discussion: discussion({ turnLimit: null }) },
        })}
      />,
    );
    expect(screen.getByText("0 of no limit")).toBeTruthy();
  });

  it("shows the speaker in large type, with the time since the last update while a model thinks", () => {
    render(
      <PhaseBanner
        run={runOf({
          status: "running",
          activeSeat: 1,
          updatedAt: "2026-01-31T14:58:30.000Z",
        })}
      />,
    );

    expect(screen.getByText(/is thinking/)).toBeTruthy();
    // The last update was 90 seconds ago.
    expect(screen.getByText("1:30")).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText("1:33")).toBeTruthy();
  });

  it("says a person is waited for, and does not show a time for that", () => {
    render(<PhaseBanner run={runOf({ status: "waiting-human", activeSeat: 3 })} />);
    expect(screen.getByText(/· Dee is waiting for a person\./)).toBeTruthy();
    expect(document.querySelector(".elapsed")).toBeNull();
  });

  it("shows a person's seat as a model's seat is shown when the run is not waiting for a person", () => {
    const { rerender } = render(<PhaseBanner run={runOf({ status: "paused", activeSeat: 3 })} />);
    expect(screen.queryByText(/is waiting for a person/)).toBeNull();
    expect(screen.getByText(/· Dee is up/)).toBeTruthy();

    rerender(<PhaseBanner run={runOf({ status: "running", activeSeat: 3 })} />);
    expect(screen.queryByText(/is waiting for a person/)).toBeNull();
    expect(screen.getByText(/· Dee is thinking/)).toBeTruthy();
  });

  it("says an idle run has not started, even though the first seat is the one to speak", () => {
    render(<PhaseBanner run={runOf({ status: "idle", activeSeat: 0 })} />);
    expect(screen.getByText("The run has not started.")).toBeTruthy();
    expect(screen.queryByText(/is up/)).toBeNull();
  });

  it("says nobody is asked to speak, and that the run has finished", () => {
    const { rerender } = render(
      <PhaseBanner run={runOf({ status: "paused", activeSeat: null })} />,
    );
    expect(screen.getByText("Nobody is asked to speak.")).toBeTruthy();

    rerender(
      <PhaseBanner
        run={runOf({
          status: "finished",
          finished: true,
          phase: { game: "final", round: null, discussion: null },
        })}
      />,
    );
    expect(screen.getByText("The run has finished.")).toBeTruthy();
    expect(screen.getByText("No discussion is open")).toBeTruthy();
  });

  it("hides the turns and the speaker from a viewer outside the vote, and says the other players are voting", () => {
    const { container } = render(
      <PhaseBanner
        run={runOf({
          view: { kind: "player", seat: 2 },
          status: "running",
          activeSeat: 3,
          updatedAt: "2026-01-31T14:58:30.000Z",
          phase: {
            game: "game5",
            round: null,
            discussion: discussion({
              kind: "vote",
              participants: [0, 1, 3, 4],
              deciders: [0, 1, 3, 4],
              turnsUsed: 2,
              turnLimit: 10,
            }),
          },
        })}
      />,
    );

    expect(screen.getByText("The other players are voting.")).toBeTruthy();
    expect(screen.getByText("Vote on the split")).toBeTruthy();
    expect(screen.queryByText("Turns used")).toBeNull();
    expect(screen.queryByText(/2 of 10/)).toBeNull();
    expect(screen.queryByText(/Dee/)).toBeNull();
    expect(screen.queryByText(/is thinking/)).toBeNull();
    expect(container.querySelector(".elapsed")).toBeNull();
  });

  it("hides the speaker of a vote even when a person is waited for", () => {
    const { container } = render(
      <PhaseBanner
        run={runOf({
          view: { kind: "player", seat: 2 },
          status: "waiting-human",
          activeSeat: 3,
          phase: {
            game: "game5",
            round: null,
            discussion: discussion({
              kind: "vote",
              participants: [0, 1, 3, 4],
              deciders: [0, 1, 3, 4],
            }),
          },
        })}
      />,
    );
    expect(screen.getByText("The other players are voting.")).toBeTruthy();
    expect(container.textContent).not.toContain("waiting for a person");
    expect(container.textContent).not.toContain("Dee");
  });

  it("says other players are talking to a viewer outside a discussion that is not a vote", () => {
    render(
      <PhaseBanner
        run={runOf({
          view: { kind: "player", seat: 2 },
          status: "running",
          activeSeat: 0,
          phase: {
            game: "game1",
            round: 1,
            discussion: discussion({ participants: [0, 1, 3, 4], turnsUsed: 1 }),
          },
        })}
      />,
    );
    expect(screen.getByText("Other players are talking.")).toBeTruthy();
    expect(screen.queryByText("Turns used")).toBeNull();
  });

  it("shows the turns and the speaker to a participant of the vote, and to the spectator", () => {
    const vote = (view: RunView["view"]) =>
      runOf({
        view,
        status: "running",
        activeSeat: 1,
        updatedAt: "2026-01-31T14:58:30.000Z",
        phase: {
          game: "game5",
          round: null,
          discussion: discussion({
            kind: "vote",
            participants: [0, 1, 3, 4],
            deciders: [0, 1, 3, 4],
            turnsUsed: 2,
            turnLimit: 10,
          }),
        },
      });
    const { rerender } = render(<PhaseBanner run={vote({ kind: "player", seat: 0 })} />);
    expect(screen.getByText("2 of 10")).toBeTruthy();
    expect(screen.getByText(/· Ben is thinking/)).toBeTruthy();

    rerender(<PhaseBanner run={vote({ kind: "spectator" })} />);
    expect(screen.getByText("2 of 10")).toBeTruthy();
    expect(screen.queryByText("The other players are voting.")).toBeNull();
  });

  it("shows no round label when the phase has no round", () => {
    const { container } = render(
      <PhaseBanner
        run={runOf({
          status: "finished",
          finished: true,
          phase: { game: "final", round: null, discussion: null },
        })}
      />,
    );
    expect(screen.queryByText("No round")).toBeNull();
    expect(container.querySelector(".eyebrow")).toBeNull();
  });
});
