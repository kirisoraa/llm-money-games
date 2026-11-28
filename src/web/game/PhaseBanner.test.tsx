import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
});
