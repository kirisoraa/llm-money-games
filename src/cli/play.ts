/**
 * The headless runner (see docs/ARCHITECTURE.md, section 1.3). It creates a run from a setup file, or
 * resumes a saved run, and plays it with the run controller until it finishes, pauses or fails. It prints
 * one line for each accepted turn and one line for each rejected or failed reply, then the results table.
 * It uses the run store, the controller and the chat provider, and it never reads run files directly.
 *
 * Usage:
 *   npm run play -- <setup.json> [--until <segment>]
 *   npm run play -- --resume <run-id> [--until <segment>]
 *
 * The setup file is a run setup (see src/run/types.ts). The runner plays mock and llm seats. A human seat
 * needs the web app, so the runner refuses a setup that has one. An llm seat that leaves out its
 * systemPrompt gets DEFAULT_SYSTEM_PROMPT.
 *
 * --until pauses the run as soon as its phase is the given segment, before that segment's first turn. A run
 * that is already in that segment when it starts or resumes pauses before its next turn.
 *
 * Exit codes: 0 when the run finished or paused, 1 when the run is in error, 2 for bad arguments or an
 * invalid setup, and 130 when Ctrl-C or SIGTERM paused the run. Runs are saved under RUNS_DIR, as for the
 * server.
 */

import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { AuthStore } from "../auth/store.js";
import {
  type FinalResult,
  type GameState,
  type SegmentId,
  formatMoney,
  getFinalResults,
  seatNumber,
} from "../engine/index.js";
import type { ProviderRegistry } from "../players/llm/provider.js";
import { createProviderRegistry } from "../players/llm/registry.js";
import { cleanLlmSettings } from "../players/llm/settings.js";
import { DEFAULT_SYSTEM_PROMPT } from "../players/llm/systemPrompt.js";
import { createEnvCredentials } from "../server/credentials.js";
import { loadDotEnv } from "../server/env.js";
import { RunController } from "../run/controller.js";
import { RunStore, createRunId } from "../run/store.js";
import {
  type AttemptRecord,
  type PlayerSetup,
  type RunRecord,
  type RunSetup,
  type RunStatus,
  type TurnRecord,
  createRunRecord,
  isRunId,
  validateRunSetup,
} from "../run/types.js";

/** The segments that --until accepts, in the order they are played. */
export const SEGMENTS: readonly SegmentId[] = [
  "game1",
  "game2",
  "game3",
  "game4",
  "market",
  "game5",
];

/** How many new run ids to try when a run folder with the same id already exists. */
const ID_ATTEMPTS = 5;
/** The longest reply text that a line prints. Longer text is cut and marked with "...". */
const SUMMARY_LENGTH = 120;

const USAGE = [
  "Usage:",
  "  npm run play -- <setup.json> [--until <segment>]",
  "  npm run play -- --resume <run-id> [--until <segment>]",
  "",
  `The segments for --until are: ${SEGMENTS.join(", ")}.`,
  "Runs are saved under RUNS_DIR (default runs/).",
].join("\n");

/** A problem with the command line or with the setup file. The runner prints it and exits with 2. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

/** What the command line asks for. `help` prints the usage. */
export type CliCommand =
  | { kind: "help" }
  | { kind: "new"; setupPath: string; until: SegmentId | null }
  | { kind: "resume"; id: string; until: SegmentId | null };

/** What the runner plays: a new run from a checked setup, or a saved run. */
export type PlayRequest =
  | { kind: "new"; setup: RunSetup; until: SegmentId | null }
  | { kind: "resume"; id: string; until: SegmentId | null };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The segment named by a --until value. Throws a UsageError for any other text. */
function segmentOf(text: string): SegmentId {
  const found = SEGMENTS.find((segment) => segment === text);
  if (found === undefined) {
    throw new UsageError(`--until must be one of ${SEGMENTS.join(", ")}, not "${text}".`);
  }
  return found;
}

function parseOptions(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        until: { type: "string" },
        resume: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    throw new UsageError(messageOf(error));
  }
}

/**
 * Reads the command line. A setup file and --resume cannot be given together, and --until takes one of
 * the segments. Throws a UsageError for any other command line.
 */
export function parseCliArgs(argv: readonly string[]): CliCommand {
  const { values, positionals } = parseOptions(argv);
  if (values.help === true) {
    return { kind: "help" };
  }
  const until = values.until === undefined ? null : segmentOf(values.until);
  if (values.resume !== undefined) {
    if (positionals.length > 0) {
      throw new UsageError("Give either a setup file or --resume <run-id>, not both.");
    }
    if (!isRunId(values.resume)) {
      throw new UsageError(`"${values.resume}" is not a run id.`);
    }
    return { kind: "resume", id: values.resume, until };
  }
  const [setupPath, ...extra] = positionals;
  if (setupPath === undefined) {
    throw new UsageError("Give a setup JSON file, or --resume <run-id>.");
  }
  if (extra.length > 0) {
    throw new UsageError("Give one setup JSON file, not several.");
  }
  return { kind: "new", setupPath, until };
}

/**
 * The setup as the runner saves it. An llm seat without a system prompt gets the default one. Only the
 * known fields are kept, as the server does. Throws a UsageError that lists the problems.
 */
export function parseSetupText(text: string, source: string): RunSetup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new UsageError(`${source} is not valid JSON: ${messageOf(error)}`);
  }
  const filled = withDefaultPrompts(raw) as RunSetup;
  const errors = validateRunSetup(filled);
  if (errors.length > 0) {
    throw new UsageError(`${source} is not a valid run setup:\n- ${errors.join("\n- ")}`);
  }
  const humans = filled.players
    .map((player, index) => (player.kind === "human" ? index + 1 : null))
    .filter((seat): seat is number => seat !== null);
  if (humans.length > 0) {
    throw new UsageError(
      `${source} gives Seat ${humans.join(", Seat ")} to a human. The runner plays only mock and llm ` +
        "seats. Use the web app or the API for human seats.",
    );
  }
  return cleanSetup(filled);
}

function withDefaultPrompts(raw: unknown): unknown {
  if (!isRecord(raw) || !Array.isArray(raw.players)) {
    return raw;
  }
  const players = raw.players.map((player: unknown) => {
    if (!isRecord(player) || !isRecord(player.llm) || player.llm.systemPrompt !== undefined) {
      return player;
    }
    return { ...player, llm: { ...player.llm, systemPrompt: DEFAULT_SYSTEM_PROMPT } };
  });
  return { ...raw, players };
}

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

/** The run label of a game id, such as "Game 2" or "Market". */
function gameLabel(game: string): string {
  if (game === "market") {
    return "Market";
  }
  if (game === "final") {
    return "Final";
  }
  return `Game ${game.slice(4)}`;
}

/** A short description of a seat's player, such as "llm" or "mock greedy". */
function describePlayer(player: PlayerSetup): string {
  switch (player.kind) {
    case "human":
      return "human";
    case "mock":
      return `mock ${player.strategy}`;
    case "llm":
      return `llm ${player.llm.model}`;
  }
}

/** A text on one line, cut to SUMMARY_LENGTH characters. */
function summarize(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= SUMMARY_LENGTH ? flat : `${flat.slice(0, SUMMARY_LENGTH - 3)}...`;
}

/** The line for one attempt: an accepted turn, or a rejected or failed reply that does not end the turn. */
function lineFor(
  record: RunRecord,
  turn: TurnRecord,
  attempt: AttemptRecord,
  number: number,
): string {
  const seat =
    `Seat ${seatNumber(turn.seat)} ${record.setup.players[turn.seat]?.name ?? ""}`.trimEnd();
  if (attempt.failure === null) {
    // The context repeats the segment name in the market and the final stage, so it is left out there.
    const { game, round, context } = turn.request;
    const roundText = round === null ? "" : ` round ${round}`;
    const contextText = context === game ? "" : ` ${context}`;
    const place = `${gameLabel(game)}${roundText}${contextText}`;
    const retried = number > 1 ? ` (after ${number - 1} rejected)` : "";
    return `turn ${turn.index}: ${seat} [${attempt.source}] ${place}: ${summarize(attempt.rawOutput)}${retried}`;
  }
  const what = attempt.failure === "provider" ? "failed" : "rejected";
  return `  turn ${turn.index}, ${seat}, attempt ${number} ${what}: ${attempt.error ?? ""}`;
}

/**
 * Prints each attempt of a run once. The controller calls it after every save, so the lines come in the
 * order the attempts were made. A resumed run starts with its earlier attempts marked as printed.
 */
class Progress {
  private readonly printed = new Map<number, number>();
  private readonly out: (line: string) => void;

  constructor(out: (line: string) => void) {
    this.out = out;
  }

  /** Marks the attempts that a record already holds as printed. */
  skipExisting(record: RunRecord): void {
    for (const turn of record.turns) {
      this.printed.set(turn.index, turn.attempts.length);
    }
  }

  /** Prints the attempts of the record that were not printed before. */
  report(record: RunRecord): void {
    for (const turn of record.turns) {
      const done = this.printed.get(turn.index) ?? 0;
      turn.attempts.slice(done).forEach((attempt, offset) => {
        this.out(lineFor(record, turn, attempt, done + offset + 1));
      });
      this.printed.set(turn.index, turn.attempts.length);
    }
  }
}

/** The results table as lines: one row per seat, with each segment's change, the final balance and medals. */
export function resultsLines(state: GameState): string[] {
  const headers = [
    "Seat",
    "Name",
    "Game 1",
    "Game 2",
    "Game 3",
    "Game 4",
    "Market",
    "Game 5",
    "Final",
    "Medals",
  ];
  const rows = getFinalResults(state).map(rowOf);
  const table = [headers, ...rows];
  const widths = headers.map((_, column) =>
    Math.max(...table.map((row) => (row[column] ?? "").length)),
  );
  return table.map((row) =>
    row
      .map((cell, column) => {
        const width = widths[column] ?? 0;
        return column === 1 ? cell.padEnd(width) : cell.padStart(width);
      })
      .join("  ")
      .trimEnd(),
  );
}

function rowOf(result: FinalResult): string[] {
  const { segments } = result;
  return [
    String(seatNumber(result.seat)),
    result.name,
    formatMoney(segments.game1),
    formatMoney(segments.game2),
    formatMoney(segments.game3),
    formatMoney(segments.game4),
    formatMoney(segments.market),
    formatMoney(segments.game5),
    formatMoney(result.finalBalance),
    String(result.medals),
  ];
}

/** Counts the accepted turns and the failed replies of a whole run. */
function countsOf(record: RunRecord): { accepted: number; rejected: number; failed: number } {
  const counts = { accepted: 0, rejected: 0, failed: 0 };
  for (const turn of record.turns) {
    if (turn.accepted !== null) {
      counts.accepted += 1;
    }
    for (const attempt of turn.attempts) {
      if (attempt.failure === "invalid") {
        counts.rejected += 1;
      } else if (attempt.failure === "provider") {
        counts.failed += 1;
      }
    }
  }
  return counts;
}

/** True when the store refused to create a run because its folder already exists. */
function isExistingFolder(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  return typeof cause === "object" && cause !== null && "code" in cause && cause.code === "EEXIST";
}

/** Creates the record of a new run in the store, with a new id when the id's folder exists. */
async function createRun(store: RunStore, setup: RunSetup, now: Date): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    const id = createRunId(now);
    try {
      await store.create(createRunRecord(setup, id, now));
      return id;
    } catch (error) {
      if (!isExistingFolder(error) || attempt >= ID_ATTEMPTS) {
        throw error;
      }
    }
  }
}

/** The dependencies of a play: the store, the chat provider, a line printer, the clock and an abort. */
export interface PlayDeps {
  store: RunStore;
  providers: ProviderRegistry;
  out: (line: string) => void;
  now?: () => Date;
  /** When this is aborted (Ctrl-C or SIGTERM), the run is paused and the runner exits with 130. */
  signal?: AbortSignal;
}

/** How a play ended: the run id, the exit code and the saved record. */
export interface PlayOutcome {
  id: string;
  status: RunStatus;
  exitCode: number;
  record: RunRecord;
}

/**
 * Plays a run to the end, to its --until segment, or to a pause or an error. Returns once the controller
 * has settled, with the exit code (see the file header).
 */
export async function playRun(request: PlayRequest, deps: PlayDeps): Promise<PlayOutcome> {
  const { store, providers, out } = deps;
  const now = deps.now ?? (() => new Date());
  const progress = new Progress(out);
  const until = request.until;

  const id = request.kind === "new" ? await createRun(store, request.setup, now()) : request.id;
  if (request.kind === "new") {
    const seats = request.setup.players
      .map((player, index) => `Seat ${index + 1} ${player.name} (${describePlayer(player)})`)
      .join(", ");
    out(`Created run ${id}`);
    out(`Seats: ${seats}`);
  } else {
    const saved = await store.load(id).catch((error: unknown) => {
      throw new UsageError(messageOf(error));
    });
    progress.skipExisting(saved);
  }

  let stopping = false;
  const controller: RunController = new RunController({
    store,
    providers,
    now,
    onChange: (record) => {
      progress.report(record);
      if (
        until !== null &&
        !stopping &&
        record.status === "running" &&
        record.state.phase.game === until
      ) {
        stopping = true;
        out(`Pausing before ${gameLabel(until)}, as --until asks.`);
        void controller.pause(id).catch((error: unknown) => {
          out(`Could not pause the run: ${messageOf(error)}`);
        });
      }
    },
  });

  let interrupted = false;
  const onAbort = (): void => {
    interrupted = true;
    out("Stop requested. Pausing the run.");
    void controller.pause(id).catch((error: unknown) => {
      out(`Could not pause the run: ${messageOf(error)}`);
    });
  };
  deps.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    await begin(controller, id, request, out);
    await controller.settled(id);
  } finally {
    deps.signal?.removeEventListener("abort", onAbort);
  }

  const record = await controller.get(id);
  reportEnd(id, record, out);
  return {
    id,
    status: record.status,
    exitCode: exitCodeOf(record, interrupted),
    record,
  };
}

/**
 * Starts a new run, or continues a saved one according to its status: a paused or stopped run resumes,
 * an errored run retries, an idle run starts and a finished run is left as it is.
 */
async function begin(
  controller: RunController,
  id: string,
  request: PlayRequest,
  out: (line: string) => void,
): Promise<void> {
  if (request.kind === "new") {
    await controller.start(id);
    return;
  }
  const loaded = await controller.get(id);
  switch (loaded.status) {
    case "idle":
      await controller.start(id);
      return;
    case "paused":
    case "stopped":
      await controller.resume(id);
      return;
    case "error":
      await controller.retry(id);
      return;
    case "finished":
      out(`Run ${id} has already finished.`);
      return;
    case "running":
    case "waiting-human":
      throw new UsageError(`Run "${id}" is ${loaded.status}. It cannot be played from the runner.`);
  }
}

function reportEnd(id: string, record: RunRecord, out: (line: string) => void): void {
  switch (record.status) {
    case "finished":
      out(`Run ${id} finished.`);
      break;
    case "paused":
      out(`Run ${id} is paused. Continue it with: npm run play -- --resume ${id}`);
      break;
    case "error":
      out(`Run ${id} is in error. Retry it with: npm run play -- --resume ${id}`);
      break;
    default:
      out(`Run ${id} is ${record.status}.`);
  }
  if (record.error !== null) {
    out(
      `Error (${record.error.kind}) at Seat ${seatNumber(record.error.seat)}: ${record.error.message}`,
    );
  }
  const counts = countsOf(record);
  out(
    `Replies: ${counts.accepted} accepted, ${counts.rejected} rejected, ${counts.failed} provider failures.`,
  );
  out(record.state.finished ? "Final results:" : "Results so far:");
  for (const line of resultsLines(record.state)) {
    out(line);
  }
}

function exitCodeOf(record: RunRecord, interrupted: boolean): number {
  if (record.status === "error") {
    return 1;
  }
  if (interrupted && record.status === "paused") {
    return 130;
  }
  return 0;
}

/** Reads a setup file and checks it. A file that cannot be read is a UsageError. */
async function readSetup(path: string): Promise<RunSetup> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    throw new UsageError(`Cannot read the setup file "${path}": ${messageOf(error)}`);
  }
  return parseSetupText(text, path);
}

/** The dependencies of the command-line runner. Tests pass their own store, provider and output. */
export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
  providers: ProviderRegistry;
  store?: RunStore;
  now?: () => Date;
  signal?: AbortSignal;
}

/**
 * Runs the command line and returns the exit code (see the file header). Bad arguments print the usage
 * and return 2. A run that fails to start or to save returns 1.
 */
export async function runCli(argv: readonly string[], io: CliIo): Promise<number> {
  let command: CliCommand;
  try {
    command = parseCliArgs(argv);
  } catch (error) {
    io.err(messageOf(error));
    io.err(USAGE);
    return 2;
  }
  if (command.kind === "help") {
    io.out(USAGE);
    return 0;
  }
  try {
    const request: PlayRequest =
      command.kind === "new"
        ? { kind: "new", setup: await readSetup(command.setupPath), until: command.until }
        : command;
    const outcome = await playRun(request, {
      store: io.store ?? new RunStore(),
      providers: io.providers,
      out: io.out,
      now: io.now,
      signal: io.signal,
    });
    return outcome.exitCode;
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(error.message);
      return 2;
    }
    io.err(`The run failed: ${messageOf(error)}`);
    return 1;
  }
}

async function main(): Promise<void> {
  loadDotEnv();
  const interrupt = new AbortController();
  const stop = (): void => interrupt.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  process.exitCode = await runCli(process.argv.slice(2), {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
    providers: createProviderRegistry({
      credentials: createEnvCredentials(process.env, new AuthStore()),
    }),
    signal: interrupt.signal,
  });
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
    console.error(messageOf(error));
    process.exitCode = 1;
  });
}
