import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_ENV_FILE, envFilePath, loadDotEnv } from "./env.js";

let dir: string;
let saved: NodeJS.ProcessEnv;

beforeEach(async () => {
  saved = { ...process.env };
  dir = await mkdtemp(join(tmpdir(), "run-env-"));
});

afterEach(async () => {
  // Put the environment back as it was before the test, so no variable leaks into another test.
  for (const key of Object.keys(process.env)) {
    if (!(key in saved)) {
      delete process.env[key];
    }
  }
  Object.assign(process.env, saved);
  await rm(dir, { recursive: true, force: true });
});

describe("envFilePath", () => {
  it("is .env when ENV_FILE is not set or is blank", () => {
    expect(DEFAULT_ENV_FILE).toBe(".env");
    expect(envFilePath({})).toBe(".env");
    expect(envFilePath({ ENV_FILE: "   " })).toBe(".env");
  });

  it("is the trimmed ENV_FILE when it is set", () => {
    expect(envFilePath({ ENV_FILE: " config/local.env " })).toBe("config/local.env");
  });
});

describe("loadDotEnv", () => {
  it("is not an error when the file is missing, and changes nothing", () => {
    const path = join(dir, "missing.env");
    const before = { ...process.env };
    expect(loadDotEnv(path)).toEqual({ loaded: false, path });
    expect(process.env).toEqual(before);
  });

  it("sets the variables that are not set yet", async () => {
    const path = join(dir, "new.env");
    await writeFile(path, "ENV_TEST_NEW=value-from-file\n");
    delete process.env.ENV_TEST_NEW;
    expect(loadDotEnv(path)).toEqual({ loaded: true, path });
    expect(process.env.ENV_TEST_NEW).toBe("value-from-file");
  });

  it("keeps the value of a variable that is already set in the environment", async () => {
    const path = join(dir, "existing.env");
    await writeFile(path, "ENV_TEST_EXISTING=value-from-file\nENV_TEST_NEW=value-from-file\n");
    process.env.ENV_TEST_EXISTING = "value-from-environment";
    delete process.env.ENV_TEST_NEW;
    loadDotEnv(path);
    expect(process.env.ENV_TEST_EXISTING).toBe("value-from-environment");
    expect(process.env.ENV_TEST_NEW).toBe("value-from-file");
  });

  it("reads the file named by ENV_FILE when no path is given", async () => {
    const path = join(dir, "named.env");
    await writeFile(path, "ENV_TEST_NAMED=value-from-named-file\n");
    process.env.ENV_FILE = path;
    delete process.env.ENV_TEST_NAMED;
    expect(loadDotEnv()).toEqual({ loaded: true, path });
    expect(process.env.ENV_TEST_NAMED).toBe("value-from-named-file");
  });

  it("throws for a read error other than a missing file", async () => {
    // A folder cannot be read as a file, so the error is not ENOENT and must reach the caller.
    expect(() => loadDotEnv(dir)).toThrow();
  });
});
