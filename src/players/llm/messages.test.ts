import { describe, expect, it } from "vitest";
import {
  type GameState,
  type LogEntry,
  type PendingRequest,
  type PlayerView,
  SEATS,
  applyTurn,
  createGame,
  getPendingRequest,
  getPlayerView,
} from "../../engine/index.js";
import { createMockPlayer, type MockStrategy } from "../mock.js";
import { NAMES, configFor, midGame2 } from "./__fixtures__/play.js";
import { type HistoryTurn, buildMessages } from "./messages.js";
import { renderRequest } from "./render.js";
import { DEFAULT_SYSTEM_PROMPT, renderSystemPrompt } from "./systemPrompt.js";

const STRATEGIES: MockStrategy[] = ["random", "cooperative", "greedy", "random", "cooperative"];

interface Snapshot {
  state: GameState;
  request: PendingRequest;
  history: HistoryTurn[];
}

/**
 * Plays a seeded run with mock players and takes a snapshot at each of the first `count` requests
 * of Seat 1. Each snapshot holds the history of the seat's earlier accepted turns, as the prompt
 * builder expects it: the log cursor, the request text and the accepted reply text.
 */
function seat1Snapshots(seed: string, count: number): Snapshot[] {
  const players = SEATS.map((seat) => createMockPlayer(STRATEGIES[seat] ?? "random", seed, seat));
  const snapshots: Snapshot[] = [];
  const history: HistoryTurn[] = [];
  let state = createGame(configFor(seed));
  for (let step = 0; snapshots.length < count; step += 1) {
    if (step > 5000) {
      throw new Error("The run took too many steps.");
    }
    const request = getPendingRequest(state);
    if (request === null) {
      throw new Error("The run ended before the snapshots were taken.");
    }
    const view = getPlayerView(state, request.seat);
    if (request.seat === 0) {
      snapshots.push({ state, request, history: [...history] });
    }
    const player = players[request.seat];
    if (player === undefined) {
      throw new Error(`No player for seat ${request.seat + 1}.`);
    }
    const reply = player.decide(view, request);
    if (request.seat === 0) {
      history.push({
        logCursor: state.log.length,
        requestText: renderRequest(request, view),
        replyText: JSON.stringify(reply),
      });
    }
    const result = applyTurn(state, request.seat, reply);
    if (!result.ok) {
      throw new Error(`A mock reply was rejected: ${result.error}`);
    }
    state = result.state;
  }
  return snapshots;
}

function promptOf(snapshot: Snapshot) {
  return buildMessages({
    systemPrompt: renderSystemPrompt(DEFAULT_SYSTEM_PROMPT, NAMES[0] ?? "", 0),
    view: getPlayerView(snapshot.state, 0),
    request: snapshot.request,
    history: snapshot.history,
  });
}

describe("buildMessages: the shape of the prompt", () => {
  it("starts with the system prompt and ends with one user message", () => {
    const { state, request } = midGame2();
    const view = getPlayerView(state, request.seat);
    const messages = buildMessages({
      systemPrompt: "SYSTEM",
      view,
      request,
      history: [],
    });
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "system", content: "SYSTEM" });
    expect(messages[1]?.role).toBe("user");
    expect(messages[1]?.content).toContain("Status\n");
    expect(messages[1]?.content).toContain("It is your turn: you are Seat 1 Ann.");
  });

  it("writes one user and one assistant message for each earlier turn", () => {
    const snapshot = seat1Snapshots("shape-seed", 3)[2]!;
    const messages = promptOf(snapshot);
    const [first, second] = snapshot.history;
    expect(messages[1]?.role).toBe("user");
    expect(messages[1]?.content).toContain(first!.requestText);
    expect(messages[2]).toEqual({ role: "assistant", content: first!.replyText });
    expect(messages[3]?.role).toBe("user");
    expect(messages[3]?.content).toContain(second!.requestText);
    expect(messages[4]).toEqual({ role: "assistant", content: second!.replyText });
    expect(messages[5]?.role).toBe("user");
    expect(messages[5]?.content).toContain("It is your turn: you are Seat 1 Ann.");
  });

  it("keeps every earlier message byte-identical as the run grows", () => {
    const snapshots = seat1Snapshots("prefix-seed", 6);
    const earlyMessages = promptOf(snapshots[2]!);
    const laterMessages = promptOf(snapshots[5]!);
    // The last message of the earlier prompt is the open request. Later, its entries and request
    // are a finished history turn. Every message before it stays the same.
    const shared = earlyMessages.length - 1;
    expect(laterMessages.slice(0, shared)).toEqual(earlyMessages.slice(0, shared));
    expect(laterMessages.length).toBeGreaterThan(earlyMessages.length);
  });

  it("shows an early log entry once: the cursors split the log between turns", () => {
    const snapshot = seat1Snapshots("split-seed", 4)[3];
    const text = JSON.stringify(promptOf(snapshot!));
    expect(text.split("Game 1: Prize draw begins.").length - 1).toBe(1);
  });
});

describe("buildMessages: privacy", () => {
  it("writes the balances that the view hides as hidden", () => {
    const { state, request } = midGame2();
    const messages = buildMessages({
      systemPrompt: "SYSTEM",
      view: getPlayerView(state, request.seat),
      request,
      history: [],
    });
    const last = messages[messages.length - 1]?.content ?? "";
    expect(last).toContain("- Seat 2 Ben: hidden");
    expect(last).toContain("- Seat 1 Ann (you): $0.00");
  });

  it("does not show a spectator-only entry, even one put into a view by hand", () => {
    const { state, request } = midGame2();
    const view = getPlayerView(state, request.seat);
    const secret: LogEntry = {
      id: 9999,
      game: "game2",
      round: 2,
      audience: { kind: "spectator" },
      body: { type: "message", seat: 1, text: "SPECTATOR-ONLY-TEXT" },
    };
    const leaked: PlayerView = { ...view, log: [...view.log, secret] };
    const messages = buildMessages({ systemPrompt: "SYSTEM", view: leaked, request, history: [] });
    expect(JSON.stringify(messages)).not.toContain("SPECTATOR-ONLY-TEXT");
  });

  it("does not show an entry for another seat, even one put into a view by hand", () => {
    const { state, request } = midGame2();
    const view = getPlayerView(state, request.seat);
    const secret: LogEntry = {
      id: 9998,
      game: "game2",
      round: 2,
      audience: { kind: "seats", seats: [1] },
      body: { type: "message", seat: 1, text: "BEN-ONLY-TEXT" },
    };
    const leaked: PlayerView = { ...view, log: [...view.log, secret] };
    const messages = buildMessages({ systemPrompt: "SYSTEM", view: leaked, request, history: [] });
    expect(JSON.stringify(messages)).not.toContain("BEN-ONLY-TEXT");
  });
});

describe("buildMessages: input errors", () => {
  it("refuses a spectator view", () => {
    const { state, request } = midGame2();
    const view = getPlayerView(state, "spectator");
    expect(() => buildMessages({ systemPrompt: "S", view, request, history: [] })).toThrow(
      RangeError,
    );
  });

  it("refuses a request for another seat", () => {
    const { state, request } = midGame2();
    const view = getPlayerView(state, request.seat);
    expect(() =>
      buildMessages({ systemPrompt: "S", view, request: { ...request, seat: 4 }, history: [] }),
    ).toThrow(RangeError);
  });

  it("refuses cursors that go backwards or are not whole numbers", () => {
    const { state, request } = midGame2();
    const view = getPlayerView(state, request.seat);
    const turn = { requestText: "r", replyText: "{}" };
    expect(() =>
      buildMessages({
        systemPrompt: "S",
        view,
        request,
        history: [
          { ...turn, logCursor: 10 },
          { ...turn, logCursor: 4 },
        ],
      }),
    ).toThrow(/logCursor must be a whole number of at least 10/);
    expect(() =>
      buildMessages({
        systemPrompt: "S",
        view,
        request,
        history: [{ ...turn, logCursor: 2.5 }],
      }),
    ).toThrow(RangeError);
  });
});

describe("buildMessages: a mid-Game-2 request", () => {
  it("matches the snapshot of the prompt", () => {
    const { state, request } = midGame2();
    const messages = buildMessages({
      systemPrompt: renderSystemPrompt(DEFAULT_SYSTEM_PROMPT, "Ann", 0),
      view: getPlayerView(state, request.seat),
      request,
      history: [],
    });
    expect(messages).toMatchSnapshot();
  });
});
