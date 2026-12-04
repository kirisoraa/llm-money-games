import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REFRESH_INTERVAL_MS, RunList, phaseLabel } from "./RunList.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const LIST = {
  runs: [
    { id: "run-a", status: "paused", playerNames: [], phase: { game: "game1" } },
    { id: "run-b", status: "damaged", error: "bad file" },
    { id: "run-c", status: "idle", playerNames: [], phase: { game: "game3" } },
  ],
};

describe("RunList", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn<(url: string, init?: RequestInit) => Promise<Response>>());
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows loading and empty states in the Runs region, with Refresh outside", async () => {
    vi.mocked(fetch).mockImplementation(async () => jsonResponse({ runs: [] }));
    render(<RunList active currentRunId={null} onSelectRun={() => undefined} refreshKey={0} />);
    const region = within(screen.getByRole("region", { name: "Runs" }));
    expect(region.getByRole("status").textContent).toBe("Loading the runs…");
    expect(region.queryByRole("button", { name: "Refresh the list" })).toBeNull();
    expect(await region.findByText(/No runs yet\./)).toBeTruthy();
  });

  it("lists runs with their status and phase, marks the current one and reports a damaged run", async () => {
    vi.mocked(fetch).mockImplementation(async () => jsonResponse(LIST));
    const onSelectRun = vi.fn<(id: string) => void>();
    render(<RunList active currentRunId="run-a" onSelectRun={onSelectRun} refreshKey={0} />);

    const current = await screen.findByRole("button", { name: "Open run run-a" });
    expect(current.getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("Game 1 Prize draw")).toBeTruthy();
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(screen.getByText("bad file")).toBeTruthy();
    expect(screen.getByText("Damaged")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Open run run-c" }));
    expect(onSelectRun).toHaveBeenCalledWith("run-c");
  });

  it("starts an idle run and resumes a paused run, and reloads the list after each", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === "POST") {
        return jsonResponse({ id: "run-a", status: "running", revision: 2 });
      }
      return jsonResponse(LIST);
    });
    render(<RunList active currentRunId={null} onSelectRun={() => undefined} refreshKey={0} />);

    fireEvent.click(await screen.findByRole("button", { name: "Resume run run-a" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/runs/run-a/control",
        expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "resume" }) }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "Start run run-c" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/runs/run-c/control",
        expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "start" }) }),
      ),
    );
    expect(screen.queryByRole("button", { name: "Start run run-a" })).toBeNull();
  });

  it("shows the server's reason when an action is refused", async () => {
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method === "POST") {
        return jsonResponse(
          { error: 'Run "run-a" is running. Only a paused or stopped run can resume.' },
          409,
        );
      }
      return jsonResponse(LIST);
    });
    render(<RunList active currentRunId={null} onSelectRun={() => undefined} refreshKey={0} />);

    fireEvent.click(await screen.findByRole("button", { name: "Resume run run-a" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      'Run "run-a" is running. Only a paused or stopped run can resume.',
    );
  });

  it("shows the reason when the list cannot be loaded", async () => {
    vi.mocked(fetch).mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    render(<RunList active currentRunId={null} onSelectRun={() => undefined} refreshKey={0} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("The server could not be reached.");
    expect(screen.getByRole("region", { name: "Runs" }).contains(alert)).toBe(false);
  });

  it("reloads the list every 10 seconds while the tab is shown, and not while it is hidden", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async () => jsonResponse(LIST));
    const listCalls = () => fetchMock.mock.calls.filter(([url]) => url === "/api/runs").length;
    const { rerender } = render(
      <RunList active currentRunId={null} onSelectRun={() => undefined} refreshKey={0} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(listCalls()).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS);
    });
    expect(listCalls()).toBe(2);

    rerender(
      <RunList active={false} currentRunId={null} onSelectRun={() => undefined} refreshKey={0} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3 * REFRESH_INTERVAL_MS);
    });
    expect(listCalls()).toBe(2);
  });

  it("reloads the list at once when the refresh key changes, for example after a create", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async () => jsonResponse(LIST));
    const listCalls = () => fetchMock.mock.calls.filter(([url]) => url === "/api/runs").length;
    const { rerender } = render(
      <RunList active currentRunId={null} onSelectRun={() => undefined} refreshKey={0} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(listCalls()).toBe(1);

    rerender(<RunList active currentRunId={null} onSelectRun={() => undefined} refreshKey={1} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(listCalls()).toBe(2);
  });

  it("keeps the newest answer when an older list request answers last", async () => {
    const answers: ((response: Response) => void)[] = [];
    vi.mocked(fetch).mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          answers.push(resolve);
        }),
    );
    render(<RunList active currentRunId={null} onSelectRun={() => undefined} refreshKey={0} />);
    await waitFor(() => expect(answers).toHaveLength(1));

    fireEvent.click(screen.getByRole("button", { name: "Refresh the list" }));
    await waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(
      jsonResponse({
        runs: [{ id: "run-new", status: "idle", playerNames: [], phase: { game: "game1" } }],
      }),
    );
    expect(await screen.findByRole("button", { name: "Open run run-new" })).toBeTruthy();

    answers[0]?.(jsonResponse({ runs: [] }));
    await act(async () => undefined);
    expect(screen.queryByText(/No runs yet\./)).toBeNull();
    expect(screen.getByRole("button", { name: "Open run run-new" })).toBeTruthy();
  });

  it("names the game tab that shows a phase, the medal market included", () => {
    expect(phaseLabel({ game: "market", round: null, discussion: null })).toBe(
      "Game 4 Pick a prize",
    );
    expect(phaseLabel({ game: "final", round: null, discussion: null })).toBe(
      "Game 5 The ultimatum",
    );
  });
});
