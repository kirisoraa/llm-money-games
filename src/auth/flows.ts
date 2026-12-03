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
import { AuthStore } from "./store.js";

type Vendor = "codex" | "claude";
type Mode = "browser" | "paste";
type Status = "pending" | "done" | { error: string };
type Flow = {
  vendor: Vendor;
  controller: AbortController;
  result: Status;
  notice?: string;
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
  if (error !== null)
    throw new Error(params.get("error_description") || error || "Authorization failed.");
  return { code: params.get("code"), state: params.get("state") };
}

export class SignInFlows {
  private readonly active = new Map<Vendor, string>();
  private readonly binding = new Map<Vendor, Promise<void>>();
  private readonly flows = new Map<string, Flow>();

  constructor(
    private readonly store = new AuthStore(),
    private readonly fetcher = fetch,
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
      () => this.finish(flowId, { error: "Sign-in timed out." }),
      SIGN_IN_TIMEOUT,
    );
    timer.unref();
    const flow: Flow = { vendor, controller, state, result: "pending", timer };
    this.flows.set(flowId, flow);
    this.active.set(vendor, flowId);

    let callback: Awaited<ReturnType<typeof startCallbackServer>> | undefined;
    let redirectUri = CLAUDE_PASTE_REDIRECT;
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
              port: vendor === "codex" ? CODEX_PORT : CLAUDE_PORT,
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
              flow.notice =
                "Codex callback port 1455 is in use. Paste the redirect URL or authorization code to continue.";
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
          ? codexAuthorizeUrl(challenge, state)
          : claudeAuthorizeUrl(challenge, verifier, redirectUri);
      const exchange = async (code: string) => {
        signal.throwIfAborted();
        flow.exchange = undefined; // Claim the flow before any asynchronous work.
        flow.notice = undefined;
        callback?.close();
        try {
          if (vendor === "codex") {
            const credential = await exchangeCodex(code, verifier, signal, this.fetcher);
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
          this.finish(flowId, "done");
        } catch (error) {
          this.fail(flowId, error);
          throw error;
        }
      };
      flow.exchange = exchange;
      if (callback) {
        void callback.code
          .then(
            (code) => flow.exchange?.(code),
            (error) => {
              if (flow.exchange) this.fail(flowId, error);
            },
          )
          .catch(() => undefined); // Exchange errors have already been recorded.
      }
      return { flowId, url, mode };
    } catch (error) {
      this.fail(flowId, error);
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

  status(flowId: string): Status {
    const flow = this.flows.get(flowId);
    if (!flow) return { error: "Unknown sign-in flow." };
    // A port conflict is actionable but nonterminal: start() returns mode 'paste'.
    return flow.notice ? { error: flow.notice } : flow.result;
  }

  cancel(flowId: string): void {
    this.finish(flowId, { error: "Sign-in cancelled." });
  }

  private fail(flowId: string, error: unknown): void {
    this.finish(flowId, { error: error instanceof Error ? error.message : "Sign-in failed." });
  }

  private finish(flowId: string, result: Exclude<Status, "pending">): void {
    const flow = this.flows.get(flowId);
    if (!flow || flow.result !== "pending") return;
    flow.result = result;
    flow.state = "";
    flow.exchange = undefined;
    flow.notice = undefined;
    clearTimeout(flow.timer);
    this.active.delete(flow.vendor);
    flow.controller.abort(new Error(result === "done" ? "Sign-in complete." : result.error));
  }
}
