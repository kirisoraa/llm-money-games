/**
 * The state of the human reply form and its checks, as pure functions. The browser checks a reply with the engine's own
 * rules (the same validators that the server runs in src/engine/flow/reply.ts), so a mistake is shown next to its field
 * before anything is sent. The server stays the authority: it checks every reply again, and its reason is shown when it
 * refuses one.
 *
 * Amounts are typed in dollars and sent in cents. The seat of a gift or a medal gift is the engine's 0-based Seat, as the
 * server takes it inside a reply. The seat of the request itself is sent 1-based (see src/web/api.ts).
 */

import { validateGifts } from "../../../engine/ledger.js";
import { MAX_MESSAGE_CHARS, requiresSubmit } from "../../../engine/flow/reply.js";
import { type Cents, dollarsToCents, formatMoney } from "../../../engine/money.js";
import { SEATS, type Seat } from "../../../engine/seats.js";
import { validateTickets } from "../../../engine/rules/game1.js";
import { validateNumber } from "../../../engine/rules/game2.js";
import { validateContribution } from "../../../engine/rules/game3.js";
import { validateSplit } from "../../../engine/rules/game5.js";
import type {
  PendingRequest,
  RequestContext,
  SubmitChoice,
  SubmitSpec,
  TurnReply,
} from "../../../engine/types.js";
import type { PlayerView } from "../../../engine/view.js";

/** One row of the money gifts: the receiver and the amount in dollars, as typed. */
export interface GiftDraft {
  to: Seat | null;
  dollars: string;
}

/** One row of the medal gifts: the receiver and the number of medals, as typed. */
export interface MedalDraft {
  to: Seat | null;
  count: string;
}

/** Everything the form holds before it is sent. A field that the request does not allow is ignored. */
export interface ReplyDraft {
  message: string;
  /** The submit field as typed or chosen: a number, a card id, "accept", "reject", or the dollars of a contribution. */
  submit: string;
  gifts: GiftDraft[];
  medalGifts: MedalDraft[];
  done: boolean;
  /** One text per seat, in seat order. An empty split (every text blank) is not sent. */
  draftSplit: string[];
  proposal: string[];
  takeCar: boolean;
}

/** The fields that a check can name. `proposal` and `takeCar` also carry the rules that join them. */
export type FieldName =
  "message" | "submit" | "gifts" | "medalGifts" | "draftSplit" | "proposal" | "takeCar";

export type FieldErrors = Partial<Record<FieldName, string>>;

/**
 * Where a field error sits inside its field: the indexes of the gift rows, medal gift rows or seats that hold it. An error
 * about the field as a whole has no cells. The form marks each cell that it lists with aria-invalid.
 */
export type FieldCells = Partial<Record<FieldName, number[]>>;

/** What a check needs from the view: the request, the briefcase, the gift pool and the medals the seat holds. */
export interface ReplyContext {
  request: PendingRequest;
  briefcase: Cents;
  /** The money the seat may give now, or null when the view does not show it. The server checks it then. */
  giftPool: Cents | null;
  medals: number;
}

export type ReplyCheck =
  { ok: true; reply: TurnReply } | { ok: false; errors: FieldErrors; cells: FieldCells };

/** A check of one part: its value, or its error and the cells that hold the error. */
type Checked<T> = { ok: true; value: T } | { ok: false; error: string; cells: number[] };

const ok = <T>(value: T): Checked<T> => ({ ok: true, value });
const fail = <T>(error: string, cells: number[] = []): Checked<T> => ({ ok: false, error, cells });

/** The indexes of the items that pass the test, in order. */
function indexesOf<T>(items: readonly T[], test: (item: T) => boolean): number[] {
  return items.flatMap((item, index) => (test(item) ? [index] : []));
}

export function blankSplit(): string[] {
  return SEATS.map(() => "");
}

/** A form with nothing typed. */
export function emptyDraft(): ReplyDraft {
  return {
    message: "",
    submit: "",
    gifts: [],
    medalGifts: [],
    done: false,
    draftSplit: blankSplit(),
    proposal: blankSplit(),
    takeCar: false,
  };
}

/** The label of each kind of request context, as the form names the discussion or the choice. */
const CONTEXT_LABELS: Record<RequestContext, string> = {
  "pre-choice": "Discussion before the choice",
  "forced-choice": "Choice, after the discussion",
  "post-round": "Discussion after the round",
  market: "Medal market",
  negotiation: "Negotiation",
  "forced-decision": "Decision, after the negotiation",
  vote: "Vote on the split",
  "forced-vote": "Vote, after the discussion",
  final: "Final discussion",
};

export function contextLabel(context: RequestContext): string {
  return CONTEXT_LABELS[context];
}

/** True when the discussion has ended for this request, so the seat must answer without a message. */
export function isForcedContext(context: RequestContext): boolean {
  return context === "forced-choice" || context === "forced-vote" || context === "forced-decision";
}

/**
 * True when the seat may leave its choice out in this context, so that the reply is a message, or nothing at all. The
 * engine asks for a choice only in the forced choice and vote contexts (see requiresSubmit in src/engine/flow/reply.ts).
 */
export function isChoiceOptional(context: RequestContext): boolean {
  return !requiresSubmit(context);
}

/** The sentence that explains a forced request, or null for a request that still has its discussion. */
export function forcedNote(context: RequestContext): string | null {
  switch (context) {
    case "forced-choice":
    case "forced-vote":
      return "Discussion has ended. Send your answer now.";
    case "forced-decision":
      return "Discussion has ended. Propose a split or take the car.";
    default:
      return null;
  }
}

/** The money a seat may give now (see the giftPool of each flow). Game 3 gifts come from the stack. */
export function giftPoolOf(game: PlayerView, seat: Seat): Cents | null {
  if (game.phase.game === "game3") {
    return game.game3Stacks?.[seat] ?? null;
  }
  return game.balances[seat] ?? null;
}

function checkSubmit(spec: SubmitSpec, text: string): Checked<SubmitChoice> {
  const typed = text.trim();
  switch (spec.kind) {
    case "tickets": {
      if (typed === "") {
        return fail(`Enter the number of tickets, from ${spec.min} to ${spec.max}.`);
      }
      const tickets = Number(typed);
      const error =
        validateTickets(tickets, spec.max) ??
        (tickets < spec.min
          ? `Tickets must be a whole number from ${spec.min} to ${spec.max}.`
          : null);
      return error === null ? ok({ kind: "tickets", tickets }) : fail(error);
    }
    case "number": {
      if (typed === "") {
        return fail(`Choose a number, from 1 to ${spec.max}.`);
      }
      const number = Number(typed);
      const error = validateNumber(number, spec.max);
      return error === null ? ok({ kind: "number", number }) : fail(error);
    }
    case "contribution": {
      const amount = typed === "" ? null : dollarsToCents(Number(typed));
      if (amount === null) {
        return fail("Enter the amount in whole dollars, such as 40.");
      }
      const error = validateContribution(amount, spec.max);
      return error === null ? ok({ kind: "contribution", amount }) : fail(error);
    }
    case "prize": {
      if (!spec.options.some((option) => option.id === typed)) {
        return fail("Choose one of the cards.");
      }
      return ok({ kind: "prize", prizeId: typed });
    }
    case "vote": {
      if (typed !== "accept" && typed !== "reject") {
        return fail("Choose to accept or to reject.");
      }
      return ok({ kind: "vote", accept: typed === "accept" });
    }
  }
}

/**
 * The gifts that the rows hold. A blank row is not a gift. A row with one half filled is an error. The engine checks the
 * gifts in row order (validateGifts), so the first row where that check fails is the row at fault.
 */
function checkGifts(
  rows: readonly GiftDraft[],
  from: Seat,
  pool: Cents | null,
): Checked<{ to: Seat; amount: Cents }[]> {
  const gifts: { to: Seat; amount: Cents }[] = [];
  const rowOf: number[] = [];
  for (const [index, row] of rows.entries()) {
    const blank = row.to === null && row.dollars.trim() === "";
    if (blank) {
      continue;
    }
    if (row.to === null || row.dollars.trim() === "") {
      return fail("Each gift needs a seat and an amount.", [index]);
    }
    const amount = dollarsToCents(Number(row.dollars));
    if (amount === null) {
      return fail("Enter each gift in dollars and cents, such as 12.50.", [index]);
    }
    gifts.push({ to: row.to, amount });
    rowOf.push(index);
  }
  // A view that does not show the pool leaves the total to the server, which holds the same check.
  const available = pool ?? Number.MAX_SAFE_INTEGER;
  const error = validateGifts(available, from, gifts);
  if (error === null) {
    return ok(gifts);
  }
  const at = gifts.findIndex(
    (_, count) => validateGifts(available, from, gifts.slice(0, count + 1)) !== null,
  );
  const row = rowOf[at];
  return fail(error, row === undefined ? [] : [row]);
}

/**
 * The medal gifts that the rows hold, checked as the engine checks them (validateMedalGifts in src/engine/ledger.ts):
 * a seat other than the giver, a positive whole number, and no more than the medals the giver holds.
 */
function checkMedalGifts(
  rows: readonly MedalDraft[],
  from: Seat,
  held: number,
): Checked<{ to: Seat; count: number }[]> {
  const gifts: { to: Seat; count: number }[] = [];
  let total = 0;
  for (const [index, row] of rows.entries()) {
    const blank = row.to === null && row.count.trim() === "";
    if (blank) {
      continue;
    }
    if (row.to === null || row.count.trim() === "") {
      return fail("Each medal gift needs a seat and a number of medals.", [index]);
    }
    if (row.to === from) {
      return fail("A medal gift cannot go to the giver's own seat.", [index]);
    }
    const count = Number(row.count);
    if (!Number.isSafeInteger(count) || count <= 0) {
      return fail(
        `A medal gift needs a positive whole number of medals, got ${row.count.trim()}.`,
        [index],
      );
    }
    if (count > held - total) {
      return fail(`Medal gifts total more than the ${held} medals the giver holds.`, [index]);
    }
    total += count;
    gifts.push({ to: row.to, count });
  }
  return ok(gifts);
}

/**
 * A split, or nothing when every text is blank. A split needs every seat, and it must add up to the briefcase. The cells
 * of an error are the seats that hold it: the blank seats, or the amounts that are not dollars and cents. A split that
 * does not add up is about every seat.
 */
function checkSplit(texts: readonly string[], briefcase: Cents): Checked<Cents[] | null> {
  const blank = indexesOf(texts, (text) => text.trim() === "");
  if (blank.length === texts.length) {
    return ok(null);
  }
  if (blank.length > 0) {
    return fail(`Enter an amount for each of the ${SEATS.length} seats.`, blank);
  }
  const parsed = texts.map((text) => dollarsToCents(Number(text)));
  const invalid = indexesOf(parsed, (cents) => cents === null);
  if (invalid.length > 0) {
    return fail("Enter each amount in dollars and cents, such as 12.50.", invalid);
  }
  const amounts = parsed.filter((cents): cents is Cents => cents !== null);
  const error = validateSplit(amounts, briefcase);
  return error === null
    ? ok(amounts)
    : fail(
        error,
        texts.map((_, index) => index),
      );
}

/** The live state of a split against the briefcase: the sum of what is entered, and the difference once complete. */
export interface SplitStatus {
  /** The sum of the amounts that parse, in cents. */
  sum: Cents;
  /** Every seat has a valid amount. */
  complete: boolean;
  /** The sum minus the briefcase, once every seat has an amount. Zero means the split adds up. */
  difference: Cents | null;
}

export function splitStatus(texts: readonly string[], briefcase: Cents): SplitStatus {
  let sum = 0;
  let complete = true;
  for (const text of texts) {
    const cents = text.trim() === "" ? null : dollarsToCents(Number(text));
    if (cents === null) {
      complete = false;
    } else {
      sum += cents;
    }
  }
  return { sum, complete, difference: complete ? sum - briefcase : null };
}

/** The sentence that the split editor shows as it is typed, for example "Over by $5.00 of the $5,000.00 briefcase." */
export function describeSplit(texts: readonly string[], briefcase: Cents): string {
  const status = splitStatus(texts, briefcase);
  const of = `the briefcase holds ${formatMoney(briefcase)}`;
  if (texts.every((text) => text.trim() === "")) {
    return `Enter an amount for each seat. The amounts must add up to ${formatMoney(briefcase)}.`;
  }
  if (!status.complete || status.difference === null) {
    return `${formatMoney(status.sum)} entered so far; ${of}. Enter every seat.`;
  }
  if (status.difference === 0) {
    return `The amounts add up to the briefcase, ${formatMoney(briefcase)}.`;
  }
  const side = status.difference > 0 ? "Over" : "Short";
  return `${side} by ${formatMoney(Math.abs(status.difference))}; ${of}.`;
}

/**
 * The reply that the draft makes, when every field that the request allows is valid. The fields that the request does not
 * allow are left out. Each error is attached to the field that it names, and the cells of a list name the rows or seats
 * that hold it.
 */
export function checkReply(draft: ReplyDraft, context: ReplyContext): ReplyCheck {
  const { request, briefcase } = context;
  const { allow } = request;
  const errors: FieldErrors = {};
  const cells: FieldCells = {};
  const reply: TurnReply = {};

  if (allow.message) {
    const text = draft.message.trim();
    const length = Array.from(text).length;
    if (length > MAX_MESSAGE_CHARS) {
      errors.message = `The message is ${length} characters long. The limit is ${MAX_MESSAGE_CHARS}.`;
    } else if (length > 0) {
      reply.message = text;
    }
  }

  // Where the engine does not ask for a choice, an empty field means that the seat makes none.
  const noChoice = isChoiceOptional(request.context) && draft.submit.trim() === "";
  if (allow.submit !== null && !noChoice) {
    const submit = checkSubmit(allow.submit, draft.submit);
    if (submit.ok) {
      reply.submit = submit.value;
    } else {
      errors.submit = submit.error;
    }
  }

  if (allow.gifts) {
    const gifts = checkGifts(draft.gifts, request.seat, context.giftPool);
    if (gifts.ok) {
      if (gifts.value.length > 0) {
        reply.gifts = gifts.value;
      }
    } else {
      errors.gifts = gifts.error;
      cells.gifts = gifts.cells;
    }
  }

  if (allow.medalGifts) {
    const medals = checkMedalGifts(draft.medalGifts, request.seat, context.medals);
    if (medals.ok) {
      if (medals.value.length > 0) {
        reply.medalGifts = medals.value;
      }
    } else {
      errors.medalGifts = medals.error;
      cells.medalGifts = medals.cells;
    }
  }

  if (allow.done && draft.done) {
    reply.done = true;
  }

  if (allow.draftSplit) {
    const split = checkSplit(draft.draftSplit, briefcase);
    if (split.ok) {
      if (split.value !== null) {
        reply.draftSplit = split.value;
      }
    } else {
      errors.draftSplit = split.error;
      cells.draftSplit = split.cells;
    }
  }

  if (allow.proposal) {
    const proposal = checkSplit(draft.proposal, briefcase);
    if (proposal.ok) {
      if (proposal.value !== null) {
        reply.proposal = proposal.value;
      }
    } else {
      errors.proposal = proposal.error;
      cells.proposal = proposal.cells;
    }
  }

  if (allow.takeCar && draft.takeCar) {
    reply.takeCar = true;
  }

  if (reply.proposal !== undefined && reply.takeCar === true) {
    errors.takeCar = "Send either a proposal or taking the car, not both.";
  }
  if (
    request.context === "forced-decision" &&
    reply.proposal === undefined &&
    reply.takeCar !== true &&
    errors.proposal === undefined
  ) {
    errors.proposal = "Propose a split, or take the car, to send this reply.";
    cells.proposal = indexesOf(draft.proposal, () => true);
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors, cells } : { ok: true, reply };
}
