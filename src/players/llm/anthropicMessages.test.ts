import { expect, it } from "vitest";
import { buildMessagesBody, readMessagesOutput } from "./anthropicMessages.js";

it("extracts system blocks and merges adjacent user or assistant turns", () => {
  const body = buildMessagesBody(
    { model: "claude-test", thinking: "default", thinkingBudget: null, effort: "default" },
    [
      { role: "system", content: "" },
      { role: "system", content: "S1" },
      { role: "user", content: "U1" },
      { role: "system", content: "S2" },
      { role: "assistant", content: "" },
      { role: "system", content: " \n" },
      { role: "user", content: " \t" },
      { role: "user", content: "U2" },
      { role: "assistant", content: "A1" },
      { role: "assistant", content: "A2" },
      { role: "user", content: "U3" },
    ],
  );
  const text = (value: string) => ({ type: "text", text: value });
  expect(body).toStrictEqual({
    model: "claude-test",
    system: [text("S1"), text("S2")],
    messages: [
      { role: "user", content: [text("U1"), text("U2")] },
      { role: "assistant", content: [text("A1"), text("A2")] },
      { role: "user", content: [text("U3")] },
    ],
    max_tokens: 8192,
  });
});

it("returns null for optional output metadata when absent", () => {
  expect(readMessagesOutput({ content: [{ type: "text", text: "reply" }] })).toEqual({
    content: "reply",
    reasoning: null,
    finishReason: null,
    usage: null,
  });
});
