import { describe, expect, it } from "vitest";
import { createConfig } from "../config.js";
import { createGame } from "../game.js";
import { validateTickets } from "../rules/game1.js";
import { validateSplit } from "../rules/game5.js";
import type { Seat } from "../seats.js";
import type {
  DiscussionState,
  GameState,
  PendingRequest,
  RequestContext,
  SubmitSpec,
} from "../types.js";
import {
  MAX_MESSAGE_CHARS,
  allowFor,
  requestContext,
  requiresSubmit,
  validateReply,
} from "./reply.js";

const NAMES = ["Ann", "Ben", "Cy", "Dee", "Eve"];
const TICKETS: SubmitSpec = { kind: "tickets", min: 0, max: 20 };

function gameState(): GameState {
  return createGame(createConfig({ seed: "reply-tests", playerNames: NAMES }));
}

function request(
  context: RequestContext,
  submit: SubmitSpec | null = null,
  seat: Seat = 0,
): PendingRequest {
  return {
    seat,
    game: "game1",
    round: 1,
    context,
    allow: allowFor(context, submit),
    turnsUsed: 0,
    turnLimit: 10,
  };
}

function discussion(kind: DiscussionState["kind"], forced: boolean): DiscussionState {
  return {
    kind,
    participants: [0, 1, 2, 3, 4],
    deciders: [],
    finished: [],
    turnsUsed: 0,
    turnLimit: 5,
    cursor: 0,
    forced,
  };
}

describe("requestContext and requiresSubmit", () => {
  it("maps each discussion kind to its request context, with the forced variants", () => {
    expect(requestContext(discussion("pre-choice", false))).toBe("pre-choice");
    expect(requestContext(discussion("pre-choice", true))).toBe("forced-choice");
    expect(requestContext(discussion("post-round", false))).toBe("post-round");
    expect(requestContext(discussion("market", false))).toBe("market");
    expect(requestContext(discussion("final", false))).toBe("final");
    expect(requestContext(discussion("negotiation", false))).toBe("negotiation");
    expect(requestContext(discussion("negotiation", true))).toBe("forced-decision");
    expect(requestContext(discussion("vote", false))).toBe("vote");
    expect(requestContext(discussion("vote", true))).toBe("forced-vote");
  });

  it("requires a submit only in the forced choice and forced vote contexts", () => {
    expect(requiresSubmit("forced-choice")).toBe(true);
    expect(requiresSubmit("forced-vote")).toBe(true);
    expect(requiresSubmit("pre-choice")).toBe(false);
    expect(requiresSubmit("post-round")).toBe(false);
  });

  it("refuses a context that no request can have", () => {
    expect(() => allowFor("bogus" as RequestContext, null)).toThrow(/not supported yet/);
  });
});

describe("allowFor: the Game 5 contexts", () => {
  const vote: SubmitSpec = { kind: "vote" };

  it("lets the holder of a negotiation draft, propose or take the car, with a message", () => {
    expect(allowFor("negotiation", null, true)).toEqual({
      message: true,
      submit: null,
      gifts: false,
      medalGifts: false,
      done: false,
      draftSplit: true,
      proposal: true,
      takeCar: true,
    });
  });

  it("lets any other seat in a negotiation send a message or declare done, and nothing else", () => {
    expect(allowFor("negotiation", null, false)).toEqual({
      message: true,
      submit: null,
      gifts: false,
      medalGifts: false,
      done: true,
      draftSplit: false,
      proposal: false,
      takeCar: false,
    });
  });

  it("lets a forced holder only propose or take the car", () => {
    expect(allowFor("forced-decision", null, true)).toEqual({
      message: false,
      submit: null,
      gifts: false,
      medalGifts: false,
      done: false,
      draftSplit: false,
      proposal: true,
      takeCar: true,
    });
  });

  it("lets a voter message and submit a vote, and a forced voter only submit", () => {
    expect(allowFor("vote", vote)).toEqual(allowFor("pre-choice", vote));
    expect(allowFor("vote", vote).submit).toEqual(vote);
    expect(allowFor("forced-vote", vote)).toMatchObject({ message: false, submit: vote });
  });
});

describe("validateReply: the shape of the reply", () => {
  it("accepts an empty reply in a pre-choice context", () => {
    const result = validateReply(gameState(), request("pre-choice", TICKETS), {}, 0);
    expect(result).toEqual({
      ok: true,
      reply: {
        message: null,
        submit: null,
        gifts: [],
        medalGifts: [],
        done: false,
        draftSplit: null,
        proposal: null,
        takeCar: false,
      },
    });
  });

  it("rejects a reply that is not an object", () => {
    for (const reply of [null, [], "text", 5]) {
      const result = validateReply(gameState(), request("pre-choice", TICKETS), reply, 0);
      expect(result).toEqual({ ok: false, error: "A reply must be an object." });
    }
  });

  it("rejects a field that the reply does not know, and names it", () => {
    const result = validateReply(
      gameState(),
      request("pre-choice", TICKETS),
      { reasoning: "x" },
      0,
    );
    expect(result).toEqual({ ok: false, error: 'A reply cannot have a field named "reasoning".' });
  });

  it("rejects a message that is not text", () => {
    const result = validateReply(gameState(), request("pre-choice", TICKETS), { message: 5 }, 0);
    expect(result).toEqual({ ok: false, error: 'The field "message" must be text.' });
  });

  it("rejects done that is not a boolean", () => {
    const result = validateReply(gameState(), request("post-round"), { done: "yes" }, 0);
    expect(result).toEqual({ ok: false, error: 'The field "done" must be true or false.' });
  });
});

describe("validateReply: messages", () => {
  it("treats an empty or whitespace message as no message in every context", () => {
    const forced = request("forced-choice", TICKETS);
    const result = validateReply(
      gameState(),
      forced,
      { message: "   ", submit: { kind: "tickets", tickets: 1 } },
      0,
    );
    expect(result.ok && result.reply.message).toBe(null);
    expect(result.ok).toBe(true);
  });

  it("trims a message and keeps the text", () => {
    const result = validateReply(
      gameState(),
      request("pre-choice", TICKETS),
      { message: "  hi  " },
      0,
    );
    expect(result.ok && result.reply.message).toBe("hi");
  });

  it("rejects a message in a forced choice and names the field", () => {
    const result = validateReply(
      gameState(),
      request("forced-choice", TICKETS),
      { message: "hello", submit: { kind: "tickets", tickets: 1 } },
      0,
    );
    expect(result).toEqual({
      ok: false,
      error: 'The field "message" is not allowed in the forced-choice context.',
    });
  });

  it("accepts a message of exactly the limit and rejects one character more", () => {
    const atLimit = "a".repeat(MAX_MESSAGE_CHARS);
    expect(
      validateReply(gameState(), request("pre-choice", TICKETS), { message: atLimit }, 0).ok,
    ).toBe(true);
    const over = validateReply(
      gameState(),
      request("pre-choice", TICKETS),
      { message: `${atLimit}a` },
      0,
    );
    expect(over).toEqual({
      ok: false,
      error: 'The field "message" is 2001 characters long; the limit is 2000.',
    });
  });

  it("counts characters, not UTF-16 units", () => {
    const emoji = "😀".repeat(MAX_MESSAGE_CHARS);
    expect(
      validateReply(gameState(), request("pre-choice", TICKETS), { message: emoji }, 0).ok,
    ).toBe(true);
  });
});

describe("validateReply: submits", () => {
  it("requires a submit in a forced choice and names the field", () => {
    const result = validateReply(gameState(), request("forced-choice", TICKETS), {}, 0);
    expect(result).toEqual({
      ok: false,
      error: 'The field "submit" is required in the forced-choice context.',
    });
  });

  it("rejects a submit in a context that allows none, and names the field", () => {
    const result = validateReply(
      gameState(),
      request("post-round"),
      { submit: { kind: "tickets", tickets: 1 } },
      0,
    );
    expect(result).toEqual({
      ok: false,
      error: 'The field "submit" is not allowed in the post-round context.',
    });
  });

  it("rejects a submit that is not an object", () => {
    const result = validateReply(gameState(), request("pre-choice", TICKETS), { submit: 5 }, 0);
    expect(result).toEqual({ ok: false, error: 'The field "submit" must be an object.' });
  });

  it("rejects a submit of another kind than the spec", () => {
    const result = validateReply(
      gameState(),
      request("pre-choice", TICKETS),
      { submit: { kind: "vote", accept: true } },
      0,
    );
    expect(result).toEqual({
      ok: false,
      error: 'The field "submit" must be a tickets choice in this context.',
    });
  });

  it("gives the reason from validateTickets for tickets outside the range", () => {
    const result = validateReply(
      gameState(),
      request("pre-choice", TICKETS),
      { submit: { kind: "tickets", tickets: 21 } },
      0,
    );
    expect(result).toEqual({ ok: false, error: validateTickets(21, 20) });
  });

  it("rejects tickets below the spec minimum", () => {
    const spec: SubmitSpec = { kind: "tickets", min: 2, max: 20 };
    const result = validateReply(
      gameState(),
      request("pre-choice", spec),
      { submit: { kind: "tickets", tickets: 1 } },
      0,
    );
    expect(result).toEqual({ ok: false, error: "Tickets must be a whole number from 2 to 20." });
  });

  it("checks a number submit against its range", () => {
    const spec: SubmitSpec = { kind: "number", min: 1, max: 5 };
    const ok = validateReply(
      gameState(),
      request("pre-choice", spec),
      { submit: { kind: "number", number: 3 } },
      0,
    );
    expect(ok.ok && ok.reply.submit).toEqual({ kind: "number", number: 3 });
    for (const number of [0, 6, 2.5, "3"]) {
      const bad = validateReply(
        gameState(),
        request("pre-choice", spec),
        { submit: { kind: "number", number } },
        0,
      );
      expect(bad.ok).toBe(false);
    }
  });

  it("checks a contribution submit against zero and its maximum in whole cents", () => {
    const spec: SubmitSpec = { kind: "contribution", max: 10000 };
    const submit = (amount: unknown) =>
      validateReply(
        gameState(),
        request("pre-choice", spec),
        { submit: { kind: "contribution", amount } },
        0,
      );
    expect(submit(10000).ok && submit(10000).ok).toBe(true);
    expect(submit(0).ok).toBe(true);
    expect(submit(10001).ok).toBe(false);
    expect(submit(-1).ok).toBe(false);
    expect(submit(2.5).ok).toBe(false);
    // Cents are not allowed in a contribution, even when the amount is within the stack.
    expect(submit(150).ok).toBe(false);
    expect(submit(9900).ok).toBe(true);
  });

  it("checks a prize submit against the offered cards", () => {
    const spec: SubmitSpec = { kind: "prize", options: [{ id: "A", label: "$250" }] };
    const ok = validateReply(
      gameState(),
      request("pre-choice", spec),
      { submit: { kind: "prize", prizeId: "A" } },
      0,
    );
    expect(ok.ok && ok.reply.submit).toEqual({ kind: "prize", prizeId: "A" });
    const bad = validateReply(
      gameState(),
      request("pre-choice", spec),
      { submit: { kind: "prize", prizeId: "Z" } },
      0,
    );
    expect(bad.ok).toBe(false);
  });

  it("checks a vote submit for a boolean", () => {
    const spec: SubmitSpec = { kind: "vote" };
    const ok = validateReply(
      gameState(),
      request("forced-vote", spec),
      { submit: { kind: "vote", accept: false } },
      0,
    );
    expect(ok.ok && ok.reply.submit).toEqual({ kind: "vote", accept: false });
    const bad = validateReply(
      gameState(),
      request("forced-vote", spec),
      { submit: { kind: "vote", accept: "yes" } },
      0,
    );
    expect(bad).toEqual({ ok: false, error: 'The field "accept" must be true or false.' });
  });
});

describe("validateReply: gifts and done", () => {
  it("rejects gifts in a pre-choice context and names the field", () => {
    const result = validateReply(
      gameState(),
      request("pre-choice", TICKETS),
      { gifts: [{ to: 1, amount: 100 }] },
      100,
    );
    expect(result).toEqual({
      ok: false,
      error: 'The field "gifts" is not allowed in the pre-choice context.',
    });
  });

  it("accepts valid gifts within the pool and returns them as they were sent", () => {
    const result = validateReply(
      gameState(),
      request("post-round"),
      {
        gifts: [
          { to: 2, amount: 4000 },
          { to: 3, amount: 6000 },
        ],
      },
      10000,
    );
    expect(result.ok && result.reply.gifts).toEqual([
      { to: 2, amount: 4000 },
      { to: 3, amount: 6000 },
    ]);
  });

  it("rejects gifts that total more than the pool", () => {
    const result = validateReply(
      gameState(),
      request("post-round"),
      {
        gifts: [
          { to: 2, amount: 6000 },
          { to: 3, amount: 5000 },
        ],
      },
      10000,
    );
    expect(result).toEqual({
      ok: false,
      error: "Gifts total more than the $100.00 the giver holds.",
    });
  });

  it("rejects a gift to the giver, to a seat that does not exist, and a gift of zero", () => {
    const pool = 10000;
    expect(
      validateReply(gameState(), request("post-round"), { gifts: [{ to: 0, amount: 1 }] }, pool).ok,
    ).toBe(false);
    expect(
      validateReply(gameState(), request("post-round"), { gifts: [{ to: 7, amount: 1 }] }, pool).ok,
    ).toBe(false);
    expect(
      validateReply(gameState(), request("post-round"), { gifts: [{ to: 1, amount: 0 }] }, pool).ok,
    ).toBe(false);
  });

  it("rejects gifts that are not a list of objects", () => {
    expect(validateReply(gameState(), request("post-round"), { gifts: "x" }, 0)).toEqual({
      ok: false,
      error: 'The field "gifts" must be a list.',
    });
    const result = validateReply(gameState(), request("post-round"), { gifts: [5] }, 0);
    expect(result.ok).toBe(false);
  });

  it("accepts done in a post-round context and rejects it before a choice", () => {
    const done = validateReply(gameState(), request("post-round"), { done: true }, 0);
    expect(done.ok && done.reply.done).toBe(true);
    expect(validateReply(gameState(), request("pre-choice", TICKETS), { done: true }, 0)).toEqual({
      ok: false,
      error: 'The field "done" is not allowed in the pre-choice context.',
    });
  });

  it("rejects the Game 5 fields in a context that does not allow them", () => {
    for (const field of ["draftSplit", "proposal", "takeCar"]) {
      const result = validateReply(gameState(), request("pre-choice", TICKETS), { [field]: [] }, 0);
      expect(result).toEqual({
        ok: false,
        error: `The field "${field}" is not allowed in the pre-choice context.`,
      });
    }
  });
});

describe("validateReply: a request that allows medal gifts", () => {
  // These requests are built by hand, so that the check runs whatever the context allows.
  const medalRequest = (): PendingRequest => {
    const base = request("post-round");
    return { ...base, allow: { ...base.allow, medalGifts: true } };
  };

  it("accepts medal gifts within the seat's medals and returns them", () => {
    const state = gameState();
    state.medals[0] = 2;
    const result = validateReply(state, medalRequest(), { medalGifts: [{ to: 1, count: 2 }] }, 0);
    expect(result.ok && result.reply.medalGifts).toEqual([{ to: 1, count: 2 }]);
  });

  it("rejects medal gifts above the seat's medals and invalid counts", () => {
    const state = gameState();
    state.medals[0] = 1;
    expect(validateReply(state, medalRequest(), { medalGifts: [{ to: 1, count: 2 }] }, 0).ok).toBe(
      false,
    );
    expect(validateReply(state, medalRequest(), { medalGifts: [{ to: 1, count: 0 }] }, 0).ok).toBe(
      false,
    );
    expect(validateReply(state, medalRequest(), { medalGifts: [{ to: 0, count: 1 }] }, 0).ok).toBe(
      false,
    );
    expect(validateReply(state, medalRequest(), { medalGifts: 1 }, 0)).toEqual({
      ok: false,
      error: 'The field "medalGifts" must be a list.',
    });
    expect(validateReply(state, medalRequest(), { medalGifts: [null] }, 0).ok).toBe(false);
  });

  it("checks an allowed proposal with validateSplit, and returns the valid split", () => {
    const base = request("post-round");
    const allowsProposal: PendingRequest = { ...base, allow: { ...base.allow, proposal: true } };
    const short = validateReply(gameState(), allowsProposal, { proposal: [1, 2] }, 0);
    expect(short).toEqual({
      ok: false,
      error: "A split must give an amount to each of the 5 players.",
    });
    // The default briefcase is $5,000.00, so the split must add up to that.
    const split = [500000, 0, 0, 0, 0];
    const ok = validateReply(gameState(), allowsProposal, { proposal: split }, 0);
    expect(ok.ok && ok.reply.proposal).toEqual(split);
  });

  it("rejects medal gifts when they are not allowed, and names the field", () => {
    expect(validateReply(gameState(), request("post-round"), { medalGifts: [] }, 0)).toEqual({
      ok: false,
      error: 'The field "medalGifts" is not allowed in the post-round context.',
    });
  });
});

describe("validateReply: the Game 5 decisions", () => {
  const BRIEFCASE_SPLIT = [500000, 0, 0, 0, 0];
  /** A request for the holder of a negotiation (decides) or for a forced holder. */
  const holderRequest = (context: RequestContext = "negotiation"): PendingRequest => ({
    ...request(context),
    allow: allowFor(context, null, true),
  });

  it("accepts a draft split that adds up to the briefcase, and returns it", () => {
    const result = validateReply(gameState(), holderRequest(), { draftSplit: BRIEFCASE_SPLIT }, 0);
    expect(result.ok && result.reply.draftSplit).toEqual(BRIEFCASE_SPLIT);
    expect(result.ok && result.reply.proposal).toBeNull();
    expect(result.ok && result.reply.takeCar).toBe(false);
  });

  it("gives the reason from validateSplit for a draft split that does not add up", () => {
    const short = [499999, 0, 0, 0, 0];
    expect(validateReply(gameState(), holderRequest(), { draftSplit: short }, 0)).toEqual({
      ok: false,
      error: validateSplit(short, 500000),
    });
  });

  it("accepts a proposal from the holder, and rejects a split that is not exact", () => {
    const ok = validateReply(gameState(), holderRequest(), { proposal: BRIEFCASE_SPLIT }, 0);
    expect(ok.ok && ok.reply.proposal).toEqual(BRIEFCASE_SPLIT);
    const over = [500001, 0, 0, 0, 0];
    expect(validateReply(gameState(), holderRequest(), { proposal: over }, 0)).toEqual({
      ok: false,
      error: validateSplit(over, 500000),
    });
  });

  it("accepts taking the car, and requires true or false for it", () => {
    const ok = validateReply(gameState(), holderRequest(), { takeCar: true }, 0);
    expect(ok.ok && ok.reply.takeCar).toBe(true);
    expect(validateReply(gameState(), holderRequest(), { takeCar: "yes" }, 0)).toEqual({
      ok: false,
      error: 'The field "takeCar" must be true or false.',
    });
  });

  it("rejects a reply that has both a proposal and taking the car", () => {
    const result = validateReply(
      gameState(),
      holderRequest(),
      { proposal: BRIEFCASE_SPLIT, takeCar: true },
      0,
    );
    expect(result).toEqual({
      ok: false,
      error: "A reply cannot contain both a proposal and takeCar.",
    });
  });

  it("requires a proposal or taking the car in a forced decision", () => {
    const forced = holderRequest("forced-decision");
    const required = 'One of "proposal" or "takeCar" is required in the forced-decision context.';
    expect(validateReply(gameState(), forced, {}, 0)).toEqual({ ok: false, error: required });
    expect(validateReply(gameState(), forced, { takeCar: false }, 0)).toEqual({
      ok: false,
      error: required,
    });
    expect(validateReply(gameState(), forced, { proposal: BRIEFCASE_SPLIT }, 0).ok).toBe(true);
    expect(validateReply(gameState(), forced, { takeCar: true }, 0).ok).toBe(true);
  });

  it("rejects a message in a forced decision, and names the field", () => {
    expect(
      validateReply(
        gameState(),
        holderRequest("forced-decision"),
        { message: "hi", takeCar: true },
        0,
      ),
    ).toEqual({
      ok: false,
      error: 'The field "message" is not allowed in the forced-decision context.',
    });
  });

  it("rejects a proposal, a draft split or a car from a seat that does not decide", () => {
    const other: PendingRequest = {
      ...request("negotiation"),
      allow: allowFor("negotiation", null, false),
    };
    expect(validateReply(gameState(), other, { proposal: BRIEFCASE_SPLIT }, 0)).toEqual({
      ok: false,
      error: 'The field "proposal" is not allowed in the negotiation context.',
    });
    expect(validateReply(gameState(), other, { takeCar: true }, 0)).toEqual({
      ok: false,
      error: 'The field "takeCar" is not allowed in the negotiation context.',
    });
    expect(validateReply(gameState(), other, { draftSplit: BRIEFCASE_SPLIT }, 0)).toEqual({
      ok: false,
      error: 'The field "draftSplit" is not allowed in the negotiation context.',
    });
  });

  it("rejects money gifts in a negotiation, whoever the seat is", () => {
    const gifts = { gifts: [{ to: 1, amount: 100 }] };
    expect(validateReply(gameState(), holderRequest(), gifts, 500000)).toEqual({
      ok: false,
      error: 'The field "gifts" is not allowed in the negotiation context.',
    });
  });

  it("checks a vote submit for a vote choice in the vote context", () => {
    const spec: SubmitSpec = { kind: "vote" };
    const ok = validateReply(
      gameState(),
      request("vote", spec),
      { submit: { kind: "vote", accept: true } },
      0,
    );
    expect(ok.ok && ok.reply.submit).toEqual({ kind: "vote", accept: true });
  });
});
