import { randomUUID } from "node:crypto";
import { SIGN_IN_TIMEOUT, startCallbackServer } from "./callbackServer.js";
import {
  CLAUDE_PATH,
  CLAUDE_PASTE_REDIRECT,
  CLAUDE_PORT,
  claudeAuthorizeUrl,
  exchangeClaude,
} from "./claude.js";
import { CODEX_PATH, CODEX_PORT, codexAuthorizeUrl, exchangeCodex } from "./codex.js";
import { createPkce, createState } from "./pkce.js";
import { AuthFileWriteError, AuthStore } from "./store.js";
import { SIGN_IN_UNAVAILABLE, TokenUnavailableError } from "./tokenResponse.js";

type Vendor = "codex" | "claude";
type Mode = "browser" | "paste";
type Status =
  | { state: "pending"; notice: string | null }
  | { state: "done" }
  | { state: "error"; error: string };
type TerminalStatus = Exclude<Status, { state: "pending" }>;
type Flow = {
  vendor: Vendor;
  controller: AbortController;
  result: Status;
  exchange?: (code: string) => Promise<void>;
  state: string;
  timer: ReturnType<typeof setTimeout>;
};

function parseInput(input: string): { code?: string | null; state?: string | null } {
  const value = input.trim();
  let params: URLSearchParams | undefined;
  try {
    params = new URL(value).searchParams;
  } catch {
    if (value.includes("#")) {
      const [code, state] = value.split("#", 2);
      return { code, state };
    }
    if (value.includes("code=")) params = new URLSearchParams(value);
  }
  if (!params) return { code: value };
  const error = params.get("error");
  if (error !== null) throw new Error("Authorization failed.");
  return { code: params.get("code"), state: params.get("state") };
}

export class SignInFlows {
  private readonly active = new Map<Vendor, string>();
  private readonly binding = new Map<Vendor, Promise<void>>();
  private readonly flows = new Map<string, Flow>();

  constructor(
    private readonly store = new AuthStore(),
    private readonly fetcher = fetch,
    private readonly ports: Partial<Record<Vendor, number>> = {},
  ) {}

  async start(vendor: Vendor, mode: Mode): Promise<{ flowId: string; url: string; mode: Mode }> {
    const previous = this.active.get(vendor);
    if (previous) this.cancel(previous);
    const flowId = randomUUID();
    const controller = new AbortController();
    const { signal } = controller;
    const { verifier, challenge } = createPkce();
    const state = vendor === "claude" ? verifier : createState();
    const timer = setTimeout(
      () => this.finish(flowId, { state: "error", error: "Sign-in timed out." }),
      SIGN_IN_TIMEOUT,
    );
    timer.unref();
    const flow: Flow = {
      vendor,
      controller,
      state,
      result: { state: "pending", notice: null },
      timer,
    };
    this.flows.set(flowId, flow);
    this.active.set(vendor, flowId);

    let callback: Awaited<ReturnType<typeof startCallbackServer>> | undefined;
    const port = this.ports[vendor] ?? (vendor === "codex" ? CODEX_PORT : CLAUDE_PORT);
    let redirectUri =
      vendor === "codex" ? `http://localhost:${port}${CODEX_PATH}` : CLAUDE_PASTE_REDIRECT;
    try {
      if (mode === "browser") {
        // Wait for a superseded bind to release the port before trying it again.
        const priorBind = this.binding.get(vendor);
        let release!: () => void;
        const binding = new Promise<void>((resolve) => {
          release = resolve;
        });
        this.binding.set(vendor, binding);
        try {
          await priorBind;
          signal.throwIfAborted();
          const path = vendor === "codex" ? CODEX_PATH : CLAUDE_PATH;
          try {
            callback = await startCallbackServer({
              port,
              path,
              state,
              signal,
            });
          } catch (error) {
            signal.throwIfAborted();
            if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
            if (vendor === "claude")
              callback = await startCallbackServer({ port: 0, path, state, signal });
            else {
              mode = "paste";
              flow.result = {
                state: "pending",
                notice: `Codex callback port ${port} is in use. Paste the redirect URL or authorization code to continue.`,
              };
            }
          }
          if (callback) redirectUri = callback.redirectUri;
        } finally {
          if (this.binding.get(vendor) === binding) this.binding.delete(vendor);
          release();
        }
      }
      signal.throwIfAborted();
      const url =
        vendor === "codex"
          ? codexAuthorizeUrl(challenge, state, redirectUri)
          : claudeAuthorizeUrl(challenge, verifier, redirectUri);
      const exchange = async (code: string) => {
        signal.throwIfAborted();
        flow.exchange = undefined; // Claim the flow before any asynchronous work.
        flow.result = { state: "pending", notice: null };
        callback?.close();
        try {
          if (vendor === "codex") {
            const credential = await exchangeCodex(
              code,
              verifier,
              signal,
              this.fetcher,
              redirectUri,
            );
            signal.throwIfAborted();
            this.store.save(vendor, credential);
          } else {
            const credential = await exchangeClaude(
              code,
              verifier,
              redirectUri,
              signal,
              this.fetcher,
            );
            signal.throwIfAborted();
            this.store.save(vendor, credential);
          }
          this.finish(flowId, { state: "done" });
        } catch (error) {
          if (error instanceof TokenUnavailableError) {
            console.error(`${vendor} sign-in: ${error.message}`);
            if (!signal.aborted) {
              flow.exchange = exchange;
              flow.result = { state: "pending", notice: SIGN_IN_UNAVAILABLE };
            }
          } else {
            this.fail(
              flowId,
              error instanceof AuthFileWriteError
                ? error.message
                : "Could not exchange the authorization code.",
            );
          }
          throw error;
        }
      };
      flow.exchange = exchange;
      if (callback) {
        void callback.code
          .then(
            (code) => flow.exchange?.(code),
            () => {
              if (flow.exchange) this.fail(flowId, "Authorization failed.");
            },
          )
          .catch(() => undefined); // Exchange errors have already been recorded.
      }
      return { flowId, url, mode };
    } catch (error) {
      this.fail(flowId, "Could not start sign-in.");
      throw error;
    }
  }

  async complete(flowId: string, pastedInput: string): Promise<void> {
    const flow = this.flows.get(flowId);
    if (!flow?.exchange) throw new Error("No sign-in is waiting for a code.");
    const { code, state } = parseInput(pastedInput);
    if (state != null && state !== flow.state) throw new Error("OAuth state mismatch.");
    if (!code) throw new Error("Missing authorization code.");
    await flow.exchange(code);
  }

  owns(vendor: Vendor, flowId: string): boolean {
    return this.flows.get(flowId)?.vendor === vendor;
  }

  status(flowId: string): Status {
    return this.flows.get(flowId)?.result ?? { state: "error", error: "Unknown sign-in flow." };
  }

  cancelActive(vendor: Vendor): void {
    const id = this.active.get(vendor);
    if (id) this.cancel(id);
  }

  cancel(flowId: string): void {
    this.fail(flowId, "Sign-in cancelled.");
  }

  private fail(flowId: string, error: string): void {
    this.finish(flowId, { state: "error", error });
  }

  private finish(flowId: string, result: TerminalStatus): void {
    const flow = this.flows.get(flowId);
    if (!flow || flow.result.state !== "pending") return;
    flow.result = result;
    flow.state = "";
    flow.exchange = undefined;
    clearTimeout(flow.timer);
    this.active.delete(flow.vendor);
    flow.controller.abort(new Error(result.state === "done" ? "Sign-in complete." : result.error));
  }
}
