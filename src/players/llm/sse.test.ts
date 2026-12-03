import { expect, it } from "vitest";
import { readSse } from "./sse.js";

it("handles split UTF-8 and CRLF, multiple data lines, and comments, without dispatching partial frames", async () => {
  const bytes = new TextEncoder().encode(
    "\uFEFF: heartbeat\r\nevent: first\r\ndata: café\r\ndata:  second\r\n\r\nid: 123\rdata: next\r\rdata: incomplete\n",
  );
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  const events = [];
  for await (const event of readSse(stream)) events.push(event);
  expect(events).toEqual([
    { event: "first", data: "café\n second" },
    { event: "", data: "next" },
  ]);
});
