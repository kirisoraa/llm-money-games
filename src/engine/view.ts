/**
 * The per-viewer projection of the game state (see docs/RULES.md, section 2, and
 * docs/ARCHITECTURE.md, section 4). A view is a copy that holds only what one viewer may see.
 * A hidden value is null. The spectator and every viewer of a finished state see everything.
 * This file changes no state and does no I/O.
 */

import { getPendingRequest } from "./game.js";
import { canSee } from "./log.js";
import type { Cents } from "./money.js";
import { isSeat, type Seat } from "./seats.js";
import type {
  BriefcaseAward,
  Game1Round,
  Game2Round,
  Game3Record,
  Game3Round,
  Game4Award,
  Game4Round,
  Game5Attempt,
  Game5Record,
  Game4Prize,
  GameState,
  LogEntry,
  PendingRequest,
  Phase,
} from "./types.js";

/** Who is looking at the game: one seat, or the spectator. */
export type Viewer = Seat | "spectator";

/** One round of Game 1 as one viewer may see it. */
export interface Game1RoundView {
  round: number;
  tickets: (number | null)[];
  total: Cents | null;
  winner: Seat | null;
  prize: Cents | null;
  resolved: boolean;
}

/** One round of Game 2 as one viewer may see it. */
export interface Game2RoundView {
  round: number;
  numbers: (number | null)[];
  winner: Seat | null;
  winningNumber: number | null;
  prize: Cents;
  resolved: boolean;
}

/** One round of Game 3 as one viewer may see it. */
export interface Game3RoundView {
  round: number;
  multiplierPercent: number;
  contributions: (Cents | null)[];
  total: Cents | null;
  payout: Cents | null;
  share: Cents;
  resolved: boolean;
}

/** Game 3 as one viewer may see it. */
export interface Game3RecordView {
  stacks: (Cents | null)[];
  rounds: Game3RoundView[];
  medalWinner: Seat | null;
  tiedSeats: Seat[];
  banked: boolean;
}

/** The result of one Game 4 card. `paid` is hidden from every seat but the paying one, for a minus card. */
export interface Game4AwardView extends Omit<Game4Award, "paid"> {
  paid: Cents | null;
}

/** One round of Game 4 as one viewer may see it. */
export interface Game4RoundView {
  round: number;
  prizes: Game4Prize[];
  boosted: boolean;
  picks: (string | null)[];
  awards: Game4AwardView[];
  cleanSweep: boolean;
  resolved: boolean;
}

/** The medal trading window's outcome as one viewer may see it. */
export interface BriefcaseAwardView {
  holder: Seat;
  medals: number[];
  tiedOnMedals: Seat[];
  tiedOnMoney: Seat[];
  usedDraw: boolean;
}

/** One proposal attempt in Game 5 as one viewer may see it. */
export interface Game5AttemptView {
  index: number;
  proposal: (Cents | null)[] | null;
  votes: (boolean | null)[];
  accepted: boolean | null;
}

/** Game 5 as one viewer may see it. */
export interface Game5RecordView {
  holder: Seat;
  briefcase: Cents;
  attempts: Game5AttemptView[];
  drafts: { split: Cents[]; logId: number }[];
  outcome: Game5Record["outcome"];
}

/** Every game's record as one viewer may see it. */
export interface GamesView {
  game1: Game1RoundView[];
  game2: Game2RoundView[];
  game3: Game3RecordView | null;
  game4: Game4RoundView[];
  briefcaseAward: BriefcaseAwardView | null;
  game5: Game5RecordView | null;
}

/** The whole state as one viewer may see it. Null means hidden from this viewer. */
export interface PlayerView {
  viewer: Viewer;
  names: string[];
  medals: number[];
  balances: (Cents | null)[];
  /** The Game 3 stacks while Game 3 is open: the viewer's own stack, or all for the spectator. */
  game3Stacks: (Cents | null)[] | null;
  briefcase: Cents;
  phase: Phase;
  finished: boolean;
  log: LogEntry[];
  games: GamesView;
  /**
   * The pending request. It is set when the viewer is the seat it asks, and for the spectator and
   * every viewer of a finished state, who see everything.
   */
  pending: PendingRequest | null;
  /** The seat that must reply now, or null when nobody is asked. Visible to everyone. */
  pendingSeat: Seat | null;
}

/** What the viewer may see: `all` is true for the spectator and for every viewer of a finished state. */
interface Access {
  viewer: Viewer;
  all: boolean;
}

/** Keeps the value at each seat that the viewer may see, and hides the rest as null. */
function perSeat<T>(access: Access, values: readonly T[]): (T | null)[] {
  return values.map((value, seat) => (access.all || access.viewer === seat ? value : null));
}

function game1View(state: GameState, round: Game1Round, access: Access): Game1RoundView {
  // The final round's winner is public (see RULES.md, section 4.9). Total and prize are for the winner only.
  const finalRound = round.round === state.config.rules.game1.prizes.length;
  const isWinner = access.viewer === round.winner;
  return {
    round: round.round,
    tickets: perSeat(access, round.tickets),
    total: access.all || isWinner ? round.total : null,
    winner: access.all || finalRound || isWinner ? round.winner : null,
    prize: access.all || isWinner ? round.prize : null,
    resolved: round.resolved,
  };
}

function game2View(round: Game2Round, access: Access): Game2RoundView {
  return {
    round: round.round,
    // Picks are revealed together once the round is resolved (see RULES.md, section 5.2).
    numbers: access.all || round.resolved ? [...round.numbers] : perSeat(access, round.numbers),
    winner: round.winner,
    winningNumber: round.winningNumber,
    prize: round.prize,
    resolved: round.resolved,
  };
}

function game3RoundView(round: Game3Round, access: Access): Game3RoundView {
  return {
    round: round.round,
    multiplierPercent: round.multiplierPercent,
    contributions: perSeat(access, round.contributions),
    total: access.all ? round.total : null,
    payout: access.all ? round.payout : null,
    share: round.share,
    resolved: round.resolved,
  };
}

function game3RecordView(record: Game3Record, access: Access): Game3RecordView {
  return {
    stacks: perSeat(access, record.stacks),
    rounds: record.rounds.map((round) => game3RoundView(round, access)),
    medalWinner: record.medalWinner,
    tiedSeats: [...record.tiedSeats],
    banked: record.banked,
  };
}

/**
 * The live Game 3 stacks (see RULES.md, section 6.9). They are shown only while Game 3 is the
 * current game and before the stacks are banked.
 */
function game3StacksView(state: GameState, access: Access): (Cents | null)[] | null {
  const record = state.games.game3;
  if (state.phase.game !== "game3" || record === null || record.banked) {
    return null;
  }
  return perSeat(access, record.stacks);
}

function game4AwardView(round: Game4Round, award: Game4Award, access: Access): Game4AwardView {
  // A minus card is paid by its holder, so only the paying seat sees the amount (see RULES.md, section 7.10).
  // A card that cannot be found is treated as a minus card, so that nothing leaks.
  const card = round.prizes.find((prize) => prize.id === award.prizeId);
  const paysOnly = card === undefined || card.cash < 0;
  const paidShown = !paysOnly || access.all || access.viewer === award.seat;
  return { ...award, paid: paidShown ? award.paid : null };
}

function game4RoundView(round: Game4Round, access: Access): Game4RoundView {
  return {
    round: round.round,
    prizes: round.prizes.map((prize) => ({ ...prize })),
    boosted: round.boosted,
    // Picks are revealed together once the round is resolved (see RULES.md, section 7.7).
    picks: access.all || round.resolved ? [...round.picks] : perSeat(access, round.picks),
    awards: round.awards.map((award) => game4AwardView(round, award, access)),
    cleanSweep: round.cleanSweep,
    resolved: round.resolved,
  };
}

/**
 * The briefcase award, copied for every viewer. The tie on banked money is not redacted: the public
 * adaptation entry in flow/market.ts states it whenever a draw decided the holder.
 */
function briefcaseAwardView(award: BriefcaseAward | null): BriefcaseAwardView | null {
  if (award === null) {
    return null;
  }
  return {
    holder: award.holder,
    medals: [...award.medals],
    tiedOnMedals: [...award.tiedOnMedals],
    tiedOnMoney: [...award.tiedOnMoney],
    usedDraw: award.usedDraw,
  };
}

/** A binding proposal. The holder sees the whole split, and every other viewer sees only its own amount. */
function proposalView(
  record: Game5Record,
  attempt: Game5Attempt,
  access: Access,
): (Cents | null)[] | null {
  if (attempt.proposal === null) {
    return null;
  }
  if (access.all || access.viewer === record.holder) {
    return [...attempt.proposal];
  }
  return perSeat(access, attempt.proposal);
}

function game5RecordView(record: Game5Record, access: Access): Game5RecordView {
  return {
    holder: record.holder,
    briefcase: record.briefcase,
    attempts: record.attempts.map((attempt) => ({
      index: attempt.index,
      proposal: proposalView(record, attempt, access),
      // Votes stay secret until the run ends, except the viewer's own (see RULES.md, section 9.12).
      votes: perSeat(access, attempt.votes),
      accepted: attempt.accepted,
    })),
    drafts: record.drafts.map((draft) => ({ split: [...draft.split], logId: draft.logId })),
    outcome: record.outcome,
  };
}

function gamesView(state: GameState, access: Access): GamesView {
  const { games } = state;
  return {
    game1: games.game1.map((round) => game1View(state, round, access)),
    game2: games.game2.map((round) => game2View(round, access)),
    game3: games.game3 === null ? null : game3RecordView(games.game3, access),
    game4: games.game4.map((round) => game4RoundView(round, access)),
    briefcaseAward: briefcaseAwardView(games.briefcaseAward),
    game5: games.game5 === null ? null : game5RecordView(games.game5, access),
  };
}

/**
 * Banked balances. Every seat sees its own balance. Other balances are shown only when
 * `balanceVisibility` is `public` (see RULES.md, sections 2.15 to 2.17). Game 3 stacks are separate.
 */
function balancesView(state: GameState, access: Access): (Cents | null)[] {
  if (access.all || state.config.balanceVisibility === "public") {
    return [...state.balances];
  }
  return perSeat(access, state.balances);
}

/** The log entries the viewer may see (see log.ts). A finished state shows the whole log. */
function logView(state: GameState, access: Access): LogEntry[] {
  return state.log.filter((entry) => access.all || canSee(entry, access.viewer));
}

/**
 * The view of one viewer. It works on a copy of the state, so changing the view never changes
 * the state. Throws a RangeError when the viewer is neither a seat from 1 to 5 nor the spectator.
 */
export function getPlayerView(state: GameState, viewer: Viewer): PlayerView {
  if (viewer !== "spectator" && !isSeat(viewer)) {
    throw new RangeError(
      `The viewer must be a seat from 1 to 5 or the spectator, got ${String(viewer)}.`,
    );
  }
  const snapshot = structuredClone(state);
  const access: Access = { viewer, all: viewer === "spectator" || snapshot.finished };
  const request = getPendingRequest(snapshot);
  return {
    viewer,
    names: [...snapshot.config.playerNames],
    medals: [...snapshot.medals],
    balances: balancesView(snapshot, access),
    game3Stacks: game3StacksView(snapshot, access),
    briefcase: snapshot.briefcase,
    phase: snapshot.phase,
    finished: snapshot.finished,
    log: logView(snapshot, access),
    games: gamesView(snapshot, access),
    pending: request !== null && (access.all || request.seat === viewer) ? request : null,
    pendingSeat: request?.seat ?? null,
  };
}
