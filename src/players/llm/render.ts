/**
 * Plain-text rendering of what one LLM player reads (see docs/RULES.md, section 2, and
 * docs/ARCHITECTURE.md, section 4). Every function here reads only the values it is given: a log
 * entry, the names, the viewer's seat, or a PlayerView. A value that the view hides is written as
 * `hidden`. This file changes no state and does no I/O.
 */

import {
  type Cents,
  type GameId,
  type LogBody,
  type LogEntry,
  type PendingRequest,
  type PlayerView,
  type RequestContext,
  SEATS,
  type Seat,
  type SubmitChoice,
  type SubmitSpec,
  formatMoney,
  seatNumber,
} from "../../engine/index.js";

const HIDDEN = "hidden";

const GAME_TITLES: Record<GameId, string> = {
  game1: "Game 1 (prize draw)",
  game2: "Game 2 (lowest unique bid)",
  game3: "Game 3 (Magic Money Machine)",
  game4: "Game 4 (pick a prize)",
  market: "Medal trading window",
  game5: "Game 5 (ultimatum)",
  final: "Final discussion and results",
};

const DISCUSSION_TITLES: Record<string, string> = {
  "pre-choice": "discussion before choices",
  "post-round": "discussion after the round",
  market: "medal trading",
  negotiation: "negotiation with the holder",
  vote: "vote discussion",
  final: "final discussion",
};

const CONTEXT_TEXT: Record<RequestContext, string> = {
  "pre-choice": "discussion before choices. You may send a message and submit your choice now.",
  "forced-choice":
    "the discussion limit has been reached. You must submit your choice now. No message is allowed.",
  "post-round": "discussion after the round. You may send a message, give money and declare done.",
  market: "medal trading window. You may send a message, give money, give medals and declare done.",
  negotiation:
    "negotiation with the holder before the holder's proposal. You may send a message and declare done.",
  "forced-decision":
    "the negotiation limit has been reached. The holder must propose a split or take the car now. No message is allowed.",
  vote: "vote discussion. The holder is not taking part. You may send a message and vote.",
  "forced-vote": "the vote limit has been reached. You must vote now. No message is allowed.",
  final: "final discussion. You may send a message, give money and declare done.",
};

function nameOf(names: readonly string[], seat: Seat): string {
  const name = names[seat];
  if (name === undefined) {
    throw new RangeError(`There is no name for Seat ${seatNumber(seat)}.`);
  }
  return name;
}

/** "Seat 3 Alice", with " (you)" after the viewer's own seat. The spectator has no seat of its own. */
function seatText(names: readonly string[], seat: Seat, viewer: Seat | "spectator"): string {
  const label = `Seat ${seatNumber(seat)} ${nameOf(names, seat)}`;
  return seat === viewer ? `${label} (you)` : label;
}

function medalWord(count: number): string {
  return count === 1 ? "medal" : "medals";
}

/** A list of seat amounts, in seat order, for example "Seat 1 Ann $10.00; Seat 2 Ben $5.00". */
function splitText(names: readonly string[], split: readonly Cents[]): string {
  return SEATS.map(
    (seat) => `Seat ${seatNumber(seat)} ${nameOf(names, seat)} ${formatMoney(split[seat] ?? 0)}`,
  ).join("; ");
}

function choiceText(choice: SubmitChoice): string {
  switch (choice.kind) {
    case "tickets":
      return `${choice.tickets} ${choice.tickets === 1 ? "ticket" : "tickets"}`;
    case "number":
      return `the number ${choice.number}`;
    case "contribution":
      return `${formatMoney(choice.amount)} into the machine`;
    case "prize":
      return `the card "${choice.prizeId}"`;
    case "vote":
      return choice.accept ? "to accept the proposal" : "to reject the proposal";
  }
}

function transferText(
  names: readonly string[],
  viewerSeat: Seat,
  body: Extract<LogBody, { type: "money" | "medals" }>,
): string {
  if (body.type === "money") {
    const { from, to, amount, reason } = body;
    const gift = reason === "gift" && typeof from === "number" && typeof to === "number";
    const subject = typeof from === "number" ? seatText(names, from, viewerSeat) : "The game";
    const object = typeof to === "number" ? seatText(names, to, viewerSeat) : "the game";
    const verb = gift ? "gave" : "paid";
    const suffix = gift ? "" : ` (${reason})`;
    return `${subject} ${verb} ${object} ${formatMoney(amount)}${suffix}.`;
  }
  const { from, to, count, reason } = body;
  const word = medalWord(count);
  if (to === "removed") {
    if (typeof from === "number") {
      return `${seatText(names, from, viewerSeat)} lost ${count} ${word}, which left the game (${reason}).`;
    }
    return `${count} ${word} left the game (${reason}).`;
  }
  const subject = typeof from === "number" ? seatText(names, from, viewerSeat) : "The game";
  const object = seatText(names, to, viewerSeat);
  const suffix = reason === "gift" ? "" : ` (${reason})`;
  return `${subject} gave ${object} ${count} ${word}${suffix}.`;
}

/**
 * Writes one log entry as plain text. The first word names the kind of line, such as
 * `[Gamemaster]`, `[Seat 3 Alice]` or `[Transfer]`. The viewer's own seat is marked "(you)".
 */
export function renderEntry(entry: LogEntry, names: string[], viewerSeat: Seat): string {
  const { body } = entry;
  switch (body.type) {
    case "gm":
      return `[Gamemaster] ${body.text}`;
    case "message":
      return `[${seatText(names, body.seat, viewerSeat)}] ${body.text}`;
    case "money":
    case "medals":
      return `[Transfer] ${transferText(names, viewerSeat, body)}`;
    case "submitted":
      return `[Status] ${seatText(names, body.seat, viewerSeat)} has submitted a choice.`;
    case "choice":
      return `[Choice] ${seatText(names, body.seat, viewerSeat)} chose ${choiceText(body.choice)}.`;
    case "done":
      return `[Status] ${seatText(names, body.seat, viewerSeat)} has declared done.`;
    case "draft-split":
      return `[Draft] ${seatText(names, body.seat, viewerSeat)} posted a non-binding draft split: ${splitText(names, body.split)}.`;
  }
}

/** The context text of a request. The holder of the briefcase is the seat that may propose. */
function contextText(request: PendingRequest): string {
  if (request.context === "negotiation" && request.allow.proposal) {
    return "negotiation as the holder of the briefcase. You may send a message and post a non-binding draft split. Then you must propose a binding split or take the car.";
  }
  return CONTEXT_TEXT[request.context];
}

/** One value for a seat, or `hidden` when the view does not show it. */
function shown(value: number | null | undefined, text: (v: number) => string): string {
  return value === null || value === undefined ? HIDDEN : text(value);
}

/**
 * The status block: the phase, the briefcase, the medals of every seat, and the balances and Game 3
 * stacks that the view shows. A hidden value is written as `hidden`.
 */
export function renderStatus(view: PlayerView): string {
  const { phase, names, viewer } = view;
  const label = (seat: Seat): string => seatText(names, seat, viewer);

  const lines: string[] = ["Status"];
  const game = GAME_TITLES[phase.game];
  const round = phase.round === null ? "" : `, round ${phase.round}`;
  const discussion = phase.discussion;
  const step =
    discussion === null
      ? ""
      : `, ${DISCUSSION_TITLES[discussion.kind] ?? discussion.kind}${discussion.forced ? " (limit reached)" : ""}`;
  lines.push(`Phase: ${game}${round}${step}.`);
  if (view.finished) {
    lines.push("The run has finished.");
  } else {
    const waiting = view.pendingSeat === null ? "nobody" : label(view.pendingSeat);
    lines.push(`Waiting for: ${waiting}.`);
  }
  lines.push(`Briefcase: ${formatMoney(view.briefcase)}.`);
  lines.push("Medals (public):");
  for (const seat of SEATS) {
    lines.push(`- ${label(seat)}: ${view.medals[seat] ?? 0}`);
  }
  lines.push("Balances:");
  for (const seat of SEATS) {
    const balance = view.balances[seat] ?? null;
    lines.push(`- ${label(seat)}: ${shown(balance, formatMoney)}`);
  }
  if (view.game3Stacks !== null) {
    lines.push("Game 3 stacks:");
    for (const seat of SEATS) {
      const stack = view.game3Stacks[seat] ?? null;
      lines.push(`- ${label(seat)}: ${shown(stack, formatMoney)}`);
    }
  }
  return lines.join("\n");
}

/**
 * The text of one submit spec: its type and its allowed range or options. A submit is sent as a bare
 * value. The text gives no example value, so the model is not steered toward one.
 */
function submitText(spec: SubmitSpec): string {
  switch (spec.kind) {
    case "tickets":
      return `a whole number of tickets from ${spec.min} to ${spec.max}, sent as a bare number.`;
    case "number":
      return `a whole number from ${spec.min} to ${spec.max}, sent as a bare number.`;
    case "contribution":
      return `a whole number of dollars from 0 to ${Math.floor(spec.max / 100)}, with no $ sign and no cents, sent as a bare number. Your contribution is secret.`;
    case "prize": {
      const cards = spec.options.map((option) => `"${option.id}" (${option.label})`).join(", ");
      return `one card id from: ${cards}, sent as a bare string.`;
    }
    case "vote":
      return `"accept" or "reject", sent as a bare string. Your vote is secret.`;
  }
}

/** The placeholder of a submit value: its type and range, never a value to copy. */
function submitFormat(spec: SubmitSpec): string {
  switch (spec.kind) {
    case "tickets":
    case "number":
      return `<integer from ${spec.min} to ${spec.max}>`;
    case "contribution":
      return `<whole number of dollars from 0 to ${Math.floor(spec.max / 100)}>`;
    case "prize":
      return "<one of the card ids listed under submit above, as a string>";
    case "vote":
      return '<"accept" or "reject">';
  }
}

/** The placeholder of a split: one amount per seat, in seat order. */
function splitFormat(): string {
  const amounts = SEATS.map((seat) => `<dollars for Seat ${seatNumber(seat)}, zero or more>`);
  return `[${amounts.join(", ")}]`;
}

/** One key of a reply format, with the placeholder that its line shows. */
type FormatEntry = [key: string, value: string];

/** The keys that a request allows, in the order of the format, each with its placeholder. */
function formatEntries(request: PendingRequest): FormatEntry[] {
  const { allow } = request;
  const entries: FormatEntry[] = [];
  if (allow.message) {
    entries.push(["message", "<string of at most 2,000 characters, or null>"]);
  }
  if (allow.submit !== null) {
    entries.push(["submit", submitFormat(allow.submit)]);
  }
  if (allow.gifts) {
    entries.push([
      "give_money",
      '<list of zero or more objects, each {"to_seat": <integer from 1 to 5>, "amount_dollars": <positive number of dollars>}>',
    ]);
  }
  if (allow.medalGifts) {
    entries.push([
      "give_medals",
      '<list of zero or more objects, each {"to_seat": <integer from 1 to 5>, "count": <positive whole number of your medals>}>',
    ]);
  }
  if (allow.done) {
    entries.push(["done", "<true or false>"]);
  }
  if (allow.draftSplit) {
    entries.push(["draft_split", splitFormat()]);
  }
  if (allow.proposal) {
    entries.push(["proposal", splitFormat()]);
  }
  if (allow.takeCar) {
    entries.push(["take_car", "<true or false>"]);
  }
  return entries;
}

/** One reply object with one line per entry, or `{}` when the request allows no key. */
function objectText(entries: FormatEntry[]): string {
  if (entries.length === 0) {
    return "{}";
  }
  const lines = entries.map(([key, value]) => `  ${JSON.stringify(key)}: ${value}`);
  return `{\n${lines.join(",\n")}\n}`;
}

/**
 * The format of a reply, with one line per key that the request allows. Each value is a placeholder
 * that names its type or range, so the template shows the shape and suggests no choice.
 *
 * A forced decision has two forms, one for a proposal and one for taking the car (see RULES.md,
 * section 9.7), which match the two branches of the schema. Exactly one of them is required. The car
 * form shows `true`, the only value its schema allows.
 */
function formatTemplate(request: PendingRequest): string {
  const entries = formatEntries(request);
  if (request.context !== "forced-decision") {
    return objectText(entries);
  }
  const others = entries.filter(([key]) => key !== "proposal" && key !== "take_car");
  const forms: FormatEntry[][] = [];
  if (request.allow.proposal) {
    forms.push([...others, ["proposal", "[<five dollar amounts in seat order>]"]]);
  }
  if (request.allow.takeCar) {
    forms.push([...others, ["take_car", "true"]]);
  }
  return forms.map(objectText).join("\nor\n");
}

/**
 * The request block: whose turn it is, the context, the turns used and the limit, the allowed
 * actions, and the reply format, which names the type or range of each key without a concrete value.
 * The view must belong to the seat that is asked.
 */
export function renderRequest(request: PendingRequest, view: PlayerView): string {
  if (view.viewer !== request.seat) {
    throw new RangeError(
      `The request is for Seat ${seatNumber(request.seat)}, but the view is for ${String(view.viewer)}.`,
    );
  }
  const { allow } = request;
  const seat = request.seat;
  const lines: string[] = [];
  lines.push(`It is your turn: you are Seat ${seatNumber(seat)} ${nameOf(view.names, seat)}.`);
  lines.push(`Context: ${contextText(request)}`);
  const limit =
    request.turnLimit === null ? "There is no turn limit." : `The limit is ${request.turnLimit}.`;
  lines.push(`Turns used: ${request.turnsUsed}. ${limit}`);
  lines.push("");
  lines.push("Allowed keys in this reply:");
  lines.push(
    allow.message
      ? "- message: text, at most 2,000 characters, or null for no message."
      : "- message: not allowed here.",
  );
  lines.push(
    allow.submit === null ? "- submit: not allowed here." : `- submit: ${submitText(allow.submit)}`,
  );
  lines.push(
    allow.gifts
      ? `- give_money: a list of zero or more objects, each {"to_seat": a seat number from 1 to 5, "amount_dollars": a positive number of dollars}. Gifts are public and go to other seats only.`
      : "- give_money: not allowed here.",
  );
  lines.push(
    allow.medalGifts
      ? `- give_medals: a list of zero or more objects, each {"to_seat": a seat number from 1 to 5, "count": a whole number of your medals}. Medal transfers are public.`
      : "- give_medals: not allowed here.",
  );
  lines.push(
    allow.done
      ? "- done: true when you have nothing more to say or give, otherwise false."
      : "- done: not allowed here.",
  );
  lines.push(
    allow.draftSplit
      ? `- draft_split: a non-binding public split of the briefcase, ${formatMoney(view.briefcase)} in total, as five dollar amounts in seat order (Seat 1 to Seat 5).`
      : "- draft_split: not allowed here.",
  );
  lines.push(
    allow.proposal
      ? `- proposal: a binding private split of the briefcase, ${formatMoney(view.briefcase)} in total, as five dollar amounts in seat order (Seat 1 to Seat 5). Each amount is zero or more, and the five add up to exactly the briefcase. Each other player sees only its own amount.`
      : "- proposal: not allowed here.",
  );
  lines.push(
    allow.takeCar
      ? "- take_car: true to take the car. You then receive the whole briefcase, the other players get nothing from it, and Game 5 ends at once."
      : "- take_car: not allowed here.",
  );
  lines.push("");
  lines.push(
    "Reply with exactly one JSON object and nothing else. Leave out the keys you do not use. Use only the allowed keys above.",
  );
  lines.push(
    request.context === "forced-decision"
      ? "Reply format. Exactly one of these forms is required, never both:"
      : "Reply format, with one placeholder per key:",
  );
  lines.push("```text");
  lines.push(formatTemplate(request));
  lines.push("```");
  lines.push("This shows the format only. Choose your own values.");
  return lines.join("\n");
}
