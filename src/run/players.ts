/**
 * The player-specific parts of a run (see docs/ARCHITECTURE.md, sections 1.2 and 1.3). The controller
 * in controller.ts drives the turns; this file holds what differs by player kind: the mock player
 * rebuilt from a saved record, the chat messages of an LLM turn, and the check of an LLM reply. It
 * does no I/O.
 */

import {
  type GameState,
  type PendingRequest,
  type PlayerView,
  type Seat,
  type TurnReply,
  applyTurn,
  createConfig,
  createGame,
  getPlayerView,
} from "../engine/index.js";
import { type ChatMessage, type HistoryTurn, buildMessages } from "../players/llm/messages.js";
import { parseReply, retryMessage } from "../players/llm/parse.js";
import { renderSystemPrompt } from "../players/llm/systemPrompt.js";
import { type MockPlayer, createMockPlayer } from "../players/mock.js";
import type { PlayerSetup, RunRecord, RunSetup, TurnRecord } from "./types.js";

/** The setup of an LLM seat. Throws a RangeError when the seat is not an LLM seat. */
export function llmSeatOf(setup: RunSetup, seat: Seat): Extract<PlayerSetup, { kind: "llm" }> {
  const player = setup.players[seat];
  if (player?.kind !== "llm") {
    throw new RangeError(`Seat ${seat + 1} is not an LLM seat.`);
  }
  return player;
}

/** The engine config of a run, built the same way as createRunRecord builds it. */
function configOf(setup: RunSetup) {
  return createConfig({
    seed: setup.seed,
    playerNames: setup.players.map((player) => player.name),
    limits: setup.limits,
    balanceVisibility: setup.balanceVisibility,
  });
}

/**
 * The mock player of a seat, as it would be after every mock reply the record holds. A mock keeps its
 * generator in memory, so after a restart it is rebuilt and advanced over the same decisions: it
 * calls decide for each earlier turn of its seat, on the state that turn was asked in, and then
 * applies each saved accepted reply. The result answers the next request as an uninterrupted run
 * would. Throws a RangeError when the seat is not a mock seat.
 */
export function restoreMockPlayer(record: RunRecord, seat: Seat): MockPlayer {
  const player = record.setup.players[seat];
  if (player?.kind !== "mock") {
    throw new RangeError(`Seat ${seat + 1} is not a mock seat.`);
  }
  const mock = createMockPlayer(player.strategy, record.setup.seed, seat);
  let state = createGame(configOf(record.setup));
  for (const turn of record.turns) {
    // Only the open turn has no accepted reply, and it is always the last one.
    if (turn.accepted === null) {
      break;
    }
    if (turn.seat === seat) {
      mock.decide(getPlayerView(state, seat), turn.request);
    }
    const applied = applyTurn(state, turn.seat, turn.accepted);
    if (!applied.ok) {
      throw new Error(`The saved reply of turn ${turn.index} no longer applies: ${applied.error}`);
    }
    state = applied.state;
  }
  return mock;
}

/**
 * The accepted turns of the same seat before this turn, as the history of an LLM prompt. Mock and
 * human turns have no request text, so they are left out.
 */
function llmHistory(record: RunRecord, turn: TurnRecord): HistoryTurn[] {
  const history: HistoryTurn[] = [];
  for (const earlier of record.turns) {
    if (earlier.index >= turn.index) {
      break;
    }
    if (
      earlier.seat === turn.seat &&
      earlier.requestText !== null &&
      earlier.acceptedText !== null
    ) {
      history.push({
        logCursor: earlier.logCursor,
        requestText: earlier.requestText,
        replyText: earlier.acceptedText,
      });
    }
  }
  return history;
}

/**
 * The messages for the next call of an open LLM turn. With no attempt yet, the prompt is built from
 * the view. After a provider failure the same call is sent again. After a rejected reply the messages
 * of the last call are sent again with the rejected reply and the reason added, so the model sees
 * its own mistake. The last attempt says which case it is, so a later internal error does not change it.
 */
export function llmMessages(
  record: RunRecord,
  turn: TurnRecord,
  view: PlayerView,
  request: PendingRequest,
): ChatMessage[] {
  const seat = llmSeatOf(record.setup, request.seat);
  const last = turn.attempts.at(-1);
  if (last === undefined) {
    return buildMessages({
      systemPrompt: renderSystemPrompt(seat.llm.systemPrompt, seat.name, request.seat),
      view,
      request,
      history: llmHistory(record, turn),
    });
  }
  if (last.messages === null) {
    throw new Error(`Attempt ${turn.attempts.length} of turn ${turn.index} has no messages.`);
  }
  const sent = last.messages.map((message) => ({ ...message }));
  if (last.failure === "provider") {
    return sent;
  }
  return [
    ...sent,
    { role: "assistant", content: last.rawOutput },
    { role: "user", content: retryMessage(last.error ?? "") },
  ];
}

/** The result of checking the text of an LLM reply against its request and the state. */
export type ReplyCheck =
  { ok: true; reply: TurnReply; state: GameState } | { ok: false; error: string };

/**
 * Checks the text of an LLM reply: its shape against the request (parse.ts), then the game rules
 * (applyTurn). Either failure gives the reason the model will see.
 */
export function checkLlmReply(state: GameState, request: PendingRequest, text: string): ReplyCheck {
  const parsed = parseReply(text, request);
  if (!parsed.ok) {
    return parsed;
  }
  const applied = applyTurn(state, request.seat, parsed.reply);
  if (!applied.ok) {
    return applied;
  }
  return { ok: true, reply: parsed.reply, state: applied.state };
}
