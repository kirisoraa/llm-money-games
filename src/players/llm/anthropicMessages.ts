/** Request and output helpers shared by providers using the Messages API. */
import { badResponse, isRecord } from "./http.js";
import type { ChatMessage } from "./messages.js";
import type { LlmResult, LlmUsage } from "./provider.js";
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
