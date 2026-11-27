/**
 * State types for the engine (see docs/RULES.md, sections 2 to 11). Every type here is
 * plain JSON data: no functions, no class instances, no Map or Set, and no undefined
 * values inside saved state. A saved GameState must survive a JSON round trip unchanged.
 */

import type { Cents } from "./money.js";
import type { Seat } from "./seats.js";
import type { RngState } from "./rng.js";

/** The stages of the game, in order (see docs/RULES.md, sections 4 to 9). */
export type GameId = "game1" | "game2" | "game3" | "game4" | "market" | "game5" | "final";

/** Turn limits for each discussion. Null means unlimited (see RULES.md, section 3.7). */
export interface DiscussionLimits {
  preChoice: number | null;
  postRound: number | null;
  market: number | null;
  negotiation: number | null;
}

/** Who may see the balances (see RULES.md, section 2.15). */
export type BalanceVisibility = "private" | "public";

/** One prize card of Game 4 (see RULES.md, section 7). */
export interface Game4Prize {
  id: string;
  label: string;
  cash: Cents;
  medals: number;
}

/** The cards of one Game 4 round, and the cards used after a clean sweep in the round before. */
export interface Game4RoundConfig {
  prizes: Game4Prize[];
  boostedPrizes: Game4Prize[];
}

/** Every number the rules use. See docs/RULES.md for the source of each value. */
export interface RulesConfig {
  briefcase: Cents;
  game1: { prizes: Cents[]; maxTickets: number; finalRoundMedals: number };
  game2: { prizeMultipliers: Cents[]; maxNumber: number; finalRoundMedals: number };
  game3: { stake: Cents; multipliersPercent: number[]; medals: number };
  game4: { rounds: Game4RoundConfig[]; finalCleanSweepBriefcaseBonus: Cents };
  game5: { maxProposals: number; votesRequired: number };
}

/** The setup of one run. */
export interface GameConfig {
  seed: string;
  playerNames: string[];
  limits: DiscussionLimits;
  balanceVisibility: BalanceVisibility;
  rules: RulesConfig;
}

/** Who may see a log entry. */
export type Audience =
  { kind: "public" } | { kind: "seats"; seats: Seat[] } | { kind: "spectator" };

/** A choice a player submits in a secret or public step. */
export type SubmitChoice =
  | { kind: "tickets"; tickets: number }
  | { kind: "number"; number: number }
  | { kind: "contribution"; amount: Cents }
  | { kind: "prize"; prizeId: string }
  | { kind: "vote"; accept: boolean };

/** The tags of gamemaster messages. */
export type GmTag = "rules" | "phase" | "reveal" | "result" | "private-result" | "adaptation";

/** Why money moved. */
export type MoneyReason = "prize" | "gift" | "penalty" | "stake" | "bank" | "briefcase";

/** The body of one log entry. */
export type LogBody =
  | { type: "gm"; text: string; tag: GmTag }
  | { type: "message"; seat: Seat; text: string }
  | { type: "money"; from: Seat | "game"; to: Seat | "game"; amount: Cents; reason: MoneyReason }
  | {
      type: "medals";
      from: Seat | "game";
      to: Seat | "removed";
      count: number;
      reason: "prize" | "gift" | "unclaimed";
    }
  | { type: "submitted"; seat: Seat }
  | { type: "choice"; seat: Seat; choice: SubmitChoice }
  | { type: "done"; seat: Seat }
  | { type: "draft-split"; seat: Seat; split: Cents[] };

/** One entry of the append-only log. */
export interface LogEntry {
  id: number;
  game: GameId;
  round: number | null;
  audience: Audience;
  body: LogBody;
}

/** One turn reply from a player. Every part is optional (see RULES.md, section 11.1). */
export interface TurnReply {
  message?: string;
  submit?: SubmitChoice;
  gifts?: { to: Seat; amount: Cents }[];
  medalGifts?: { to: Seat; count: number }[];
  done?: boolean;
  draftSplit?: Cents[];
  proposal?: Cents[];
  takeCar?: boolean;
}

/** Why the engine asks a seat for a reply. */
export type RequestContext =
  | "pre-choice"
  | "forced-choice"
  | "post-round"
  | "market"
  | "negotiation"
  | "forced-decision"
  | "vote"
  | "forced-vote"
  | "final";

/** What a seat may submit in a request. */
export type SubmitSpec =
  | { kind: "tickets"; min: number; max: number }
  | { kind: "number"; min: number; max: number }
  | { kind: "contribution"; max: Cents }
  | { kind: "prize"; options: { id: string; label: string }[] }
  | { kind: "vote" };

/** A pending request for one seat's reply. */
export interface PendingRequest {
  seat: Seat;
  game: GameId;
  round: number | null;
  context: RequestContext;
  allow: {
    message: boolean;
    submit: SubmitSpec | null;
    gifts: boolean;
    medalGifts: boolean;
    done: boolean;
    draftSplit: boolean;
    proposal: boolean;
    takeCar: boolean;
  };
  turnsUsed: number;
  turnLimit: number | null;
}

/** The kinds of discussion (see RULES.md, sections 3 and 9). */
export type DiscussionKind =
  "pre-choice" | "post-round" | "market" | "negotiation" | "vote" | "final";

/** A discussion in progress. */
export interface DiscussionState {
  kind: DiscussionKind;
  participants: Seat[];
  deciders: Seat[];
  finished: Seat[];
  turnsUsed: number;
  turnLimit: number | null;
  cursor: number;
  forced: boolean;
}

/** Where the game is now. */
export interface Phase {
  game: GameId;
  round: number | null;
  discussion: DiscussionState | null;
}

/** One round of Game 1 (see RULES.md, section 4). */
export interface Game1Round {
  round: number;
  tickets: (number | null)[];
  total: number;
  winner: Seat | null;
  prize: Cents;
  resolved: boolean;
}

/** One round of Game 2 (see RULES.md, section 5). */
export interface Game2Round {
  round: number;
  numbers: (number | null)[];
  winner: Seat | null;
  winningNumber: number | null;
  prize: Cents;
  resolved: boolean;
}

/** One round of Game 3 (see RULES.md, section 6). */
export interface Game3Round {
  round: number;
  multiplierPercent: number;
  contributions: (Cents | null)[];
  total: Cents;
  payout: Cents;
  share: Cents;
  resolved: boolean;
}

/** The whole of Game 3. */
export interface Game3Record {
  stacks: Cents[];
  rounds: Game3Round[];
  medalWinner: Seat | null;
  tiedSeats: Seat[];
  banked: boolean;
}

/** The result of one Game 4 card for one prize. */
export interface Game4Award {
  prizeId: string;
  seat: Seat | null;
  status: "claimed" | "clash" | "unpicked";
  paid: Cents;
}

/** One round of Game 4 (see RULES.md, section 7). */
export interface Game4Round {
  round: number;
  prizes: Game4Prize[];
  boosted: boolean;
  picks: (string | null)[];
  awards: Game4Award[];
  cleanSweep: boolean;
  resolved: boolean;
}

/** The medal trading window's outcome (see RULES.md, section 8.5 and 8.6). */
export interface BriefcaseAward {
  holder: Seat;
  medals: number[];
  tiedOnMedals: Seat[];
  tiedOnMoney: Seat[];
  usedDraw: boolean;
}

/** One proposal attempt in Game 5 (see RULES.md, section 9). */
export interface Game5Attempt {
  index: number;
  proposal: Cents[] | null;
  votes: (boolean | null)[];
  accepted: boolean | null;
}

/** Game 5 as a whole. */
export interface Game5Record {
  holder: Seat;
  briefcase: Cents;
  attempts: Game5Attempt[];
  drafts: { split: Cents[]; logId: number }[];
  outcome: "accepted" | "rejected" | "car" | null;
}

/** Every game's record. */
export interface GameRecords {
  game1: Game1Round[];
  game2: Game2Round[];
  game3: Game3Record | null;
  game4: Game4Round[];
  briefcaseAward: BriefcaseAward | null;
  game5: Game5Record | null;
}

/** The whole saved state of one run. */
export interface GameState {
  version: 1;
  config: GameConfig;
  rng: RngState;
  step: number;
  balances: Cents[];
  medals: number[];
  briefcase: Cents;
  log: LogEntry[];
  phase: Phase;
  games: GameRecords;
  segmentStartBalances: Partial<Record<GameId, Cents[]>>;
  finished: boolean;
}
