/**
 * Game 5 projections for the panel tests, as the spectator, the holder (Seat 3) and a voter (Seat 1) see them (see
 * engine/view.ts). The briefcase is $5,000, and the holder is Seat 3. The values are written out by hand, so the tests
 * check the panel against what the view promises.
 *
 * - VOTE_OPEN: attempt 1 is a binding proposal with a vote open. Seats 1, 2 and 4 have voted, and Seat 5 has not yet.
 * - CAR: the holder took the car at once, in attempt 1, and Game 5 ended.
 * - LAST_REJECTED: the third proposal failed, so nobody gets the briefcase money.
 */

import type { Cents } from "../../../../engine/money.js";
import type { Seat } from "../../../../engine/seats.js";
import type { DiscussionState, Phase } from "../../../../engine/types.js";
import type { Game5AttemptView, Game5RecordView } from "../../../../engine/view.js";
import type { RunView } from "../../../../run/projection.js";
import { discussion, runOf } from "../../__fixtures__/runView.js";

/** The holder: Seat 3, which is index 2. */
export const HOLDER: Seat = 2;

/**
 * The split of the briefcase in attempt 1: the holder keeps $2,000 and the others get $1,000, $1,000, $500 and $500. It adds
 * up to $5,000.
 */
export const PROPOSAL_1: Cents[] = [100000, 100000, 200000, 50000, 50000];
/** The public draft that the holder posted before proposal 1. It adds up to $5,000 too. */
export const DRAFT: Cents[] = [150000, 100000, 150000, 50000, 50000];
/** The split of attempt 2, which the holder proposes after attempt 1 failed. It adds up to $5,000. */
export const PROPOSAL_2: Cents[] = [0, 250000, 250000, 0, 0];
/** The split of attempt 3, the last one. It adds up to $5,000. */
export const PROPOSAL_3: Cents[] = [0, 0, 500000, 0, 0];

/** A record of Game 5 with one attempt in progress, given as the spectator sees it. */
function baseRecord(attempts: Game5AttemptView[]): Game5RecordView {
  return {
    holder: HOLDER,
    briefcase: 500000,
    attempts,
    drafts: [{ split: DRAFT, logId: 40 }],
    outcome: null,
  };
}

/** Attempt 1 with a vote open: Seats 1, 2 and 4 have voted, Seat 5 has not. The holder's vote is null. */
export const ATTEMPT_OPEN: Game5AttemptView = {
  index: 1,
  proposal: PROPOSAL_1,
  votes: [true, false, null, true, null],
  accepted: null,
};

/** The spectator's record while the vote is open. */
export const VOTE_OPEN_RECORD: Game5RecordView = baseRecord([ATTEMPT_OPEN]);

/** The holder took the car at once, in attempt 1, so there is no proposal and Game 5 ended. */
export const CAR_RECORD: Game5RecordView = {
  ...baseRecord([
    { index: 1, proposal: null, votes: [null, null, null, null, null], accepted: null },
  ]),
  outcome: "car",
};

/** Attempt 1 was accepted: every voter but Seat 3 voted accept, and the game pays the split. */
export const ACCEPTED_RECORD: Game5RecordView = {
  ...baseRecord([
    { index: 1, proposal: PROPOSAL_1, votes: [true, true, null, true, true], accepted: true },
  ]),
  outcome: "accepted",
};

/** The third proposal failed, so nobody gets any briefcase money and Game 5 ends. */
export const LAST_REJECTED_RECORD: Game5RecordView = {
  ...baseRecord([
    { index: 1, proposal: PROPOSAL_1, votes: [true, false, null, false, false], accepted: false },
    { index: 2, proposal: PROPOSAL_2, votes: [false, true, null, false, false], accepted: false },
    { index: 3, proposal: PROPOSAL_3, votes: [false, false, null, true, false], accepted: false },
  ]),
  outcome: "rejected",
};

/** Attempt 1 failed and attempt 2 is in negotiation, with no proposal yet. */
export const REJECTED_THEN_NEGOTIATING_RECORD: Game5RecordView = {
  ...baseRecord([
    { index: 1, proposal: PROPOSAL_1, votes: [true, false, null, false, true], accepted: false },
    { index: 2, proposal: null, votes: [null, null, null, null, null], accepted: null },
  ]),
};

/** The holder's record: the whole split, and no vote (the holder does not vote, and the votes are not shown to it). */
export function holderRecord(record: Game5RecordView): Game5RecordView {
  return {
    ...record,
    attempts: record.attempts.map((attempt) => ({
      ...attempt,
      proposal: attempt.proposal === null ? null : [...attempt.proposal],
      votes: attempt.votes.map(() => null),
    })),
  };
}

/** Seat 1's record while the vote is open: its own amount only, and no votes but its own. */
export function voterRecord(record: Game5RecordView, seat: Seat): Game5RecordView {
  return {
    ...record,
    attempts: record.attempts.map((attempt) => ({
      ...attempt,
      proposal:
        attempt.proposal === null
          ? null
          : attempt.proposal.map((amount, index) => (index === seat ? amount : null)),
      votes: attempt.votes.map((vote, index) => (index === seat ? vote : null)),
    })),
  };
}

/** The phase of a Game 5 vote: the four voters are the participants, and the holder is not. */
export function votePhase(turnsUsed = 2, turnLimit: number | null = 10): Phase {
  const state: DiscussionState = discussion({
    kind: "vote",
    participants: [0, 1, 3, 4],
    deciders: [0, 1, 3, 4],
    finished: [],
    turnsUsed,
    turnLimit,
    cursor: 0,
  });
  return { game: "game5", round: null, discussion: state };
}

/** The phase of a Game 5 negotiation of the holder, with its discussion open. */
export function negotiationPhase(turnsUsed = 3, turnLimit: number | null = 15): Phase {
  const state: DiscussionState = discussion({
    kind: "negotiation",
    participants: [0, 1, 2, 3, 4],
    deciders: [HOLDER],
    finished: [],
    turnsUsed,
    turnLimit,
    cursor: 0,
  });
  return { game: "game5", round: null, discussion: state };
}

/** A run of Game 5 with the given record. The run is otherwise the default projection (Game 1 at round 1). */
export function game5Run(
  record: Game5RecordView | null,
  options: {
    view?: RunView["view"];
    phase?: Phase;
    finished?: boolean;
  } = {},
): RunView {
  const base = runOf({
    status: "running",
    view: options.view ?? { kind: "spectator" },
    phase: options.phase ?? votePhase(),
    finished: options.finished ?? false,
    briefcaseHolder: HOLDER,
    briefcase: 500000,
  });
  return {
    ...base,
    game: {
      ...base.game,
      games: { ...base.game.games, game5: record },
    },
  };
}
