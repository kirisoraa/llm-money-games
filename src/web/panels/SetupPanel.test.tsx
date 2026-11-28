import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SetupPanel } from "./SetupPanel.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("SetupPanel", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn<(url: string) => Promise<Response>>());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("says when there are no runs", async () => {
    vi.mocked(fetch).mockImplementation(async () => jsonResponse({ runs: [] }));
    render(<SetupPanel currentRunId={null} onSelectRun={() => undefined} />);
    expect(await screen.findByText("No runs yet.")).toBeTruthy();
  });

  it("lists runs, marks the current one and reports a damaged run", async () => {
    vi.mocked(fetch).mockImplementation(async () =>
      jsonResponse({
        runs: [
          { id: "run-a", status: "paused", playerNames: [], phase: { game: "game1" } },
          { id: "run-b", status: "damaged", error: "bad file" },
        ],
      }),
    );
    const onSelectRun = vi.fn<(id: string) => void>();
    render(<SetupPanel currentRunId="run-a" onSelectRun={onSelectRun} />);

    const current = await screen.findByRole("button", { name: /run-a/ });
    expect(current.getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("button", { name: /run-b/ }).textContent).toContain("Damaged");

    fireEvent.click(screen.getByRole("button", { name: /run-b/ }));
    expect(onSelectRun).toHaveBeenCalledWith("run-b");
  });

  it("shows the reason when the list cannot be loaded", async () => {
    vi.mocked(fetch).mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    render(<SetupPanel currentRunId={null} onSelectRun={() => undefined} />);
    expect((await screen.findByRole("alert")).textContent).toBe("The server could not be reached.");
  });
});
