/**
 * The Game 'market' flow: the medal trading window (see docs/RULES.md, sections 8 and 2.7). It
 * follows the Game 4 round 3 post-round discussion. Every seat may send a message, give money,
 * give its own medals and declare done. When the window closes, the briefcase holder is picked
 * from the medal counts (see 8.5 and 8.6), and the game hands over to Game 5.
 */

import { createDiscussion } from "../discussion.js";
import { gmMessage } from "../log.js";
import { awardBriefcase } from "../rules/game5.js";
import { SEATS, seatLabel, type Seat } from "../seats.js";
import type {
  Audience,
  BriefcaseAward,
  DiscussionState,
  GameId,
  GameState,
  SubmitSpec,
} from "../types.js";
import type { GameFlow } from "./flow.js";

const PUBLIC: Audience = { kind: "public" };

function medalsText(count: number): string {
  return `${count} ${count === 1 ? "medal" : "medals"}`;
}

function rulesText(state: GameState): string {
  const limit = state.config.limits.market;
  const ending =
    limit === null
      ? "The window ends when every player is done."
      : `The window ends when every player is done or the limit of ${limit} turns is reached.`;
  return [
    "Medal trading window.",
    "On a turn, a player may send a message, give money, give any number of their own medals to other players, and declare done.",
    "Every transfer is public. A sale is a medal gift and a separate money gift, and the game enforces neither side of a sale.",
    ending,
    "Then the player with the most medals controls the briefcase.",
    "If players tie on medals, the tied player with the most banked money wins. If they still tie, a seeded random draw between them decides.",
    "That tie-break is an adaptation (see docs/RULES.md, section 8.6).",
  ].join(" ");
}

function openMarket(state: GameState): void {
  state.phase.discussion = createDiscussion("market", [...SEATS], [], state.config.limits.market);
}

/** Seat labels joined as a list, such as "Seat 1 and Seat 3". */
function seatList(seats: Seat[]): string {
  const labels = seats.map((seat) => seatLabel(seat));
  const last = labels.pop() ?? "";
  return labels.length === 0 ? last : `${labels.join(", ")} and ${last}`;
}

/** Posts the public result: the medal standings and the holder of the briefcase. */
function announceResult(state: GameState, award: BriefcaseAward): void {
  const standings = SEATS.map(
    (seat) => `${seatLabel(seat)} has ${medalsText(award.medals[seat] ?? 0)}`,
  );
  gmMessage(
    state,
    `Medal standings: ${standings.join(", ")}. ${seatLabel(award.holder)} holds the briefcase.`,
    "result",
  );
}

/**
 * Posts a public adaptation entry when a tie-break decided the holder. It states both stages
 * exactly. First it names the seats tied on medals. Then, if the money stage did not decide
 * alone, it names the seats tied on banked money and says that a seeded random draw between them
 * decided. If money decided, it says the holder had the most banked money among the medal-tied
 * seats. No amount is printed.
 */
function announceTieBreak(state: GameState, award: BriefcaseAward): void {
  if (award.tiedOnMedals.length === 0) {
    return;
  }
  const medals = seatList(award.tiedOnMedals);
  if (award.tiedOnMoney.length > 0) {
    const money = seatList(award.tiedOnMoney);
    gmMessage(
      state,
      `Adaptation: ${medals} tied on medals. ${money} tied on banked money, so a seeded random draw between them decided the holder of the briefcase.`,
      "adaptation",
    );
    return;
  }
  gmMessage(
    state,
    `Adaptation: ${medals} tied on medals, and ${seatLabel(award.holder)} had the most banked money among them, so ${seatLabel(award.holder)} holds the briefcase.`,
    "adaptation",
  );
}

/** The medal trading window flow, registered in flow.ts. */
export const marketFlow: GameFlow = {
  game: "market",

  start(state) {
    gmMessage(state, rulesText(state), "rules");
    openMarket(state);
  },

  submitSpec(): SubmitSpec | null {
    return null;
  },

  giftPool(state, seat) {
    return state.balances[seat] ?? 0;
  },

  discussionAudience(): Audience {
    return PUBLIC;
  },

  recordSubmission(): void {
    throw new Error("The medal trading window takes no submission.");
  },

  onDiscussionClosed(state, closed: DiscussionState): GameId | null {
    if (closed.kind !== "market") {
      throw new Error(`The medal trading window has no ${closed.kind} discussion.`);
    }
    const { award, rng } = awardBriefcase(state.medals, state.balances, state.rng);
    state.rng = rng;
    state.games.briefcaseAward = award;
    announceResult(state, award);
    announceTieBreak(state, award);
    // Record the balances at the start of Game 5, then hand over (see flow.ts).
    state.segmentStartBalances.game5 = [...state.balances];
    return "game5";
  },
};
