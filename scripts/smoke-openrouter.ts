/**
 * Smoke test of the OpenRouter provider against the real service (see docs/PROVIDERS.md, section 8). It loads the
 * settings file (see docs/PROVIDERS.md, section 7.4), lists the models, and picks a free one. It builds one real
 * Game 1 pre-choice request for Seat 1 from the engine, sends it, and checks the reply with parseReply. It prints
 * the model id, the parsed reply and the reasoning length. It never prints the key. It is not part of `npm test`.
 *
 * Usage: npm run smoke:openrouter
 * Environment: OPENROUTER_API_KEY (from the environment or the settings file), OPENROUTER_MODEL (optional). A
 * model given in OPENROUTER_MODEL must be one that the list marks as free, so the smoke never spends money.
 * Without it, the first free model is used, and a model whose id ends with ":free" comes first.
 */

import { createConfig, createGame, getPendingRequest, getPlayerView } from "../src/engine/index.js";
import { loadDotEnv } from "../src/server/env.js";
import { createEnvCredentials } from "../src/server/credentials.js";
import { buildMessages } from "../src/players/llm/messages.js";
import { createOpenRouterProvider } from "../src/players/llm/openrouter.js";
import type { ModelInfo } from "../src/players/llm/provider.js";
import { parseReply } from "../src/players/llm/parse.js";
import { replySchema } from "../src/players/llm/schema.js";
import { DEFAULT_SYSTEM_PROMPT, renderSystemPrompt } from "../src/players/llm/systemPrompt.js";

/** A smoke call may take minutes when the model thinks (see docs/PROVIDERS.md, section 5). */
const CALL_TIMEOUT_MS = 300_000;
/** Listing the models is quick, so a service that does not answer in time fails the smoke at once. */
const LIST_TIMEOUT_MS = 30_000;

/**
 * The model to use: the one named in OPENROUTER_MODEL, which must be free, or else the first free model, with
 * a model whose id ends with ":free" preferred. Returns a message instead of a model when none fits.
 */
function pickFreeModel(models: ModelInfo[], requested: string | undefined): ModelInfo | string {
  if (requested !== undefined && requested.trim() !== "") {
    const named = models.find((model) => model.id === requested.trim());
    if (named === undefined) {
      return `OPENROUTER_MODEL "${requested}" is not in the model list.`;
    }
    if (named.free !== true) {
      return `OPENROUTER_MODEL "${requested}" is not marked as free, so the smoke will not use it.`;
    }
    return named;
  }
  const free = models.filter((model) => model.free === true);
  return (
    free.find((model) => model.id.endsWith(":free")) ??
    free[0] ??
    "The model list has no free model."
  );
}

async function main(): Promise<number> {
  const settingsFile = loadDotEnv();
  console.log(`settings file: ${settingsFile.loaded ? settingsFile.path : "not found"}`);

  const provider = createOpenRouterProvider({ credentials: createEnvCredentials(process.env) });
  const models = await provider.listModels({}, AbortSignal.timeout(LIST_TIMEOUT_MS));
  const picked = pickFreeModel(models, process.env.OPENROUTER_MODEL);
  if (typeof picked === "string") {
    console.error(picked);
    return 1;
  }
  console.log(`model: ${picked.id}`);
  console.log(
    `models listed: ${models.length}, free: ${models.filter((m) => m.free === true).length}`,
  );

  // A real Game 1 pre-choice request for Seat 1, with the engine's own view of the seat.
  const names = ["Ann", "Ben", "Cy", "Dee", "Eve"];
  const state = createGame(createConfig({ seed: "smoke-openrouter", playerNames: names }));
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

  const result = await provider.chat({
    settings: { provider: "openrouter", model: picked.id, reasoningEffort: "default" },
    messages,
    jsonSchema: replySchema(request),
    timeoutMs: CALL_TIMEOUT_MS,
  });
  const parsed = parseReply(result.content, request);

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
