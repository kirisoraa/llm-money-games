/**
 * Starts the run server (see docs/ARCHITECTURE.md, section 1.4). The port comes from PORT (default 8787)
 * and the host from HOST (default 127.0.0.1). The runs are kept under RUNS_DIR (default `runs/`). The
 * Host header may name localhost, 127.0.0.1, [::1], the HOST value and the comma-separated names in
 * ALLOWED_HOSTS. In production (NODE_ENV=production) the built web files are served from dist/web. When the
 * server starts, the settings file (ENV_FILE, default `.env`) is loaded into the environment, and the API
 * keys are read from there.
 *
 * Importing this file has no side effects. The server starts only when this file is run directly.
 */

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import type { CredentialSource, ProviderRegistry } from "../players/llm/provider.js";
import { createProviderRegistry } from "../players/llm/registry.js";
import { createApp, createServerContext } from "./app.js";
import { createEnvCredentials } from "./credentials.js";
import { loadDotEnv } from "./env.js";

export const DEFAULT_PORT = 8787;
export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_RUNS_DIR = "runs";
const WEB_DIR = "dist/web";

/** The settings of the server. The providers are passed in, so tests can use fake ones. */
export interface ServerOptions {
  port: number;
  host: string;
  runsDir: string;
  providers: ProviderRegistry;
  /** The credential source that the providers route reads. */
  credentials: CredentialSource;
  /** The built web folder to serve, or undefined to serve no web files. */
  webDir?: string;
  /** Host names, besides localhost, 127.0.0.1, [::1] and the host, that the Host header may name. */
  allowedHosts?: string[];
}

/** A started server. `port` is the port it listens on, which differs from the request when it is 0. */
export interface RunningServer {
  port: number;
  close(): Promise<void>;
}

/** The port from the PORT variable. Throws when it is not a whole number from 0 to 65535. */
function portFrom(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_PORT;
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a whole number from 0 to 65535, not "${raw}".`);
  }
  return port;
}

/** The comma-separated host names of ALLOWED_HOSTS. Blank entries are left out. */
function listFrom(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
}

/** The server settings from the environment variables, without the provider. Throws on a bad PORT. */
export function configFromEnv(
  env: NodeJS.ProcessEnv,
): Omit<ServerOptions, "providers" | "credentials"> {
  return {
    port: portFrom(env.PORT),
    host: env.HOST?.trim() || DEFAULT_HOST,
    runsDir: env.RUNS_DIR?.trim() || DEFAULT_RUNS_DIR,
    allowedHosts: listFrom(env.ALLOWED_HOSTS),
    webDir: env.NODE_ENV === "production" ? WEB_DIR : undefined,
  };
}

/**
 * Starts the server and resolves once it listens. The run store, the events hub and the controller are
 * built here, and the controller publishes to the hub, so the streams see every change.
 */
export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const context = createServerContext({ runsDir: options.runsDir, providers: options.providers });
  const app = createApp({
    controller: context.controller,
    store: context.store,
    providers: options.providers,
    credentials: options.credentials,
    events: context.events,
    webDir: options.webDir,
    allowedHosts: [options.host, ...(options.allowedHosts ?? [])],
  });
  return new Promise<RunningServer>((resolve, reject) => {
    const server = serve(
      { fetch: app.fetch, port: options.port, hostname: options.host },
      (info) => {
        resolve({
          port: info.port,
          close: () =>
            // Since Node 19, close() also closes the idle keep-alive connections.
            new Promise<void>((done, fail) => {
              server.close((error) => (error === undefined ? done() : fail(error)));
            }),
        });
      },
    );
    server.once("error", reject);
  });
}

async function main(): Promise<void> {
  loadDotEnv();
  const config = configFromEnv(process.env);
  const credentials = createEnvCredentials(process.env);
  const providers = createProviderRegistry({ credentials });
  const server = await startServer({ ...config, providers, credentials });
  console.log(`Run server listening on http://${config.host}:${server.port}`);
}

/** True when this file is the script that node or tsx was asked to run. */
function isEntryPoint(): boolean {
  const script = process.argv[1];
  if (script === undefined) {
    return false;
  }
  try {
    return realpathSync(script) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
