import { expect, it } from "vitest";
import { buildResponsesBody, readResponsesOutput } from "./responses.js";

it("can build the streaming variant without changing the response format", () => {
  const schema = { type: "object" };
  expect(
    buildResponsesBody({ model: "gpt-5-codex", reasoningEffort: "default" }, [], schema, {
      stream: true,
    }),
  ).toEqual({
    model: "gpt-5-codex",
    input: [],
    stream: true,
    store: false,
    text: { format: { type: "json_schema", name: "turn_reply", schema, strict: false } },
  });
});

const message = { type: "message", content: [{ type: "output_text", text: "{}" }] };

it("handles missing optional metadata, unrecognized output items, and empty summaries", () => {
  expect(
    readResponsesOutput({
      output: [{ type: "reasoning", summary: [] }, { type: "function_call" }, message],
    }),
  ).toEqual({
    content: "{}",
    reasoning: null,
    usage: null,
    finishReason: null,
  });
});

it.each(
  [
    null,
    {},
    { error: { message: "failure" }, output: [message] },
    { output: [null] },
    { output: [{ type: "message" }] },
    { output: [{ type: "message", content: [{ type: "output_text", text: 34 }] }] },
    { output: [{ type: "message", content: [{ type: "refusal", refusal: "Sorry" }] }] },
    { output: [message, { type: "reasoning", summary: [{ type: "summary_text" }] }] },
    { output: [message], usage: { input_tokens: 12 } },
    { output: [message], status: 12 },
  ].map((body) => ({ body })),
)("rejects malformed or textless output: $body", ({ body }) => {
  expect(() => readResponsesOutput(body)).toThrow(
    expect.objectContaining({ kind: "bad-response" }),
  );
});
