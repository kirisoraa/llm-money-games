/**
 * Smoke test of the llama.cpp provider against a real server (see docs/PROVIDERS.md). It builds one
 * real Game 1 pre-choice request for Seat 1 from the engine, sends its prompt to the server with the
 * request's reply schema, and checks the reply with parseReply. It is not part of `npm test`.
 *
 * Usage: npm run smoke:llamacpp -- [default|off|low|medium|high]   (the default level is off)
 * Environment: LLAMACPP_URL (default http://localhost:33635), LLAMACPP_MODEL (default is the dev model).
 */

import { createConfig, createGame, getPendingRequest, getPlayerView } from "../src/engine/index.js";
import { llamacppProvider } from "../src/players/llm/llamacpp.js";
import type { ThinkingLevel } from "../src/players/llm/provider.js";
import { buildMessages } from "../src/players/llm/messages.js";
import { parseReply } from "../src/players/llm/parse.js";
import { replySchema } from "../src/players/llm/schema.js";
import { DEFAULT_SYSTEM_PROMPT, renderSystemPrompt } from "../src/players/llm/systemPrompt.js";

const LEVELS: ThinkingLevel[] = ["default", "off", "low", "medium", "high"];
const DEFAULT_URL = "http://localhost:33635";
const DEFAULT_MODEL = "gemma4-26b-a4b-qat-uncensored-mtp";
/** A smoke call may take minutes when the model thinks (see the ticket feedback). */
const CALL_TIMEOUT_MS = 300_000;
/** Listing the models is quick, so a server that does not answer in time fails the smoke at once. */
const LIST_TIMEOUT_MS = 15_000;

async function main(): Promise<number> {
  const levelArg = process.argv[2] ?? "off";
  if (!(LEVELS as string[]).includes(levelArg)) {
    console.error(`Unknown thinking level "${levelArg}". Use one of: ${LEVELS.join(", ")}.`);
    return 2;
  }
  const thinking = levelArg as ThinkingLevel;
  const serverUrl = process.env.LLAMACPP_URL ?? DEFAULT_URL;
  const model = process.env.LLAMACPP_MODEL ?? DEFAULT_MODEL;

  const models = await llamacppProvider.listModels(
    { serverUrl },
    AbortSignal.timeout(LIST_TIMEOUT_MS),
  );
  const ids = models.map((item) => item.id);
  if (!ids.includes(model)) {
    console.error(`The server does not list the model "${model}". It lists: ${ids.join(", ")}.`);
    return 1;
  }

  // A real Game 1 pre-choice request for Seat 1, with the engine's own view of the seat.
  const names = ["Ann", "Ben", "Cy", "Dee", "Eve"];
  const state = createGame(createConfig({ seed: "smoke-llamacpp", playerNames: names }));
  const request = getPendingRequest(state);
  if (request === null || request.game !== "game1" || request.context !== "pre-choice") {
    console.error("The first request of Game 1 is not a pre-choice request.");
    return 1;
  }
  const view = getPlayerView(state, request.seat);
  const messages = buildMessages({
    systemPrompt: renderSystemPrompt(
      DEFAULT_SYSTEM_PROMPT,
      names[request.seat] ?? "",
      request.seat,
    ),
    view,
    request,
    history: [],
  });
  const jsonSchema = replySchema(request);

  const result = await llamacppProvider.chat({
    settings: { provider: "llamacpp", serverUrl, model, thinking },
    messages,
    jsonSchema,
    timeoutMs: CALL_TIMEOUT_MS,
  });
  const parsed = parseReply(result.content, request);

  console.log(`server: ${serverUrl}`);
  console.log(`model: ${model}`);
  console.log(`thinking: ${thinking}`);
  console.log(
    `request: ${request.game} round ${request.round} ${request.context}, Seat ${request.seat + 1}`,
  );
  console.log(`duration: ${(result.durationMs / 1000).toFixed(1)} s`);
  console.log(`finish reason: ${result.finishReason ?? "none"}`);
  console.log(
    `tokens: prompt ${result.usage?.promptTokens ?? "unknown"}, completion ${result.usage?.completionTokens ?? "unknown"}`,
  );
  console.log(
    `reasoning length: ${result.reasoning === null ? "none" : `${result.reasoning.length} characters`}`,
  );
  console.log(`content: ${result.content}`);
  if (!parsed.ok) {
    console.log(`parseReply: rejected: ${parsed.error}`);
    return 1;
  }
  console.log(`parseReply: accepted: ${JSON.stringify(parsed.reply)}`);
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    if (error instanceof Error) {
      const kind = "kind" in error ? String(error.kind) : error.name;
      console.error(`smoke failed (${kind}): ${error.message}`);
    } else {
      console.error(`smoke failed: ${String(error)}`);
    }
    process.exitCode = 1;
  },
);
