import { expect, it } from "vitest";
import { ProviderError } from "./provider.js";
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

it.each([
  {
    body: {
      error: { message: "The model `gpt-x` does not exist.", code: "model_not_found" },
      output: [],
    },
    expected: "The server reported an error: The model `gpt-x` does not exist. (model_not_found)",
  },
  {
    body: { error: "Rate limit reached.", output: [] },
    expected: "The server reported an error: Rate limit reached.",
  },
  {
    body: { error: {}, output: [] },
    expected: "The server reported an error with no message.",
  },
  {
    body: { error: { message: "Failure", code: "" } },
    expected: "The server reported an error: Failure",
  },
  {
    body: { error: "", output: [message] },
    expected: "The server reported an error with no message.",
  },
  {
    body: { error: null },
    expected: "The reply does not contain a valid Responses API output.",
  },
])("reports the expected bad-response for $body", ({ body, expected }) => {
  expect(() => readResponsesOutput(body)).toThrow(new ProviderError("bad-response", expected));
  expect(() => readResponsesOutput(body)).toThrow(
    expect.objectContaining({ kind: "bad-response", message: expected }),
  );
});
