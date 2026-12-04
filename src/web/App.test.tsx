import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

/**
 * A run projection with the fields that the shell and the game tabs read. The game tabs need the whole projection
 * (see RunView), so every field is present, with empty or neutral values.
 */
function projection(
  game: string,
  options: { status?: string; activeSeat?: number | null; view?: unknown } = {},
): unknown {
  return {
    id: "abc",
    status: options.status ?? "running",
    revision: 1,
    createdAt: "2026-01-31T15:00:00.000Z",
    updatedAt: "2026-01-31T15:00:00.000Z",
    error: null,
    setup: { players: [] },
    turns: [],
    view: options.view ?? { kind: "spectator" },
    activeSeat: options.activeSeat ?? null,
    results: null,
    game: {
      names: ["Ann", "Ben", "Cid", "Dee", "Eve"],
      phase: { game, round: 1, discussion: null },
      finished: false,
      log: [],
      balances: [0, 0, 0, 0, 0],
      medals: [0, 0, 0, 0, 0],
      briefcase: 500000,
      game3Stacks: null,
      games: { game1: [], game2: [], game4: [], briefcaseAward: null, game5: null },
      pending: null,
      pendingSeat: null,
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
    if (url === "/api/auth/status") {
      const signedOut = { signedIn: false, expires: null, error: null };
      return jsonResponse({ codex: signedOut, claude: signedOut });
    }
    if (url === "/api/providers") {
      return jsonResponse({ providers: [] });
    }
    if (url === "/api/defaults") {
      return jsonResponse({
        DEFAULT_SYSTEM_PROMPT: "You are {{name}}.",
        DEFAULT_LIMITS: { preChoice: 10, postRound: 10, market: 15, negotiation: 15 },
      });
    }
    if (url === "/api/runs") {
      return jsonResponse({
        runs: [
          { id: "abc", status: "running", phase: { game: "game3" } },
          { id: "other", status: "idle", phase: { game: "game1" } },
        ],
      });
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

/** The view control of the header. */
function viewSelect(): HTMLSelectElement {
  return screen.getByLabelText("View") as HTMLSelectElement;
}

/** The URLs that the fetch stub received, in order. */
function requestedUrls(fetchMock: ReturnType<typeof routeApi>): string[] {
  return fetchMock.mock.calls.map((call) => call[0]);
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

  it("shows the Game 4 panel in the Game 4 tab, which is the tab of the market too", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("market"));
    render(<App />);

    expect(
      await screen.findByRole("tab", { name: "Game 4 Pick a prize", selected: true }),
    ).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Pick a prize" })).toBeTruthy();
    expect(screen.getByText("No round has started yet.")).toBeTruthy();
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
    const signalTexts = Array.from(
      document.querySelectorAll(".tag--signal"),
      (tag) => tag.textContent,
    );
    expect(signalTexts).toEqual(["Waiting for a person", "Seat 2 · Ben"]);
    expect(viewSelect().value).toBe("spectator");
  });

  it("hides the current turn in the header from a viewer outside the open vote", async () => {
    window.location.hash = "#run=abc";
    const run = projection("game5", { activeSeat: 0, view: { kind: "player", seat: 2 } }) as {
      game: { phase: unknown };
    };
    run.game.phase = {
      game: "game5",
      round: null,
      discussion: {
        kind: "vote",
        participants: [0, 1, 3, 4],
        deciders: [0, 1, 3, 4],
        finished: [],
        turnsUsed: 0,
        turnLimit: 10,
        cursor: 0,
        forced: false,
      },
    };
    routeApi(run);
    render(<App />);

    // Each game tab renders the banner of the run, so the text is found in more than one place.
    expect((await screen.findAllByText("The other players are voting.")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Current turn")).toBeNull();
    const signalTexts = Array.from(
      document.querySelectorAll(".tag--signal"),
      (tag) => tag.textContent,
    );
    expect(signalTexts).not.toContain("Seat 1 · Ann");
  });

  it("announces a run load once, in the app's notice, and the game tab adds no second status", async () => {
    window.location.hash = "#run=abc";
    // The run never arrives, so the load stays on screen.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    render(<App />);

    const notice = await screen.findByText("Loading the run…");
    expect(notice.getAttribute("role")).toBe("status");
    // Each game tab says the same, in plain text: one per tab, and none of them is a live region.
    const gameTexts = screen.getAllByText(
      "The run is loading. The game appears here once it has loaded.",
    );
    expect(gameTexts).toHaveLength(5);
    for (const gameText of gameTexts) {
      expect(gameText.closest("[role='status']")).toBeNull();
    }
    const statusTexts = screen.queryAllByRole("status").map((el) => el.textContent ?? "");
    expect(statusTexts.filter((text) => text.includes("The run is loading"))).toHaveLength(0);
  });

  it("shows the view of a player view in the view control, in the seat colour", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game1", { view: { kind: "player", seat: 2 } }));
    render(<App />);

    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });
    expect(viewSelect().value).toBe("seat-3");
    expect(viewSelect().getAttribute("style")).toContain("var(--seat-3)");
    expect(viewSelect().selectedOptions[0]?.textContent).toBe("Seat 3 · Cid");
  });

  it("asks the run for the view that the hash names", async () => {
    window.location.hash = "#run=abc&view=seat-2";
    const fetchMock = routeApi(projection("game1", { view: { kind: "player", seat: 1 } }));
    render(<App />);

    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });
    expect(requestedUrls(fetchMock)).toContain("/api/runs/abc?view=seat-2");
  });

  it("switches the view without a question to a player view, and keeps it in the hash", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game1"));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    routeApi(projection("game1", { view: { kind: "player", seat: 1 } }));
    fireEvent.change(viewSelect(), { target: { value: "seat-2" } });
    expect(window.location.hash).toBe("#run=abc&view=seat-2");
    await waitFor(() => expect(viewSelect().value).toBe("seat-2"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("asks before a player view switches to the spectator view, and keeps the view when asked", async () => {
    window.location.hash = "#run=abc";
    const fetchMock = routeApi(projection("game1", { view: { kind: "player", seat: 2 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    fireEvent.change(viewSelect(), { target: { value: "spectator" } });
    const dialog = await screen.findByRole("alertdialog", { name: "Show the spectator view?" });
    expect(dialog.textContent).toContain("every secret of this run");
    expect(
      (screen.getByRole("button", { name: "Keep the player view" }) as HTMLButtonElement) ===
        document.activeElement,
    ).toBe(true);
    expect(window.location.hash).toBe("#run=abc");
    expect(requestedUrls(fetchMock).some((url) => url.includes("view=spectator"))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Keep the player view" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(viewSelect().value).toBe("seat-3");
    expect(window.location.hash).toBe("#run=abc");
  });

  it("switches to the spectator view after the question is confirmed", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game1", { view: { kind: "player", seat: 2 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    fireEvent.change(viewSelect(), { target: { value: "spectator" } });
    routeApi(projection("game1"));
    fireEvent.click(await screen.findByRole("button", { name: "Show the spectator view" }));

    expect(window.location.hash).toBe("#run=abc&view=spectator");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await screen.findByDisplayValue("Spectator")).toBeTruthy();
  });

  it("closes the question with Escape", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game1", { view: { kind: "player", seat: 2 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    fireEvent.change(viewSelect(), { target: { value: "spectator" } });
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(viewSelect().value).toBe("seat-3");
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

  it("pulls the user from a game tab to the phase tab when the phase changes", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game3"));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 3 Magic Money Machine", selected: true });

    fireEvent.click(screen.getByRole("tab", { name: "Game 1 Prize draw" }));
    expect(selectedTabName()).toBe("Game 1 Prize draw");

    // A game tab choice holds only until the phase changes, so the later phase pulls the user to its tab.
    routeApi(projection("market"));
    await act(async () => {
      FakeEventSource.instances[0]?.fire("update");
    });
    expect(
      await screen.findByRole("tab", { name: "Game 4 Pick a prize", selected: true }),
    ).toBeTruthy();
  });

  it("keeps the Visualizations tab when a later phase arrives, until the run changes", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game3"));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 3 Magic Money Machine", selected: true });

    fireEvent.click(screen.getByRole("tab", { name: "Visualizations" }));
    expect(selectedTabName()).toBe("Visualizations");

    // A later phase arrives: a game tab choice would be pulled to the new game tab, but the
    // Visualizations charts watch the whole run, so the choice stays.
    routeApi(projection("market"));
    await act(async () => {
      FakeEventSource.instances[0]?.fire("update");
    });
    expect(selectedTabName()).toBe("Visualizations");
    expect(await screen.findByRole("heading", { name: "Visualizations" })).toBeTruthy();
  });

  it("reports a run that does not exist", async () => {
    window.location.hash = "#run=missing";
    routeApi();
    render(<App />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe('Run "missing" does not exist.');
  });

  it("asks before a switch from a player view to another seat, and fetches nothing before the answer", async () => {
    window.location.hash = "#run=abc";
    const fetchMock = routeApi(projection("game1", { view: { kind: "player", seat: 2 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    fireEvent.change(viewSelect(), { target: { value: "seat-1" } });
    await screen.findByRole("alertdialog", { name: "Show the view of Seat 1 · Ann?" });
    expect(requestedUrls(fetchMock).some((url) => url.includes("view=seat-1"))).toBe(false);
    expect(viewSelect().value).toBe("seat-3");

    routeApi(projection("game1", { view: { kind: "player", seat: 0 } }));
    fireEvent.click(screen.getByRole("button", { name: "Show the view of Seat 1 · Ann" }));
    expect(window.location.hash).toBe("#run=abc&view=seat-1");
    await waitFor(() => expect(viewSelect().value).toBe("seat-1"));
  });

  it("asks when the browser's back button drops the view of a player view, and restores the hash on Keep", async () => {
    window.location.hash = "#run=abc&view=seat-2";
    const fetchMock = routeApi(projection("game1", { view: { kind: "player", seat: 1 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    // The previous history entry had no view. The hash changes, and the view on screen must not.
    window.location.hash = "#run=abc";
    await screen.findByRole("alertdialog", { name: "Show the run's own view?" });
    expect(requestedUrls(fetchMock)).not.toContain("/api/runs/abc");
    expect(viewSelect().value).toBe("seat-2");

    fireEvent.click(screen.getByRole("button", { name: "Keep the player view" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(window.location.hash).toBe("#run=abc&view=seat-2");
    expect(requestedUrls(fetchMock)).not.toContain("/api/runs/abc");
  });

  it("uses the run's own view after the back button's question is confirmed", async () => {
    window.location.hash = "#run=abc&view=seat-2";
    const fetchMock = routeApi(projection("game1", { view: { kind: "player", seat: 1 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    window.location.hash = "#run=abc";
    await screen.findByRole("alertdialog", { name: "Show the run's own view?" });
    const next = routeApi(projection("game1"));
    fireEvent.click(screen.getByRole("button", { name: "Show the run's own view" }));

    expect(window.location.hash).toBe("#run=abc");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => expect(requestedUrls(next)).toContain("/api/runs/abc"));
    expect(requestedUrls(fetchMock)).not.toContain("/api/runs/abc");
  });

  it("opening the run that is already open keeps its view, with no question", async () => {
    window.location.hash = "#run=abc&view=seat-2";
    const fetchMock = routeApi(projection("game1", { view: { kind: "player", seat: 1 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });
    fireEvent.click(screen.getByRole("tab", { name: "Setup" }));

    const runRequests = (): string[] =>
      requestedUrls(fetchMock).filter((url) => url.startsWith("/api/runs/abc"));
    const before = runRequests();
    fireEvent.click(await screen.findByRole("button", { name: "Open run abc" }));
    expect(window.location.hash).toBe("#run=abc&view=seat-2");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(runRequests()).toEqual(before);
  });

  it("opening a different run uses that run's own view, with no question", async () => {
    window.location.hash = "#run=abc&view=seat-2";
    const fetchMock = routeApi(projection("game1", { view: { kind: "player", seat: 1 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });
    fireEvent.click(screen.getByRole("tab", { name: "Setup" }));

    fireEvent.click(await screen.findByRole("button", { name: "Open run other" }));
    expect(window.location.hash).toBe("#run=other");
    await waitFor(() => expect(requestedUrls(fetchMock)).toContain("/api/runs/other"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

/** A click as the user makes it. The browser's default (the download) is stopped after it is read, so jsdom does not navigate. */
function clickLink(link: HTMLElement): { defaultPrevented: boolean } {
  const seen = { defaultPrevented: false };
  const stop = (event: Event): void => {
    seen.defaultPrevented = event.defaultPrevented;
    event.preventDefault();
  };
  document.addEventListener("click", stop);
  try {
    fireEvent.click(link);
  } finally {
    document.removeEventListener("click", stop);
  }
  return seen;
}

/**
 * The downloads that clicks start: each link with the download attribute that a click reaches, with its href and file
 * name. The navigation of the click is stopped, so the test page stays put.
 */
function watchDownloads(): { links: { href: string; download: string }[]; stop: () => void } {
  const links: { href: string; download: string }[] = [];
  const listener = (event: Event): void => {
    const target = event.target;
    if (target instanceof HTMLAnchorElement && target.hasAttribute("download")) {
      links.push({
        href: target.getAttribute("href") ?? "",
        download: target.getAttribute("download") ?? "",
      });
      event.preventDefault();
    }
  };
  document.addEventListener("click", listener);
  return { links, stop: () => document.removeEventListener("click", listener) };
}

/** A projection of a finished run, with its final results (see RunView.results). */
function finishedProjection(view?: unknown): unknown {
  const base = projection("game5", { status: "finished", view }) as Record<string, unknown>;
  return {
    ...base,
    results: [
      {
        seat: 0,
        name: "Ann",
        segments: { game1: 100, game2: 0, game3: 0, game4: 0, market: 0, game5: 0 },
        finalBalance: 100,
        medals: 1,
      },
      {
        seat: 1,
        name: "Ben",
        segments: { game1: 0, game2: 0, game3: 0, game4: 0, market: 0, game5: 0 },
        finalBalance: 0,
        medals: 0,
      },
    ],
    game: { ...(base.game as object), finished: true },
  };
}

describe("App: the export and the final results", () => {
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

  it("shows the export disabled while no run is loaded", async () => {
    routeApi({});
    render(<App />);
    const button = screen.getByRole("button", { name: "Export run as JSON" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("downloads the spectator's run as its JSON file, with no question", async () => {
    window.location.hash = "#run=abc";
    routeApi(projection("game1"));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    const link = screen.getByRole("link", { name: "Export run as JSON" });
    expect(link.getAttribute("href")).toBe("/api/runs/abc/export");
    expect(link.getAttribute("download")).toBe("abc.json");
    expect(clickLink(link).defaultPrevented).toBe(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("labels a player view's export as the full run, and asks before an unfinished run's download", async () => {
    window.location.hash = "#run=abc&view=seat-2";
    routeApi(projection("game1", { view: { kind: "player", seat: 1 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    const trigger = screen.getByRole("button", {
      name: "Export the full run (shows every secret)",
    });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("alertdialog", { name: "Export the full run?" });
    expect(dialog.textContent).toContain("every secret of this run");
    expect(
      (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement) ===
        document.activeElement,
    ).toBe(true);
    expect(screen.getByRole("button", { name: "Download the full run" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(window.location.hash).toBe("#run=abc&view=seat-2");
    expect(document.activeElement).toBe(trigger);
  });

  it("gives an unfinished player export no link, so that a middle click or Save link as cannot skip the question", async () => {
    window.location.hash = "#run=abc&view=seat-2";
    routeApi(projection("game1", { view: { kind: "player", seat: 1 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    const trigger = screen.getByRole("button", {
      name: "Export the full run (shows every secret)",
    });
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger.hasAttribute("href")).toBe(false);
    expect(
      screen.queryByRole("link", { name: "Export the full run (shows every secret)" }),
    ).toBeNull();

    const downloads = watchDownloads();
    try {
      // A middle click fires auxclick, not click: the question must not be skipped by it.
      fireEvent(trigger, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
      expect(downloads.links).toEqual([]);
      expect(screen.queryByRole("alertdialog")).toBeNull();
    } finally {
      downloads.stop();
    }
  });

  it("starts the download of an answered question with a temporary link to the export, named by the run", async () => {
    window.location.hash = "#run=abc&view=seat-2";
    routeApi(projection("game1", { view: { kind: "player", seat: 1 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    const trigger = screen.getByRole("button", {
      name: "Export the full run (shows every secret)",
    });
    fireEvent.click(trigger);
    await screen.findByRole("alertdialog", { name: "Export the full run?" });

    const downloads = watchDownloads();
    try {
      fireEvent.click(screen.getByRole("button", { name: "Download the full run" }));
      expect(downloads.links).toEqual([{ href: "/api/runs/abc/export", download: "abc.json" }]);
    } finally {
      downloads.stop();
    }
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    // The temporary link is taken out of the page once it has been clicked.
    expect(document.querySelectorAll("a[download]")).toHaveLength(0);
  });

  it("closes the export question with Escape, and keeps the run on screen", async () => {
    window.location.hash = "#run=abc&view=seat-2";
    routeApi(projection("game1", { view: { kind: "player", seat: 1 } }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 1 Prize draw", selected: true });

    fireEvent.click(
      screen.getByRole("button", { name: "Export the full run (shows every secret)" }),
    );
    const dialog = await screen.findByRole("alertdialog", { name: "Export the full run?" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("downloads a finished run's player export with no question", async () => {
    window.location.hash = "#run=abc&view=seat-2";
    routeApi(finishedProjection({ kind: "player", seat: 1 }));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 5 The ultimatum", selected: true });

    const link = screen.getByRole("link", { name: "Export the full run (shows every secret)" });
    expect(link.getAttribute("href")).toBe("/api/runs/abc/export");
    expect(link.getAttribute("download")).toBe("abc.json");
    expect(clickLink(link).defaultPrevented).toBe(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("shows the final results in the Game 5 tab of a finished run, under the scoreboard and outside the game's view", async () => {
    window.location.hash = "#run=abc";
    routeApi(finishedProjection());
    const { container, unmount } = render(<App />);
    expect(await screen.findByRole("heading", { name: "Final results" })).toBeTruthy();
    expect(screen.getByRole("table", { name: "Final results by player" })).toBeTruthy();
    const results = container.querySelector(".game5-results");
    expect(results?.parentElement?.classList.contains("game-top")).toBe(true);
    expect(results?.closest(".game-visual")).toBeNull();
    expect(results?.previousElementSibling?.querySelector("h2")?.textContent).toBe("Scoreboard");
    expect(container.querySelectorAll(".game5-results")).toHaveLength(1);
    unmount();
    cleanup();

    window.location.hash = "#run=abc";
    routeApi(projection("game5"));
    render(<App />);
    await screen.findByRole("tab", { name: "Game 5 The ultimatum", selected: true });
    expect(screen.queryByRole("heading", { name: "Final results" })).toBeNull();
  });
});
