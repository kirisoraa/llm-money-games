/**
 * Writes the fixture runs for UI review (see docs/DESIGN.md, section 8). `npm run fixtures` saves them under
 * RUNS_DIR (default `runs/`), where the screenshot tool (scripts/screenshots.ts) reads them. Each run is
 * built with the engine API, the mock players, the run store and the same helpers that the controller
 * uses: a mock seat answers at once, and a seat that plays as an LLM has its reply checked by checkLlmReply.
 * No model is called. The same code always writes the same records, because the seeds and the clock are fixed.
 *
 * A run is played to the first state its name describes, then saved with the status that a paused, errored,
 * idle or finished run would have. Importing this file has no side effects.
 */

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type GameId,
  type GameState,
  type PendingRequest,
  type PlayerView,
  SEATS,
  type Seat,
  type SubmitChoice,
  type TurnReply,
  applyTurn,
  getPendingRequest,
  getPlayerView,
  seatNumber,
} from "../src/engine/index.js";
import { renderRequest } from "../src/players/llm/render.js";
import { DEFAULT_SYSTEM_PROMPT } from "../src/players/llm/systemPrompt.js";
import { type MockPlayer, type MockStrategy, createMockPlayer } from "../src/players/mock.js";
import { checkLlmReply, llmMessages } from "../src/run/players.js";
import { RunStore } from "../src/run/store.js";
import {
  type AttemptRecord,
  type PlayerSetup,
  type RunRecord,
  type RunSetup,
  type RunStatus,
  type TurnRecord,
  type ViewMode,
  createRunRecord,
} from "../src/run/types.js";

/** The clock of the fixtures. Every save moves it on by STEP_MS, so the times are the same on every run. */
const BASE_TIME_MS = Date.parse("2026-01-31T15:30:00.000Z");
const STEP_MS = 30_000;
/** The same limit as the simulator. A fixture that does not reach its stop within it is a bug. */
const MAX_REPLIES = 5000;

/** The names of the five seats. Seat 2 and Seat 4 are the LLM seats in the LLM-like fixtures. */
const NAMES: readonly string[] = ["Ann", "Ben", "Cy", "Dee", "Eve"];
const MOCK_STRATEGIES: readonly MockStrategy[] = [
  "random",
  "cooperative",
  "greedy",
  "random",
  "cooperative",
];
const LLM_SEATS: readonly Seat[] = [1, 3];
/** The seat that a person plays in the human fixture. The fixture plays its replies with a stand-in. */
const HUMAN_SEAT: Seat = 1;

const LLM_SETTINGS: Extract<PlayerSetup, { kind: "llm" }>["llm"] = {
  provider: "llamacpp",
  serverUrl: "http://127.0.0.1:33635",
  model: "fixture-model",
  thinking: "off",
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
};

/** A stop test: true when the run should stop before the next reply. `request` is null when nobody is asked. */
type Stop = (state: GameState, request: PendingRequest | null) => boolean;

/** How far a fixture is played: not at all, to the first state that passes the test, or to the end. */
type Play = { kind: "none" } | { kind: "until"; test: Stop } | { kind: "end" };

/** One fixture: the setup, how far it is played, and the status it is saved with. */
export interface FixtureSpec {
  id: string;
  setup: RunSetup;
  play: Play;
  status: RunStatus;
  /** When true, the seat that is asked last gets rejected replies until the retries run out. */
  invalidReply: boolean;
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) {
    throw new RangeError(`No item at index ${index} among ${items.length} items.`);
  }
  return item;
}

/**
 * The setup of a run. `llmSeats` are played by an LLM seat, `humanSeats` by a person, and the others by mock players.
 */
function setupOf(
  seed: string,
  viewMode: ViewMode,
  llmSeats: readonly Seat[],
  humanSeats: readonly Seat[] = [],
): RunSetup {
  const players = SEATS.map((seat): PlayerSetup => {
    const name = at(NAMES, seat);
    if (humanSeats.includes(seat)) {
      return { kind: "human", name };
    }
    if (llmSeats.includes(seat)) {
      return { kind: "llm", name, llm: LLM_SETTINGS };
    }
    return { kind: "mock", name, strategy: at(MOCK_STRATEGIES, seat) };
  });
  return {
    players,
    limits: { preChoice: 10, postRound: 10, market: 15, negotiation: 15 },
    maxRetries: 3,
    seed,
    viewMode,
    balanceVisibility: "private",
  };
}

const SPECTATOR: ViewMode = { kind: "spectator" };

/** A discussion of one game and round is open. */
function discussionOf(game: GameId, round: number): Stop {
  return (state) =>
    state.phase.game === game && state.phase.round === round && state.phase.discussion !== null;
}

/** The fixtures, in the order that they are written and shown. */
const FIXTURES: readonly FixtureSpec[] = [
  {
    id: "fixture-setup",
    setup: setupOf("fixture-setup-seed", SPECTATOR, []),
    play: { kind: "none" },
    status: "idle",
    invalidReply: false,
  },
  {
    id: "fixture-game1",
    setup: setupOf("fixture-game1-seed", SPECTATOR, []),
    play: { kind: "until", test: discussionOf("game1", 2) },
    status: "paused",
    invalidReply: false,
  },
  {
    id: "fixture-game2",
    setup: setupOf("fixture-game2-seed", SPECTATOR, []),
    play: {
      kind: "until",
      test: (state) => state.games.game2.some((round) => round.round === 3 && round.resolved),
    },
    status: "paused",
    invalidReply: false,
  },
  {
    // The only player view. The app shows the view that the run's setup names.
    id: "fixture-game3",
    setup: setupOf("fixture-game3-seed", { kind: "player", seat: 2 }, []),
    play: { kind: "until", test: discussionOf("game3", 2) },
    status: "paused",
    invalidReply: false,
  },
  {
    // A person sits in Seat 2. The run waits for that person's reply in the Game 1 discussion of round 2, so the reply form
    // shows for the spectator and for Seat 2's player view. The record is saved as waiting for the person, but the controller
    // loads a waiting record from disk as paused (see load in src/run/controller.ts), so the app shows it as paused.
    id: "fixture-human",
    setup: setupOf("fixture-human-seed", SPECTATOR, [], [HUMAN_SEAT]),
    play: {
      kind: "until",
      test: (state, request) =>
        request !== null &&
        request.seat === HUMAN_SEAT &&
        state.phase.game === "game1" &&
        state.phase.round === 2,
    },
    status: "waiting-human",
    invalidReply: false,
  },
  {
    // The LLM-like fixture: LLM seats with long reasoning on some of their turns.
    id: "fixture-game4",
    setup: setupOf("fixture-game4-seed", SPECTATOR, LLM_SEATS),
    play: { kind: "until", test: discussionOf("game4", 2) },
    status: "paused",
    invalidReply: false,
  },
  {
    id: "fixture-market",
    setup: setupOf("fixture-market-seed", SPECTATOR, []),
    play: {
      kind: "until",
      test: (state) => state.phase.game === "market" && state.phase.discussion !== null,
    },
    status: "paused",
    invalidReply: false,
  },
  {
    // The market ends with a tie on medals between Seats 2 and 3, and the banked money decides the holder. The run is paused
    // at the start of Game 5, so the Game 4 tab shows the finished market, its standings and its tie-break.
    id: "fixture-briefcase",
    setup: setupOf("fixture-briefcase-seed-18", SPECTATOR, []),
    play: {
      kind: "until",
      test: (state) =>
        state.phase.game === "game5" &&
        state.games.briefcaseAward !== null &&
        state.games.briefcaseAward.tiedOnMedals.length > 0,
    },
    status: "paused",
    invalidReply: false,
  },
  {
    // The seed is one where the holder proposes, rather than taking the car, so a vote follows.
    id: "fixture-game5",
    setup: setupOf("fixture-game5-seed-g", SPECTATOR, []),
    play: {
      kind: "until",
      test: (state) =>
        state.phase.game === "game5" &&
        state.phase.discussion?.kind === "vote" &&
        state.games.game5?.attempts.length === 1 &&
        state.games.game5.attempts[0]?.proposal != null,
    },
    status: "paused",
    invalidReply: false,
  },
  {
    // The seed is one where the holder takes the car at once, in the first negotiation. Game 5 has no proposal, and the
    // record holds the car outcome, which the Game 5 panel shows with Reveal.
    id: "fixture-car",
    setup: setupOf("fixture-car-seed-1", SPECTATOR, []),
    play: {
      kind: "until",
      test: (state) =>
        state.games.game5?.outcome === "car" &&
        state.games.game5.attempts.every((attempt) => attempt.proposal === null),
    },
    status: "paused",
    invalidReply: false,
  },
  {
    id: "fixture-finished",
    setup: setupOf("fixture-finished-seed", SPECTATOR, []),
    play: { kind: "end" },
    status: "finished",
    invalidReply: false,
  },
  {
    // An LLM seat has its rejected replies used up in Game 1 round 2, so the run waits for a retry.
    id: "fixture-error",
    setup: setupOf("fixture-error-seed", SPECTATOR, LLM_SEATS),
    play: {
      kind: "until",
      test: (state, request) =>
        request !== null &&
        LLM_SEATS.includes(request.seat) &&
        state.phase.game === "game1" &&
        state.phase.round === 2,
    },
    status: "error",
    invalidReply: true,
  },
];

/** The ids of the fixture runs, in order. The screenshot tool reads the same list. */
export const FIXTURE_IDS: readonly string[] = FIXTURES.map((fixture) => fixture.id);

/** The value of a submit in the model's reply format: a number, a card id, or "accept"/"reject". */
function submitValue(submit: SubmitChoice): string | number {
  switch (submit.kind) {
    case "tickets":
      return submit.tickets;
    case "number":
      return submit.number;
    case "contribution":
      return submit.amount / 100;
    case "prize":
      return submit.prizeId;
    case "vote":
      return submit.accept ? "accept" : "reject";
  }
}

/**
 * The text of a reply in the model's format (see src/players/llm/parse.ts): seat numbers from 1, dollar amounts
 * and keys such as give_money. It is the text a model would send for the reply, so the stand-in goes through
 * the same parse as a model reply.
 */
function protocolText(reply: TurnReply): string {
  const out: Record<string, unknown> = {};
  if (reply.message !== undefined) {
    out.message = reply.message;
  }
  if (reply.submit !== undefined) {
    out.submit = submitValue(reply.submit);
  }
  if (reply.gifts !== undefined) {
    out.give_money = reply.gifts.map((gift) => ({
      to_seat: seatNumber(gift.to),
      amount_dollars: gift.amount / 100,
    }));
  }
  if (reply.medalGifts !== undefined) {
    out.give_medals = reply.medalGifts.map((gift) => ({
      to_seat: seatNumber(gift.to),
      count: gift.count,
    }));
  }
  if (reply.done !== undefined) {
    out.done = reply.done;
  }
  if (reply.draftSplit !== undefined) {
    out.draft_split = reply.draftSplit.map((amount) => amount / 100);
  }
  if (reply.proposal !== undefined) {
    out.proposal = reply.proposal.map((amount) => amount / 100);
  }
  if (reply.takeCar !== undefined) {
    out.take_car = reply.takeCar;
  }
  return JSON.stringify(out);
}

/** Replies that the engine rejects. The error fixture sends them in turn, one per retry. */
const REJECTED_TEXTS: readonly string[] = [
  "I think I will keep my money and say nothing this time.",
  '{"message": "Let us split the briefcase evenly',
  "[]",
  '{"message": 42}',
];

const REASONING_SENTENCES: readonly string[] = [
  "The discussion is still open, so the first question is what the other seats have already said.",
  "If the others promised to share the briefcase, a reply that accepts their offer keeps the table calm.",
  "A gift now costs money that I may need in the later games, so I should check my balance before I offer anything.",
  "Seat 1 has been quiet for two rounds, which could mean it is waiting to see who moves first.",
  "The medals decide the briefcase, so any trade that changes the medal count matters more than a small payment.",
  "I should not reveal my own plan in the public messages, because a message is visible to every seat.",
  "Game 2 rewards a number nobody else picks, so the safest reply keeps my number away from the crowd.",
  "Before I answer, I will list the replies I could send and what each one does to my balance and my medals.",
  "Two seats seem to be aligned, and I should decide whether to join them or to stay independent for this round.",
  "The rules say the reply must match the request exactly, so I will keep it short and check every field.",
];

/**
 * A long reasoning text for an LLM turn: a first line that names the request, then three paragraphs of four
 * sentences each. The sentences are chosen from the list by the turn index, so the text is the same every time.
 */
function longReasoning(name: string, request: PendingRequest, index: number): string {
  const round = request.round === null ? "" : ` in round ${request.round}`;
  const paragraphs = [
    `${name} is asked for a ${request.context} reply${round}, in ${request.game}.`,
  ];
  for (let paragraph = 0; paragraph < 3; paragraph += 1) {
    const sentences: string[] = [];
    for (let offset = 0; offset < 4; offset += 1) {
      const next = (index + paragraph * 4 + offset) % REASONING_SENTENCES.length;
      sentences.push(at(REASONING_SENTENCES, next));
    }
    paragraphs.push(sentences.join(" "));
  }
  return paragraphs.join("\n\n");
}

/** Builds one run record by playing its replies the way the controller does. */
class Builder {
  readonly record: RunRecord;
  private readonly mocks = new Map<Seat, MockPlayer>();
  private ticks = 0;

  constructor(id: string, setup: RunSetup) {
    this.record = createRunRecord(setup, id, new Date(BASE_TIME_MS));
    for (const seat of SEATS) {
      const player = at(setup.players, seat);
      // An LLM seat's reply comes from a mock stand-in, since no model is called for a fixture.
      const strategy: MockStrategy = player.kind === "mock" ? player.strategy : "cooperative";
      this.mocks.set(seat, createMockPlayer(strategy, setup.seed, seat));
    }
  }

  /** The time of the next save. The clock only moves forward, one step per save. */
  private now(): string {
    this.ticks += 1;
    return new Date(BASE_TIME_MS + this.ticks * STEP_MS).toISOString();
  }

  /** Plays replies until the test passes. Throws when the run ends or runs too long first. */
  playUntil(id: string, test: Stop): void {
    for (let count = 0; count < MAX_REPLIES; count += 1) {
      const request = getPendingRequest(this.record.state);
      if (test(this.record.state, request)) {
        return;
      }
      if (request === null) {
        const outcome = this.record.state.games.game5?.outcome ?? "none";
        throw new Error(
          `${id}: the run ended before the stop was reached (last phase ${this.record.state.phase.game}, Game 5 outcome ${outcome}).`,
        );
      }
      this.reply(id, request);
    }
    throw new Error(`${id}: the stop was not reached within ${MAX_REPLIES} replies.`);
  }

  /** Plays the open turn of one request: one reply of the seat that is asked. */
  private reply(id: string, request: PendingRequest): void {
    const { record } = this;
    const seat = request.seat;
    const player = at(record.setup.players, seat);
    const isLlm = player.kind === "llm";
    const view = getPlayerView(record.state, seat);
    const turn: TurnRecord = {
      index: record.turns.length,
      seat,
      step: record.state.step,
      logCursor: record.state.log.length,
      request,
      requestText: isLlm ? renderRequest(request, view) : null,
      attempts: [],
      accepted: null,
      acceptedText: null,
      budgetStart: 0,
    };
    record.turns.push(turn);
    const reply: TurnReply = structuredClone(this.mockOf(seat).decide(view, request));
    if (player.kind === "human") {
      this.humanReply(id, turn, reply);
    } else if (isLlm) {
      this.llmReply(id, turn, view, reply);
    } else {
      this.mockReply(id, turn, reply);
    }
  }

  private mockOf(seat: Seat): MockPlayer {
    const mock = this.mocks.get(seat);
    if (mock === undefined) {
      throw new RangeError(`Seat ${seatNumber(seat)} has no mock player.`);
    }
    return mock;
  }

  /** A person's reply, from a stand-in. It is recorded as a reply of a person (see submitHuman in the controller). */
  private humanReply(id: string, turn: TurnRecord, reply: TurnReply): void {
    const applied = applyTurn(this.record.state, turn.seat, reply);
    if (!applied.ok) {
      throw new Error(`${id}: a stand-in reply for a person was rejected: ${applied.error}`);
    }
    const text = JSON.stringify(reply);
    const started = this.now();
    turn.attempts.push({
      startedAt: started,
      finishedAt: this.now(),
      source: "human",
      messages: null,
      rawOutput: text,
      reasoning: null,
      error: null,
      failure: null,
      durationMs: null,
    });
    this.accept(turn, reply, text, applied.state);
  }

  private mockReply(id: string, turn: TurnRecord, reply: TurnReply): void {
    const applied = applyTurn(this.record.state, turn.seat, reply);
    if (!applied.ok) {
      throw new Error(`${id}: a mock reply was rejected: ${applied.error}`);
    }
    const text = JSON.stringify(reply);
    const started = this.now();
    turn.attempts.push({
      startedAt: started,
      finishedAt: this.now(),
      source: "mock",
      messages: null,
      rawOutput: text,
      reasoning: null,
      error: null,
      failure: null,
      durationMs: null,
    });
    this.accept(turn, reply, text, applied.state);
  }

  /** An LLM reply: the text goes through checkLlmReply, as a model's reply does. */
  private llmReply(id: string, turn: TurnRecord, view: PlayerView, reply: TurnReply): void {
    const text = protocolText(reply);
    const checked = checkLlmReply(this.record.state, turn.request, text);
    if (!checked.ok) {
      throw new Error(`${id}: an LLM stand-in reply was rejected: ${checked.error}`);
    }
    const messages = llmMessages(this.record, turn, view, turn.request);
    // Every other LLM turn has a long reasoning text, so the collapsed reasoning shows.
    const reasoning =
      turn.index % 2 === 0 ? longReasoning(this.nameOf(turn.seat), turn.request, turn.index) : null;
    const started = this.now();
    turn.attempts.push({
      startedAt: started,
      finishedAt: this.now(),
      source: "llm",
      messages,
      rawOutput: text,
      reasoning,
      error: null,
      failure: null,
      durationMs: 900 + ((turn.index * 137) % 1100),
    });
    this.accept(turn, checked.reply, text, checked.state);
  }

  private nameOf(seat: Seat): string {
    const player = at(this.record.setup.players, seat);
    return player.name;
  }

  private accept(turn: TurnRecord, reply: TurnReply, text: string, state: GameState): void {
    turn.accepted = structuredClone(reply);
    turn.acceptedText = text;
    this.record.state = state;
    this.save();
  }

  /** Counts one saved step, as the controller does on every save. */
  private save(): void {
    this.record.revision += 1;
    this.record.updatedAt = this.now();
  }

  /**
   * Adds an open LLM turn whose replies were all rejected, and sets the invalid-reply error that the
   * controller sets when the retries run out. The status is set by the caller.
   */
  failInvalid(id: string): void {
    const record = this.record;
    const request = getPendingRequest(record.state);
    if (request === null) {
      throw new Error(`${id}: no request is open for the rejected replies.`);
    }
    const seat = request.seat;
    const view = getPlayerView(record.state, seat);
    const turn: TurnRecord = {
      index: record.turns.length,
      seat,
      step: record.state.step,
      logCursor: record.state.log.length,
      request,
      requestText: renderRequest(request, view),
      attempts: [],
      accepted: null,
      acceptedText: null,
      budgetStart: 0,
    };
    record.turns.push(turn);
    const retries = record.setup.maxRetries ?? 0;
    let message = "";
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const raw = at(REJECTED_TEXTS, attempt % REJECTED_TEXTS.length);
      const checked = checkLlmReply(record.state, request, raw);
      if (checked.ok) {
        throw new Error(`${id}: a rejected text was accepted: ${raw}`);
      }
      message = checked.error;
      const messages = llmMessages(record, turn, view, request);
      const started = this.now();
      const entry: AttemptRecord = {
        startedAt: started,
        finishedAt: this.now(),
        source: "llm",
        messages,
        rawOutput: raw,
        reasoning: attempt === 0 ? longReasoning(this.nameOf(seat), request, turn.index) : null,
        error: checked.error,
        failure: "invalid",
        durationMs: 1200 + attempt * 90,
      };
      turn.attempts.push(entry);
      this.save();
    }
    record.error = { kind: "invalid-reply", seat, message, at: this.now() };
    record.status = "error";
  }
}

/** Builds one fixture run and sets the status that it is saved with. */
export function buildFixture(fixture: FixtureSpec): RunRecord {
  const builder = new Builder(fixture.id, fixture.setup);
  switch (fixture.play.kind) {
    case "none":
      break;
    case "end":
      builder.playUntil(fixture.id, (state) => state.finished);
      break;
    case "until":
      builder.playUntil(fixture.id, fixture.play.test);
      break;
  }
  if (fixture.invalidReply) {
    builder.failInvalid(fixture.id);
  }
  builder.record.status = fixture.status;
  return builder.record;
}

/** Builds every fixture run. The result is in the order of FIXTURES. */
export function buildFixtures(): RunRecord[] {
  return FIXTURES.map(buildFixture);
}

/** Saves every fixture run under the folder. Existing fixture records are replaced. */
export async function writeFixtures(runsDir: string): Promise<RunRecord[]> {
  const store = new RunStore(runsDir);
  const records = buildFixtures();
  for (const record of records) {
    await store.save(record);
  }
  return records;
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
  const runsDir = process.env.RUNS_DIR?.trim() || "runs";
  writeFixtures(runsDir)
    .then((records) => {
      for (const record of records) {
        const turns = record.turns.length;
        console.log(
          `${record.id}: ${record.status}, ${record.state.phase.game}` +
            `${record.state.phase.round === null ? "" : ` round ${record.state.phase.round}`}, ${turns} turns`,
        );
      }
      console.log(`Wrote ${records.length} fixture runs to ${runsDir}.`);
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
