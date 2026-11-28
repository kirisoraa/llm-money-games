import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runOf } from "./__fixtures__/runView.js";
import { RunControls } from "./RunControls.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The control requests that the stub received, as the action and the path. */
function controlCalls(fetchMock: ReturnType<typeof vi.fn>): { path: string; action: string }[] {
  return fetchMock.mock.calls.map((call) => {
    const [path, init] = call as [string, RequestInit];
    return { path, action: JSON.parse(String(init.body)).action as string };
  });
}

function buttonNames(): string[] {
  return screen.queryAllByRole("button").map((button) => button.textContent ?? "");
}

describe("RunControls", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () =>
      jsonResponse({ id: "fixture-run", status: "paused", revision: 2 }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("offers Pause and Stop while the run plays, and Resume only when it is paused or stopped", () => {
    const { rerender } = render(<RunControls run={runOf({ status: "running" })} />);
    expect(buttonNames()).toEqual(["Pause", "Stop"]);

    rerender(<RunControls run={runOf({ status: "waiting-human" })} />);
    expect(buttonNames()).toEqual(["Pause", "Stop"]);

    rerender(<RunControls run={runOf({ status: "paused" })} />);
    expect(buttonNames()).toEqual(["Resume", "Stop"]);

    rerender(<RunControls run={runOf({ status: "stopped" })} />);
    expect(buttonNames()).toEqual(["Resume"]);
  });

  it("says that no control applies to a finished run, and offers no button", () => {
    render(<RunControls run={runOf({ status: "finished", finished: true })} />);
    expect(buttonNames()).toEqual([]);
    expect(screen.getByText("No control applies while the run is finished.")).toBeTruthy();
  });

  it("tells the user to start an idle run in the Setup tab", () => {
    render(<RunControls run={runOf({ status: "idle" })} />);
    expect(buttonNames()).toEqual([]);
    expect(screen.getByText("Start the run in the Setup tab to begin it.")).toBeTruthy();
  });

  it("sends the chosen action to the run, and disables the buttons while it is sent", async () => {
    render(<RunControls run={runOf({ status: "running" })} />);

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Stop" }).hasAttribute("disabled")).toBe(true);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Stop" }).hasAttribute("disabled")).toBe(false),
    );

    expect(controlCalls(fetchMock)).toEqual([
      { path: "/api/runs/fixture-run/control", action: "pause" },
    ]);
  });

  it("shows the failure of an action in a readable message", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ error: "The run is not running." }, 409),
    );
    render(<RunControls run={runOf({ status: "running" })} />);

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("The run is not running.")).toBeTruthy();
  });

  it("shows an error with its kind, its seat and its message, with Retry and Stop", () => {
    const run = runOf({
      status: "error",
      activeSeat: 1,
      error: {
        kind: "invalid-reply",
        seat: 1,
        message: '"message" must be text, or null for no message.',
        at: "2026-01-31T15:53:00.000Z",
      },
    });
    render(<RunControls run={run} />);

    const panel = screen.getByRole("alert");
    expect(panel.textContent).toContain("A reply was rejected");
    expect(panel.textContent).toContain("Seat 2 · Ben");
    expect(panel.textContent).toContain('"message" must be text, or null for no message.');
    // The panel holds the two actions, so the strip does not repeat them.
    expect(buttonNames()).toEqual(["Retry", "Stop"]);
  });

  it("retries the run from its error panel", async () => {
    const run = runOf({
      status: "error",
      error: {
        kind: "provider",
        seat: 0,
        message: "The model server did not answer.",
        at: "2026-01-31T15:53:00.000Z",
      },
    });
    render(<RunControls run={run} />);

    expect(screen.getByText("The model call failed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(controlCalls(fetchMock)).toEqual([
        { path: "/api/runs/fixture-run/control", action: "retry" },
      ]),
    );
  });

  it("gives each kind of error its own label", () => {
    const labels = [
      ["invalid-reply", "A reply was rejected"],
      ["provider", "The model call failed"],
      ["internal", "The run loop failed"],
    ] as const;
    for (const [kind, label] of labels) {
      const { unmount } = render(
        <RunControls
          run={runOf({
            status: "error",
            error: { kind, seat: 2, message: "m", at: "2026-01-31T15:53:00.000Z" },
          })}
        />,
      );
      expect(screen.getByText(label)).toBeTruthy();
      unmount();
    }
  });
});
