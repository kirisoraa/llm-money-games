/** Request and output helpers shared by providers using the Responses API. */
import { badResponse, isRecord } from "./http.js";
import type { ChatMessage } from "./messages.js";
import type { LlmResult, LlmUsage } from "./provider.js";
import type { OpenAIEffort } from "./settings.js";

export function buildResponsesBody(
  settings: { model: string; reasoningEffort: OpenAIEffort },
  messages: readonly ChatMessage[],
  schema: object,
  options: { stream: boolean },
) {
  const effort = settings.reasoningEffort;
  return {
    model: settings.model,
    input: messages.map(({ role, content }) => ({
      role: role === "system" ? "developer" : role,
      content,
    })),
    store: false,
    stream: options.stream,
    text: { format: { type: "json_schema", name: "turn_reply", schema, strict: false } },
    ...(effort === "default" ? {} : { reasoning: { effort, summary: "auto" } }),
  };
}

export function readTextParts(parts: unknown, type: string): string[] {
  if (!Array.isArray(parts)) {
    return badResponse(`The reply has no array of ${type} parts.`);
  }
  const texts: string[] = [];
  for (const part of parts as unknown[]) {
    if (!isRecord(part) || typeof part.type !== "string") {
      return badResponse("An output part has no text type.");
    }
    if (part.type === type) {
      if (typeof part.text !== "string") {
        return badResponse(`An ${type} part has no text.`);
      }
      texts.push(part.text);
    }
  }
  return texts;
}

function readResponsesUsage(value: unknown): LlmUsage | null {
  if (value === undefined || value === null) {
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

export function readResponsesOutput(
  response: unknown,
  {
    allowEmptyText = false,
    redact,
  }: { allowEmptyText?: boolean; redact?: (text: string) => string } = {},
): Omit<LlmResult, "durationMs"> {
  if (isRecord(response) && response.error != null) {
    const error = response.error;
    const message = isRecord(error) ? error.message : error;
    if (typeof message !== "string" || message.length === 0) {
      return badResponse("The server reported an error with no message.");
    }
    const code = isRecord(error) ? error.code : undefined;
    const detail = typeof code === "string" && code.length > 0 ? `${message} (${code})` : message;
    return badResponse(`The server reported an error: ${redact ? redact(detail) : detail}`);
  }
  if (!isRecord(response) || !Array.isArray(response.output)) {
    return badResponse("The reply does not contain a valid Responses API output.");
  }
  const content: string[] = [];
  const reasoning: string[] = [];
  for (const item of response.output as unknown[]) {
    if (!isRecord(item) || typeof item.type !== "string") {
      return badResponse("An output item has no text type.");
    }
    if (item.type === "message") {
      content.push(...readTextParts(item.content, "output_text"));
    } else if (item.type === "reasoning") {
      reasoning.push(...readTextParts(item.summary, "summary_text"));
    }
  }
  if (content.length === 0 && !allowEmptyText) {
    return badResponse("The reply has no output text.");
  }
  const status = response.status;
  if (status != null && typeof status !== "string") {
    return badResponse("The reply has an invalid status.");
  }
  return {
    content: content.join(""),
    reasoning: reasoning.length === 0 ? null : reasoning.join("\n"),
    finishReason: status ?? null,
    usage: readResponsesUsage(response.usage),
  };
}
