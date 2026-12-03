/**
 * Full-page screenshots of the web app over the fixture runs (see docs/DESIGN.md, section 8). `npm run
 * screenshots` builds the web app, starts the run server on a free port over RUNS_DIR (default `runs/`, where
 * `npm run fixtures` writes the fixtures), and saves a PNG for every tab of every fixture, in the light and the
 * dark theme, at widths 1366 and 1920. The files go to artifacts/screenshots/<fixture>-<tab>-<theme>-<width>.png.
 * Each fixture also gets one player view, the view of Seat 2 that the URL hash names (`#run=<id>&view=seat-2`), at
 * the tab of its phase: artifacts/screenshots/<fixture>-player-seat-2-<theme>-<width>.png. It gets one spectator view
 * too, the view that the URL hash names as `#run=<id>&view=spectator`, at the tab of its current game only:
 * artifacts/screenshots/<fixture>-spectator-<tab>-<theme>-<width>.png. The fixture-setup Setup tab shows
 * OpenRouter and Anthropic seats, including the conditional thinking budget.
 *
 * The browser is the one named by PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, else a system Chromium found at a known
 * path, else the browser that Playwright has installed. The screenshots use localhost, which the server's Host
 * check accepts. An uncaught error in the page fails the run, and so does a page that scrolls sideways.
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { type Browser, type Page, chromium } from "@playwright/test";
import type { GameId } from "../src/engine/types.js";
import { NO_CREDENTIALS, createProviderRegistry } from "../src/players/llm/registry.js";
import { startServer } from "../src/server/main.js";
import { RunStore } from "../src/run/store.js";
import { TABS, type TabDef, tabForPhase } from "../src/web/tabs.js";
import { FIXTURE_IDS } from "./make-fixtures.js";

/** The widths and themes of the screenshots. The theme comes from the emulated colour scheme. */
const WIDTHS: readonly number[] = [1366, 1920];
const THEMES: readonly ("light" | "dark")[] = ["light", "dark"];
const VIEWPORT_HEIGHT = 900;
const OUT_DIR = "artifacts/screenshots";
/** The view of the player-view screenshot, which the URL hash names (see openRun). */
const PLAYER_VIEW = "seat-2";
/** The view of the spectator screenshot, which the URL hash names (see openRun). */
const SPECTATOR_VIEW = "spectator";
/**
 * The fixture in which a person must reply. Its record is saved as waiting for the person, but the controller loads a
 * waiting record as paused (see load in src/run/controller.ts), so its form would show disabled. See answerAsWaiting.
 */
const HUMAN_FIXTURE = "fixture-human";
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

/**
 * Checks that every fixture run is in the runs folder, and returns the current game of each run (its phase). Throws and
 * names the missing ones otherwise. A fixture whose record is damaged is named as damaged, with the store's error, so the
 * fix is not sent to a fixture that is merely absent.
 */
async function checkFixtures(runsDir: string): Promise<Map<string, GameId>> {
  const store = new RunStore(runsDir);
  const phases = new Map<string, GameId>();
  const damaged = new Map<string, string>();
  for (const summary of await store.list()) {
    if ("phase" in summary) {
      phases.set(summary.id, summary.phase.game);
    } else if (summary.status === "damaged") {
      damaged.set(summary.id, summary.error);
    }
  }
  const broken = FIXTURE_IDS.filter((id) => damaged.has(id));
  if (broken.length > 0) {
    const details = broken.map((id) => `${id} (${damaged.get(id) ?? "unknown error"})`);
    throw new Error(
      `The fixture runs are damaged in ${runsDir}: ${details.join("; ")}. Run npm run fixtures again to rewrite them.`,
    );
  }
  const missing = FIXTURE_IDS.filter((id) => !phases.has(id));
  if (missing.length > 0) {
    throw new Error(
      `The fixture runs are missing from ${runsDir}: ${missing.join(", ")}. Run npm run fixtures first.`,
    );
  }
  return phases;
}

/** The tab that the app shows for the current game of a fixture (see tabForPhase). Throws when there is none. */
function currentTabOf(phases: ReadonlyMap<string, GameId>, fixture: string): TabDef {
  const game = phases.get(fixture);
  const tab =
    game === undefined ? undefined : TABS.find((candidate) => candidate.id === tabForPhase(game));
  if (tab === undefined) {
    throw new Error(`The fixture ${fixture} has no tab for its current game.`);
  }
  return tab;
}

/**
 * Opens one run in the page and waits until the header shows its status and the view that was asked for. The view
 * is a `seat-N` or `spectator` value of the hash; without one, the run's own view applies.
 */
async function openRun(page: Page, base: string, id: string, view?: string): Promise<void> {
  const hash = view === undefined ? "" : `&view=${view}`;
  await page.goto(`${base}/#run=${encodeURIComponent(id)}${hash}`);
  await page.getByText("Loading the run…").waitFor({ state: "detached" });
  await page.waitForFunction((expected: string | undefined) => {
    const status = document.querySelector(".facts dd");
    const select = document.querySelector<HTMLSelectElement>("#run-view");
    return (
      status !== null &&
      status.textContent !== "—" &&
      select !== null &&
      (expected === undefined || select.value === expected)
    );
  }, view);
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Answers the run projection of one fixture with the status `waiting-human`, so that its reply form is enabled, as it is
 * while the run waits for the person. Only the projection of that run is changed: the events stream and the other routes
 * are left alone, and the status on disk is not touched.
 */
async function answerAsWaiting(page: Page, id: string): Promise<void> {
  const path = `/api/runs/${encodeURIComponent(id)}`;
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      await route.fulfill({ response, json: { ...body, status: "waiting-human" } });
    },
  );
}

/**
 * Lets every reveal on the page finish before a capture, so the screenshot shows the completed state and not a reveal in
 * the middle (see Reveal.tsx). Escape skips a reveal when focus is inside it or on the body, so the focus moves to the
 * body first. The wait is bounded by the reveal's own limit (2.5 seconds), and a reveal that is still running after
 * the wait fails the capture. A skipped reveal moves the focus to its result, so the focus is moved back to the body
 * after the wait, and the result carries no focus ring in the capture.
 */
async function finishReveals(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.querySelector('.reveal:not([data-complete="true"])') === null,
    undefined,
    { timeout: 3000 },
  );
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

/** The width of the page beyond the window, in pixels. Zero means the page does not scroll sideways. */
async function sidewaysOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

async function main(): Promise<void> {
  const runsDir = resolve(process.env.RUNS_DIR?.trim() || "runs");
  const phases = await checkFixtures(runsDir);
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
    providers: createProviderRegistry({ credentials: NO_CREDENTIALS }),
    credentials: NO_CREDENTIALS,
    webDir,
    allowedHosts: [],
  });
  const base = `http://127.0.0.1:${server.port}`;
  const executablePath = browserPath();
  const browser: Browser = await chromium.launch({ headless: true, executablePath });
  const outDir = resolve(OUT_DIR);
  const pageErrors: string[] = [];
  const overflows: string[] = [];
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
              if (fixture === HUMAN_FIXTURE) {
                await answerAsWaiting(page, fixture);
              }
              await openRun(page, base, fixture);
              for (const tab of TABS) {
                await page.getByRole("tab", { name: tab.label, exact: true }).click();
                if (fixture === "fixture-setup" && tab.id === "setup") {
                  await page.locator("#seat-1-provider").selectOption("openrouter");
                  await page.locator("#seat-1-model").fill("openrouter/free");
                  await page.locator("#seat-2-provider").selectOption("anthropic");
                  await page.locator("#seat-2-model").fill("claude-sonnet-4-6");
                  await page.locator("#seat-2-setting-thinking").selectOption("enabled");
                  await page.locator("#seat-2-setting-thinkingBudget").fill("2048");
                }
                await finishReveals(page);
                const file = join(outDir, `${fixture}-${tab.id}-${theme}-${width}.png`);
                await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
                saved += 1;
                const overflow = await sidewaysOverflow(page);
                if (overflow > 0) {
                  overflows.push(`${fixture} ${tab.id} ${theme} ${width}: ${overflow} px`);
                }
              }
            } finally {
              await page.close();
            }

            // One player view per fixture, asked for through the hash. It opens on the tab of the phase.
            const playerPage = await context.newPage();
            playerPage.on("pageerror", (error) => pageErrors.push(`${fixture}: ${error.message}`));
            try {
              if (fixture === HUMAN_FIXTURE) {
                await answerAsWaiting(playerPage, fixture);
              }
              await openRun(playerPage, base, fixture, PLAYER_VIEW);
              await finishReveals(playerPage);
              const file = join(outDir, `${fixture}-player-${PLAYER_VIEW}-${theme}-${width}.png`);
              await playerPage.screenshot({ path: file, fullPage: true, animations: "disabled" });
              saved += 1;
              const overflow = await sidewaysOverflow(playerPage);
              if (overflow > 0) {
                overflows.push(
                  `${fixture} player ${PLAYER_VIEW} ${theme} ${width}: ${overflow} px`,
                );
              }
            } finally {
              await playerPage.close();
            }

            // One spectator view per fixture, on the tab of its current game only.
            const spectatorPage = await context.newPage();
            spectatorPage.on("pageerror", (error) =>
              pageErrors.push(`${fixture}: ${error.message}`),
            );
            try {
              await openRun(spectatorPage, base, fixture, SPECTATOR_VIEW);
              const tab = currentTabOf(phases, fixture);
              await spectatorPage.getByRole("tab", { name: tab.label, exact: true }).click();
              await finishReveals(spectatorPage);
              const file = join(outDir, `${fixture}-spectator-${tab.id}-${theme}-${width}.png`);
              await spectatorPage.screenshot({
                path: file,
                fullPage: true,
                animations: "disabled",
              });
              saved += 1;
              const overflow = await sidewaysOverflow(spectatorPage);
              if (overflow > 0) {
                overflows.push(`${fixture} spectator ${tab.id} ${theme} ${width}: ${overflow} px`);
              }
            } finally {
              await spectatorPage.close();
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
  if (overflows.length > 0) {
    throw new Error(`The page scrolls sideways:\n- ${overflows.join("\n- ")}`);
  }
  console.log(
    `Saved ${saved} screenshots to ${OUT_DIR} (browser: ${executablePath ?? "Playwright's own"}).`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
