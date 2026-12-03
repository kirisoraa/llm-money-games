/** Request and output helpers shared by providers using the Messages API. */
import { badResponse, isRecord, parseJson } from "./http.js";
import type { ChatMessage } from "./messages.js";
import type { LlmResult, LlmUsage, ModelInfo } from "./provider.js";
import type { AnthropicEffort, AnthropicThinking } from "./settings.js";

type TextBlock = { type: "text"; text: string };

export function buildMessagesBody(
  settings: {
    model: string;
    thinking: AnthropicThinking;
    thinkingBudget: number | null;
    effort: AnthropicEffort;
  },
  messages: readonly ChatMessage[],
) {
  const system: TextBlock[] = [];
  const turns: { role: "user" | "assistant"; content: TextBlock[] }[] = [];
  for (const { role, content } of messages) {
    if (content.trim() === "") continue;
    const block: TextBlock = { type: "text", text: content };
    if (role === "system") {
      system.push(block);
    } else {
      const previous = turns.at(-1);
      if (previous?.role === role) {
        previous.content.push(block);
      } else {
        turns.push({ role, content: [block] });
      }
    }
  }

  const { thinking, thinkingBudget, effort } = settings;
  if (thinking === "enabled" && thinkingBudget === null) {
    throw new RangeError("Extended thinking requires a thinking budget.");
  }
  return {
    model: settings.model,
    system,
    messages: turns,
    max_tokens: thinking === "enabled" && thinkingBudget !== null ? thinkingBudget + 4096 : 8192,
    ...(thinking === "default"
      ? {}
      : {
          thinking:
            thinking === "enabled"
              ? { type: thinking, budget_tokens: thinkingBudget }
              : { type: thinking },
        }),
    ...(effort === "default" ? {} : { output_config: { effort } }),
  };
}

function readMessagesUsage(value: unknown): LlmUsage | null {
  if (value == null) {
    return null;
  }
  if (
    !isRecord(value) ||
    typeof value.input_tokens !== "number" ||
    typeof value.output_tokens !== "number"
  ) {
    return badResponse("The reply has invalid token usage.");
  }
  return { promptTokens: value.input_tokens, completionTokens: value.output_tokens };
}

export function readMessagesOutput(body: unknown): Omit<LlmResult, "durationMs"> {
  if (!isRecord(body) || !Array.isArray(body.content)) {
    return badResponse("The reply has no Messages API content array.");
  }
  const content: string[] = [];
  const reasoning: string[] = [];
  for (const block of body.content as unknown[]) {
    if (!isRecord(block) || typeof block.type !== "string") {
      return badResponse("A content block has no type.");
    }
    if (block.type === "text") {
      if (typeof block.text !== "string") {
        return badResponse("A text block has no text.");
      }
      content.push(block.text);
    } else if (block.type === "thinking") {
      if (typeof block.thinking !== "string") {
        return badResponse("A thinking block has no thinking text.");
      }
      reasoning.push(block.thinking);
    }
  }
  if (content.length === 0) {
    return badResponse("The reply has no output text.");
  }
  const stop = body.stop_reason;
  if (stop != null && typeof stop !== "string") {
    return badResponse("The reply has an invalid stop reason.");
  }
  return {
    content: content.join(""),
    reasoning: reasoning.length === 0 ? null : reasoning.join("\n"),
    finishReason: stop ?? null,
    usage: readMessagesUsage(body.usage),
  };
}

/** Lists models in API order and rejects missing or repeated pagination cursors. */
export async function listMessagesModels(
  request: (path: string) => Promise<string>,
): Promise<ModelInfo[]> {
  const models: ModelInfo[] = [];
  const cursors = new Set<string>();
  let path = "models";
  for (;;) {
    const page = parseJson(await request(path));
    if (!isRecord(page) || !Array.isArray(page.data) || typeof page.has_more !== "boolean") {
      return badResponse("The reply has an invalid model page.");
    }
    for (const item of page.data as unknown[]) {
      if (!isRecord(item) || typeof item.id !== "string" || typeof item.display_name !== "string") {
        return badResponse("A model in the list has no text id or display name.");
      }
      models.push({ id: item.id, label: item.display_name, free: null });
    }
    if (!page.has_more) {
      return models;
    }
    const cursor = page.last_id;
    if (typeof cursor !== "string" || cursor === "" || cursors.has(cursor)) {
      return badResponse("The model list has a missing or repeated pagination cursor.");
    }
    cursors.add(cursor);
    path = `models?${new URLSearchParams({ after_id: cursor })}`;
  }
}
