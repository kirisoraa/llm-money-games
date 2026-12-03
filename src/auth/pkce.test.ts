import { randomBytes } from "node:crypto";
import { expect, it, vi } from "vitest";
import { createPkce, createState } from "./pkce.js";

vi.mock("node:crypto", async (importOriginal) => {
  const crypto = await importOriginal<typeof import("node:crypto")>();
  return { ...crypto, randomBytes: vi.fn(crypto.randomBytes) };
});

it("matches the RFC 7636 Appendix B S256 vector", () => {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  vi.mocked(randomBytes).mockImplementationOnce(() => Buffer.from(verifier, "base64url"));
  expect(createPkce()).toEqual({
    verifier,
    challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  });
  expect(randomBytes).toHaveBeenLastCalledWith(32);
});

it("generates independent base64url state values", () => {
  const state = createState();
  expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(createState()).not.toBe(state);
});
