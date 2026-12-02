import { afterEach, describe, expect, it, vi } from "vitest";
import { ProviderError } from "../players/llm/provider.js";
import { createEnvCredentials } from "./credentials.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("createEnvCredentials apiKey", () => {
  it("returns the trimmed value of a set variable", () => {
    const credentials = createEnvCredentials({ FAKE_TEST_API_KEY: "  sk-test-1  " });
    expect(credentials.apiKey("FAKE_TEST_API_KEY")).toBe("sk-test-1");
  });

  it("returns null for a variable that is unset, empty or only spaces", () => {
    const credentials = createEnvCredentials({ FAKE_TEST_EMPTY: "", FAKE_TEST_BLANK: " \t " });
    expect(credentials.apiKey("FAKE_TEST_UNSET")).toBeNull();
    expect(credentials.apiKey("FAKE_TEST_EMPTY")).toBeNull();
    expect(credentials.apiKey("FAKE_TEST_BLANK")).toBeNull();
  });

  it("sees a key that is set after the source was made", () => {
    const env: NodeJS.ProcessEnv = {};
    const credentials = createEnvCredentials(env);
    expect(credentials.apiKey("FAKE_TEST_API_KEY")).toBeNull();
    env.FAKE_TEST_API_KEY = "sk-later";
    expect(credentials.apiKey("FAKE_TEST_API_KEY")).toBe("sk-later");
  });

  it("reads process.env when no environment is given", () => {
    vi.stubEnv("FAKE_TEST_API_KEY", "sk-from-process");
    expect(createEnvCredentials().apiKey("FAKE_TEST_API_KEY")).toBe("sk-from-process");
  });
});

describe("createEnvCredentials subscriptionToken", () => {
  it("refuses with an auth error that names the vendor, until sign-in exists", async () => {
    const credentials = createEnvCredentials({});
    for (const vendor of ["codex", "claude"] as const) {
      const error = await credentials.subscriptionToken(vendor).then(
        () => null,
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(ProviderError);
      expect((error as ProviderError).kind).toBe("auth");
      expect((error as ProviderError).message).toBe(`Sign in to ${vendor} in the Setup tab first.`);
    }
  });
});
