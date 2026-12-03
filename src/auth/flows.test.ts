import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startCallbackServer } from "./callbackServer.js";
import { CLAUDE_PASTE_REDIRECT } from "./claude.js";
import { SignInFlows } from "./flows.js";
import { AuthStore } from "./store.js";

let folder: string;
let store: AuthStore;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "oauth-flows-"));
  store = new AuthStore(join(folder, "auth.json"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const token = (access_token = "access") =>
  Response.json({ access_token, refresh_token: "refresh", expires_in: 3600 });

it.each([
  (state: string) => `http://localhost/callback?code=accepted&state=${state}`,
  (state: string) => `accepted#${state}`,
  (state: string) => `code=accepted&state=${state}`,
  () => " accepted ",
])("completes a pasted input", async (input) => {
  const fetcher = vi.fn<typeof fetch>(async () => token());
  const flows = new SignInFlows(store, fetcher);
  const { flowId, url, mode } = await flows.start("claude", "paste");
  try {
    const params = new URL(url).searchParams;
    const state = params.get("state")!;
    expect(mode).toBe("paste");
    expect(params.get("redirect_uri")).toBe(CLAUDE_PASTE_REDIRECT);
    expect(params.get("code_challenge")).toBe(
      createHash("sha256").update(state).digest("base64url"),
    );
    await expect(flows.complete(flowId, "code#wrong")).rejects.toThrow("state mismatch");
    expect(fetcher).not.toHaveBeenCalled();
    expect(flows.status(flowId)).toEqual({ state: "pending", notice: null });
    await flows.complete(flowId, input(state));
    expect(JSON.parse(fetcher.mock.calls[0]?.[1]?.body as string)).toMatchObject({
      code: "accepted",
      state,
    });
    expect(flows.status(flowId)).toEqual({ state: "done" });
    expect(store.read("claude")).toMatchObject({ access: "access" });
  } finally {
    flows.cancel(flowId);
  }
});

it("uses a free Claude port when occupied and saves the browser callback automatically", async () => {
  const occupied = await startCallbackServer({
    port: 0,
    path: "/occupied",
    state: "unused",
  });
  const port = Number(new URL(occupied.redirectUri).port);
  const fetcher = vi.fn<typeof fetch>(async () => token());
  const flows = new SignInFlows(store, fetcher, { claude: port });
  let id: string | undefined;
  try {
    const { flowId, url, mode } = await flows.start("claude", "browser");
    id = flowId;
    const params = new URL(url).searchParams;
    const redirect = params.get("redirect_uri")!;
    expect(mode).toBe("browser");
    expect(redirect).toMatch(/^http:\/\/localhost:\d+\/callback$/);
    expect(new URL(redirect).port).not.toBe(String(port));
    const response = await fetch(
      `${redirect.replace("localhost", "127.0.0.1")}?code=browser&state=${params.get("state")}`,
    );
    expect(response.status).toBe(200);
    await response.text();
    await vi.waitFor(() => expect(flows.status(flowId)).toEqual({ state: "done" }));
    expect(store.read("claude")).toMatchObject({ access: "access" });
    expect(JSON.parse(fetcher.mock.calls[0]?.[1]?.body as string)).toMatchObject({
      code: "browser",
      redirect_uri: redirect,
    });
  } finally {
    if (id) flows.cancel(id);
    occupied.close();
  }
});

it("explains the Codex port conflict and accepts a pasted redirect instead", async () => {
  const occupied = await startCallbackServer({
    port: 0,
    path: "/occupied",
    state: "unused",
  });
  const payload = Buffer.from(
    JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "id" } }),
  ).toString("base64url");
  const port = Number(new URL(occupied.redirectUri).port);
  const flows = new SignInFlows(store, async () => token(`a.${payload}.b`), { codex: port });
  let id: string | undefined;
  try {
    const { flowId, url, mode } = await flows.start("codex", "browser");
    id = flowId;
    expect(mode).toBe("paste");
    expect(flows.status(flowId)).toEqual({
      state: "pending",
      notice: expect.stringContaining(String(port)),
    });
    const params = new URL(url).searchParams;
    await flows.complete(
      flowId,
      `${params.get("redirect_uri")}?code=pasted&state=${params.get("state")}`,
    );
    expect(flows.status(flowId)).toEqual({ state: "done" });
    expect(store.read("codex")).toMatchObject({ accountId: "id" });
  } finally {
    if (id) flows.cancel(id);
    occupied.close();
  }
});

it("supersedes a running exchange and never saves its late credentials", async () => {
  let respond!: (response: Response) => void;
  const fetcher = vi.fn<typeof fetch>(
    () =>
      new Promise((resolve) => {
        respond = resolve;
      }),
  );
  const flows = new SignInFlows(store, fetcher);
  const first = await flows.start("claude", "paste");
  const completion = flows.complete(first.flowId, "old-code");
  const second = await flows.start("claude", "paste");
  try {
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(flows.status(first.flowId)).toEqual({
      state: "error",
      error: expect.stringContaining("cancelled"),
    });
    expect(flows.status(second.flowId)).toEqual({ state: "pending", notice: null });
    respond(token());
    await expect(completion).rejects.toThrow("cancelled");
    expect(store.read("claude")).toBeNull();
  } finally {
    flows.cancel(second.flowId);
  }
  await expect(flows.complete(second.flowId, "code")).rejects.toThrow("No sign-in");
});

it("expires a pending paste flow after ten minutes", async () => {
  vi.useFakeTimers();
  try {
    const fetcher = vi.fn<typeof fetch>(async () => token());
    const flows = new SignInFlows(store, fetcher);
    const { flowId } = await flows.start("claude", "paste");
    vi.advanceTimersByTime(599_999);
    expect(flows.status(flowId)).toEqual({ state: "pending", notice: null });
    vi.advanceTimersByTime(1);
    expect(flows.status(flowId)).toEqual({
      state: "error",
      error: expect.stringContaining("timed out"),
    });
    await expect(flows.complete(flowId, "expired-code")).rejects.toThrow("No sign-in");
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("releases the preferred port when replacing a browser flow that is still binding", async () => {
  const reservation = await startCallbackServer({ port: 0, path: "/reserved", state: "unused" });
  const port = Number(new URL(reservation.redirectUri).port);
  reservation.close();
  const flows = new SignInFlows(
    store,
    vi.fn<typeof fetch>(async () => token()),
    { claude: port },
  );
  const first = expect(flows.start("claude", "browser")).rejects.toThrow("cancelled");
  await Promise.resolve();
  const replacement = await flows.start("claude", "browser");
  try {
    await first;
    expect(new URL(replacement.url).searchParams.get("redirect_uri")).toBe(
      `http://localhost:${port}/callback`,
    );
  } finally {
    flows.cancel(replacement.flowId);
  }
});

it("reports an OAuth callback error without reflecting its description", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => token());
  const flows = new SignInFlows(store, fetcher, { codex: 0 });
  const { flowId, url } = await flows.start("codex", "browser");
  try {
    const params = new URL(url).searchParams;
    const redirect = params.get("redirect_uri")!.replace("localhost", "127.0.0.1");
    const response = await fetch(
      `${redirect}?state=${params.get("state")}&error=access_denied&error_description=private`,
    );
    expect(response.status).toBe(400);
    await response.text();
    expect(flows.status(flowId)).toEqual({ state: "error", error: "Authorization failed." });
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    flows.cancel(flowId);
  }
});
