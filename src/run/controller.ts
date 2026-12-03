/**
 * The run controller (see docs/ARCHITECTURE.md, sections 1.3 and 3). It keeps the loaded run records in
 * memory, plays the turns of each run in order, and saves the record after every attempt and every
 * accepted turn. A mock seat is answered at once. A human seat waits for `submitHuman`. An LLM seat
 * calls the provider until the reply is accepted, the retries run out, or the call fails.
 *
 * Statuses: `idle` starts with `start`. `running` ends at `finished`, `waiting-human`, `error`,
 * `paused` or `stopped`. `retry` answers `error`. `resume` continues `paused` or `stopped`. A record
 * that was `running` or `waiting-human` when it was loaded from disk comes back as `paused`. Any
 * exception in the loop ends the run as `error` with kind `internal`.
 *
 * Retries: an LLM turn may make one attempt plus `maxRetries` more after replies that fail the parse
 * or the engine check. Provider failures never count. A manual `retry` after an `invalid-reply` starts
 * a new budget, which is saved in the turn as `budgetStart`. A `retry` after a `provider` or `internal`
 * error keeps the budget.
 *
 * Control methods (`start`, `pause`, `resume`, `retry`, `stop`, `submitHuman`) return once the status
 * change is saved and the loop is launched. They do not wait for the loop. `settled(id)` waits for it.
 * Only one loop runs per run id: a loop launched while another is still ending starts after it.
 */

import {
  type PendingRequest,
  type Seat,
  type TurnReply,
  applyTurn,
  getPendingRequest,
  getPlayerView,
  isSeat,
  seatNumber,
} from "../engine/index.js";
import { renderRequest } from "../players/llm/render.js";
import { type LlmResult, ProviderError, type ProviderRegistry } from "../players/llm/provider.js";
import { replySchema } from "../players/llm/schema.js";
import { providerSettingsOf } from "../players/llm/settings.js";
import type { MockPlayer } from "../players/mock.js";
import { checkLlmReply, llmMessages, llmSeatOf, restoreMockPlayer } from "./players.js";
import type { RunStore } from "./store.js";
import type { AttemptRecord, RunRecord, RunStatus, TurnRecord } from "./types.js";

/** The dependencies of a controller. The clock and the save callback are injected for tests. */
export interface RunControllerDeps {
  store: RunStore;
  /** The providers of the LLM seats, looked up by the provider id of each seat. */
  providers: ProviderRegistry;
  now: () => Date;
  /** Called after every save with a copy of the saved record. */
  onChange: (record: RunRecord) => void;
}

/** The answer to a human reply: accepted, or the reason the engine gave. */
export type HumanReplyResult = { ok: true } | { ok: false; error: string };

const PAUSABLE: readonly RunStatus[] = ["running", "waiting-human", "error"];
const STOPPABLE: readonly RunStatus[] = ["running", "waiting-human", "error", "paused"];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The open turn, which has no accepted reply yet, or undefined when the last turn is done. */
function openTurn(record: RunRecord): TurnRecord | undefined {
  const last = record.turns.at(-1);
  return last !== undefined && last.accepted === null ? last : undefined;
}

/**
 * The seat to name in an internal error: the seat of the open turn, else the seat that must reply now,
 * else the seat of the last turn. A run has a request until it finishes, so the last case only applies
 * to a run with no turns at all.
 */
function seatForError(record: RunRecord): Seat {
  const open = openTurn(record);
  if (open !== undefined) {
    return open.seat;
  }
  const pending = getPendingRequest(record.state);
  if (pending !== null) {
    return pending.seat;
  }
  return record.turns.at(-1)?.seat ?? 0;
}

/** Lets other work run between two turns, so one long run does not hold the event loop. */
function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

function failure(error: string): HumanReplyResult {
  return { ok: false, error };
}

/** Plays and stores runs. One controller serves every run of one store folder. */
export class RunController {
  private readonly deps: RunControllerDeps;
  /** The loaded records, by run id. A record is loaded once and then kept in memory. */
  private readonly records = new Map<string, RunRecord>();
  /**
   * The loop of each run, by run id. A loop never rejects: every error in it is recorded as an
   * internal error of the run. The entry is removed when its loop ends.
   */
  private readonly active = new Map<string, Promise<void>>();
  /** The call to the provider in flight for each run, so that pause and stop can abort it. */
  private readonly inFlight = new Map<string, AbortController>();
  /** The mock player of each run and seat, rebuilt once per process. */
  private readonly mocks = new Map<string, MockPlayer>();
  /** The last save of each run. Saves run one after another, so the last one written is the newest. */
  private readonly writes = new Map<string, Promise<void>>();

  constructor(deps: RunControllerDeps) {
    this.deps = deps;
  }

  /**
   * Starts an idle run. Returns once the run is saved as running and its loop is launched. Throws when
   * the run is not idle.
   */
  async start(id: string): Promise<void> {
    const record = this.records.get(id) ?? (await this.load(id));
    if (record.status !== "idle") {
      throw new Error(`Run "${id}" is ${record.status}. Only an idle run can start.`);
    }
    record.status = "running";
    await this.restart(record);
  }

  /**
   * Pauses a run. An LLM call in flight is aborted and its turn stays open, so it is sent again on
   * resume. Returns once the paused status is saved; `settled` waits for the loop to stop. A run that is
   * not running, waiting or in error is left as it is.
   */
  async pause(id: string): Promise<void> {
    const record = this.records.get(id) ?? (await this.load(id));
    if (!PAUSABLE.includes(record.status)) {
      return;
    }
    record.status = "paused";
    this.inFlight.get(id)?.abort();
    await this.persist(record);
  }

  /**
   * Continues a paused or stopped run. Returns once the running status is saved and the loop is
   * launched. Throws for any other status.
   */
  async resume(id: string): Promise<void> {
    const record = this.records.get(id) ?? (await this.load(id));
    if (record.status !== "paused" && record.status !== "stopped") {
      throw new Error(`Run "${id}" is ${record.status}. Only a paused or stopped run can resume.`);
    }
    // A stale internal or provider error must not survive to a finished run. An invalid-reply error is
    // kept: its retry budget is spent, so the run goes back to waiting for `retry` with no extra call.
    if (record.error?.kind !== "invalid-reply") {
      record.error = null;
    }
    record.status = "running";
    await this.restart(record);
  }

  /**
   * Gives an errored run a new set of retries and continues it. After an `invalid-reply` error the
   * retry budget starts again. After a `provider` or `internal` error the budget is kept, and the
   * failed call is sent again. Throws unless the run is in error.
   */
  async retry(id: string): Promise<void> {
    const record = this.records.get(id) ?? (await this.load(id));
    if (record.status !== "error" || record.error === null) {
      throw new Error(`Run "${id}" is ${record.status}. Only a run in error can retry.`);
    }
    if (record.error.kind === "invalid-reply") {
      const turn = openTurn(record);
      if (turn === undefined) {
        throw new Error(`Run "${id}" has no open turn to retry.`);
      }
      turn.budgetStart = turn.attempts.length;
    }
    record.error = null;
    record.status = "running";
    await this.restart(record);
  }

  /**
   * Stops a run. Like pause, but the run ends as `stopped`. A stopped run can resume. A run that is
   * finished or idle is left as it is.
   */
  async stop(id: string): Promise<void> {
    const record = this.records.get(id) ?? (await this.load(id));
    if (!STOPPABLE.includes(record.status)) {
      return;
    }
    record.status = "stopped";
    this.inFlight.get(id)?.abort();
    await this.persist(record);
  }

  /**
   * Gives a human reply for the seat that must reply now. An invalid reply is recorded as an attempt
   * and the run keeps waiting. An accepted reply is saved, and then the run continues in the
   * background. Returns once the reply is saved.
   */
  async submitHuman(id: string, seat: Seat, reply: TurnReply): Promise<HumanReplyResult> {
    const record = this.records.get(id) ?? (await this.load(id));
    if (record.status !== "waiting-human") {
      return failure(`Run "${id}" is ${record.status}, not waiting for a human reply.`);
    }
    const request = getPendingRequest(record.state);
    const turn = openTurn(record);
    if (!isSeat(seat) || request === null || turn === undefined) {
      return failure(`Seat ${String(seat)} cannot reply now.`);
    }
    if (request.seat !== seat) {
      return failure(
        `Seat ${seatNumber(seat)} cannot reply now; Seat ${seatNumber(request.seat)} must reply.`,
      );
    }
    if (record.setup.players[seat]?.kind !== "human") {
      return failure(`Seat ${seatNumber(seat)} is not a human seat.`);
    }

    const startedAt = this.deps.now().toISOString();
    const applied = applyTurn(record.state, seat, reply);
    turn.attempts.push({
      startedAt,
      finishedAt: this.deps.now().toISOString(),
      source: "human",
      messages: null,
      rawOutput: JSON.stringify(reply) ?? "",
      reasoning: null,
      error: applied.ok ? null : applied.error,
      failure: applied.ok ? null : "invalid",
      durationMs: null,
    });
    if (!applied.ok) {
      await this.persist(record);
      return failure(applied.error);
    }
    turn.accepted = structuredClone(reply);
    turn.acceptedText = JSON.stringify(reply);
    record.state = applied.state;
    record.status = "running";
    await this.restart(record);
    return { ok: true };
  }

  /**
   * Resolves when the loop of the run has stopped: paused, waiting for a human, in error, finished or
   * stopped. Resolves at once when no loop is running. It never rejects.
   */
  async settled(id: string): Promise<void> {
    for (let loop = this.active.get(id); loop !== undefined; loop = this.active.get(id)) {
      await loop;
    }
  }

  /** A copy of the record. Loads it from disk when it is not in memory yet. */
  async get(id: string): Promise<RunRecord> {
    const record = this.records.get(id) ?? (await this.load(id));
    return structuredClone(record);
  }

  /**
   * Loads a record from disk into memory. A record that was running or waiting for a human when the
   * process stopped comes back as paused, so the user decides when to resume.
   */
  private async load(id: string): Promise<RunRecord> {
    const loaded = await this.deps.store.load(id);
    const existing = this.records.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const interrupted = loaded.status === "running" || loaded.status === "waiting-human";
    if (interrupted) {
      loaded.status = "paused";
    }
    this.records.set(id, loaded);
    if (interrupted) {
      await this.persist(loaded);
    }
    return loaded;
  }

  /**
   * Saves the record and calls onChange with the saved copy. Saves of one run are queued, so the file
   * always ends with the newest record. The returned promise settles when this save is on disk.
   */
  private persist(record: RunRecord): Promise<void> {
    record.revision += 1;
    record.updatedAt = this.deps.now().toISOString();
    const snapshot = structuredClone(record);
    const previous = this.writes.get(record.id) ?? Promise.resolve();
    const write = previous.then(async () => {
      await this.deps.store.save(snapshot);
      this.deps.onChange(snapshot);
    });
    this.writes.set(
      record.id,
      write.catch(() => undefined),
    );
    return write;
  }

  /**
   * Saves the status change of a control method, then launches the loop. Does not wait for the loop.
   * When the save fails, the returned promise rejects and no loop is launched.
   */
  private async restart(record: RunRecord): Promise<void> {
    await this.persist(record);
    this.launch(record.id);
  }

  /**
   * Launches the loop of a run. If a loop of the run is still ending, the new loop starts after it, so
   * two loops never play the same run at once.
   */
  private launch(id: string): void {
    const previous = this.active.get(id) ?? Promise.resolve();
    const loop: Promise<void> = previous
      .then(() => this.loop(id))
      .finally(() => {
        if (this.active.get(id) === loop) {
          this.active.delete(id);
        }
      });
    this.active.set(id, loop);
  }

  /** Runs the loop of a run. Any exception is recorded as an internal error, so the loop never rejects. */
  private async loop(id: string): Promise<void> {
    try {
      const record = this.records.get(id);
      if (record === undefined) {
        throw new Error(`Run "${id}" is not loaded.`);
      }
      await this.play(record);
    } catch (error) {
      await this.fail(id, error);
    }
  }

  /** Records an exception of the loop as an internal error, and saves it when the save works. */
  private async fail(id: string, error: unknown): Promise<void> {
    const record = this.records.get(id);
    if (record === undefined) {
      return;
    }
    record.error = {
      kind: "internal",
      seat: seatForError(record),
      message: messageOf(error),
      at: this.deps.now().toISOString(),
    };
    record.status = "error";
    try {
      await this.persist(record);
    } catch {
      // The save failed too. The error stays in memory, and the next save writes it.
    }
  }

  /** Plays turns while the run is running: mock turns at once, a human turn waits, an LLM turn calls. */
  private async play(record: RunRecord): Promise<void> {
    for (;;) {
      if (record.status !== "running") {
        return;
      }
      const request = getPendingRequest(record.state);
      if (request === null) {
        record.status = "finished";
        await this.persist(record);
        return;
      }
      const turn = this.turnFor(record, request);
      const kind = record.setup.players[request.seat]?.kind;
      if (kind === "human") {
        record.status = "waiting-human";
        await this.persist(record);
        return;
      }
      if (kind === "mock") {
        await this.mockTurn(record, turn);
      } else if (!(await this.llmAttempt(record, turn))) {
        return;
      }
      await yieldToEventLoop();
    }
  }

  /** The open turn for the request, or a new turn that starts from the current state. */
  private turnFor(record: RunRecord, request: PendingRequest): TurnRecord {
    const open = openTurn(record);
    if (open !== undefined) {
      if (open.seat !== request.seat) {
        throw new Error(
          `Turn ${open.index} is open for Seat ${seatNumber(open.seat)}, not for the request.`,
        );
      }
      return open;
    }
    const isLlm = record.setup.players[request.seat]?.kind === "llm";
    const turn: TurnRecord = {
      index: record.turns.length,
      seat: request.seat,
      step: record.state.step,
      logCursor: record.state.log.length,
      request,
      requestText: isLlm ? renderRequest(request, getPlayerView(record.state, request.seat)) : null,
      attempts: [],
      accepted: null,
      acceptedText: null,
      budgetStart: 0,
    };
    record.turns.push(turn);
    return turn;
  }

  /** Answers a mock turn with the seat's mock player and applies the reply. */
  private async mockTurn(record: RunRecord, turn: TurnRecord): Promise<void> {
    const seat = turn.seat;
    const player = this.mockPlayerOf(record, seat);
    const startedAt = this.deps.now().toISOString();
    const reply: TurnReply = structuredClone(
      player.decide(getPlayerView(record.state, seat), turn.request),
    );
    const applied = applyTurn(record.state, seat, reply);
    turn.attempts.push({
      startedAt,
      finishedAt: this.deps.now().toISOString(),
      source: "mock",
      messages: null,
      rawOutput: JSON.stringify(reply),
      reasoning: null,
      error: applied.ok ? null : applied.error,
      failure: applied.ok ? null : "invalid",
      durationMs: null,
    });
    if (!applied.ok) {
      await this.persist(record);
      throw new Error(
        `Seat ${seatNumber(seat)}'s mock sent a reply the engine rejected: ${applied.error}`,
      );
    }
    turn.accepted = reply;
    turn.acceptedText = JSON.stringify(reply);
    record.state = applied.state;
    await this.persist(record);
  }

  private mockPlayerOf(record: RunRecord, seat: Seat): MockPlayer {
    const key = `${record.id}/${seat}`;
    const cached = this.mocks.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const player = restoreMockPlayer(record, seat);
    this.mocks.set(key, player);
    return player;
  }

  /**
   * Makes one call for an LLM turn and stores the attempt. Returns true when the loop should go on
   * with this turn or the next. Returns false when it must stop: the reply was accepted and the run
   * should wait, the retries ran out, the call failed, or pause or stop aborted the call.
   */
  private async llmAttempt(record: RunRecord, turn: TurnRecord): Promise<boolean> {
    const seat = turn.seat;
    if (record.error?.kind === "invalid-reply") {
      // The retries ran out before a pause. The run waits for `retry` again.
      record.status = "error";
      await this.persist(record);
      return false;
    }
    const player = llmSeatOf(record.setup, seat);
    const request = turn.request;
    const messages = llmMessages(record, turn, getPlayerView(record.state, seat), request);

    if (record.status !== "running") {
      return false;
    }
    const controller = new AbortController();
    this.inFlight.set(record.id, controller);
    const startedAt = this.deps.now().toISOString();
    const started = performance.now();
    let call: { ok: true; result: LlmResult } | { ok: false; message: string };
    try {
      const provider = this.deps.providers.get(player.llm.provider);
      if (provider === null) {
        throw new ProviderError(
          "auth",
          `No provider is set up for "${player.llm.provider}" on this server.`,
        );
      }
      const result = await provider.chat({
        settings: providerSettingsOf(player.llm),
        messages,
        jsonSchema: replySchema(request),
        signal: controller.signal,
      });
      call = { ok: true, result };
    } catch (error) {
      call = { ok: false, message: messageOf(error) };
    } finally {
      if (this.inFlight.get(record.id) === controller) {
        this.inFlight.delete(record.id);
      }
    }
    if (controller.signal.aborted) {
      // Pause or stop asked for this call. Its reply is dropped and the turn stays open.
      return false;
    }

    const finishedAt = this.deps.now().toISOString();
    if (!call.ok) {
      const attempt: AttemptRecord = {
        startedAt,
        finishedAt,
        source: "llm",
        messages,
        rawOutput: "",
        reasoning: null,
        error: call.message,
        failure: "provider",
        durationMs: performance.now() - started,
      };
      turn.attempts.push(attempt);
      record.error = { kind: "provider", seat, message: call.message, at: finishedAt };
      record.status = "error";
      await this.persist(record);
      return false;
    }

    const { result } = call;
    const checked = checkLlmReply(record.state, request, result.content);
    const { finishReason } = result;
    const stoppedEarly =
      finishReason !== null && !["stop", "end_turn", "completed"].includes(finishReason);
    const attemptError = checked.ok
      ? null
      : stoppedEarly
        ? `The model stopped early (${finishReason}). ${checked.error}`
        : checked.error;
    turn.attempts.push({
      startedAt,
      finishedAt,
      source: "llm",
      messages,
      rawOutput: result.content,
      reasoning: result.reasoning,
      error: attemptError,
      failure: checked.ok ? null : "invalid",
      durationMs: result.durationMs,
    });
    if (checked.ok) {
      turn.accepted = checked.reply;
      turn.acceptedText = result.content;
      record.state = checked.state;
      record.error = null;
      await this.persist(record);
      return true;
    }

    record.error = null;
    // The rejected replies of this budget include the one just made. The first reply is not a retry.
    const invalidUsed = turn.attempts
      .slice(turn.budgetStart ?? 0)
      .filter((attempt) => attempt.failure === "invalid").length;
    if (record.setup.maxRetries !== null && invalidUsed - 1 >= record.setup.maxRetries) {
      record.error = {
        kind: "invalid-reply",
        seat,
        message: attemptError ?? checked.error,
        at: finishedAt,
      };
      record.status = "error";
      await this.persist(record);
      return false;
    }
    await this.persist(record);
    return true;
  }
}
