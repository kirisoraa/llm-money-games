/**
 * The HTTP API of the run server (see docs/ARCHITECTURE.md, section 1.4). It exposes the runs, their
 * projected views and a server-sent events stream of updates, it asks the chat providers for model
 * lists on behalf of the browser, and it tells the browser which providers are ready to use. It uses the
 * run controller and the run store, and it never reads run files directly. The app has no authentication,
 * so main.ts binds it to localhost by default.
 *
 * Errors are JSON. A request that is not valid gets 400 with a readable message, an unknown run gets
 * 404, a run in the wrong status gets 409, and a failure inside the server gets 500 with a generic
 * message. A stack trace is written to the server log and never sent to the client.
 */

import { serveStatic } from "@hono/node-server/serve-static";
import { bodyLimit } from "hono/body-limit";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { Hono, type Context, type Next } from "hono";
import { streamSSE } from "hono/streaming";
import { SignInFlows } from "../auth/flows.js";
import { AuthFileWriteError, AuthStore } from "../auth/store.js";
import { SIGN_IN_UNAVAILABLE, TokenUnavailableError } from "../auth/tokenResponse.js";
import { type Seat, type TurnReply, DEFAULT_LIMITS, seatFromNumber } from "../engine/index.js";
import { PROVIDER_CATALOG, catalogEntry } from "../players/llm/catalog.js";
import {
  type CredentialSource,
  ProviderError,
  type ProviderErrorKind,
  type ProviderRegistry,
} from "../players/llm/provider.js";
import { createProviderRegistry } from "../players/llm/registry.js";
import { type ProviderCatalogEntry, cleanLlmSettings } from "../players/llm/settings.js";
import { DEFAULT_SYSTEM_PROMPT } from "../players/llm/systemPrompt.js";
import { RunController } from "../run/controller.js";
import { exportRun, projectRun } from "../run/projection.js";
import { RunStore, createRunId } from "../run/store.js";
import {
  type PlayerSetup,
  type RunRecord,
  type RunSetup,
  type RunStatus,
  type ViewMode,
  createRunRecord,
  validateRunSetup,
} from "../run/types.js";
import { createEnvCredentials } from "./credentials.js";

/**
 * The dependencies of the app. The events hub must be the one that the controller publishes to (see
 * createServerContext), or the streams miss the turns that the controller plays in the background.
 */
export interface AppDeps {
  controller: RunController;
  store: RunStore;
  /** The LLM providers, by id. A model list asks the provider of the request. */
  providers: ProviderRegistry;
  /** Where the providers route finds out whether an API key is set. It never sends a key value. */
  credentials: CredentialSource;
  authStore: AuthStore;
  signInFlows: SignInFlows;
  /**
   * The provider catalog that the providers route lists. It defaults to PROVIDER_CATALOG, and tests pass
   * their own entries.
   */
  catalog?: readonly ProviderCatalogEntry[];
  events: RunEvents;
  /**
   * The folder of the built web files (dist/web in production). When it is set, the files are served
   * and every other path that is not under /api gets index.html, so the web app can route on its own.
   */
  webDir?: string;
  /**
   * Host names, besides localhost, 127.0.0.1 and [::1], that the Host header may name. The configured
   * bind host and the ALLOWED_HOSTS names go here. Any port is allowed.
   */
  allowedHosts?: readonly string[];
  /** The time limit of a model list request in milliseconds. Defaults to MODEL_LIST_TIMEOUT_MS. */
  modelListTimeoutMs?: number;
}

/** The parts of the server that the app and the controller share. See createServerContext. */
export interface ServerContext {
  authStore: AuthStore;
  signInFlows: SignInFlows;
  providers: ProviderRegistry;
  credentials: CredentialSource;
  store: RunStore;
  events: RunEvents;
  controller: RunController;
}

/** The fields of an update event: the revision of the record and its status. */
export interface RunUpdate {
  revision: number;
  status: RunStatus;
}

/** Whether a provider can be used now, and a short text that says why. The text never holds a key value. */
export interface ProviderStatus {
  ready: boolean;
  detail: string;
}

/** A provider of the catalog, with its status. One entry of the providers route. */
export type ProviderListing = ProviderCatalogEntry & { status: ProviderStatus };

/** The control actions that the control route accepts. */
export type ControlAction = "start" | "pause" | "resume" | "retry" | "stop";

const CONTROL_ACTIONS: readonly string[] = ["start", "pause", "resume", "retry", "stop"];
/** The time between two comment pings on an events stream, in milliseconds. */
export const PING_INTERVAL_MS = 15_000;
/** How many new run ids to try when a run folder with the same id already exists. */
const ID_ATTEMPTS = 5;
/** The largest request body that the server reads, in bytes (1 MB). */
export const MAX_BODY_BYTES = 1024 * 1024;
/** How long a model list request may wait for the model server, in milliseconds. */
export const MODEL_LIST_TIMEOUT_MS = 15_000;
/** The host names that always pass the Host check, whatever the bind address is. */
const LOOPBACK_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Fans out the update events of the runs to the open streams. A publish is ignored when the revision is
 * not newer than the last one published for the run, so an update that reaches the hub twice (once from
 * the controller and once from a route) is sent only once.
 */
export class RunEvents {
  private readonly listeners = new Map<string, Set<(update: RunUpdate) => void>>();
  private readonly latest = new Map<string, number>();

  /** Calls the listener for every new update of the run. Returns the function that unsubscribes. */
  subscribe(id: string, listener: (update: RunUpdate) => void): () => void {
    const set = this.listeners.get(id) ?? new Set<(update: RunUpdate) => void>();
    set.add(listener);
    this.listeners.set(id, set);
    return () => {
      set.delete(listener);
      if (set.size === 0 && this.listeners.get(id) === set) {
        this.listeners.delete(id);
      }
    };
  }

  /** Sends the update of a record to the listeners of its run, unless the revision was sent already. */
  publish(record: Pick<RunRecord, "id" | "revision" | "status">): void {
    const last = this.latest.get(record.id);
    if (last !== undefined && record.revision <= last) {
      return;
    }
    this.latest.set(record.id, record.revision);
    const update: RunUpdate = { revision: record.revision, status: record.status };
    for (const listener of this.listeners.get(record.id) ?? []) {
      listener(update);
    }
  }
}

/** An error with the status and the JSON body to send. */
class HttpError extends Error {
  readonly status: ContentfulStatusCode;
  readonly body: Record<string, unknown>;

  constructor(status: ContentfulStatusCode, body: Record<string, unknown>) {
    super(typeof body.error === "string" ? body.error : "The request failed.");
    this.status = status;
    this.body = body;
  }
}

function badRequest(error: string): HttpError {
  return new HttpError(400, { error });
}

function notFound(error: string): HttpError {
  return new HttpError(404, { error });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads a JSON object from the request body. Anything else is a 400 with a readable message. */
async function readBody(c: Context): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw badRequest("The request body must be JSON.");
  }
  if (!isRecord(body)) {
    throw badRequest("The request body must be a JSON object.");
  }
  return body;
}

/**
 * The status of a catalog entry. A provider with no credential is ready. An environment variable is ready
 * when a key is set, and the text names the variable and never the key.
 */
function providerStatus(
  entry: ProviderCatalogEntry,
  credentials: CredentialSource,
  authStatus: ReturnType<AuthStore["status"]>,
): ProviderStatus {
  switch (entry.credential.kind) {
    case "none":
      return { ready: true, detail: "No key is needed." };
    case "env": {
      const { envVar } = entry.credential;
      return credentials.apiKey(envVar) === null
        ? { ready: false, detail: `Set ${envVar} in .env` }
        : { ready: true, detail: `${envVar} is set` };
    }
    case "sign-in":
      return authStatus[entry.credential.vendor].signedIn
        ? { ready: true, detail: "Signed in" }
        : { ready: false, detail: "Not signed in" };
  }
}

/** The view that a view query names: `spectator`, or `seat-1` to `seat-5`. Null for anything else. */
function parseView(text: string): ViewMode | null {
  if (text === "spectator") {
    return { kind: "spectator" };
  }
  const match = /^seat-([1-5])$/.exec(text);
  const seat = match?.[1] === undefined ? null : seatFromNumber(Number(match[1]));
  return seat === null ? null : { kind: "player", seat };
}

/**
 * The HTTP status for a provider failure. A missing credential is 401, a time limit is a gateway timeout,
 * and the rest are bad gateways.
 */
function statusOfProviderError(kind: ProviderErrorKind): ContentfulStatusCode {
  if (kind === "auth") {
    return 401;
  }
  return kind === "timeout" ? 504 : 502;
}

/**
 * True when a control method refused the change because of the run's status. The controller words these
 * errors as `Run "<id>" is <status>. ...` or `Run "<id>" has no open turn ...`.
 */
function isStatusConflict(id: string, error: unknown): boolean {
  return (
    messageOf(error).startsWith(`Run "${id}" is `) ||
    messageOf(error).startsWith(`Run "${id}" has `)
  );
}

/** True when the store refused to create a run because its folder already exists. */
function isExistingFolder(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  return typeof cause === "object" && cause !== null && "code" in cause && cause.code === "EEXIST";
}

/**
 * The host name of a host text such as `localhost:8787`, `[::1]:8787`, `::1` or `example.test`, in lower
 * case and without the port. Returns null for a text that is not a plain host, such as one with a user
 * name, a path or a space, so that `evil.test@localhost` can never pass as `localhost`.
 */
function hostNameOf(text: string): string | null {
  // A bare IPv6 address has several colons and no brackets, so it is bracketed before the check.
  const bracketed =
    text.includes(":") && !text.includes("[") && text.split(":").length > 2 ? `[${text}]` : text;
  const match = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:[0-9]{1,5})?$/i.exec(bracketed.trim());
  return match?.[1] === undefined ? null : match[1].toLowerCase();
}

/** The Host header of a request. Requests without one, such as in tests, use the URL's host. */
function hostHeaderOf(c: Context): string {
  const header = c.req.header("host");
  if (header !== undefined) {
    return header;
  }
  try {
    return new URL(c.req.url).host;
  } catch {
    return "";
  }
}

/** True when the Origin header names the same host (with port) as the Host header. */
function sameHost(origin: string, hostText: string): boolean {
  try {
    return new URL(origin).host === new URL(`http://${hostText}`).host;
  } catch {
    return false;
  }
}

/** True when the Content-Type is application/json, with or without parameters such as a charset. */
function isJsonContentType(value: string | undefined): boolean {
  return (
    value !== undefined && (value.split(";")[0] ?? "").trim().toLowerCase() === "application/json"
  );
}

/** A player with only the fields that the setup knows. */
function cleanPlayer(player: PlayerSetup): PlayerSetup {
  switch (player.kind) {
    case "human":
      return { kind: "human", name: player.name };
    case "mock":
      return { kind: "mock", name: player.name, strategy: player.strategy };
    case "llm":
      return { kind: "llm", name: player.name, llm: cleanLlmSettings(player.llm) };
  }
}

/**
 * A copy of a setup that has passed validateRunSetup, with only the known fields. A client may send
 * other fields, and they are dropped here so that they are never saved. Call it only after validation.
 */
function cleanSetup(setup: RunSetup): RunSetup {
  const { preChoice, postRound, market, negotiation } = setup.limits;
  return {
    players: setup.players.map(cleanPlayer),
    limits: { preChoice, postRound, market, negotiation },
    maxRetries: setup.maxRetries,
    seed: setup.seed,
    viewMode:
      setup.viewMode.kind === "player"
        ? { kind: "player", seat: setup.viewMode.seat }
        : { kind: "spectator" },
    balanceVisibility: setup.balanceVisibility,
  };
}

/**
 * Creates the run store, the events hub and the controller, and connects the hub to the controller, so
 * every save of a run, including the turns played in the background, reaches the events streams.
 */
export function createServerContext(options: {
  runsDir: string;
  providers?: ProviderRegistry;
  credentials?: CredentialSource;
  authStore?: AuthStore;
  tokenFetch?: typeof fetch;
}): ServerContext {
  const authStore = options.authStore ?? new AuthStore();
  const signInFlows = new SignInFlows(authStore, options.tokenFetch);
  const credentials =
    options.credentials ?? createEnvCredentials(process.env, authStore, options.tokenFetch);
  const providers = options.providers ?? createProviderRegistry({ credentials });
  const store = new RunStore(options.runsDir);
  const events = new RunEvents();
  const controller = new RunController({
    store,
    providers,
    now: () => new Date(),
    onChange: (record) => events.publish(record),
  });
  return { store, events, controller, authStore, signInFlows, credentials, providers };
}

/**
 * Builds the HTTP app. The routes are in the order of the API: health and defaults, the providers, the run
 * list and creation, one run's view and control, the human turns, the export, the model list and the events.
 * Every request first passes the host, origin, content type and body size checks.
 */
export function createApp(deps: AppDeps): Hono {
  const { controller, store, providers, credentials, events, authStore, signInFlows } = deps;
  const catalog = deps.catalog ?? PROVIDER_CATALOG;
  const modelListTimeoutMs = deps.modelListTimeoutMs ?? MODEL_LIST_TIMEOUT_MS;
  const allowedHosts = new Set<string>();
  for (const name of [...LOOPBACK_HOSTS, ...(deps.allowedHosts ?? [])]) {
    const host = hostNameOf(name);
    if (host === null) {
      throw new Error(`"${name}" is not a host name that the server can allow.`);
    }
    allowedHosts.add(host);
  }
  const app = new Hono();

  // The checks that every request passes. A DNS rebinding page sends its own host name, and a page on
  // another site sends its own origin. A form or a script can send text/plain without a check, so every
  // POST must be JSON.
  const limitBody = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) =>
      c.json({ error: `The request body must be at most ${MAX_BODY_BYTES} bytes.` }, 413),
  });
  app.use("*", async (c, next) => {
    const hostText = hostHeaderOf(c);
    const hostName = hostNameOf(hostText);
    if (hostName === null || !allowedHosts.has(hostName)) {
      return c.json(
        { error: "The Host header names a host that this server does not allow." },
        403,
      );
    }
    const origin = c.req.header("origin");
    if (origin !== undefined && !sameHost(origin, hostText)) {
      return c.json({ error: "The request comes from another site." }, 403);
    }
    if (c.req.method === "POST") {
      if (!isJsonContentType(c.req.header("content-type"))) {
        return c.json({ error: "The request must have the Content-Type application/json." }, 415);
      }
      return limitBody(c, next);
    }
    return next();
  });

  /** Sends the record's update to the events hub. Called after every action of a route. */
  const announce = async (id: string): Promise<RunRecord> => {
    const record = await controller.get(id);
    events.publish(record);
    return record;
  };

  /**
   * The record of a run, or a 404. The controller loads a run from disk when it is not in memory. A
   * load that fails for another reason, such as a damaged file, is an error of the server.
   */
  const recordOf = async (id: string): Promise<RunRecord> => {
    try {
      return await controller.get(id);
    } catch (error) {
      const summary = (await store.list()).find((item) => item.id === id);
      if (summary === undefined) {
        throw notFound(`Run "${id}" does not exist.`);
      }
      if (summary.status === "damaged") {
        throw new HttpError(500, { error: `Run "${id}" could not be loaded: ${summary.error}` });
      }
      throw error;
    }
  };

  app.onError((error, c) => {
    if (error instanceof HttpError) {
      return c.json(error.body, error.status);
    }
    console.error("The request failed:", error);
    return c.json({ error: "The server could not finish the request." }, 500);
  });

  app.notFound((c) => c.json({ error: "Not found." }, 404));

  app.get("/api/health", (c) => c.json({ status: "ok" }));

  app.get("/api/defaults", (c) =>
    c.json({ DEFAULT_SYSTEM_PROMPT, DEFAULT_LIMITS: structuredClone(DEFAULT_LIMITS) }),
  );

  // Only the catalog entries that have a registered provider are listed. The status never holds a key.
  app.get("/api/providers", (c) => {
    const authStatus = authStore.status();
    const providersListed: ProviderListing[] = catalog
      .filter((entry) => providers.get(entry.id) !== null)
      .map((entry) => ({ ...entry, status: providerStatus(entry, credentials, authStatus) }));
    return c.json({ providers: providersListed });
  });

  const authVendor = (c: Context) => {
    const vendor = c.req.param("vendor");
    if (vendor !== "codex" && vendor !== "claude") throw notFound("Unknown sign-in vendor.");
    return vendor;
  };

  const flowOf = (vendor: ReturnType<typeof authVendor>, flowId: unknown) => {
    if (typeof flowId !== "string" || !flowId) throw badRequest("A flowId is required.");
    if (!signInFlows.owns(vendor, flowId)) throw notFound("Unknown sign-in flow.");
    return flowId;
  };

  app.get("/api/auth/status", (c) => c.json(authStore.status()));
  app.get("/api/auth/flows/:flowId", (c) => c.json(signInFlows.status(c.req.param("flowId"))));

  app.post("/api/auth/:vendor/start", async (c) => {
    const vendor = authVendor(c);
    const { mode } = await readBody(c);
    if (mode !== "browser" && mode !== "paste") throw badRequest("Invalid sign-in mode.");
    try {
      return c.json(await signInFlows.start(vendor, mode));
    } catch {
      return c.json({ error: "Could not start sign-in." }, 500);
    }
  });

  app.post("/api/auth/:vendor/complete", async (c) => {
    const vendor = authVendor(c);
    const { flowId, input } = await readBody(c);
    const id = flowOf(vendor, flowId);
    if (typeof input !== "string" || !input.trim())
      throw badRequest("An authorization code is required.");
    try {
      await signInFlows.complete(id, input);
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof TokenUnavailableError)
        return c.json({ error: SIGN_IN_UNAVAILABLE }, 502);
      if (error instanceof AuthFileWriteError) return c.json({ error: error.message }, 500);
      throw badRequest("Could not complete sign-in. Check the authorization code or start again.");
    }
  });

  app.post("/api/auth/:vendor/cancel", async (c) => {
    const vendor = authVendor(c);
    const { flowId } = await readBody(c);
    signInFlows.cancel(flowOf(vendor, flowId));
    return c.json({ ok: true });
  });

  app.post("/api/auth/:vendor/sign-out", (c) => {
    const vendor = authVendor(c);
    signInFlows.cancelActive(vendor);
    authStore.remove(vendor);
    return c.json({ ok: true });
  });

  app.get("/api/runs", async (c) => c.json({ runs: await store.list() }));

  app.post("/api/runs", async (c) => {
    const body = await readBody(c);
    const setup: unknown = body.setup;
    if (!isRecord(setup)) {
      throw new HttpError(400, { errors: ["The request needs a run setup object named setup."] });
    }
    const submitted = setup as unknown as RunSetup;
    const errors = validateRunSetup(submitted);
    if (errors.length > 0) {
      throw new HttpError(400, { errors });
    }
    const clean = cleanSetup(submitted);
    const now = new Date();
    for (let attempt = 1; ; attempt += 1) {
      const id = createRunId(now);
      const record = createRunRecord(clean, id, now);
      try {
        await store.create(record);
        return c.json({ id }, 201);
      } catch (error) {
        if (!isExistingFolder(error) || attempt >= ID_ATTEMPTS) {
          throw error;
        }
      }
    }
  });

  app.get("/api/runs/:id", async (c) => {
    const record = await recordOf(c.req.param("id"));
    const requested = c.req.query("view");
    const view = requested === undefined ? record.setup.viewMode : parseView(requested);
    if (view === null) {
      throw badRequest('The view must be "spectator", "seat-1" to "seat-5", or left out.');
    }
    return c.json(projectRun(record, view));
  });

  app.post("/api/runs/:id/control", async (c) => {
    const id = c.req.param("id");
    const body = await readBody(c);
    const action = body.action;
    if (typeof action !== "string" || !CONTROL_ACTIONS.includes(action)) {
      throw badRequest(`The action must be one of: ${CONTROL_ACTIONS.join(", ")}.`);
    }
    await recordOf(id);
    const methods: Record<ControlAction, (runId: string) => Promise<void>> = {
      start: (runId) => controller.start(runId),
      pause: (runId) => controller.pause(runId),
      resume: (runId) => controller.resume(runId),
      retry: (runId) => controller.retry(runId),
      stop: (runId) => controller.stop(runId),
    };
    try {
      await methods[action as ControlAction](id);
    } catch (error) {
      if (isStatusConflict(id, error)) {
        throw new HttpError(409, { error: messageOf(error) });
      }
      throw error;
    }
    const record = await announce(id);
    return c.json({ id, status: record.status, revision: record.revision });
  });

  app.post("/api/runs/:id/turns", async (c) => {
    const id = c.req.param("id");
    const body = await readBody(c);
    const seat = typeof body.seat === "number" ? seatFromNumber(body.seat) : null;
    if (seat === null) {
      throw badRequest("The seat must be a whole number from 1 to 5.");
    }
    if (!isRecord(body.reply)) {
      throw badRequest("The reply must be a JSON object.");
    }
    await recordOf(id);
    const result = await controller.submitHuman(id, seat as Seat, body.reply as TurnReply);
    const record = await announce(id);
    if (!result.ok) {
      return c.json({ error: result.error }, 400);
    }
    return c.json({ ok: true, status: record.status, revision: record.revision });
  });

  app.get("/api/runs/:id/export", async (c) => {
    const id = c.req.param("id");
    const record = await recordOf(id);
    // README: this route is a spectator export. It uses exportRun, which holds every secret of the run,
    // including the seed, the system prompts and the replies of every seat. Do not send it to a player.
    const text = `${JSON.stringify(exportRun(record), null, 2)}\n`;
    return c.body(text, 200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${id}.json"`,
    });
  });

  app.post("/api/llm/models", async (c) => {
    const body = await readBody(c);
    // A request without a provider asks for llama.cpp, as the first version of this route did.
    const providerText = body.provider === undefined ? "llamacpp" : body.provider;
    const entry = typeof providerText === "string" ? catalogEntry(providerText) : null;
    const provider = entry === null ? null : providers.get(entry.id);
    if (entry === null || provider === null) {
      const names = PROVIDER_CATALOG.map((item) => item.id).join(", ");
      throw badRequest(`The provider must be one of: ${names}.`);
    }
    const serverUrl = body.serverUrl;
    if (entry.needsServerUrl && (typeof serverUrl !== "string" || serverUrl.trim() === "")) {
      throw badRequest("The server URL must be text, such as http://localhost:33635.");
    }
    const query = { serverUrl: typeof serverUrl === "string" ? serverUrl : undefined };
    // The call stops at the request's own abort (the client left) or at the time limit, whichever is first.
    const timeout = AbortSignal.timeout(modelListTimeoutMs);
    try {
      const models = await provider.listModels(query, AbortSignal.any([c.req.raw.signal, timeout]));
      return c.json({ models });
    } catch (error) {
      if (timeout.aborted && !c.req.raw.signal.aborted) {
        return c.json({ error: "The model server did not answer in time.", kind: "timeout" }, 504);
      }
      if (error instanceof ProviderError) {
        return c.json(
          { error: error.message, kind: error.kind },
          statusOfProviderError(error.kind),
        );
      }
      throw error;
    }
  });

  app.get("/api/runs/:id/events", async (c) => {
    const id = c.req.param("id");
    await recordOf(id);
    return streamSSE(c, async (stream) => {
      let closed: () => void = () => undefined;
      const done = new Promise<void>((resolve) => {
        closed = resolve;
      });
      stream.onAbort(closed);
      c.req.raw.signal.addEventListener("abort", closed, { once: true });

      // Sends are queued, so the updates arrive in the order they were published.
      let queue: Promise<void> = Promise.resolve();
      const send = (update: RunUpdate): void => {
        queue = queue.then(() =>
          stream.writeSSE({ event: "update", data: JSON.stringify(update) }),
        );
      };
      const unsubscribe = events.subscribe(id, send);
      const ping = setInterval(() => {
        void stream.write(": ping\n\n");
      }, PING_INTERVAL_MS);
      try {
        // The current state comes after the subscription, so no change is missed in between.
        const current = await controller.get(id);
        send({ revision: current.revision, status: current.status });
        await done;
      } finally {
        clearInterval(ping);
        unsubscribe();
      }
    });
  });

  if (deps.webDir !== undefined) {
    const root = deps.webDir;
    const files = serveStatic({ root });
    const index = serveStatic({ root, path: "index.html" });
    // serveStatic resolves to the response of the file or of the fallback, and Hono keeps a response that
    // a middleware returns. The types of serveStatic say void, so the responses are cast.
    const fallback = (c: Context, next: Next): Promise<void> => index(c, next) as Promise<void>;
    const serveWeb = (c: Context, next: Next): Promise<void> =>
      files(c, () => fallback(c, next)) as Promise<void>;
    app.get("/*", (c, next) => (c.req.path.startsWith("/api/") ? next() : serveWeb(c, next)));
  }

  return app;
}
