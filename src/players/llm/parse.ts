/**
 * Turns the text of one model reply into a TurnReply (see docs/RULES.md, sections 11.1 to 11.5). It
 * checks the shape of the JSON against the request: the keys, the types, the seat numbers and the
 * dollar formats. It does not apply the game rules, because the engine does that. This file does no
 * I/O.
 */

import {
  type Cents,
  type PendingRequest,
  type Seat,
  type SubmitChoice,
  type SubmitSpec,
  type TurnReply,
  SEATS,
  dollarsToCents,
  seatFromNumber,
} from "../../engine/index.js";

export type ParseResult = { ok: true; reply: TurnReply } | { ok: false; error: string };

/** Every key the reply format has, in the order the request lists them. */
const KEYS = [
  "message",
  "submit",
  "give_money",
  "give_medals",
  "done",
  "draft_split",
  "proposal",
  "take_car",
] as const;

type Key = (typeof KEYS)[number];

/** A problem with the shape of the reply. The message is the reason the model will see. */
class ReplyFormatError extends Error {}

function fail(message: string): never {
  throw new ReplyFormatError(message);
}

function isKey(key: string): key is Key {
  return (KEYS as readonly string[]).includes(key);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The keys this request allows, in the order of KEYS. */
function allowedKeys(request: PendingRequest): Key[] {
  const { allow } = request;
  const allowed: Record<Key, boolean> = {
    message: allow.message,
    submit: allow.submit !== null,
    give_money: allow.gifts,
    give_medals: allow.medalGifts,
    done: allow.done,
    draft_split: allow.draftSplit,
    proposal: allow.proposal,
    take_car: allow.takeCar,
  };
  return KEYS.filter((key) => allowed[key]);
}

/** Takes the text out of a ```json fence when there is one, and returns the rest unchanged. */
function unwrapFence(text: string): string {
  const trimmed = text.trim();
  const fence = /^```[A-Za-z]*[ \t]*\r?\n?([\s\S]*?)\r?\n?```$/.exec(trimmed);
  return fence?.[1]?.trim() ?? trimmed;
}

/** A whole number in the range, with a reason that names the field and the range. */
function readWhole(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    fail(`${path} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

/** A dollar amount in the JSON format, converted to whole cents. */
function readDollars(value: unknown, path: string, rule: "positive" | "zero or more"): Cents {
  const cents = typeof value === "number" ? dollarsToCents(value) : null;
  if (cents === null) {
    fail(`${path} must be a dollar amount with at most two decimals, such as 12.5 or 12.50.`);
  }
  const minimum = rule === "positive" ? 1 : 0;
  if (cents < minimum) {
    fail(`${path} must be ${rule === "positive" ? "more than $0.00" : "$0.00 or more"}.`);
  }
  return cents;
}

/** A seat number from 1 to 5, converted to a seat. */
function readSeat(value: unknown, path: string): Seat {
  const seat = seatFromNumber(typeof value === "number" ? value : Number.NaN);
  if (seat === null) {
    fail(`${path} must be a seat number from 1 to 5.`);
  }
  return seat;
}

/** Five dollar amounts, one for each seat in seat order, converted to cents. */
function readSplit(value: unknown, path: string): Cents[] {
  if (!Array.isArray(value) || value.length !== SEATS.length) {
    fail(`${path} must be a list of five dollar amounts, one for each seat from Seat 1 to Seat 5.`);
  }
  return value.map((amount, index) => readDollars(amount, `${path}[${index}]`, "zero or more"));
}

/** The keys of one list item, which must be exactly the given ones. */
function readItem(item: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (!isPlainObject(item)) {
    fail(`${path} must be an object with ${keys.join(" and ")}.`);
  }
  for (const key of Object.keys(item)) {
    if (!keys.includes(key)) {
      fail(`${path} has an unknown key "${key}". It must have only ${keys.join(" and ")}.`);
    }
  }
  for (const key of keys) {
    if (item[key] === undefined) {
      fail(`${path} must have ${key}.`);
    }
  }
  return item;
}

function readList(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) {
    fail(`${path} must be a list, which may be empty.`);
  }
  return value;
}

/** The submit value, read by the kind of choice the request asks for. */
function readSubmit(value: unknown, spec: SubmitSpec): SubmitChoice {
  switch (spec.kind) {
    case "tickets":
      return { kind: "tickets", tickets: readWhole(value, "submit", spec.min, spec.max) };
    case "number":
      return { kind: "number", number: readWhole(value, "submit", spec.min, spec.max) };
    case "contribution": {
      // The submit is whole dollars, up to the whole-dollar part of the stack (see RULES.md, section 6.2).
      const top = Math.floor(spec.max / 100);
      if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > top) {
        fail(`submit must be a whole number of dollars from 0 to ${top}.`);
      }
      return { kind: "contribution", amount: value * 100 };
    }
    case "prize": {
      const ids = spec.options.map((option) => option.id);
      if (typeof value !== "string" || !ids.includes(value)) {
        fail(`submit must be one of the card ids: ${ids.map((id) => `"${id}"`).join(", ")}.`);
      }
      return { kind: "prize", prizeId: value };
    }
    case "vote":
      if (value !== "accept" && value !== "reject") {
        fail(`submit must be "accept" or "reject".`);
      }
      return { kind: "vote", accept: value === "accept" };
  }
}

/**
 * Parses one reply text against its request. The text may be a JSON object or the same object in a
 * ```json fence. The result is either the reply, with only the keys the reply sent, or a reason
 * that the model can act on.
 */
export function parseReply(text: string, request: PendingRequest): ParseResult {
  try {
    return { ok: true, reply: readReply(text, request) };
  } catch (error) {
    if (error instanceof ReplyFormatError) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}

function readReply(text: string, request: PendingRequest): TurnReply {
  let value: unknown;
  try {
    value = JSON.parse(unwrapFence(text));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    fail(`The reply is not valid JSON (${detail}). Send exactly one JSON object.`);
  }
  if (!isPlainObject(value)) {
    fail(`The reply must be one JSON object, such as {"message": null}.`);
  }

  const allowed = allowedKeys(request);
  const allowedText = allowed.length === 0 ? "none" : allowed.join(", ");
  for (const key of Object.keys(value)) {
    if (!isKey(key)) {
      fail(`Unknown key "${key}". The keys allowed in this reply are: ${allowedText}.`);
    }
    // A null message means no message, in every context.
    if (!allowed.includes(key) && !(key === "message" && value.message === null)) {
      fail(
        `The key "${key}" is not allowed in this reply. The keys allowed here are: ${allowedText}.`,
      );
    }
  }

  const reply: TurnReply = {};
  if (value.message !== undefined && value.message !== null) {
    if (typeof value.message !== "string") {
      fail(`"message" must be text, or null for no message.`);
    }
    reply.message = value.message;
  }
  if (value.submit !== undefined) {
    if (request.allow.submit === null) {
      fail(`The key "submit" is not allowed in this reply.`);
    }
    reply.submit = readSubmit(value.submit, request.allow.submit);
  }
  if (value.give_money !== undefined) {
    reply.gifts = readList(value.give_money, "give_money").map((raw, index) => {
      const path = `give_money[${index}]`;
      const item = readItem(raw, path, ["to_seat", "amount_dollars"]);
      return {
        to: readSeat(item.to_seat, `${path}.to_seat`),
        amount: readDollars(item.amount_dollars, `${path}.amount_dollars`, "positive"),
      };
    });
  }
  if (value.give_medals !== undefined) {
    reply.medalGifts = readList(value.give_medals, "give_medals").map((raw, index) => {
      const path = `give_medals[${index}]`;
      const item = readItem(raw, path, ["to_seat", "count"]);
      const count = item.count;
      if (typeof count !== "number" || !Number.isInteger(count) || count < 1) {
        fail(`${path}.count must be a whole number of medals, at least 1.`);
      }
      return { to: readSeat(item.to_seat, `${path}.to_seat`), count };
    });
  }
  if (value.done !== undefined) {
    if (typeof value.done !== "boolean") {
      fail(`"done" must be true or false.`);
    }
    reply.done = value.done;
  }
  if (value.draft_split !== undefined) {
    reply.draftSplit = readSplit(value.draft_split, "draft_split");
  }
  if (value.proposal !== undefined) {
    reply.proposal = readSplit(value.proposal, "proposal");
  }
  if (value.take_car !== undefined) {
    if (typeof value.take_car !== "boolean") {
      fail(`"take_car" must be true or false.`);
    }
    reply.takeCar = value.take_car;
  }
  return reply;
}

/**
 * The message that tells the model why its reply was rejected and asks for one corrected JSON object
 * (see docs/RULES.md, section 11.5). `error` is the reason from parseReply or from the engine.
 */
export function retryMessage(error: string): string {
  return [
    `Your last reply was rejected: ${error}`,
    "Send one corrected JSON object in the format of the request, and nothing else.",
  ].join("\n");
}
