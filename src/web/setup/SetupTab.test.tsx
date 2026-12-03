import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LIMITS } from "../../engine/config.js";
import { SetupTab } from "./SetupTab.js";

const DEFAULTS = {
  DEFAULT_SYSTEM_PROMPT: "You are {{name}}.",
  DEFAULT_LIMITS,
};

const CREATED_ID = "2026-01-31-1530-abcd";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type FetchMock = ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;

/** Answers the tab's requests. The start answers with the given status, and the run list is always empty. */
function routeApi(startStatus: number): FetchMock {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? "GET"} ${url}`;
      if (key === "GET /api/auth/status") {
        const signedOut = { signedIn: false, expires: null, error: null };
        return jsonResponse({ codex: signedOut, claude: signedOut });
      }
      if (key === "GET /api/providers") {
        return jsonResponse({ providers: [] });
      }
      if (key === "GET /api/defaults") {
        return jsonResponse(DEFAULTS);
      }
      if (key === "GET /api/runs") {
        return jsonResponse({ runs: [] });
      }
      if (key === "POST /api/runs") {
        return jsonResponse({ id: CREATED_ID }, 201);
      }
      if (key === `POST /api/runs/${CREATED_ID}/control`) {
        return startStatus === 200
          ? jsonResponse({ id: CREATED_ID, status: "running", revision: 1 })
          : jsonResponse({ error: `Run "${CREATED_ID}" is running.` }, startStatus);
      }
      return jsonResponse({ error: `No route for ${key}.` }, 404);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Makes every seat a mock player, which needs no model server, and submits the form. */
function createMockRun(): void {
  for (const select of screen.getAllByLabelText("Player type")) {
    fireEvent.change(select, { target: { value: "mock" } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Create and start the run" }));
}

/** How many times the run list was requested. */
function listRequests(fetchMock: FetchMock): number {
  return fetchMock.mock.calls.filter(
    ([url, init]) => url === "/api/runs" && (init?.method ?? "GET") === "GET",
  ).length;
}

describe("SetupTab", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("reloads the run list after a run is saved, even when it does not start, and does not open it", async () => {
    const fetchMock = routeApi(409);
    const onSelectRun = vi.fn<(id: string) => void>();
    render(<SetupTab active currentRunId={null} onSelectRun={onSelectRun} />);
    await screen.findByRole("button", { name: "Create and start the run" });
    await waitFor(() => expect(listRequests(fetchMock)).toBe(1));

    createMockRun();
    await screen.findByRole("link", { name: `Open run ${CREATED_ID}` });
    await waitFor(() => expect(listRequests(fetchMock)).toBe(2));
    expect(onSelectRun).not.toHaveBeenCalled();
  });

  it("opens the new run once it has started", async () => {
    const fetchMock = routeApi(200);
    const onSelectRun = vi.fn<(id: string) => void>();
    render(<SetupTab active currentRunId={null} onSelectRun={onSelectRun} />);
    await screen.findByRole("button", { name: "Create and start the run" });

    createMockRun();
    await waitFor(() => expect(onSelectRun).toHaveBeenCalledWith(CREATED_ID));
    await waitFor(() => expect(listRequests(fetchMock)).toBe(2));
  });
});
