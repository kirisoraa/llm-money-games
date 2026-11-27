import { describe, expect, it } from "vitest";
import {
  type GameState,
  type LogBody,
  type LogEntry,
  type PendingRequest,
  type PlayerView,
  type RequestContext,
  type Seat,
  type SubmitChoice,
  type SubmitSpec,
  getPlayerView,
} from "../../engine/index.js";
import {
  NAMES,
  atContext,
  configFor,
  handRequest,
  midGame2,
  playUntil,
} from "./__fixtures__/play.js";
import { renderEntry, renderRequest, renderStatus } from "./render.js";

const ANN: Seat = 0;
const BEN: Seat = 1;

function entry(body: LogBody): LogEntry {
  return { id: 0, game: "game1", round: 1, audience: { kind: "public" }, body };
}

describe("renderEntry", () => {
  it("writes a gamemaster line", () => {
    expect(
      renderEntry(entry({ type: "gm", text: "Game 1 begins.", tag: "phase" }), NAMES, ANN),
    ).toBe("[Gamemaster] Game 1 begins.");
  });

  it("writes a message with the sender's seat and name, and marks the viewer's own", () => {
    const body: LogBody = { type: "message", seat: BEN, text: "Hello." };
    expect(renderEntry(entry(body), NAMES, ANN)).toBe("[Seat 2 Ben] Hello.");
    expect(renderEntry(entry(body), NAMES, BEN)).toBe("[Seat 2 Ben (you)] Hello.");
  });

  it("writes a money gift between seats", () => {
    const body: LogBody = {
      type: "money",
      from: ANN,
      to: BEN,
      amount: 2000,
      reason: "gift",
    };
    expect(renderEntry(entry(body), NAMES, 2)).toBe(
      "[Transfer] Seat 1 Ann gave Seat 2 Ben $20.00.",
    );
    expect(renderEntry(entry(body), NAMES, ANN)).toBe(
      "[Transfer] Seat 1 Ann (you) gave Seat 2 Ben $20.00.",
    );
  });

  it("writes a prize paid by the game, with its reason", () => {
    const body: LogBody = { type: "money", from: "game", to: BEN, amount: 10000, reason: "prize" };
    expect(renderEntry(entry(body), NAMES, ANN)).toBe(
      "[Transfer] The game paid Seat 2 Ben $100.00 (prize).",
    );
  });

  it("writes money paid to the game, such as a stake or a penalty", () => {
    const body: LogBody = {
      type: "money",
      from: BEN,
      to: "game",
      amount: 10000,
      reason: "penalty",
    };
    expect(renderEntry(entry(body), NAMES, ANN)).toBe(
      "[Transfer] Seat 2 Ben paid the game $100.00 (penalty).",
    );
  });

  it("writes a medal gift and a prize medal from the game", () => {
    expect(
      renderEntry(
        entry({ type: "medals", from: ANN, to: BEN, count: 2, reason: "gift" }),
        NAMES,
        2,
      ),
    ).toBe("[Transfer] Seat 1 Ann gave Seat 2 Ben 2 medals.");
    expect(
      renderEntry(
        entry({ type: "medals", from: "game", to: BEN, count: 1, reason: "prize" }),
        NAMES,
        ANN,
      ),
    ).toBe("[Transfer] The game gave Seat 2 Ben 1 medal (prize).");
  });

  it("writes medals that leave the game", () => {
    expect(
      renderEntry(
        entry({ type: "medals", from: ANN, to: "removed", count: 1, reason: "unclaimed" }),
        NAMES,
        ANN,
      ),
    ).toBe("[Transfer] Seat 1 Ann (you) lost 1 medal, which left the game (unclaimed).");
    expect(
      renderEntry(
        entry({ type: "medals", from: "game", to: "removed", count: 2, reason: "unclaimed" }),
        NAMES,
        ANN,
      ),
    ).toBe("[Transfer] 2 medals left the game (unclaimed).");
  });

  it("writes who has submitted and who is done, without revealing a choice", () => {
    expect(renderEntry(entry({ type: "submitted", seat: BEN }), NAMES, ANN)).toBe(
      "[Status] Seat 2 Ben has submitted a choice.",
    );
    expect(renderEntry(entry({ type: "done", seat: BEN }), NAMES, ANN)).toBe(
      "[Status] Seat 2 Ben has declared done.",
    );
  });

  it("writes each kind of choice", () => {
    const choice = (c: SubmitChoice) =>
      renderEntry(entry({ type: "choice", seat: ANN, choice: c }), NAMES, BEN);
    expect(choice({ kind: "tickets", tickets: 1 })).toBe("[Choice] Seat 1 Ann chose 1 ticket.");
    expect(choice({ kind: "tickets", tickets: 20 })).toBe("[Choice] Seat 1 Ann chose 20 tickets.");
    expect(choice({ kind: "number", number: 4 })).toBe("[Choice] Seat 1 Ann chose the number 4.");
    expect(choice({ kind: "contribution", amount: 1500 })).toBe(
      "[Choice] Seat 1 Ann chose $15.00 into the machine.",
    );
    expect(choice({ kind: "prize", prizeId: "r1-250" })).toBe(
      '[Choice] Seat 1 Ann chose the card "r1-250".',
    );
    expect(choice({ kind: "vote", accept: true })).toBe(
      "[Choice] Seat 1 Ann chose to accept the proposal.",
    );
    expect(choice({ kind: "vote", accept: false })).toBe(
      "[Choice] Seat 1 Ann chose to reject the proposal.",
    );
  });

  it("writes a public draft split with every seat's amount", () => {
    const body: LogBody = { type: "draft-split", seat: ANN, split: [100000, 0, 0, 0, 0] };
    expect(renderEntry(entry(body), NAMES, BEN)).toBe(
      "[Draft] Seat 1 Ann posted a non-binding draft split: Seat 1 Ann $1,000.00; Seat 2 Ben $0.00; Seat 3 Cy $0.00; Seat 4 Dee $0.00; Seat 5 Eve $0.00.",
    );
  });

  it("throws when the names do not cover the seat", () => {
    expect(() => renderEntry(entry({ type: "submitted", seat: 4 }), ["a", "b"], ANN)).toThrow(
      RangeError,
    );
  });
});

describe("renderStatus", () => {
  it("writes hidden for the balances that the view does not show", () => {
    const { state } = midGame2();
    const view = getPlayerView(state, ANN);
    const text = renderStatus(view);
    expect(text).toContain("- Seat 1 Ann (you): $0.00");
    expect(text).toContain("- Seat 2 Ben: hidden");
    expect(text).toContain("- Seat 5 Eve: hidden");
    expect(text).toContain(
      "Phase: Game 2 (lowest unique bid), round 2, discussion before choices.",
    );
    expect(text).toContain("Briefcase: $5,000.00.");
    expect(text).toContain("- Seat 3 Cy: 1");
    expect(text).not.toContain("Game 3 stacks");
  });

  it("shows every balance under the public visibility", () => {
    const { state } = playUntil(
      configFor("public-status", {}, "public"),
      (s) => s.phase.game === "game2",
    );
    const text = renderStatus(getPlayerView(state, BEN));
    expect(text).not.toContain("hidden");
    expect(text).toContain("- Seat 2 Ben (you): $");
  });

  it("shows the viewer's own Game 3 stack and hides the others", () => {
    const { state } = playUntil(
      configFor("status-game3"),
      (s) => s.phase.game === "game3" && s.games.game3 !== null && !s.games.game3.banked,
    );
    const text = renderStatus(getPlayerView(state, ANN));
    expect(text).toContain("Game 3 stacks:");
    expect(text).toContain("- Seat 1 Ann (you): $100.00");
    expect(text).toContain("- Seat 2 Ben: hidden");
  });

  it("says that the run has finished and shows every value", () => {
    const view: PlayerView = {
      ...getPlayerView(midGame2().state, ANN),
      finished: true,
      balances: [100, 200, 300, 400, 500],
      pendingSeat: null,
    };
    const text = renderStatus(view);
    expect(text).toContain("The run has finished.");
    expect(text).not.toContain("hidden");
  });
});

/** The requests of each context, from seeded runs, so the reply formats cover real requests. */
const CONTEXTS: [RequestContext, () => { request: PendingRequest; view: PlayerView }][] = [
  ["pre-choice", () => viewFor(midGame2())],
  ["forced-choice", () => viewFor(atContext("forced-choice", { preChoice: 0 }))],
  ["post-round", () => viewFor(atContext("post-round"))],
  ["market", () => viewFor(atContext("market"))],
  ["negotiation", () => viewFor(atContext("negotiation", {}, (r) => r.allow.proposal))],
  ["forced-decision", () => viewFor(atContext("forced-decision", { negotiation: 0 }))],
  ["vote", () => viewFor(atContext("vote"))],
  ["forced-vote", () => viewFor(atContext("forced-vote", { preChoice: 0 }))],
  ["final", () => viewFor(atContext("final"))],
];

function viewFor(stop: { state: GameState; request: PendingRequest }) {
  return { request: stop.request, view: getPlayerView(stop.state, stop.request.seat) };
}

/** The body of the reply format block in a request text. */
function formatOf(text: string): string {
  const body = /```text\n([\s\S]*?)\n```/.exec(text)?.[1];
  if (body === undefined) {
    throw new Error("The request text has no reply format block.");
  }
  return body;
}

/** The keys of a reply format, in order: one per line, as written by the renderer. */
function keysOf(format: string): string[] {
  return [...format.matchAll(/^ {2}"([a-z_]+)":/gm)].map((match) => match[1] ?? "");
}

/** The keys that a request allows, in the order the format lists them. */
function allowedKeys(request: PendingRequest): string[] {
  const { allow } = request;
  const keys: string[] = [];
  if (allow.message) keys.push("message");
  if (allow.submit !== null) keys.push("submit");
  if (allow.gifts) keys.push("give_money");
  if (allow.medalGifts) keys.push("give_medals");
  if (allow.done) keys.push("done");
  if (allow.draftSplit) keys.push("draft_split");
  if (allow.proposal) keys.push("proposal");
  if (allow.takeCar) keys.push("take_car");
  return keys;
}

/** The text with every <placeholder> and every quoted key removed, so only the punctuation is left. */
function withoutPlaceholders(format: string): string {
  let bare = format;
  while (/<[^<>]*>/.test(bare)) {
    bare = bare.replace(/<[^<>]*>/g, "");
  }
  return bare.replace(/"[a-z_]+"/g, "");
}

/**
 * The format without the words that a forced decision fixes: the "or" between its two forms, and
 * `true`, the one value that the car form's schema allows. Other contexts keep every word.
 */
function withoutFixedWords(bare: string, context: RequestContext): string {
  if (context !== "forced-decision") {
    return bare;
  }
  return bare.replace(/\bor\b/g, "").replace(/\btrue\b/g, "");
}

describe("renderRequest", () => {
  it("names the seat, the context and the turns used", () => {
    const { request, view } = viewFor(midGame2());
    const text = renderRequest(request, view);
    expect(text).toContain("It is your turn: you are Seat 1 Ann.");
    expect(text).toContain("Context: discussion before choices.");
    expect(text).toMatch(/Turns used: 0\. The limit is \d+\./);
    expect(text).toContain("- submit: a whole number from 1 to 5, sent as a bare number.");
    expect(text).toContain("- give_money: not allowed here.");
  });

  it("says when a turn is forced and that no message is allowed", () => {
    const request = handRequest("forced-choice", { submit: { kind: "number", min: 1, max: 5 } });
    const view = getPlayerView(midGame2().state, ANN);
    const text = renderRequest(request, view);
    expect(text).toContain("You must submit your choice now. No message is allowed.");
    expect(text).toContain("- message: not allowed here.");
  });

  it("says that there is no turn limit when the limit is unlimited", () => {
    const { request, view } = viewFor(midGame2());
    const text = renderRequest({ ...request, turnLimit: null }, view);
    expect(text).toContain("There is no turn limit.");
  });

  it("refuses a request for another seat than the view's", () => {
    const { request, view } = viewFor(midGame2());
    expect(() => renderRequest({ ...request, seat: BEN }, view)).toThrow(RangeError);
  });

  it("writes the amount of the briefcase for a split", () => {
    const stop = atContext("negotiation", {}, (r) => r.allow.proposal);
    const { request, view } = viewFor(stop);
    const text = renderRequest(request, view);
    expect(text).toContain("a binding private split of the briefcase, $5,000.00 in total");
    expect(text).toContain("Each other player sees only its own amount.");
  });

  for (const [context, load] of CONTEXTS) {
    it(`gives a reply format with one placeholder per allowed key (${context})`, () => {
      const { request, view } = load();
      const format = formatOf(renderRequest(request, view));
      expect(keysOf(format)).toEqual(allowedKeys(request));
    });

    it(`gives a reply format with no concrete value to copy (${context})`, () => {
      const { request, view } = load();
      const text = renderRequest(request, view);
      expect(text).toContain("This shows the format only. Choose your own values.");
      const bare = withoutFixedWords(withoutPlaceholders(formatOf(text)), context);
      expect(bare).toMatch(/^[\s{}[\],:]*$/);
    });

    it(`gives no example value in the request text (${context})`, () => {
      const { request, view } = load();
      expect(renderRequest(request, view)).not.toContain("e.g.");
    });
  }

  it("has no e.g. example in the text of any submit kind", () => {
    const submits: SubmitSpec[] = [
      { kind: "tickets", min: 0, max: 20 },
      { kind: "number", min: 1, max: 5 },
      { kind: "contribution", max: 1000 },
      {
        kind: "prize",
        options: [
          { id: "r1-250", label: "$250.00" },
          { id: "r1-500", label: "$500.00" },
        ],
      },
      { kind: "vote" },
    ];
    for (const submit of submits) {
      const { request, view } = viewFor(midGame2());
      const text = renderRequest({ ...request, allow: { ...request.allow, submit } }, view);
      expect(text, submit.kind).not.toContain("e.g.");
    }
  });

  it("states a contribution's maximum as a bare whole number of dollars", () => {
    const request = handRequest("pre-choice", {
      submit: { kind: "contribution", max: 1550 },
    });
    const text = renderRequest(request, getPlayerView(midGame2().state, ANN));
    expect(text).toContain(
      "- submit: a whole number of dollars from 0 to 15, with no $ sign and no cents, sent as a bare number. Your contribution is secret.",
    );
    expect(text).toContain('"submit": <whole number of dollars from 0 to 15>');
    expect(text).not.toContain("$15");
  });

  it("names the card ids and the votes as options, without a chosen one", () => {
    const prize = handRequest("pre-choice", {
      submit: {
        kind: "prize",
        options: [
          { id: "r1-250", label: "$250.00" },
          { id: "r1-500", label: "$500.00" },
        ],
      },
    });
    const view = getPlayerView(midGame2().state, ANN);
    const prizeText = renderRequest(prize, view);
    expect(prizeText).toContain(
      '- submit: one card id from: "r1-250" ($250.00), "r1-500" ($500.00), sent as a bare string.',
    );
    const vote = handRequest("vote", { submit: { kind: "vote" } });
    const voteText = renderRequest(vote, view);
    expect(voteText).toContain(
      '- submit: "accept" or "reject", sent as a bare string. Your vote is secret.',
    );
  });

  it("gives a forced decision two forms, a proposal or the car, and says that exactly one is required", () => {
    const { request, view } = viewFor(atContext("forced-decision", { negotiation: 0 }));
    const text = renderRequest(request, view);
    expect(text).toContain("Exactly one of these forms is required, never both:");
    expect(formatOf(text)).toBe(
      '{\n  "proposal": [<five dollar amounts in seat order>]\n}\nor\n{\n  "take_car": true\n}',
    );
  });

  it("shows placeholders, not values, for a number and for done in the format", () => {
    const { request, view } = viewFor(midGame2());
    const withDone = { ...request, allow: { ...request.allow, done: true } };
    const format = formatOf(renderRequest(withDone, view));
    expect(withoutPlaceholders(format)).not.toMatch(/\b(true|false|accept|reject|null)\b/);
    expect(format).toContain('"submit": <integer from 1 to 5>');
    expect(format).toContain('"done": <true or false>');
  });
});
