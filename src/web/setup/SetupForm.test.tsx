import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LIMITS } from "../../engine/config.js";
import { SetupForm } from "./SetupForm.js";

const DEFAULTS = {
  DEFAULT_SYSTEM_PROMPT: "You are {{name}}.",
  DEFAULT_LIMITS,
};

const CREATED_ID = "2026-01-31-1530-abcd";

/** The answer of the model list route for the given ids: each model has its id as its label. */
function modelList(...ids: string[]): { models: { id: string; label: string; free: null }[] } {
  return { models: ids.map((id) => ({ id, label: id, free: null })) };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type FetchMock = ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;

/** The requests of a method and a path, with their parsed JSON bodies. */
function requestsTo(fetchMock: FetchMock, method: string, path: string): unknown[] {
  return fetchMock.mock.calls
    .filter(([url, init]) => url === path && (init?.method ?? "GET") === method)
    .map(([, init]) => JSON.parse(String(init?.body)) as unknown);
}

/** Answers the setup's requests: the defaults, a created run, its start and the model list. */
function routeApi(overrides: Partial<Record<string, () => Promise<Response>>> = {}): FetchMock {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? "GET"} ${url}`;
      const override = overrides[key];
      if (override !== undefined) {
        return override();
      }
      if (key === "GET /api/defaults") {
        return jsonResponse(DEFAULTS);
      }
      if (key === "POST /api/runs") {
        return jsonResponse({ id: CREATED_ID }, 201);
      }
      if (key === `POST /api/runs/${CREATED_ID}/control`) {
        return jsonResponse({ id: CREATED_ID, status: "running", revision: 1 });
      }
      return jsonResponse({ error: `No route for ${key}.` }, 404);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Changes every seat to a mock player, which needs no model server. */
function chooseMockForEverySeat(): void {
  for (const select of screen.getAllByLabelText("Player type")) {
    fireEvent.change(select, { target: { value: "mock" } });
  }
}

function submit(): void {
  fireEvent.click(screen.getByRole("button", { name: "Create and start the run" }));
}

/** Renders the form and waits until its fields are there. */
async function renderForm(
  onCreated = vi.fn<(id: string) => void>(),
  onRunSaved = vi.fn<(id: string) => void>(),
) {
  render(<SetupForm onCreated={onCreated} onRunSaved={onRunSaved} />);
  await screen.findByRole("button", { name: "Create and start the run" });
  return onCreated;
}

describe("SetupForm", () => {
  beforeEach(() => {
    routeApi();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the defaults' problem and retries when the defaults cannot be loaded", async () => {
    const fetchMock = routeApi({
      "GET /api/defaults": async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    render(<SetupForm onCreated={() => undefined} onRunSaved={() => undefined} />);
    expect((await screen.findByRole("alert")).textContent).toBe("The server could not be reached.");

    fetchMock.mockImplementation(async () => jsonResponse(DEFAULTS));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "Create and start the run" });
  });

  it("blocks the submit while an LLM player has no model, and marks the field", async () => {
    const fetchMock = routeApi();
    await renderForm();

    submit();
    expect(await screen.findByText("Seat 1 needs a model id.")).toBeTruthy();
    expect(screen.getByText("Seat 5 needs a model id.")).toBeTruthy();
    const model = screen.getAllByLabelText("Model name")[0] as HTMLInputElement;
    expect(model.getAttribute("aria-invalid")).toBe("true");
    expect(model.getAttribute("aria-describedby")).toContain("seat-1-model-error");
    expect(screen.getByRole("alert").textContent).toBe(
      "5 problems need fixing before the run can be created.",
    );
    expect(requestsTo(fetchMock, "POST", "/api/runs")).toHaveLength(0);
  });

  it("clears the field error when the user fixes the field", async () => {
    await renderForm();
    submit();
    await screen.findByText("Seat 1 needs a model id.");

    fireEvent.change(screen.getAllByLabelText("Model name")[0] as HTMLInputElement, {
      target: { value: "gemma" },
    });
    await waitFor(() => expect(screen.queryByText("Seat 1 needs a model id.")).toBeNull());
  });

  it("creates a run of five mock players, starts it and opens it", async () => {
    const fetchMock = routeApi();
    const onRunSaved = vi.fn<(id: string) => void>();
    const onCreated = await renderForm(undefined, onRunSaved);
    chooseMockForEverySeat();

    submit();
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(CREATED_ID));
    expect(onRunSaved).toHaveBeenCalledWith(CREATED_ID);

    const [setup] = requestsTo(fetchMock, "POST", "/api/runs") as [
      {
        setup: {
          players: { kind: string; name: string }[];
          limits: unknown;
          maxRetries: number;
          viewMode: unknown;
          balanceVisibility: string;
          seed: string;
        };
      },
    ];
    expect(setup?.setup.players.map((player) => player.kind)).toEqual([
      "mock",
      "mock",
      "mock",
      "mock",
      "mock",
    ]);
    expect(setup?.setup.players.map((player) => player.name)).toEqual([
      "Ann",
      "Ben",
      "Cy",
      "Dee",
      "Eve",
    ]);
    expect(setup?.setup.limits).toEqual(DEFAULT_LIMITS);
    expect(setup?.setup.maxRetries).toBe(3);
    expect(setup?.setup.viewMode).toEqual({ kind: "spectator" });
    expect(setup?.setup.balanceVisibility).toBe("private");
    expect(setup?.setup.seed).toMatch(/\S/);
    expect(requestsTo(fetchMock, "POST", `/api/runs/${CREATED_ID}/control`)).toEqual([
      { action: "start" },
    ]);
    // The run is saved before it starts, and it is opened only after the start.
    const startedAt = fetchMock.mock.invocationCallOrder.at(-1) ?? 0;
    expect(onRunSaved.mock.invocationCallOrder[0]).toBeLessThan(startedAt);
    expect(onCreated.mock.invocationCallOrder[0]).toBeGreaterThan(startedAt);
  });

  it("sends null for a turn limit that is unlimited, and a number for the others", async () => {
    const fetchMock = routeApi();
    await renderForm();
    chooseMockForEverySeat();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Unlimited for discussion before choices" }),
    );
    expect((screen.getByLabelText("Discussion before choices") as HTMLInputElement).disabled).toBe(
      true,
    );

    submit();
    await waitFor(() => expect(requestsTo(fetchMock, "POST", "/api/runs")).toHaveLength(1));
    const [body] = requestsTo(fetchMock, "POST", "/api/runs") as [{ setup: { limits: unknown } }];
    expect(body.setup.limits).toEqual({ ...DEFAULT_LIMITS, preChoice: null });
  });

  it("sends null for unlimited retries, and a player view with its seat", async () => {
    const fetchMock = routeApi();
    await renderForm();
    chooseMockForEverySeat();
    fireEvent.click(screen.getByRole("checkbox", { name: "Unlimited for maximum retries" }));
    fireEvent.click(screen.getByLabelText("Player view"));
    fireEvent.change(screen.getByLabelText("Seat for the player view"), { target: { value: "3" } });

    submit();
    await waitFor(() => expect(requestsTo(fetchMock, "POST", "/api/runs")).toHaveLength(1));
    const [body] = requestsTo(fetchMock, "POST", "/api/runs") as [
      { setup: { maxRetries: unknown; viewMode: unknown } },
    ];
    expect(body.setup.maxRetries).toBeNull();
    expect(body.setup.viewMode).toEqual({ kind: "player", seat: 2 });
  });

  it("sends the balance visibility that was chosen, private by default", async () => {
    const fetchMock = routeApi();
    await renderForm();
    chooseMockForEverySeat();
    fireEvent.click(screen.getByLabelText("Public, as in the brief"));

    submit();
    await waitFor(() => expect(requestsTo(fetchMock, "POST", "/api/runs")).toHaveLength(1));
    const [body] = requestsTo(fetchMock, "POST", "/api/runs") as [
      { setup: { balanceVisibility: string } },
    ];
    expect(body.setup.balanceVisibility).toBe("public");
  });

  it("shows the server's reasons when it refuses the run, and starts nothing", async () => {
    const fetchMock = routeApi({
      "POST /api/runs": async () =>
        jsonResponse({ errors: ["Seat 2 needs a model id.", "The seed must not be empty."] }, 400),
    });
    const onCreated = await renderForm();
    chooseMockForEverySeat();

    submit();
    expect(
      (
        await screen.findByText("Seat 2 needs a model id. The seed must not be empty.")
      ).getAttribute("role"),
    ).toBe("alert");
    expect(onCreated).not.toHaveBeenCalled();
    expect(requestsTo(fetchMock, "POST", `/api/runs/${CREATED_ID}/control`)).toHaveLength(0);
  });

  it("stays on the form when the run was created but did not start, and links to the run", async () => {
    routeApi({
      [`POST /api/runs/${CREATED_ID}/control`]: async () =>
        jsonResponse({ error: `Run "${CREATED_ID}" is running. Only an idle run can start.` }, 409),
    });
    const onRunSaved = vi.fn<(id: string) => void>();
    const onCreated = await renderForm(undefined, onRunSaved);
    chooseMockForEverySeat();

    submit();
    expect((await screen.findByRole("alert")).textContent).toBe(
      `The run ${CREATED_ID} was created, but it did not start. Run "${CREATED_ID}" is running. Only an idle run can start. Open run ${CREATED_ID}`,
    );
    expect(screen.getByRole("link", { name: `Open run ${CREATED_ID}` }).getAttribute("href")).toBe(
      `#run=${CREATED_ID}`,
    );
    // Only the save reached the list: the run was not opened, because it did not start.
    expect(onRunSaved).toHaveBeenCalledWith(CREATED_ID);
    expect(onCreated).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Create and start the run" })).toBeTruthy();
  });

  it("loads the models of a server, and shows the wait and the reason when it fails", async () => {
    let answer: (response: Response) => void = () => undefined;
    const fetchMock = routeApi({
      "POST /api/llm/models": () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    await renderForm();

    fireEvent.click(screen.getAllByRole("button", { name: "Load models" })[0] as HTMLElement);
    expect(await screen.findByRole("button", { name: "Loading models…" })).toBeTruthy();
    answer(
      jsonResponse(
        { error: "The server could not be reached: connect ECONNREFUSED", kind: "unreachable" },
        502,
      ),
    );
    expect(await screen.findByText(/The models could not be loaded\./)).toBeTruthy();
    expect(screen.getByText(/ECONNREFUSED/)).toBeTruthy();
    expect(requestsTo(fetchMock, "POST", "/api/llm/models")).toEqual([
      { provider: "llamacpp", serverUrl: "http://localhost:33635" },
    ]);
  });

  it("offers the models of a server in the model field", async () => {
    routeApi({
      "POST /api/llm/models": async () => jsonResponse(modelList("gemma-a", "qwen-b")),
    });
    await renderForm();

    fireEvent.click(screen.getAllByRole("button", { name: "Load models" })[0] as HTMLElement);
    expect(await screen.findByText("2 models found. Pick one in the model field.")).toBeTruthy();
    const options = Array.from(document.querySelectorAll("#seat-1-models option"), (option) =>
      option.getAttribute("value"),
    );
    expect(options).toEqual(["gemma-a", "qwen-b"]);
  });

  it("copies the server, model and thinking level of an LLM seat to every other LLM seat", async () => {
    await renderForm();
    fireEvent.change(screen.getAllByLabelText("Server address")[0] as HTMLInputElement, {
      target: { value: "http://10.0.0.5:8080" },
    });
    fireEvent.change(screen.getAllByLabelText("Model name")[0] as HTMLInputElement, {
      target: { value: "gemma-a" },
    });
    fireEvent.change(screen.getAllByLabelText("Thinking level")[0] as HTMLSelectElement, {
      target: { value: "high" },
    });
    // Seat 3 is a mock player, so the copy skips it.
    fireEvent.change(screen.getAllByLabelText("Player type")[2] as HTMLSelectElement, {
      target: { value: "mock" },
    });

    fireEvent.click(
      screen.getAllByRole("button", { name: "Copy to all LLM players" })[0] as HTMLElement,
    );

    const serverFields = screen.getAllByLabelText("Server address") as HTMLInputElement[];
    const modelFields = screen.getAllByLabelText("Model name") as HTMLInputElement[];
    const thinking = screen.getAllByLabelText("Thinking level") as HTMLSelectElement[];
    // Seat 3 is a mock player with no server field, so the four LLM seats show the copied address.
    expect(serverFields.map((field) => field.value)).toEqual([
      "http://10.0.0.5:8080",
      "http://10.0.0.5:8080",
      "http://10.0.0.5:8080",
      "http://10.0.0.5:8080",
    ]);
    expect(modelFields.map((field) => field.value)).toEqual([
      "gemma-a",
      "gemma-a",
      "gemma-a",
      "gemma-a",
    ]);
    expect(thinking.map((field) => field.value)).toEqual(["high", "high", "high", "high"]);
  });

  it("clears the model list when the server address changes, typed or copied", async () => {
    routeApi({
      "POST /api/llm/models": async () => jsonResponse(modelList("gemma-a")),
    });
    await renderForm();
    const modelOptions = (seat: number) =>
      document.querySelectorAll(`#seat-${seat}-models option`).length;

    fireEvent.click(screen.getAllByRole("button", { name: "Load models" })[0] as HTMLElement);
    expect(await screen.findByText("1 models found. Pick one in the model field.")).toBeTruthy();
    expect(modelOptions(1)).toBe(1);

    // Typing a new address clears the list and its status.
    fireEvent.change(screen.getAllByLabelText("Server address")[0] as HTMLInputElement, {
      target: { value: "http://10.0.0.9:8080" },
    });
    expect(screen.queryByText(/models found/)).toBeNull();
    expect(modelOptions(1)).toBe(0);

    // Copying an address to the row clears that row's list too.
    fireEvent.click(screen.getAllByRole("button", { name: "Load models" })[1] as HTMLElement);
    await waitFor(() => expect(modelOptions(2)).toBe(1));
    fireEvent.click(
      screen.getAllByRole("button", { name: "Copy to all LLM players" })[0] as HTMLElement,
    );
    await waitFor(() => expect(modelOptions(2)).toBe(0));
    expect(modelOptions(1)).toBe(0);
  });

  it("drops a model answer that arrives after the server address changed", async () => {
    let answer: (response: Response) => void = () => undefined;
    routeApi({
      "POST /api/llm/models": () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    await renderForm();

    fireEvent.click(screen.getAllByRole("button", { name: "Load models" })[0] as HTMLElement);
    await screen.findByRole("button", { name: "Loading models…" });
    fireEvent.change(screen.getAllByLabelText("Server address")[0] as HTMLInputElement, {
      target: { value: "http://10.0.0.9:8080" },
    });
    await act(async () => {
      answer(jsonResponse(modelList("gemma-a")));
    });

    expect(document.querySelectorAll("#seat-1-models option")).toHaveLength(0);
    expect(screen.queryByText(/models found/)).toBeNull();
    expect(
      (screen.getAllByRole("button", { name: "Load models" })[0] as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("refuses a server address that is not an address, and does not call the server for models", async () => {
    const fetchMock = routeApi();
    await renderForm();
    fireEvent.change(screen.getAllByLabelText("Server address")[0] as HTMLInputElement, {
      target: { value: "  " },
    });

    fireEvent.click(screen.getAllByRole("button", { name: "Load models" })[0] as HTMLElement);
    expect(await screen.findByText(/Enter a valid server address first\./)).toBeTruthy();
    expect(requestsTo(fetchMock, "POST", "/api/llm/models")).toHaveLength(0);
  });
});
