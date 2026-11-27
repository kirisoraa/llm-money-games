import { describe, expect, it } from "vitest";
import type { PendingRequest } from "../../engine/index.js";
import { handRequest } from "./__fixtures__/play.js";
import { parseReply, retryMessage } from "./parse.js";

const TICKETS = handRequest("pre-choice", {
  message: true,
  submit: { kind: "tickets", min: 0, max: 20 },
});
const NUMBER = handRequest("forced-choice", { submit: { kind: "number", min: 1, max: 5 } });
const CONTRIBUTION = handRequest("pre-choice", {
  message: true,
  submit: { kind: "contribution", max: 1050 },
});
const PRIZE = handRequest("pre-choice", {
  submit: {
    kind: "prize",
    options: [
      { id: "a", label: "$250.00" },
      { id: "b", label: "$100.00" },
    ],
  },
});
const VOTE = handRequest("forced-vote", { submit: { kind: "vote" } });
const POST_ROUND = handRequest("post-round", {
  message: true,
  gifts: true,
  medalGifts: true,
  done: true,
});
const NEGOTIATION_HOLDER = handRequest("negotiation", {
  message: true,
  draftSplit: true,
  proposal: true,
  takeCar: true,
});
const FORCED_DECISION = handRequest("forced-decision", { proposal: true, takeCar: true });

function parsed(text: string, request: PendingRequest) {
  const result = parseReply(text, request);
  if (!result.ok) {
    throw new Error(`Expected a valid reply, got: ${result.error}`);
  }
  return result.reply;
}

function rejected(text: string, request: PendingRequest): string {
  const result = parseReply(text, request);
  if (result.ok) {
    throw new Error(`Expected a rejected reply, got ${JSON.stringify(result.reply)}`);
  }
  return result.error;
}

describe("parseReply: the reply shape", () => {
  it("reads a tickets submit with a message", () => {
    expect(parseReply('{"message":"hi","submit":3}', TICKETS)).toEqual({
      ok: true,
      reply: { message: "hi", submit: { kind: "tickets", tickets: 3 } },
    });
  });

  it("accepts the same object inside a json fence", () => {
    const text = '```json\n{"message": null, "submit": 0}\n```';
    expect(parsed(text, TICKETS)).toEqual({ submit: { kind: "tickets", tickets: 0 } });
  });

  it("accepts a fence without a language tag", () => {
    expect(parsed('```\n{"submit": 2}\n```', TICKETS)).toEqual({
      submit: { kind: "tickets", tickets: 2 },
    });
  });

  it("returns an empty reply for an empty object", () => {
    expect(parsed("{}", POST_ROUND)).toEqual({});
  });

  it("rejects text that is not JSON", () => {
    expect(rejected("not json", TICKETS)).toMatch(/not valid JSON/);
  });

  it("rejects a top-level value that is not an object", () => {
    expect(rejected("[1, 2]", TICKETS)).toMatch(/must be one JSON object/);
    expect(rejected("null", TICKETS)).toMatch(/must be one JSON object/);
  });

  it("rejects an unknown key and names the keys that are allowed", () => {
    const error = rejected('{"submit": 3, "bogus": true}', TICKETS);
    expect(error).toBe('Unknown key "bogus". The keys allowed in this reply are: message, submit.');
  });

  it("rejects a key the context does not allow", () => {
    expect(rejected('{"submit": 3}', POST_ROUND)).toMatch(/"submit" is not allowed/);
    expect(rejected('{"done": true}', TICKETS)).toMatch(/"done" is not allowed/);
  });

  it("accepts a null message in every context, as no message", () => {
    expect(parsed('{"message": null, "submit": 1}', NUMBER)).toEqual({
      submit: { kind: "number", number: 1 },
    });
  });

  it("rejects a message that is not text", () => {
    expect(rejected('{"message": 5}', TICKETS)).toMatch(/"message" must be text/);
  });

  it("rejects null for a submit, which must be left out instead", () => {
    expect(rejected('{"submit": null}', TICKETS)).toMatch(/submit must be a whole number/);
  });
});

describe("parseReply: submits", () => {
  it("rejects a tickets count that is not a whole number in range", () => {
    expect(rejected('{"submit": 21}', TICKETS)).toBe("submit must be a whole number from 0 to 20.");
    expect(rejected('{"submit": 1.5}', TICKETS)).toBe(
      "submit must be a whole number from 0 to 20.",
    );
    expect(rejected('{"submit": "3"}', TICKETS)).toBe(
      "submit must be a whole number from 0 to 20.",
    );
  });

  it("reads a number between 1 and 5 and rejects 0 and 6", () => {
    expect(parsed('{"submit": 5}', NUMBER)).toEqual({ submit: { kind: "number", number: 5 } });
    expect(rejected('{"submit": 0}', NUMBER)).toBe("submit must be a whole number from 1 to 5.");
    expect(rejected('{"submit": 6}', NUMBER)).toBe("submit must be a whole number from 1 to 5.");
  });

  it("reads a contribution in whole dollars and converts it to cents", () => {
    expect(parsed('{"submit": 10}', CONTRIBUTION)).toEqual({
      submit: { kind: "contribution", amount: 1000 },
    });
    expect(rejected('{"submit": 11}', CONTRIBUTION)).toBe(
      "submit must be a whole number of dollars from 0 to 10.",
    );
  });

  it("rejects a contribution with cents, below zero or above the stack", () => {
    expect(rejected('{"submit": 12.5}', CONTRIBUTION)).toMatch(/whole number of dollars/);
    expect(rejected('{"submit": -1}', CONTRIBUTION)).toMatch(/from 0 to 10/);
    expect(rejected('{"submit": 11}', CONTRIBUTION)).toMatch(/from 0 to 10/);
  });

  it("reads a card id and rejects an id that was not offered", () => {
    expect(parsed('{"submit": "b"}', PRIZE)).toEqual({ submit: { kind: "prize", prizeId: "b" } });
    expect(rejected('{"submit": "z"}', PRIZE)).toBe(
      'submit must be one of the card ids: "a", "b".',
    );
  });

  it("converts accept and reject to a vote", () => {
    expect(parsed('{"submit": "accept"}', VOTE)).toEqual({
      submit: { kind: "vote", accept: true },
    });
    expect(parsed('{"submit": "reject"}', VOTE)).toEqual({
      submit: { kind: "vote", accept: false },
    });
    expect(rejected('{"submit": true}', VOTE)).toBe('submit must be "accept" or "reject".');
  });

  it("rejects a submit in a context that does not allow one", () => {
    expect(rejected('{"submit": 1}', POST_ROUND)).toMatch(/"submit" is not allowed/);
  });
});

describe("parseReply: money and medal gifts", () => {
  it("converts give_money to cents and seats from 1 to 5 to seats from 0 to 4", () => {
    expect(parsed('{"give_money": [{"to_seat": 2, "amount_dollars": 12.5}]}', POST_ROUND)).toEqual({
      gifts: [{ to: 1, amount: 1250 }],
    });
  });

  it("rejects a seat number outside 1 to 5", () => {
    expect(rejected('{"give_money": [{"to_seat": 6, "amount_dollars": 1}]}', POST_ROUND)).toBe(
      "give_money[0].to_seat must be a seat number from 1 to 5.",
    );
    expect(rejected('{"give_money": [{"to_seat": 0, "amount_dollars": 1}]}', POST_ROUND)).toBe(
      "give_money[0].to_seat must be a seat number from 1 to 5.",
    );
  });

  it("rejects a dollar amount with more than two decimals", () => {
    expect(rejected('{"give_money": [{"to_seat": 1, "amount_dollars": 12.345}]}', POST_ROUND)).toBe(
      "give_money[0].amount_dollars must be a dollar amount with at most two decimals, such as 12.5 or 12.50.",
    );
  });

  it("rejects a gift amount of zero or less", () => {
    expect(rejected('{"give_money": [{"to_seat": 1, "amount_dollars": 0}]}', POST_ROUND)).toBe(
      "give_money[0].amount_dollars must be more than $0.00.",
    );
    expect(rejected('{"give_money": [{"to_seat": 1, "amount_dollars": -3}]}', POST_ROUND)).toMatch(
      /more than \$0\.00/,
    );
  });

  it("rejects a gift item with an unknown or missing key", () => {
    expect(
      rejected('{"give_money": [{"to_seat": 1, "amount_dollars": 1, "note": "x"}]}', POST_ROUND),
    ).toBe(
      'give_money[0] has an unknown key "note". It must have only to_seat and amount_dollars.',
    );
    expect(rejected('{"give_money": [{"to_seat": 1}]}', POST_ROUND)).toBe(
      "give_money[0] must have amount_dollars.",
    );
  });

  it("rejects give_money that is not a list, and accepts an empty list", () => {
    expect(rejected('{"give_money": {"to_seat": 1}}', POST_ROUND)).toBe(
      "give_money must be a list, which may be empty.",
    );
    expect(parsed('{"give_money": []}', POST_ROUND)).toEqual({ gifts: [] });
  });

  it("reads medal gifts and rejects a count below 1", () => {
    expect(parsed('{"give_medals": [{"to_seat": 3, "count": 2}]}', POST_ROUND)).toEqual({
      medalGifts: [{ to: 2, count: 2 }],
    });
    expect(rejected('{"give_medals": [{"to_seat": 3, "count": 0}]}', POST_ROUND)).toBe(
      "give_medals[0].count must be a whole number of medals, at least 1.",
    );
  });

  it("rejects a gift that is not allowed in the context", () => {
    expect(rejected('{"give_money": []}', TICKETS)).toMatch(/"give_money" is not allowed/);
  });
});

describe("parseReply: done, splits and car", () => {
  it("reads done and rejects a value that is not a boolean", () => {
    expect(parsed('{"done": true}', POST_ROUND)).toEqual({ done: true });
    expect(rejected('{"done": "yes"}', POST_ROUND)).toBe('"done" must be true or false.');
  });

  it("converts a proposal to cents in seat order", () => {
    expect(parsed('{"proposal": [1000, 1000.5, 1000, 1000, 1000]}', NEGOTIATION_HOLDER)).toEqual({
      proposal: [100000, 100050, 100000, 100000, 100000],
    });
  });

  it("converts a draft split to cents", () => {
    expect(parsed('{"draft_split": [0, 0, 0, 0, 5.25]}', NEGOTIATION_HOLDER)).toEqual({
      draftSplit: [0, 0, 0, 0, 525],
    });
  });

  it("rejects a split that is not five amounts", () => {
    const error =
      "proposal must be a list of five dollar amounts, one for each seat from Seat 1 to Seat 5.";
    expect(rejected('{"proposal": [1, 2, 3, 4]}', NEGOTIATION_HOLDER)).toBe(error);
    expect(rejected('{"proposal": 5000}', NEGOTIATION_HOLDER)).toBe(error);
  });

  it("rejects a split amount that is negative or has three decimals", () => {
    expect(rejected('{"proposal": [-1, 0, 0, 0, 0]}', NEGOTIATION_HOLDER)).toBe(
      "proposal[0] must be $0.00 or more.",
    );
    expect(rejected('{"draft_split": [1.005, 0, 0, 0, 0]}', NEGOTIATION_HOLDER)).toMatch(
      /draft_split\[0\] must be a dollar amount/,
    );
  });

  it("reads take_car and rejects a value that is not a boolean", () => {
    expect(parsed('{"take_car": true}', FORCED_DECISION)).toEqual({ takeCar: true });
    expect(rejected('{"take_car": 1}', FORCED_DECISION)).toBe('"take_car" must be true or false.');
  });

  it("does not allow proposal in a context without it", () => {
    expect(rejected('{"proposal": [1000, 1000, 1000, 1000, 1000]}', POST_ROUND)).toMatch(
      /"proposal" is not allowed/,
    );
  });
});

describe("retryMessage", () => {
  it("gives the reason and asks for one corrected JSON object", () => {
    const text = retryMessage("submit must be a whole number from 0 to 20.");
    expect(text).toContain("submit must be a whole number from 0 to 20.");
    expect(text).toMatch(/one corrected JSON object/);
  });
});
