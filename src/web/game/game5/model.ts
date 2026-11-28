/**
 * The pure parts of the Game 5 panel (see docs/RULES.md, section 9): what the viewer may see of the briefcase, the holder,
 * the attempts, the public draft split, the binding proposal and its votes, and the outcome. Nothing here touches the DOM,
 * so the privacy rules can be tested without the browser. The input is always a projection (RunView), so every value is
 * already what the viewer may see. The access and the cells are those of the Game 1 model (see game1/model.ts).
 *
 * A binding proposal is private (RULES.md, section 9.9): the holder and the spectator see every amount, and another player
 * sees only its own amount, with the hidden mark for the rest (see engine/view.ts). The spectator of a run that is not
 * finished sees every amount with the mark, since the players may not see them. The votes stay secret until the run ends
 * (RULES.md, section 9.12): only the spectator, and every viewer of a finished run, see them, and a player view of a run
 * that goes on shows the outcome alone. The draft split is public (RULES.md, section 9.5), so it has no mark.
 */

import { DEFAULT_RULES } from "../../../engine/config.js";
import type { Cents } from "../../../engine/money.js";
import { SEATS, type Seat } from "../../../engine/seats.js";
import type { Game5AttemptView, Game5RecordView } from "../../../engine/view.js";
import type { RunView } from "../../../run/projection.js";
import { formatMoney, seatName } from "../../format.js";
import type { Cell, Game1Access } from "../game1/model.js";
import { cellHasMark, marking } from "../rounds.js";

/**
 * The most binding proposals the holder may make (see RULES.md, section 9.3). The view does not carry it, so the default
 * rules name it.
 */
export const GAME5_MAX_ATTEMPTS = DEFAULT_RULES.game5.maxProposals;
/** The accept votes that pass a proposal (see RULES.md, section 9.11). */
export const GAME5_VOTES_REQUIRED = DEFAULT_RULES.game5.votesRequired;

/** One seat's amount of a split: the amount, the hidden mark, or the mark with the amount for a spectator's view. */
export interface SeatAmount {
  seat: Seat;
  amount: Cell<Cents>;
}

/** One voter's vote on the latest proposal: accept or reject, or the label of a vote not yet cast. */
export interface SeatVote {
  seat: Seat;
  vote: Cell<boolean>;
}

/** The latest binding proposal, as the viewer may see it. */
export interface ProposalPlay {
  /** The number of the attempt that made the proposal, counted from 1. */
  index: number;
  /** One amount for each seat, in seat order. */
  amounts: SeatAmount[];
  /** The outcome of the vote: true when accepted, false when rejected, and null while the vote is open. */
  accepted: boolean | null;
  /** The four voters' votes, when the viewer may see them (see the votes rule above). Null otherwise. */
  votes: SeatVote[] | null;
}

/** The open discussion of Game 5, in the words of the panel: the negotiation or the vote. */
export type OpenStep = "negotiating" | "voting" | null;

/** The reveal of the latest outcome: the Reveal id and the result line. */
export interface OutcomePlay {
  id: string;
  result: string;
}

/** Game 5 as one viewer may see it. A run with no Game 5 record has no model. */
export interface Game5Model {
  holder: Seat;
  briefcase: Cents;
  /** The number of the attempt in progress, which is the number of attempts begun. */
  attempt: number;
  /** The most attempts that the rules allow. */
  maxAttempts: number;
  /** The open discussion, or null when none is open, or when the viewer may not see it. */
  openStep: OpenStep;
  /** The turns that the open discussion has left, or null for no limit. Null as a whole when the viewer may not see it. */
  turnsLeft: { left: number | null } | null;
  /** The latest public draft split, one amount for each seat, or null before any draft. */
  draft: { seat: Seat; amount: Cents }[] | null;
  /** The latest binding proposal, or null before any. */
  proposal: ProposalPlay | null;
  /** True when the holder took the car, so that no binding proposal was made. */
  car: boolean;
  /** The outcome of the latest resolved step (a vote or the car), or null before any. */
  outcome: OutcomePlay | null;
  /** True when the panel shows a mark: an amount or a vote that the viewer may not see, or that the spectator marks. */
  marked: boolean;
}

/** The Game 5 record of the run, or null before Game 5 starts. */
export function game5RecordOf(run: RunView): Game5RecordView | null {
  return run.game.games.game5;
}

/** A cell of a split amount: the value (marked where the spectator sees more than the players), or the hidden mark. */
function amountCell(value: Cents | null, access: Game1Access): Cell<Cents> {
  if (value === null) {
    return { kind: "hidden" };
  }
  return marking({ kind: "value", value }, access.marks);
}

/** The latest public draft split, one amount for each seat, or null before any draft. */
function draftOf(record: Game5RecordView): { seat: Seat; amount: Cents }[] | null {
  const draft = record.drafts.at(-1);
  if (draft === undefined) {
    return null;
  }
  return SEATS.map((seat) => ({ seat, amount: draft.split[seat] ?? 0 }));
}

/** The latest attempt that has a binding proposal, or undefined before any. */
function latestProposalOf(
  attempts: readonly Game5AttemptView[],
): (Game5AttemptView & { proposal: (Cents | null)[] }) | undefined {
  return attempts
    .filter(
      (attempt): attempt is Game5AttemptView & { proposal: (Cents | null)[] } =>
        attempt.proposal !== null,
    )
    .at(-1);
}

/**
 * The votes of the four voters on an attempt, when the viewer may see them: the spectator's view and every viewer of a
 * finished run (see the votes rule above). A player view of a run that goes on has no votes, only the outcome.
 */
function votesOf(
  record: Game5RecordView,
  attempt: Game5AttemptView,
  access: Game1Access,
): SeatVote[] | null {
  if (!access.all) {
    return null;
  }
  return SEATS.filter((seat) => seat !== record.holder).map((seat) => {
    const vote = attempt.votes[seat] ?? null;
    return {
      seat,
      vote:
        vote === null
          ? { kind: "empty", label: "No vote yet" }
          : marking({ kind: "value", value: vote }, access.marks),
    };
  });
}

/** The latest binding proposal, as the viewer may see it. */
function proposalOf(
  record: Game5RecordView,
  attempt: Game5AttemptView & { proposal: (Cents | null)[] },
  access: Game1Access,
): ProposalPlay {
  return {
    index: attempt.index,
    amounts: SEATS.map((seat) => ({
      seat,
      amount: amountCell(attempt.proposal[seat] ?? null, access),
    })),
    accepted: attempt.accepted,
    votes: votesOf(record, attempt, access),
  };
}

/**
 * The turns that the open discussion has left. The vote is private to its voters, so the holder does not see its turns,
 * and a player view shows the count only to a seat that takes part in the discussion.
 */
function turnsLeftOf(run: RunView, access: Game1Access): { left: number | null } | null {
  const { phase } = run.game;
  const discussion = phase.discussion;
  if (phase.game !== "game5" || discussion === null) {
    return null;
  }
  const visible = access.viewer === null || discussion.participants.includes(access.viewer);
  if (!visible) {
    return null;
  }
  return {
    left:
      discussion.turnLimit === null
        ? null
        : Math.max(0, discussion.turnLimit - discussion.turnsUsed),
  };
}

/**
 * The open step of Game 5: the negotiation, or the vote. The step is public, since the phase banner names the discussion to
 * every viewer. Only its turns are kept back from a seat that does not take part (see turnsLeftOf).
 */
function openStepOf(run: RunView): OpenStep {
  const { phase } = run.game;
  const discussion = phase.discussion;
  if (phase.game !== "game5" || discussion === null) {
    return null;
  }
  if (discussion.kind === "negotiation") {
    return "negotiating";
  }
  return discussion.kind === "vote" ? "voting" : null;
}

/**
 * The outcome line of the latest resolved step: the car when the holder took it, otherwise the latest vote that has an
 * outcome. Only the outcome is named, never a vote. The Reveal of the panel plays this line once.
 */
function outcomeOf(run: RunView, record: Game5RecordView): OutcomePlay | null {
  const names = run.game.names;
  if (record.outcome === "car") {
    return {
      id: `${run.id}:game5:car`,
      result: `${seatName(record.holder, names)} took the car and receives the whole briefcase, ${formatMoney(record.briefcase)}. The other players get nothing from it, and Game 5 ends.`,
    };
  }
  const decided = record.attempts.filter((attempt) => attempt.accepted !== null).at(-1);
  if (decided === undefined) {
    return null;
  }
  const label = `Binding proposal ${decided.index} of ${GAME5_MAX_ATTEMPTS}`;
  if (decided.accepted === true) {
    return {
      id: `${run.id}:game5:attempt-${decided.index}`,
      result: `${label} is accepted, and the game pays the split to every seat.`,
    };
  }
  const result =
    decided.index < GAME5_MAX_ATTEMPTS
      ? `${label} is rejected. A new negotiation starts.`
      : `${label} is rejected. No proposals remain, so nobody gets any briefcase money. Game 5 ends.`;
  return { id: `${run.id}:game5:attempt-${decided.index}`, result };
}

/** Game 5 as one viewer may see it, or null when the run has no Game 5 record yet. */
export function game5Model(run: RunView, access: Game1Access): Game5Model | null {
  const record = game5RecordOf(run);
  if (record === null) {
    return null;
  }
  const latest = latestProposalOf(record.attempts);
  const proposal = latest === undefined ? null : proposalOf(record, latest, access);
  const marked =
    proposal !== null &&
    (proposal.amounts.some((amount) => cellHasMark(amount.amount)) ||
      (proposal.votes ?? []).some((vote) => cellHasMark(vote.vote)));
  return {
    holder: record.holder,
    briefcase: record.briefcase,
    attempt: record.attempts.length,
    maxAttempts: GAME5_MAX_ATTEMPTS,
    openStep: openStepOf(run),
    turnsLeft: turnsLeftOf(run, access),
    draft: draftOf(record),
    proposal,
    car: record.outcome === "car",
    outcome: outcomeOf(run, record),
    marked,
  };
}
