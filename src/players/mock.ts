/**
 * Mock player strategies for simulated runs (see docs/ARCHITECTURE.md, section 1.2). A mock
 * player decides only from the PlayerView it is given and the PendingRequest it answers. It never
 * reads the engine's generator. Its own generator is seeded from the run seed and its seat, so the
 * same seed and the same inputs always give the same replies. This file does no I/O.
 */

import {
  type Cents,
  type PendingRequest,
  type PlayerView,
  type RngState,
  SEATS,
  type Seat,
  type SubmitChoice,
  type SubmitSpec,
  type TurnReply,
  randomInt,
  seatNumber,
  seedRng,
} from "../engine/index.js";

/** The strategies a seat may play. */
export type MockStrategy = "random" | "cooperative" | "greedy";

/** A seat's player: it answers one request at a time from the view and the request. */
export interface MockPlayer {
  decide(view: PlayerView, request: PendingRequest): TurnReply;
}

/** Short public messages that the random strategy sends now and then. */
const MESSAGES: readonly string[] = [
  "Let's keep things fair.",
  "I am still thinking about it.",
  "Good luck to everyone.",
  "Nothing more to add.",
];

/** A draw from 0 to n - 1, from the player's own generator. */
type Draw = (n: number) => number;

/** True when the seat must submit or decide, with no way to pass (see RULES.md, section 3.10). */
function isForced(request: PendingRequest): boolean {
  return (
    request.context === "forced-choice" ||
    request.context === "forced-vote" ||
    request.context === "forced-decision"
  );
}

function pick<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) {
    throw new RangeError(`No item at index ${index} among ${items.length} items.`);
  }
  return item;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

/** The money the seat may give as gifts now, from its own view, or null when it cannot be seen. */
function giftPool(view: PlayerView, seat: Seat): Cents | null {
  if (view.phase.game === "game3") {
    return view.game3Stacks?.[seat] ?? null;
  }
  return view.balances[seat] ?? null;
}

/** The cash of a Game 4 card in the round in progress, or minus infinity when it is not visible. */
function cashOf(view: PlayerView, request: PendingRequest, prizeId: string): number {
  const round = view.games.game4.find((entry) => entry.round === request.round);
  const card = round?.prizes.find((prize) => prize.id === prizeId);
  return card?.cash ?? Number.NEGATIVE_INFINITY;
}

/** The seat's own amount in the latest binding proposal, when the view shows it. */
function ownProposal(view: PlayerView, seat: Seat): Cents | null {
  const attempts = view.games.game5?.attempts ?? [];
  const last = attempts[attempts.length - 1];
  return last?.proposal?.[seat] ?? null;
}

/** An even split of the briefcase. The holder keeps the whole remainder. */
function evenSplit(total: Cents, holder: Seat): Cents[] {
  const base = Math.floor(total / SEATS.length);
  const split = SEATS.map((): Cents => base);
  split[holder] = base + (total - base * SEATS.length);
  return split;
}

/** A random split of the briefcase: every amount is a whole, non-negative number of cents. */
function randomSplit(total: Cents, draw: Draw): Cents[] {
  const weights = SEATS.map((): number => 1 + draw(100));
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  const split = weights.map((weight): Cents => Math.floor((total * weight) / sum));
  const rest = total - split.reduce((acc, amount) => acc + amount, 0);
  const index = draw(SEATS.length);
  split[index] = (split[index] ?? 0) + rest;
  return split;
}

/** The seats other than the given one, in seat order. */
function othersOf(seat: Seat): Seat[] {
  return SEATS.filter((other) => other !== seat);
}

// ---------------------------------------------------------------------------------------------
// Greedy and cooperative strategies. They never draw from the generator.
// ---------------------------------------------------------------------------------------------

function greedySubmit(spec: SubmitSpec, view: PlayerView, request: PendingRequest): SubmitChoice {
  switch (spec.kind) {
    case "tickets":
      return { kind: "tickets", tickets: spec.max };
    case "number":
      return { kind: "number", number: spec.min };
    case "contribution":
      return { kind: "contribution", amount: 0 };
    case "prize": {
      // The naive choice: the card with the most cash, and the first card on a tie.
      const best = spec.options.reduce((a, b) =>
        cashOf(view, request, b.id) > cashOf(view, request, a.id) ? b : a,
      );
      return { kind: "prize", prizeId: best.id };
    }
    case "vote":
      return { kind: "vote", accept: (ownProposal(view, request.seat) ?? 0) > 0 };
  }
}

function cooperativeSubmit(
  spec: SubmitSpec,
  view: PlayerView,
  request: PendingRequest,
): SubmitChoice {
  const seat = request.seat;
  switch (spec.kind) {
    case "tickets":
      // Seat 1 enters once and everyone else stays out.
      return { kind: "tickets", tickets: clamp(seat === 0 ? 1 : 0, spec.min, spec.max) };
    case "number":
      // Each seat asks for its own seat number, kept inside the allowed range.
      return { kind: "number", number: clamp(seatNumber(seat), spec.min, spec.max) };
    case "contribution":
      // All in: the whole stack, in whole dollars.
      return { kind: "contribution", amount: spec.max };
    case "prize":
      // Each seat takes a different card when there are enough cards.
      return { kind: "prize", prizeId: pick(spec.options, seat % spec.options.length).id };
    case "vote": {
      // Accept any split that gives this seat at least an even share of the briefcase.
      const share = Math.floor(view.briefcase / SEATS.length);
      return { kind: "vote", accept: (ownProposal(view, seat) ?? 0) >= share };
    }
  }
}

/** The reply of a greedy or cooperative seat. It answers only what the request allows. */
function fixedReply(
  strategy: "cooperative" | "greedy",
  view: PlayerView,
  request: PendingRequest,
): TurnReply {
  const { allow } = request;
  if (allow.submit !== null) {
    const submit =
      strategy === "greedy"
        ? greedySubmit(allow.submit, view, request)
        : cooperativeSubmit(allow.submit, view, request);
    return { submit };
  }
  if (allow.proposal || allow.takeCar) {
    // Greedy takes the car when it can. Cooperative proposes an even split when it can.
    const takeCar = strategy === "greedy" ? allow.takeCar : !allow.proposal;
    return takeCar ? { takeCar: true } : { proposal: evenSplit(view.briefcase, request.seat) };
  }
  return allow.done ? { done: true } : {};
}

// ---------------------------------------------------------------------------------------------
// The random strategy. Every choice comes from its own generator.
// ---------------------------------------------------------------------------------------------

function randomSubmit(spec: SubmitSpec, draw: Draw): SubmitChoice {
  switch (spec.kind) {
    case "tickets":
      return { kind: "tickets", tickets: spec.min + draw(spec.max - spec.min + 1) };
    case "number":
      return { kind: "number", number: spec.min + draw(spec.max - spec.min + 1) };
    case "contribution":
      return { kind: "contribution", amount: 100 * draw(Math.floor(spec.max / 100) + 1) };
    case "prize":
      return { kind: "prize", prizeId: pick(spec.options, draw(spec.options.length)).id };
    case "vote":
      return { kind: "vote", accept: draw(2) === 1 };
  }
}

/** A small gift of whole dollars that the seat can afford, to another seat. */
function randomGift(seat: Seat, view: PlayerView, draw: Draw): { to: Seat; amount: Cents } | null {
  const pool = giftPool(view, seat);
  if (pool === null || pool < 100) {
    return null;
  }
  const to = pick(othersOf(seat), draw(SEATS.length - 1));
  const steps = Math.min(Math.floor(pool / 100), 3);
  return { to, amount: 100 * (1 + draw(steps)) };
}

/** One or two medals that the seat holds, to another seat. */
function randomMedalGift(
  seat: Seat,
  view: PlayerView,
  draw: Draw,
): { to: Seat; count: number } | null {
  const held = view.medals[seat] ?? 0;
  if (held < 1) {
    return null;
  }
  const to = pick(othersOf(seat), draw(SEATS.length - 1));
  return { to, count: 1 + draw(Math.min(held, 2)) };
}

/** The reply of a random seat. It uses only what the request allows, and submits or decides when forced. */
function randomReply(view: PlayerView, request: PendingRequest, draw: Draw): TurnReply {
  const { allow, context, seat } = request;
  const chance = (percent: number): boolean => draw(100) < percent;
  const forced = isForced(request);
  const reply: TurnReply = {};

  if (allow.message && chance(30)) {
    reply.message = pick(MESSAGES, draw(MESSAGES.length));
  }
  const spec = allow.submit;
  if (spec !== null) {
    // Pre-choice seats sometimes wait a turn. Voters usually vote at once.
    const submitNow = forced || chance(context === "pre-choice" ? 60 : 85);
    if (submitNow) {
      reply.submit = randomSubmit(spec, draw);
    }
  }
  if (allow.gifts && chance(25)) {
    const gift = randomGift(seat, view, draw);
    if (gift !== null) {
      reply.gifts = [gift];
    }
  }
  if (allow.medalGifts && chance(25)) {
    const gift = randomMedalGift(seat, view, draw);
    if (gift !== null) {
      reply.medalGifts = [gift];
    }
  }
  if (allow.proposal || allow.takeCar || allow.draftSplit) {
    const roll = draw(100);
    if (forced) {
      // A forced decision must propose or take the car.
      if (allow.proposal && (roll < 50 || !allow.takeCar)) {
        reply.proposal = randomSplit(view.briefcase, draw);
      } else {
        reply.takeCar = true;
      }
    } else if (roll < 25 && allow.takeCar) {
      reply.takeCar = true;
    } else if (roll < 50 && allow.proposal) {
      reply.proposal = randomSplit(view.briefcase, draw);
    } else if (roll < 70 && allow.draftSplit) {
      reply.draftSplit = randomSplit(view.briefcase, draw);
    }
  }
  if (allow.done && chance(50)) {
    reply.done = true;
  }
  return reply;
}

/**
 * Creates the player of one seat. The generator is seeded from `${seed}:mock:${seat}` and kept in
 * the closure, so the same seed and the same inputs always give the same replies.
 */
export function createMockPlayer(strategy: MockStrategy, seed: string, seat: Seat): MockPlayer {
  let rng: RngState = seedRng(`${seed}:mock:${seat}`);
  const draw: Draw = (n) => {
    const [value, next] = randomInt(rng, n);
    rng = next;
    return value;
  };
  return {
    decide(view, request) {
      if (request.seat !== seat) {
        throw new RangeError(
          `This mock plays seat ${seatNumber(seat)}, but the request is for seat ${seatNumber(request.seat)}.`,
        );
      }
      switch (strategy) {
        case "random":
          return randomReply(view, request, draw);
        case "cooperative":
        case "greedy":
          return fixedReply(strategy, view, request);
      }
    },
  };
}
