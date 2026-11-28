import { describe, expect, it } from "vitest";
import { allowFor } from "../../../engine/flow/reply.js";
import { validateMedalGifts } from "../../../engine/ledger.js";
import type {
  GameState,
  PendingRequest,
  RequestContext,
  SubmitSpec,
} from "../../../engine/types.js";
import { runOf } from "../__fixtures__/runView.js";
import {
  blankSplit,
  checkReply,
  contextLabel,
  describeSplit,
  emptyDraft,
  forcedNote,
  giftPoolOf,
  isChoiceOptional,
  isForcedContext,
  type ReplyContext,
  type ReplyDraft,
  splitStatus,
} from "./reply.js";

/**
 * A request in the given context, with the allowances that the engine gives that context (allowFor in
 * src/engine/flow/reply.ts). Seat 2 (index 1) replies. `decides` is true for the holder of a negotiation.
 */
function requestOf(
  context: RequestContext,
  submit: SubmitSpec | null = null,
  decides = false,
): PendingRequest {
  return {
    seat: 1,
    game: "game1",
    round: 1,
    context,
    allow: allowFor(context, submit, decides),
    turnsUsed: 0,
    turnLimit: 10,
  };
}

/** The context of a check: the briefcase holds $5,000.00, the pool is $100.00 and the seat holds 2 medals. */
function contextOf(request: PendingRequest, overrides: Partial<ReplyContext> = {}): ReplyContext {
  return { request, briefcase: 500_000, giftPool: 10_000, medals: 2, ...overrides };
}

/** A draft with the given changes, on top of an empty draft. */
function draftOf(changes: Partial<ReplyDraft> = {}): ReplyDraft {
  return { ...emptyDraft(), ...changes };
}

/** The reply of a check that must pass. The test fails if it does not. */
function replyOf(draft: ReplyDraft, context: ReplyContext) {
  const check = checkReply(draft, context);
  if (!check.ok) {
    throw new Error(`The check should pass: ${JSON.stringify(check.errors)}`);
  }
  return check.reply;
}

/** The field errors of a check that must fail. The test fails if it passes. */
function errorsOf(draft: ReplyDraft, context: ReplyContext) {
  const check = checkReply(draft, context);
  if (check.ok) {
    throw new Error("The check should fail.");
  }
  return check.errors;
}

/** The cells of a check that must fail: the rows or seats that hold each error. */
function cellsOf(draft: ReplyDraft, context: ReplyContext) {
  const check = checkReply(draft, context);
  if (check.ok) {
    throw new Error("The check should fail.");
  }
  return check.cells;
}

/** A submit spec of each kind, with the limits of the rules. */
const TICKETS: SubmitSpec = { kind: "tickets", min: 0, max: 20 };
const NUMBER: SubmitSpec = { kind: "number", min: 1, max: 5 };
const CONTRIBUTION: SubmitSpec = { kind: "contribution", max: 150_000 };
const PRIZE: SubmitSpec = {
  kind: "prize",
  options: [
    { id: "a", label: "Card A" },
    { id: "b", label: "Card B" },
  ],
};
const VOTE: SubmitSpec = { kind: "vote" };

describe("checkReply: the message", () => {
  it("sends the message trimmed, and leaves out a blank one", () => {
    const context = contextOf(requestOf("pre-choice"));
    expect(replyOf(draftOf({ message: "  Hello table  " }), context)).toEqual({
      message: "Hello table",
    });
    expect(replyOf(draftOf({ message: "   " }), context)).toEqual({});
  });

  it("refuses a message over 2,000 characters, and counts characters rather than UTF-16 units", () => {
    const context = contextOf(requestOf("post-round"));
    expect(replyOf(draftOf({ message: "😀".repeat(2000) }), context).message).toBe(
      "😀".repeat(2000),
    );
    const errors = errorsOf(draftOf({ message: "a".repeat(2001) }), context);
    expect(errors.message).toBe("The message is 2001 characters long. The limit is 2000.");
  });

  it("ignores a message that the request does not allow, as a forced request does", () => {
    const context = contextOf(requestOf("forced-choice", TICKETS));
    const reply = replyOf(draftOf({ message: "Too late", submit: "3" }), context);
    expect(reply).toEqual({ submit: { kind: "tickets", tickets: 3 } });
  });
});

describe("checkReply: the submit", () => {
  it("checks tickets as the engine does: a whole number from the minimum to the maximum", () => {
    const context = contextOf(requestOf("pre-choice", TICKETS));
    expect(replyOf(draftOf({ submit: "20" }), context).submit).toEqual({
      kind: "tickets",
      tickets: 20,
    });
    expect(replyOf(draftOf({ submit: "0" }), context).submit).toEqual({
      kind: "tickets",
      tickets: 0,
    });
    expect(errorsOf(draftOf({ submit: "21" }), context).submit).toBe(
      "Tickets must be a whole number from 0 to 20.",
    );
    expect(errorsOf(draftOf({ submit: "2.5" }), context).submit).toBe(
      "Tickets must be a whole number from 0 to 20.",
    );
  });

  it("checks a number from 1 to the maximum", () => {
    const context = contextOf(requestOf("pre-choice", NUMBER));
    expect(replyOf(draftOf({ submit: "5" }), context).submit).toEqual({
      kind: "number",
      number: 5,
    });
    expect(errorsOf(draftOf({ submit: "6" }), context).submit).toBe(
      "Numbers must be a whole number from 1 to 5.",
    );
  });

  it("types a contribution in whole dollars, converts it to cents, and keeps it under the stack", () => {
    const context = contextOf(requestOf("pre-choice", CONTRIBUTION));
    expect(replyOf(draftOf({ submit: "40" }), context).submit).toEqual({
      kind: "contribution",
      amount: 4000,
    });
    expect(replyOf(draftOf({ submit: "1500" }), context).submit).toEqual({
      kind: "contribution",
      amount: 150_000,
    });
    expect(errorsOf(draftOf({ submit: "1501" }), context).submit).toBe(
      "Contributions must be a whole dollar amount from $0.00 to $1,500.00.",
    );
    expect(errorsOf(draftOf({ submit: "15.5" }), context).submit).toBe(
      "Contributions must be a whole dollar amount from $0.00 to $1,500.00.",
    );
    expect(errorsOf(draftOf({ submit: "lots" }), context).submit).toBe(
      "Enter the amount in whole dollars, such as 40.",
    );
  });

  it("sends a prize card only when it is on offer, and a vote as accept or reject", () => {
    const prize = contextOf(requestOf("pre-choice", PRIZE));
    expect(replyOf(draftOf({ submit: "b" }), prize).submit).toEqual({
      kind: "prize",
      prizeId: "b",
    });
    expect(errorsOf(draftOf({ submit: "c" }), prize).submit).toBe("Choose one of the cards.");

    const vote = contextOf(requestOf("vote", VOTE));
    expect(replyOf(draftOf({ submit: "accept" }), vote).submit).toEqual({
      kind: "vote",
      accept: true,
    });
    expect(replyOf(draftOf({ submit: "reject" }), vote).submit).toEqual({
      kind: "vote",
      accept: false,
    });
    expect(errorsOf(draftOf({ submit: "maybe" }), vote).submit).toBe(
      "Choose to accept or to reject.",
    );
  });

  it("requires a submit in the forced contexts, as the engine does", () => {
    const context = contextOf(requestOf("forced-choice", TICKETS));
    expect(errorsOf(draftOf(), context).submit).toBe("Enter the number of tickets, from 0 to 20.");
    expect(errorsOf(draftOf({ message: "Hello" }), context).submit).toBe(
      "Enter the number of tickets, from 0 to 20.",
    );
    const vote = contextOf(requestOf("forced-vote", VOTE));
    expect(errorsOf(draftOf(), vote).submit).toBe("Choose to accept or to reject.");
  });

  it("sends no choice when the field is empty in a context where the choice is optional", () => {
    // The engine asks for a choice only in the forced contexts (requiresSubmit), so an empty field is a message or nothing.
    const context = contextOf(requestOf("pre-choice", TICKETS));
    expect(isChoiceOptional("pre-choice")).toBe(true);
    expect(replyOf(draftOf(), context)).toEqual({});
    expect(replyOf(draftOf({ submit: "   " }), context)).toEqual({});
    expect(replyOf(draftOf({ message: "Hello" }), context)).toEqual({ message: "Hello" });
    const vote = contextOf(requestOf("vote", VOTE));
    expect(replyOf(draftOf(), vote)).toEqual({});
  });

  it("sends a choice that is typed in an optional context, as well as a message", () => {
    const context = contextOf(requestOf("pre-choice", TICKETS));
    expect(replyOf(draftOf({ message: "Hi", submit: "4" }), context)).toEqual({
      message: "Hi",
      submit: { kind: "tickets", tickets: 4 },
    });
  });

  it("marks the forced contexts as not optional", () => {
    expect(isChoiceOptional("forced-choice")).toBe(false);
    expect(isChoiceOptional("forced-vote")).toBe(false);
    expect(isChoiceOptional("vote")).toBe(true);
  });
});

describe("checkReply: money gifts", () => {
  it("sends a gift with the receiver as the engine's 0-based seat, and the amount in cents", () => {
    const context = contextOf(requestOf("post-round"));
    const reply = replyOf(draftOf({ gifts: [{ to: 3, dollars: "12.5" }] }), context);
    expect(reply.gifts).toEqual([{ to: 3, amount: 1250 }]);
  });

  it("leaves out blank rows, and refuses a row with one half filled", () => {
    const context = contextOf(requestOf("post-round"));
    expect(replyOf(draftOf({ gifts: [{ to: null, dollars: "" }] }), context)).toEqual({});
    expect(errorsOf(draftOf({ gifts: [{ to: 2, dollars: "" }] }), context).gifts).toBe(
      "Each gift needs a seat and an amount.",
    );
    expect(errorsOf(draftOf({ gifts: [{ to: null, dollars: "5" }] }), context).gifts).toBe(
      "Each gift needs a seat and an amount.",
    );
  });

  it("refuses an amount that is not in dollars and cents, and a zero gift", () => {
    const context = contextOf(requestOf("post-round"));
    expect(errorsOf(draftOf({ gifts: [{ to: 2, dollars: "1.234" }] }), context).gifts).toBe(
      "Enter each gift in dollars and cents, such as 12.50.",
    );
    expect(errorsOf(draftOf({ gifts: [{ to: 2, dollars: "0" }] }), context).gifts).toBe(
      "A gift needs a positive whole number of cents, got 0.",
    );
  });

  it("refuses gifts that add up to more than the pool, with the engine's message", () => {
    const context = contextOf(requestOf("post-round"));
    const errors = errorsOf(
      draftOf({
        gifts: [
          { to: 2, dollars: "60" },
          { to: 3, dollars: "50" },
        ],
      }),
      context,
    );
    expect(errors.gifts).toBe("Gifts total more than the $100.00 the giver holds.");
  });

  it("refuses a gift to the giver's own seat", () => {
    const context = contextOf(requestOf("post-round"));
    expect(errorsOf(draftOf({ gifts: [{ to: 1, dollars: "1" }] }), context).gifts).toBe(
      "A gift cannot go to the giver's own seat.",
    );
  });

  it("names the row that holds each gift error", () => {
    const context = contextOf(requestOf("post-round"));
    expect(
      cellsOf(
        draftOf({
          gifts: [
            { to: 2, dollars: "5" },
            { to: null, dollars: "1" },
          ],
        }),
        context,
      ).gifts,
    ).toEqual([1]);
    expect(
      cellsOf(
        draftOf({
          gifts: [
            { to: 2, dollars: "60" },
            { to: null, dollars: "" },
            { to: 3, dollars: "50" },
          ],
        }),
        context,
      ).gifts,
    ).toEqual([2]);
    // A blank row is not a gift, so the row numbers count from the top of the list, blank rows included.
    expect(
      cellsOf(
        draftOf({
          gifts: [
            { to: null, dollars: "" },
            { to: 1, dollars: "1" },
          ],
        }),
        context,
      ).gifts,
    ).toEqual([1]);
  });

  it("leaves the total to the server when the view does not show the pool", () => {
    const context = contextOf(requestOf("post-round"), { giftPool: null });
    expect(replyOf(draftOf({ gifts: [{ to: 2, dollars: "999999" }] }), context).gifts).toEqual([
      { to: 2, amount: 99_999_900 },
    ]);
  });

  it("ignores the gift rows when the request does not allow gifts", () => {
    const context = contextOf(requestOf("negotiation"));
    expect(replyOf(draftOf({ gifts: [{ to: 2, dollars: "1" }] }), context)).toEqual({});
  });
});

describe("checkReply: medal gifts", () => {
  it("sends whole medals to another seat, with the engine's 0-based seat", () => {
    const context = contextOf(requestOf("market"));
    expect(replyOf(draftOf({ medalGifts: [{ to: 4, count: "2" }] }), context).medalGifts).toEqual([
      { to: 4, count: 2 },
    ]);
  });

  it("refuses more medals than the seat holds, and a count that is not a positive whole number", () => {
    const context = contextOf(requestOf("market"));
    expect(errorsOf(draftOf({ medalGifts: [{ to: 2, count: "3" }] }), context).medalGifts).toBe(
      "Medal gifts total more than the 2 medals the giver holds.",
    );
    expect(errorsOf(draftOf({ medalGifts: [{ to: 2, count: "0" }] }), context).medalGifts).toBe(
      "A medal gift needs a positive whole number of medals, got 0.",
    );
    expect(errorsOf(draftOf({ medalGifts: [{ to: 2, count: "1.5" }] }), context).medalGifts).toBe(
      "A medal gift needs a positive whole number of medals, got 1.5.",
    );
    expect(errorsOf(draftOf({ medalGifts: [{ to: 1, count: "1" }] }), context).medalGifts).toBe(
      "A medal gift cannot go to the giver's own seat.",
    );
    expect(errorsOf(draftOf({ medalGifts: [{ to: null, count: "1" }] }), context).medalGifts).toBe(
      "Each medal gift needs a seat and a number of medals.",
    );
  });

  it("names the row that holds each medal gift error", () => {
    const context = contextOf(requestOf("market"));
    expect(
      cellsOf(
        draftOf({
          medalGifts: [
            { to: 2, count: "1" },
            { to: 3, count: "2" },
          ],
        }),
        context,
      ).medalGifts,
    ).toEqual([1]);
  });

  it("gives the same messages as the engine's validateMedalGifts for the same gifts", () => {
    // The giver is Seat 2 (index 1) and holds 2 medals. The engine reads only that count from the state.
    const state = { medals: [0, 2, 0, 0, 0] } as unknown as GameState;
    const context = contextOf(requestOf("market"));
    const cases: { to: 0 | 1 | 2 | 3 | 4; count: string; engine: number }[] = [
      { to: 2, count: "3", engine: 3 },
      { to: 1, count: "1", engine: 1 },
      { to: 2, count: "0", engine: 0 },
      { to: 2, count: "2", engine: 2 },
    ];
    for (const item of cases) {
      const ours = checkReply(
        draftOf({ medalGifts: [{ to: item.to, count: item.count }] }),
        context,
      );
      const theirs = validateMedalGifts(state, 1, [{ to: item.to, count: item.engine }]);
      expect(ours.ok ? undefined : ours.errors.medalGifts).toBe(theirs ?? undefined);
    }
  });
});

describe("checkReply: done, the draft split, the proposal and the car", () => {
  it("sends done only when the request allows it and the box is ticked", () => {
    expect(replyOf(draftOf({ done: true }), contextOf(requestOf("post-round")))).toEqual({
      done: true,
    });
    // A discussion before a choice does not allow done (see allowFor).
    expect(replyOf(draftOf({ done: true }), contextOf(requestOf("pre-choice", TICKETS)))).toEqual(
      {},
    );
  });

  it("leaves out an empty split, and sends a split of all five seats that adds up to the briefcase", () => {
    const context = contextOf(requestOf("negotiation", null, true));
    expect(replyOf(draftOf(), context)).toEqual({});
    // Five seats of $1,000.00 each make the $5,000.00 briefcase.
    const split = ["1000", "1000", "1000", "1000", "1000"];
    expect(replyOf(draftOf({ draftSplit: split }), context).draftSplit).toEqual([
      100_000, 100_000, 100_000, 100_000, 100_000,
    ]);
  });

  it("refuses a split with a blank seat, a split that does not add up, and an amount without cents", () => {
    const context = contextOf(requestOf("negotiation", null, true));
    expect(errorsOf(draftOf({ proposal: ["1", "", "", "", ""] }), context).proposal).toBe(
      "Enter an amount for each of the 5 seats.",
    );
    expect(
      errorsOf(draftOf({ proposal: ["100", "100", "100", "100", "100"] }), context).proposal,
    ).toBe("The split adds up to $500.00 but must add up to $5,000.00.");
    expect(errorsOf(draftOf({ proposal: ["1.234", "0", "0", "0", "0"] }), context).proposal).toBe(
      "Enter each amount in dollars and cents, such as 12.50.",
    );
  });

  it("marks the seats that hold a split error: the blank seats, the amounts that do not parse, or every seat", () => {
    const context = contextOf(requestOf("negotiation", null, true));
    expect(cellsOf(draftOf({ proposal: ["1", "", "", "", ""] }), context).proposal).toEqual([
      1, 2, 3, 4,
    ]);
    expect(
      cellsOf(draftOf({ proposal: ["1.234", "1000", "1000", "1000", "x"] }), context).proposal,
    ).toEqual([0, 4]);
    expect(
      cellsOf(draftOf({ proposal: ["1000", "1000", "1000", "1000", "999"] }), context).proposal,
    ).toEqual([0, 1, 2, 3, 4]);
  });

  it("refuses a proposal and taking the car in one reply", () => {
    const context = contextOf(requestOf("negotiation", null, true));
    const errors = errorsOf(
      draftOf({ proposal: ["1000", "1000", "1000", "1000", "1000"], takeCar: true }),
      context,
    );
    expect(errors.takeCar).toBe("Send either a proposal or taking the car, not both.");
  });

  it("sends the car alone, and lets the holder take it without a proposal", () => {
    const context = contextOf(requestOf("negotiation", null, true));
    expect(replyOf(draftOf({ takeCar: true }), context)).toEqual({ takeCar: true });
  });

  it("requires a proposal or the car in a forced decision, and marks every seat", () => {
    const context = contextOf(requestOf("forced-decision"));
    const errors = errorsOf(draftOf(), context);
    expect(errors.proposal).toBe("Propose a split, or take the car, to send this reply.");
    expect(cellsOf(draftOf(), context).proposal).toEqual([0, 1, 2, 3, 4]);
    expect(replyOf(draftOf({ takeCar: true }), context)).toEqual({ takeCar: true });
  });
});

describe("splitStatus and describeSplit", () => {
  const briefcase = 500_000;

  it("tells how far a split is from the briefcase once every seat has an amount", () => {
    const over = ["1000", "1000", "1000", "1000", "1000.01"];
    expect(splitStatus(over, briefcase)).toEqual({
      sum: 500_001,
      complete: true,
      difference: 1,
    });
    expect(describeSplit(over, briefcase)).toBe("Over by $0.01; the briefcase holds $5,000.00.");
    expect(describeSplit(["999.5", "1000", "1000", "1000", "1000"], briefcase)).toBe(
      "Short by $0.50; the briefcase holds $5,000.00.",
    );
    expect(describeSplit(["1000", "1000", "1000", "1000", "1000"], briefcase)).toBe(
      "The amounts add up to the briefcase, $5,000.00.",
    );
  });

  it("shows the sum so far while a split is incomplete, and asks for the rest when it is blank", () => {
    expect(splitStatus(["1000", "", "x", "", ""], briefcase)).toEqual({
      sum: 100_000,
      complete: false,
      difference: null,
    });
    expect(describeSplit(["1000", "", "", "", ""], briefcase)).toBe(
      "$1,000.00 entered so far; the briefcase holds $5,000.00. Enter every seat.",
    );
    expect(describeSplit(blankSplit(), briefcase)).toBe(
      "Enter an amount for each seat. The amounts must add up to $5,000.00.",
    );
  });
});

describe("giftPoolOf and the forced contexts", () => {
  it("takes the gift pool from the balance, and from the stack in Game 3", () => {
    const base = runOf({ balances: [100_000, 20_000, 30_000, 40_000, 50_000] }).game;
    expect(giftPoolOf(base, 1)).toBe(20_000);
    const game3 = {
      ...base,
      phase: { ...base.phase, game: "game3" as const, round: 1 },
      game3Stacks: [null, 7_500, null, null, null],
    };
    expect(giftPoolOf(game3, 1)).toBe(7_500);
    expect(giftPoolOf({ ...game3, game3Stacks: null }, 1)).toBeNull();
  });

  it("names the context, and explains a forced request", () => {
    expect(contextLabel("pre-choice")).toBe("Discussion before the choice");
    expect(isForcedContext("forced-vote")).toBe(true);
    expect(isForcedContext("vote")).toBe(false);
    expect(forcedNote("forced-choice")).toBe("Discussion has ended. Send your answer now.");
    expect(forcedNote("forced-decision")).toBe(
      "Discussion has ended. Propose a split or take the car.",
    );
    expect(forcedNote("post-round")).toBeNull();
  });
});
