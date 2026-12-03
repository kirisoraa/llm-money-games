import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const SIGN_IN_TIMEOUT = 600_000;

function page(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    Connection: "close",
  });
  response.end(`<!doctype html><title>Sign-in</title><p>${message}</p>`);
}

export async function startCallbackServer({
  port,
  path,
  state,
  signal,
  timeoutMs = SIGN_IN_TIMEOUT,
}: {
  port: number;
  path: string;
  state: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{ redirectUri: string; code: Promise<string>; close: () => void }> {
  const cancelled = () => new Error("Sign-in cancelled.");
  if (signal?.aborted) throw cancelled();
  let resolve!: (value: string) => void;
  let reject!: (error: Error) => void;
  const code = new Promise<string>((onCode, onError) => {
    resolve = onCode;
    reject = onError;
  });
  void code.catch(() => undefined);
  let settled = false;
  const server = createServer((request, response) => {
    let url: URL;
    try {
      url = new URL(request.url ?? "/", "http://localhost");
    } catch {
      return page(response, 400, "Invalid callback URL.");
    }
    if (request.method !== "GET" || url.pathname !== path) return page(response, 404, "Not found.");
    if (settled) return page(response, 409, "This callback has already closed.");
    if (url.searchParams.get("state") !== state)
      return page(response, 400, "OAuth state mismatch.");
    const error = url.searchParams.get("error");
    if (error !== null) {
      page(response, 400, "Authorization failed.");
      finish(
        new Error(url.searchParams.get("error_description") || error || "Authorization failed."),
        response,
      );
      return;
    }
    const value = url.searchParams.get("code");
    if (!value) return page(response, 400, "Missing authorization code.");
    page(response, 200, "Sign-in is complete. You may close this tab.");
    finish(value, response);
  });
  // Stop accepting connections immediately and drain only the terminal response.
  function finish(result: string | Error, response?: ServerResponse): void {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    signal?.removeEventListener("abort", close);
    server.close();
    if (response && !response.writableFinished) {
      response.once("finish", () => server.closeAllConnections());
      response.once("close", () => server.closeAllConnections());
    } else server.closeAllConnections();
    if (result instanceof Error) reject(result);
    else resolve(result);
  }
  const close = () => finish(cancelled());
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const { port: boundPort } = server.address() as AddressInfo;
  const timer = setTimeout(() => finish(new Error("Sign-in timed out.")), timeoutMs);
  timer.unref();
  server.on("error", finish);
  signal?.addEventListener("abort", close, { once: true });
  if (signal?.aborted) {
    close();
    throw cancelled();
  }
  return { redirectUri: `http://localhost:${boundPort}${path}`, code, close };
}
