/** Reads SSE frames incrementally. A blank line dispatches the accumulated data. */
export async function* readSse(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let line = "";
  let skipLf = false;
  let event = "";
  let data: string[] = [];
  for await (const chunk of body) {
    for (const char of decoder.decode(chunk, { stream: true })) {
      if (skipLf) {
        skipLf = false;
        if (char === "\n") continue;
      }
      if (char !== "\r" && char !== "\n") {
        line += char;
        continue;
      }
      skipLf = char === "\r";
      if (line === "") {
        if (data.length > 0) yield { event, data: data.join("\n") };
        event = "";
        data = [];
      } else {
        const colon = line.indexOf(":");
        const field = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
        if (field === "event") event = value;
        if (field === "data") data.push(value);
      }
      line = "";
    }
  }
}
