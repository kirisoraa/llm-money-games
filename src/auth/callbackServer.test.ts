import { expect, it } from "vitest";
import { startCallbackServer } from "./callbackServer.js";

const options = { port: 0, path: "/callback", state: "expected" };

function loopback(redirectUri: string): string {
  return redirectUri.replace("localhost", "127.0.0.1");
}

it("rejects wrong state without accepting its code, then completes and closes", async () => {
  const listener = await startCallbackServer(options);
  const url = loopback(listener.redirectUri);
  try {
    const wrong = await fetch(`${url}?code=wrong&state=wrong`);
    expect(wrong.status).toBe(400);
    expect(await wrong.text()).toContain("state mismatch");
    const correct = await fetch(`${url}?code=right&state=expected`);
    expect(correct.status).toBe(200);
    expect(await correct.text()).toContain("close this tab");
    await expect(listener.code).resolves.toBe("right");
    await expect(fetch(url)).rejects.toThrow();
  } finally {
    listener.close();
  }
});

it("rejects with OAuth error text without reflecting it into the page", async () => {
  const listener = await startCallbackServer(options);
  try {
    const url = `${loopback(listener.redirectUri)}?state=expected&error=access_denied&error_description=%3Cdenied%3E`;
    const response = await fetch(url);
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("<denied>");
    await expect(listener.code).rejects.toThrow("<denied>");
    await expect(fetch(url)).rejects.toThrow();
  } finally {
    listener.close();
  }
});

it("times out and closes the listener", async () => {
  const listener = await startCallbackServer({ ...options, timeoutMs: 20 });
  try {
    await expect(listener.code).rejects.toThrow("timed out");
    await expect(fetch(loopback(listener.redirectUri))).rejects.toThrow();
  } finally {
    listener.close();
  }
});

it("aborts and closes the listener", async () => {
  const controller = new AbortController();
  const listener = await startCallbackServer({ ...options, signal: controller.signal });
  controller.abort();
  await expect(listener.code).rejects.toThrow("cancelled");
  await expect(fetch(loopback(listener.redirectUri))).rejects.toThrow();
});
