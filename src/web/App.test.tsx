import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App.js";

/** A stand-in for EventSource, which jsdom does not have. */
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  private readonly listeners = new Map<string, (() => void)[]>();

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    // Nothing to close in the stand-in.
  }

  fire(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }
}

/** A run projection with the fields that the shell reads. */
function projection(
  game: string,
  options: { status?: string; activeSeat?: number | null; view?: unknown } = {},
): unknown {
  return {
    id: "abc",
    status: options.status ?? "running",
    revision: 1,
    view: options.view ?? { kind: "spectator" },
    activeSeat: options.activeSeat ?? null,
    game: {
      names: ["Ann", "Ben", "Cid", "Dee", "Eve"],
      phase: { game, round: 1, discussion: null },
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Routes the API calls of the shell: the run list and one run's projection. With no projection given, the
 * run does not exist and its request gets a 404.
 */
function routeApi(run?: unknown): ReturnType<typeof vi.fn<(url: string) => Promise<Response>>> {
  const fetchMock = vi.fn<(url: string) => Promise<Response>>(async (url: string) => {
    if (url === "/api/runs") {
      return jsonResponse({ runs: [{ id: "abc", status: "running", phase: { game: "game3" } }] });
    }
    if (run !== undefined && url.startsWith("/api/runs/abc")) {
      return jsonResponse(run);
    }
    return jsonResponse({ error: 'Run "missing" does not exist.' }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function selectedTabName(): string | null {
  return screen.getByRole("tab", { selected: true }).textContent;
}

describe("App", () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    window.location.hash = "";
    window.matchMedia = vi.fn(() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, "matchMedia");
    window.location.hash = "";
  });

  it("shows the setup tab and no run when the hash names none", async () => {
    routeApi({});
    render(<App />);
    expect(screen.getByRole("heading", { name: "No run selected" })).toBeTruthy();
    expect(selectedTabName()).toBe("Setup");
    expect(await screen.findByRole("button", { name: /abc/ })).toBeTruthy();
  });

  it("shows the tab of the current phase when a run is loaded", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game3", { status: "waiting-human", activeSeat: 1 }));
    render(<App />);

    expect(
      await screen.findByRole("tab", { name: "Game 3 Magic Money Machine", selected: true }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "abc" })).toBeTruthy();
    expect(screen.getByText("Waiting for a person")).toBeTruthy();
    expect(screen.getByText("Seat 2 · Ben")).toBeTruthy();
    expect(screen.getByText("Spectator")).toBeTruthy();
  });

  it("shows the seat of a player view with its colour and name", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game1", { view: { kind: "player", seat: 2 } }));
    render(<App />);

    const seat = await screen.findByText("Seat 3 · Cid");
    expect(seat.closest(".seat")?.getAttribute("style")).toContain("var(--seat-3)");
  });

  it("keeps the user's tab until the phase changes", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game3"));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 3 Magic Money Machine", selected: true });

    fireEvent.click(screen.getByRole("tab", { name: "Game 1 Prize draw" }));
    expect(selectedTabName()).toBe("Game 1 Prize draw");

    routeApi(projection("game3", { activeSeat: 0 }));
    await act(async () => {
      FakeEventSource.instances[0]?.fire("update");
    });
    expect(selectedTabName()).toBe("Game 1 Prize draw");
  });

  it("follows the phase when it changes", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game3"));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 3 Magic Money Machine", selected: true });

    routeApi(projection("market"));
    await act(async () => {
      FakeEventSource.instances[0]?.fire("update");
    });
    expect(
      await screen.findByRole("tab", { name: "Game 4 Pick a prize", selected: true }),
    ).toBeTruthy();
  });

  it("reports a run that does not exist", async () => {
    window.location.hash = "#run=missing";
    routeApi();
    render(<App />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe('Run "missing" does not exist.');
  });

  it("selects a run from the setup list by changing the hash", async () => {
    routeApi(projection("game1"));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /abc/ }));
    expect(window.location.hash).toBe("#run=abc");
    expect(await screen.findByRole("heading", { name: "abc" })).toBeTruthy();
  });
});
