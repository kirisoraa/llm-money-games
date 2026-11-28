/**
 * Full-page screenshots of the web app over the fixture runs (see docs/DESIGN.md, section 8). `npm run
 * screenshots` builds the web app, starts the run server on a free port over RUNS_DIR (default `runs/`, where
 * `npm run fixtures` writes the fixtures), and saves a PNG for every tab of every fixture, in the light and the
 * dark theme, at widths 1366 and 1920. The files go to artifacts/screenshots/<fixture>-<tab>-<theme>-<width>.png.
 *
 * The browser is the one named by PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, else a system Chromium found at a known
 * path, else the browser that Playwright has installed. The screenshots use localhost, which the server's Host
 * check accepts. An uncaught error in the page fails the run.
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { type Browser, type Page, chromium } from "@playwright/test";
import { llamacppProvider } from "../src/players/llm/llamacpp.js";
import { startServer } from "../src/server/main.js";
import { RunStore } from "../src/run/store.js";
import { TABS } from "../src/web/tabs.js";
import { FIXTURE_IDS } from "./make-fixtures.js";

/** The widths and themes of the screenshots. The theme comes from the emulated colour scheme. */
const WIDTHS: readonly number[] = [1366, 1920];
const THEMES: readonly ("light" | "dark")[] = ["light", "dark"];
const VIEWPORT_HEIGHT = 900;
const OUT_DIR = "artifacts/screenshots";
const WEB_DIR = "dist/web";
/** Chromium locations that are tried when PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH is not set. */
const SYSTEM_CHROMIUM: readonly string[] = [
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
];

/** The browser to launch: the configured path, a known system path, or undefined for Playwright's own. */
function browserPath(): string | undefined {
  const configured = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (configured !== undefined && configured !== "") {
    if (!existsSync(configured)) {
      throw new Error(`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH names no file: ${configured}`);
    }
    return configured;
  }
  return SYSTEM_CHROMIUM.find((path) => existsSync(path));
}

/** Builds the web app into dist/web, the folder that the server serves. */
function buildWeb(): void {
  const result = spawnSync("npm", ["run", "build"], { stdio: "inherit" });
  if (result.status !== 0) {
    throw new Error("The web build failed (npm run build).");
  }
}

/** Checks that every fixture run is in the runs folder. Throws and names the missing ones otherwise. */
async function checkFixtures(runsDir: string): Promise<void> {
  const store = new RunStore(runsDir);
  const present = new Set((await store.list()).map((summary) => summary.id));
  const missing = FIXTURE_IDS.filter((id) => !present.has(id));
  if (missing.length > 0) {
    throw new Error(
      `The fixture runs are missing from ${runsDir}: ${missing.join(", ")}. Run npm run fixtures first.`,
    );
  }
}

/** Opens one run in the page and waits until the header shows its status. */
async function openRun(page: Page, base: string, id: string): Promise<void> {
  await page.goto(`${base}/#run=${encodeURIComponent(id)}`);
  await page.getByText("Loading the run…").waitFor({ state: "detached" });
  await page.waitForFunction(() => {
    const status = document.querySelector(".facts dd");
    return status !== null && status.textContent !== "—";
  });
  await page.evaluate(() => document.fonts.ready);
}

async function main(): Promise<void> {
  const runsDir = resolve(process.env.RUNS_DIR?.trim() || "runs");
  await checkFixtures(runsDir);
  buildWeb();
  const webDir = resolve(WEB_DIR);
  if (!existsSync(join(webDir, "index.html"))) {
    throw new Error(`The web build has no index.html in ${webDir}.`);
  }

  // Port 0 asks the system for a free port. The provider is never called, because nothing is played.
  const server = await startServer({
    port: 0,
    host: "127.0.0.1",
    runsDir,
    provider: llamacppProvider,
    webDir,
    allowedHosts: [],
  });
  const base = `http://127.0.0.1:${server.port}`;
  const executablePath = browserPath();
  const browser: Browser = await chromium.launch({ headless: true, executablePath });
  const outDir = resolve(OUT_DIR);
  const pageErrors: string[] = [];
  let saved = 0;
  try {
    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });
    for (const theme of THEMES) {
      for (const width of WIDTHS) {
        const context = await browser.newContext({
          viewport: { width, height: VIEWPORT_HEIGHT },
          colorScheme: theme,
        });
        try {
          for (const fixture of FIXTURE_IDS) {
            const page = await context.newPage();
            page.on("pageerror", (error) => pageErrors.push(`${fixture}: ${error.message}`));
            try {
              await openRun(page, base, fixture);
              for (const tab of TABS) {
                await page.getByRole("tab", { name: tab.label, exact: true }).click();
                const file = join(outDir, `${fixture}-${tab.id}-${theme}-${width}.png`);
                await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
                saved += 1;
              }
            } finally {
              await page.close();
            }
          }
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (pageErrors.length > 0) {
    throw new Error(`The page raised errors:\n- ${pageErrors.join("\n- ")}`);
  }
  console.log(
    `Saved ${saved} screenshots to ${OUT_DIR} (browser: ${executablePath ?? "Playwright's own"}).`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
