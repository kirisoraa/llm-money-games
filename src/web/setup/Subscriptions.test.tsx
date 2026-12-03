import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_LIMITS } from "../../engine/config.js";
import { SetupTab } from "./SetupTab.js";
import catalog from "./providers.fixture.json";

const SIGN_IN_URL = "https://example.com/authorize";
const SIGNED_OUT = { signedIn: false, expires: null, error: null };
const SIGNED_IN = { signedIn: true, expires: Date.UTC(2000, 0, 1), error: null };
const PORT_NOTICE =
  "Codex callback port 1455 is in use. Paste the redirect URL or authorization code to continue.";

function routes(
  options: {
    claudeSignedIn?: boolean;
    damaged?: boolean;
    codexFallback?: boolean;
    statusFails?: boolean;
  } = {},
) {
  let statusFails = options.statusFails;
  let claudeSignedIn = options.claudeSignedIn ?? false;
  let codexSignedIn = false;
  let statusGate: Promise<void> | undefined;
  const results: (object | Response)[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    switch (`${init?.method ?? "GET"} ${url}`) {
      case "GET /api/runs":
        return Response.json({ runs: [] });
      case "GET /api/defaults":
        return Response.json({ DEFAULT_SYSTEM_PROMPT: "You are {{name}}.", DEFAULT_LIMITS });
      case "GET /api/providers":
        return Response.json({
          providers: catalog.map((entry) =>
            entry.id === "codex-subscription" && codexSignedIn
              ? { ...entry, status: { ready: true, detail: "Codex signed in" } }
              : entry,
          ),
        });
      case "GET /api/auth/status":
        await statusGate;
        if (statusFails) return Response.json({ error: "Status unavailable" }, { status: 503 });
        return Response.json({
          codex: options.damaged
            ? { ...SIGNED_OUT, error: "The auth file is unreadable." }
            : codexSignedIn
              ? SIGNED_IN
              : SIGNED_OUT,
          claude: claudeSignedIn ? SIGNED_IN : SIGNED_OUT,
        });
      case "POST /api/auth/codex/start":
      case "POST /api/auth/claude/start":
        return Response.json({
          flowId: "test-flow",
          url: SIGN_IN_URL,
          mode:
            url.includes("/codex/") && options.codexFallback
              ? "paste"
              : JSON.parse(String(init?.body)).mode,
        });
      case "GET /api/auth/flows/test-flow": {
        const result = results.shift();
        return result instanceof Response
          ? result
          : Response.json(result ?? { state: "pending", notice: null });
      }
      case "POST /api/auth/claude/complete":
        claudeSignedIn = true;
        results.push({ state: "done" });
        return Response.json({ ok: true });
      case "POST /api/auth/codex/cancel":
        return Response.json({ ok: true });
      case "POST /api/auth/claude/sign-out":
        claudeSignedIn = false;
        return Response.json({ ok: true });
      default:
        return Response.json({ error: `Unexpected route ${url}` }, { status: 404 });
    }
  });
  vi.stubGlobal("fetch", fetchMock);
  const open = vi.fn();
  vi.stubGlobal("open", open);
  return {
    results,
    delayStatus() {
      let release!: () => void;
      statusGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
    recoverStatus() {
      statusFails = false;
    },
    open,
    finishCodex() {
      codexSignedIn = true;
      results.push({ state: "done" });
    },
    requests(path: string) {
      return fetchMock.mock.calls
        .filter(([url]) => url === path)
        .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : null));
    },
  };
}

async function setup() {
  await act(async () => {
    render(<SetupTab active currentRunId={null} onSelectRun={vi.fn()} />);
  });
  return {
    codex: within(screen.getByRole("group", { name: "Codex (ChatGPT)" })),
    claude: within(screen.getByRole("group", { name: "Claude" })),
  };
}

async function click(button: HTMLElement) {
  await act(async () => {
    button.focus();
    fireEvent.click(button);
  });
}

async function tick(ms = 2000) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("polls browser sign-in and refreshes the seat catalog without losing edits", async () => {
  const api = routes();
  const { codex } = await setup();
  const provider = screen.getAllByLabelText("Provider")[0]!;
  fireEvent.change(provider, { target: { value: "codex-subscription" } });
  expect(screen.queryByText("Codex signed in")).toBeNull();
  await click(codex.getByRole("button", { name: "Sign in" }));
  expect(api.requests("/api/auth/codex/start")).toEqual([{ mode: "browser" }]);
  expect(api.open).toHaveBeenCalledWith(SIGN_IN_URL, "_blank", "noopener");
  expect(codex.getByRole("status").textContent).toContain(
    "Waiting for the sign-in in the other tab",
  );
  expect(document.activeElement).toBe(
    codex.getByLabelText(
      "If the browser runs on another machine, paste the final address or code here",
    ),
  );
  await tick(1999);
  expect(api.requests("/api/auth/flows/test-flow")).toHaveLength(0);
  await tick(1);
  expect(api.requests("/api/auth/flows/test-flow")).toHaveLength(1);
  expect(codex.queryByRole("alert")).toBeNull();
  const releaseStatus = api.delayStatus();
  api.finishCodex();
  await tick();
  expect(document.activeElement).not.toBe(codex.getByRole("button", { name: "Sign in" }));
  await act(async () => releaseStatus());
  expect(codex.getByRole("status").textContent).toBe("Signed in");
  expect(document.activeElement).toBe(codex.getByRole("button", { name: "Sign out" }));
  expect(api.requests("/api/providers")).toHaveLength(2);
  expect(screen.getByText(/Codex signed in/).textContent).toContain("Ready");
  expect((provider as HTMLSelectElement).value).toBe("codex-subscription");
  await tick();
  expect(api.requests("/api/auth/flows/test-flow")).toHaveLength(2);
});

it.each([
  ["done", false],
  ["error", false],
  ["done", true],
  ["error", true],
] as const)(
  "keeps focus outside the panel when polling ends with %s (body click: %s)",
  async (state, clickBody) => {
    const api = routes();
    const { codex } = await setup();
    await click(codex.getByRole("button", { name: "Sign in" }));
    const input = screen.getAllByLabelText("Model name")[0]!;
    input.focus();
    if (clickBody) {
      // Clicking a non-focusable surface blurs the previously focused element.
      input.blur();
      fireEvent.click(document.body);
      expect(document.activeElement).toBe(document.body);
    }
    if (state === "done") api.finishCodex();
    else api.results.push({ state, error: "Sign-in timed out." });
    await tick();
    expect(codex.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(document.activeElement).toBe(clickBody ? document.body : input);
  },
);

it("opens Claude's paste flow and submits the authorization code", async () => {
  const api = routes();
  const { claude } = await setup();
  await click(claude.getByRole("button", { name: "Sign in with a code" }));
  expect(api.requests("/api/auth/claude/start")).toEqual([{ mode: "paste" }]);
  expect(api.open).toHaveBeenCalledWith(SIGN_IN_URL, "_blank", "noopener");
  expect(claude.getByRole("status").textContent).toContain("Enter the code that Anthropic shows.");
  expect(document.activeElement).toBe(claude.getByLabelText("Authorization code"));
  fireEvent.change(claude.getByLabelText("Authorization code"), {
    target: { value: " test-code " },
  });
  await click(claude.getByRole("button", { name: "Complete sign-in" }));
  expect(api.requests("/api/auth/claude/complete")).toEqual([
    { flowId: "test-flow", input: "test-code" },
  ]);
  await tick();
  expect(document.activeElement).toBe(claude.getByRole("button", { name: "Sign out" }));
});

it("cancels the flow and stops polling", async () => {
  const api = routes();
  const { codex } = await setup();
  await click(codex.getByRole("button", { name: "Sign in" }));
  await tick();
  await click(codex.getByRole("button", { name: "Cancel" }));
  expect(api.requests("/api/auth/codex/cancel")).toEqual([{ flowId: "test-flow" }]);
  await tick(4000);
  expect(api.requests("/api/auth/flows/test-flow")).toHaveLength(1);
  expect(document.activeElement).toBe(codex.getByRole("button", { name: "Sign in" }));
});

it("displays the auth file error and terminal flow error in the relevant row", async () => {
  const api = routes({ damaged: true });
  api.results.push({ state: "error", error: "Sign-in timed out." });
  const { codex, claude } = await setup();
  expect(codex.getByRole("alert").textContent).toBe("The auth file is unreadable.");
  await click(claude.getByRole("button", { name: "Sign in" }));
  await tick();
  expect(claude.getByRole("alert").textContent).toBe("Sign-in timed out.");
  expect(claude.queryByRole("button", { name: "Cancel" })).toBeNull();
  expect(document.activeElement).toBe(claude.getByRole("button", { name: "Sign in" }));
  await tick();
  expect(api.requests("/api/auth/flows/test-flow")).toHaveLength(1);
});

it("signs out and refreshes the subscription status and catalog", async () => {
  const api = routes({ claudeSignedIn: true });
  const { claude } = await setup();
  expect(claude.getByRole("status").textContent).toBe("Signed in");
  await click(claude.getByRole("button", { name: "Sign out" }));
  expect(api.requests("/api/auth/claude/sign-out")).toEqual([{}]);
  expect(claude.getByRole("status").textContent).toBe("Not signed in");
  expect(document.activeElement).toBe(claude.getByRole("button", { name: "Sign in" }));
  expect(api.requests("/api/providers")).toHaveLength(2);
});

it("prompts for the final address immediately when Codex falls back to paste", async () => {
  const api = routes({ codexFallback: true });
  api.results.push({ state: "pending", notice: PORT_NOTICE });
  const { codex } = await setup();
  await click(codex.getByRole("button", { name: "Sign in" }));
  expect(document.activeElement).toBe(
    codex.getByLabelText("Paste the final address from the browser here"),
  );
  const status = codex.getByRole("status");
  expect(status.textContent).toContain("Paste the final address here");
  expect(status.textContent).not.toContain("Waiting for the sign-in in the other tab");
  await tick();
  expect(status.textContent).toContain(PORT_NOTICE);
  expect(status.textContent).not.toContain("Paste the final address here");
});

it("clears a transient poll error on a successful pending response", async () => {
  const api = routes();
  api.results.push(Response.json({ error: "Poll unavailable" }, { status: 503 }));
  const { codex } = await setup();
  await click(codex.getByRole("button", { name: "Sign in" }));
  await tick();
  expect(codex.getByRole("alert").textContent).toBe("Poll unavailable");
  await tick();
  expect(codex.queryByRole("alert")).toBeNull();
  expect(codex.getByRole("button", { name: "Cancel" })).toBeTruthy();
});

it("shows unknown status after a load failure and retries the status request", async () => {
  const api = routes({ claudeSignedIn: true, statusFails: true });
  const { codex, claude } = await setup();
  expect(codex.getByRole("status").textContent).toBe("Status unknown");
  expect(claude.getByRole("status").textContent).toBe("Status unknown");
  expect(screen.getByRole("alert").textContent).toBe("Status unavailable");
  api.recoverStatus();
  await click(screen.getByRole("button", { name: "Try again" }));
  expect(api.requests("/api/auth/status")).toHaveLength(2);
  expect(codex.getByRole("status").textContent).toBe("Not signed in");
  expect(claude.getByRole("status").textContent).toBe("Signed in");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  expect(document.activeElement).toBe(codex.getByRole("button", { name: "Sign in" }));
});
