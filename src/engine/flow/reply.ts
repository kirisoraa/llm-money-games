/**
 * Generic reply checks (see docs/RULES.md, sections 3 and 11). A reply is checked against the
 * allowances of its request, and a reply is accepted or rejected as a whole. The checks never
 * change state. Only the valid parts are returned, in a clean form.
 */

import { validateGifts, validateMedalGifts } from "../ledger.js";
import type { Cents } from "../money.js";
import { validateTickets } from "../rules/game1.js";
import { validateNumber } from "../rules/game2.js";
import { validateContribution } from "../rules/game3.js";
import { validateSplit } from "../rules/game5.js";
import type { Seat } from "../seats.js";
import type {
  DiscussionState,
  GameState,
  PendingRequest,
  RequestContext,
  SubmitChoice,
  SubmitSpec,
} from "../types.js";

/** The longest message a player may send, in characters (see docs/RULES.md, section 3.6). */
export const MAX_MESSAGE_CHARS = 2000;

/** What a request allows in one reply. */
export type RequestAllow = PendingRequest["allow"];

/** A reply after validation. Every part that was not sent has its empty value. */
export interface CleanReply {
  message: string | null;
  submit: SubmitChoice | null;
  gifts: { to: Seat; amount: Cents }[];
  medalGifts: { to: Seat; count: number }[];
  done: boolean;
  draftSplit: Cents[] | null;
  proposal: Cents[] | null;
  takeCar: boolean;
}

/** The result of checking one reply. */
export type ReplyCheck = { ok: true; reply: CleanReply } | { ok: false; error: string };

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const REPLY_FIELDS: readonly string[] = [
  "message",
  "submit",
  "gifts",
  "medalGifts",
  "done",
  "draftSplit",
  "proposal",
  "takeCar",
];

/** The request context of a discussion (see RequestContext in types.ts). */
export function requestContext(d: DiscussionState): RequestContext {
  switch (d.kind) {
    case "pre-choice":
      return d.forced ? "forced-choice" : "pre-choice";
    case "post-round":
      return "post-round";
    case "market":
      return "market";
    case "negotiation":
      return d.forced ? "forced-decision" : "negotiation";
    case "vote":
      return d.forced ? "forced-vote" : "vote";
    case "final":
      return "final";
  }
}

/** True when a reply in this context must contain a submit (see RULES.md, section 3.10). */
export function requiresSubmit(context: RequestContext): boolean {
  return context === "forced-choice" || context === "forced-vote";
}

/**
 * What a reply in this context may contain. `submit` is the spec of the submit the seat may
 * make, or null when none is allowed. `decides` is true when the seat is a decider of the
 * discussion, which is the holder in a negotiation (see RULES.md, sections 9.5 to 9.7).
 */
export function allowFor(
  context: RequestContext,
  submit: SubmitSpec | null,
  decides = false,
): RequestAllow {
  const none: RequestAllow = {
    message: false,
    submit: null,
    gifts: false,
    medalGifts: false,
    done: false,
    draftSplit: false,
    proposal: false,
    takeCar: false,
  };
  switch (context) {
    case "pre-choice":
    case "vote":
      return { ...none, message: true, submit };
    case "forced-choice":
    case "forced-vote":
      return { ...none, submit };
    case "post-round":
    case "final":
      return { ...none, message: true, gifts: true, done: true };
    case "market":
      // Medal gifts are allowed only in the medal trading window (see RULES.md, section 8.2).
      return { ...none, message: true, gifts: true, medalGifts: true, done: true };
    case "negotiation":
      // Only the holder may propose or take the car. No money gift is allowed (see 9.5 to 9.8).
      return decides
        ? { ...none, message: true, draftSplit: true, proposal: true, takeCar: true }
        : { ...none, message: true, done: true };
    case "forced-decision":
      // The holder must propose or take the car, without a message (see RULES.md, section 9.7).
      return { ...none, proposal: true, takeCar: true };
    default:
      throw new Error(`Replies in the ${context} context are not supported yet.`);
  }
}

/**
 * Checks a whole reply against its request. `giftPool` is the money the seat may give now,
 * as the flow reports it. Medal gifts are checked against the medals in `state`.
 */
export function validateReply(
  state: GameState,
  request: PendingRequest,
  reply: unknown,
  giftPool: Cents,
): ReplyCheck {
  const fail = (error: string): ReplyCheck => ({ ok: false, error });
  if (typeof reply !== "object" || reply === null || Array.isArray(reply)) {
    return fail("A reply must be an object.");
  }
  const fields = reply as Record<string, unknown>;
  for (const key of Object.keys(fields)) {
    if (!REPLY_FIELDS.includes(key)) {
      return fail(`A reply cannot have a field named "${key}".`);
    }
  }
  const { allow, context } = request;

  const message = checkMessage(fields.message, allow.message, context);
  if (!message.ok) {
    return fail(message.error);
  }

  let submit: SubmitChoice | null = null;
  if (fields.submit !== undefined) {
    if (allow.submit === null) {
      return fail(notAllowed("submit", context));
    }
    const choice = checkSubmit(allow.submit, fields.submit);
    if (!choice.ok) {
      return fail(choice.error);
    }
    submit = choice.value;
  } else if (requiresSubmit(context)) {
    return fail(`The field "submit" is required in the ${context} context.`);
  }

  let gifts: CleanReply["gifts"] = [];
  if (fields.gifts !== undefined) {
    if (!allow.gifts) {
      return fail(notAllowed("gifts", context));
    }
    if (!Array.isArray(fields.gifts)) {
      return fail(`The field "gifts" must be a list.`);
    }
    const list: unknown[] = fields.gifts;
    if (list.some((item) => typeof item !== "object" || item === null)) {
      return fail(`Each gift in "gifts" must be an object with "to" and "amount".`);
    }
    const items = list as { to: unknown; amount?: unknown }[];
    const error = validateGifts(giftPool, request.seat, items);
    if (error !== null) {
      return fail(error);
    }
    gifts = items.map((gift) => ({ to: gift.to as Seat, amount: gift.amount as Cents }));
  }

  let medalGifts: CleanReply["medalGifts"] = [];
  if (fields.medalGifts !== undefined) {
    if (!allow.medalGifts) {
      return fail(notAllowed("medalGifts", context));
    }
    if (!Array.isArray(fields.medalGifts)) {
      return fail(`The field "medalGifts" must be a list.`);
    }
    const list: unknown[] = fields.medalGifts;
    if (list.some((item) => typeof item !== "object" || item === null)) {
      return fail(`Each medal gift in "medalGifts" must be an object with "to" and "count".`);
    }
    const items = list as { to: unknown; count?: unknown }[];
    const error = validateMedalGifts(state, request.seat, items);
    if (error !== null) {
      return fail(error);
    }
    medalGifts = items.map((gift) => ({ to: gift.to as Seat, count: gift.count as number }));
  }

  let done = false;
  if (fields.done !== undefined) {
    if (!allow.done) {
      return fail(notAllowed("done", context));
    }
    const value = fields.done;
    if (typeof value !== "boolean") {
      return fail(`The field "done" must be true or false.`);
    }
    done = value;
  }

  let draftSplit: Cents[] | null = null;
  if (fields.draftSplit !== undefined) {
    if (!allow.draftSplit) {
      return fail(notAllowed("draftSplit", context));
    }
    // A draft split is checked against the briefcase, as a proposal is (see RULES.md, section 9.5).
    const error = validateSplit(fields.draftSplit, state.briefcase);
    if (error !== null) {
      return fail(error);
    }
    draftSplit = [...(fields.draftSplit as Cents[])];
  }

  let proposal: Cents[] | null = null;
  if (fields.proposal !== undefined) {
    if (!allow.proposal) {
      return fail(notAllowed("proposal", context));
    }
    const error = validateSplit(fields.proposal, state.briefcase);
    if (error !== null) {
      return fail(error);
    }
    proposal = [...(fields.proposal as Cents[])];
  }

  let takeCar = false;
  if (fields.takeCar !== undefined) {
    if (!allow.takeCar) {
      return fail(notAllowed("takeCar", context));
    }
    if (typeof fields.takeCar !== "boolean") {
      return fail(`The field "takeCar" must be true or false.`);
    }
    takeCar = fields.takeCar;
  }
  if (proposal !== null && takeCar) {
    return fail("A reply cannot contain both a proposal and takeCar.");
  }
  if (context === "forced-decision" && proposal === null && !takeCar) {
    return fail(`One of "proposal" or "takeCar" is required in the ${context} context.`);
  }

  return {
    ok: true,
    reply: {
      message: message.value,
      submit,
      gifts,
      medalGifts,
      done,
      draftSplit,
      proposal,
      takeCar,
    },
  };
}

function notAllowed(field: string, context: RequestContext): string {
  return `The field "${field}" is not allowed in the ${context} context.`;
}

function checkMessage(
  value: unknown,
  allowed: boolean,
  context: RequestContext,
): Result<string | null> {
  if (value === undefined) {
    return { ok: true, value: null };
  }
  if (typeof value !== "string") {
    return { ok: false, error: `The field "message" must be text.` };
  }
  const text = value.trim();
  if (text === "") {
    // An empty or blank message counts as no message in every context.
    return { ok: true, value: null };
  }
  if (!allowed) {
    return { ok: false, error: notAllowed("message", context) };
  }
  const length = Array.from(text).length;
  if (length > MAX_MESSAGE_CHARS) {
    return {
      ok: false,
      error: `The field "message" is ${length} characters long; the limit is ${MAX_MESSAGE_CHARS}.`,
    };
  }
  return { ok: true, value: text };
}

function checkSubmit(spec: SubmitSpec, value: unknown): Result<SubmitChoice> {
  const fail = (error: string): Result<SubmitChoice> => ({ ok: false, error });
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail(`The field "submit" must be an object.`);
  }
  const v = value as Record<string, unknown>;
  if (v.kind !== spec.kind) {
    return fail(`The field "submit" must be a ${spec.kind} choice in this context.`);
  }
  switch (spec.kind) {
    case "tickets": {
      const error = validateTickets(v.tickets, spec.max);
      if (error !== null) {
        return fail(error);
      }
      const tickets = v.tickets as number;
      if (tickets < spec.min) {
        return fail(`Tickets must be a whole number from ${spec.min} to ${spec.max}.`);
      }
      return { ok: true, value: { kind: "tickets", tickets } };
    }
    case "number": {
      // validateNumber checks for 1 to spec.max. Every number spec uses a minimum of 1.
      const error = validateNumber(v.number, spec.max);
      if (error !== null) {
        return fail(error);
      }
      return { ok: true, value: { kind: "number", number: v.number as number } };
    }
    case "contribution": {
      const amount = v.amount;
      // spec.max is a whole-dollar stack, so validateContribution checks the whole-dollar rule.
      const error = validateContribution(amount, spec.max);
      if (error !== null) {
        return fail(`The field "amount" is not valid. ${error}`);
      }
      return { ok: true, value: { kind: "contribution", amount: amount as Cents } };
    }
    case "prize": {
      const prizeId = v.prizeId;
      if (typeof prizeId !== "string" || !spec.options.some((option) => option.id === prizeId)) {
        return fail(`The field "prizeId" must be one of the offered cards.`);
      }
      return { ok: true, value: { kind: "prize", prizeId } };
    }
    case "vote": {
      const accept = v.accept;
      if (typeof accept !== "boolean") {
        return fail(`The field "accept" must be true or false.`);
      }
      return { ok: true, value: { kind: "vote", accept } };
    }
  }
}
