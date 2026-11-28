import { describe, expect, it } from "vitest";
import { accessOf } from "../game1/model.js";
import {
  ACCEPTED_RECORD,
  CAR_RECORD,
  DRAFT,
  HOLDER,
  LAST_REJECTED_RECORD,
  PROPOSAL_1,
  REJECTED_THEN_NEGOTIATING_RECORD,
  VOTE_OPEN_RECORD,
  game5Run,
  holderRecord,
  negotiationPhase,
  votePhase,
  voterRecord,
} from "./__fixtures__/ultimatum.js";
import { game5Model } from "./model.js";

/** The model of a run for its viewer. The run must have a Game 5 record. */
function modelOf(run: ReturnType<typeof game5Run>) {
  const model = game5Model(run, accessOf(run));
  if (model === null) {
    throw new Error("The run has no Game 5 model.");
  }
  return model;
}

describe("game5Model: the spectator", () => {
  it("has no model before the Game 5 record exists", () => {
    const run = game5Run(null);
    expect(game5Model(run, accessOf(run))).toBeNull();
  });

  it("marks every amount of the proposal, since the players may not see them", () => {
    const model = modelOf(game5Run(VOTE_OPEN_RECORD));
    expect(model.proposal?.amounts.map((item) => item.amount)).toEqual(
      PROPOSAL_1.map((value) => ({ kind: "value", value, marked: true })),
    );
    expect(model.marked).toBe(true);
  });

  it("shows every vote, marked, and names the vote as not yet cast where it is missing", () => {
    const model = modelOf(game5Run(VOTE_OPEN_RECORD));
    // The four voters, in seat order, without the holder.
    expect(model.proposal?.votes?.map((item) => item.seat)).toEqual([0, 1, 3, 4]);
    expect(model.proposal?.votes?.map((item) => item.vote)).toEqual([
      { kind: "value", value: true, marked: true },
      { kind: "value", value: false, marked: true },
      { kind: "value", value: true, marked: true },
      { kind: "empty", label: "No vote yet" },
    ]);
  });

  it("shows the turns left of the open vote, and the attempt", () => {
    const model = modelOf(game5Run(VOTE_OPEN_RECORD, { phase: votePhase(2, 10) }));
    expect(model.turnsLeft).toEqual({ left: 8 });
    expect(model.attempt).toBe(1);
    expect(model.maxAttempts).toBe(3);
    expect(model.openStep).toBe("voting");
  });

  it("shows the turns left as no limit when the discussion has no limit", () => {
    const model = modelOf(game5Run(VOTE_OPEN_RECORD, { phase: votePhase(2, null) }));
    expect(model.turnsLeft).toEqual({ left: null });
  });
});

describe("game5Model: the holder", () => {
  it("sees every amount of the proposal, unmarked, and no vote", () => {
    const run = game5Run(holderRecord(VOTE_OPEN_RECORD), {
      view: { kind: "player", seat: HOLDER },
    });
    const model = modelOf(run);
    expect(model.proposal?.amounts.map((item) => item.amount)).toEqual(
      PROPOSAL_1.map((value) => ({ kind: "value", value })),
    );
    expect(model.proposal?.votes).toBeNull();
    expect(model.marked).toBe(false);
  });

  it("sees no turns left of the vote, which it does not take part in", () => {
    const run = game5Run(holderRecord(VOTE_OPEN_RECORD), {
      view: { kind: "player", seat: HOLDER },
      phase: votePhase(2, 10),
    });
    expect(modelOf(run).turnsLeft).toBeNull();
  });

  it("sees the turns left of its own negotiation", () => {
    const run = game5Run(holderRecord(REJECTED_THEN_NEGOTIATING_RECORD), {
      view: { kind: "player", seat: HOLDER },
      phase: negotiationPhase(3, 15),
    });
    const model = modelOf(run);
    expect(model.turnsLeft).toEqual({ left: 12 });
    expect(model.openStep).toBe("negotiating");
  });
});

describe("game5Model: a voter", () => {
  it("sees only its own amount, and the hidden mark for the rest", () => {
    const run = game5Run(voterRecord(VOTE_OPEN_RECORD, 0), {
      view: { kind: "player", seat: 0 },
    });
    const model = modelOf(run);
    expect(model.proposal?.amounts.map((item) => item.amount)).toEqual([
      { kind: "value", value: PROPOSAL_1[0] },
      { kind: "hidden" },
      { kind: "hidden" },
      { kind: "hidden" },
      { kind: "hidden" },
    ]);
    expect(model.marked).toBe(true);
  });

  it("sees no votes while the run goes on, only the outcome", () => {
    const run = game5Run(voterRecord(VOTE_OPEN_RECORD, 0), {
      view: { kind: "player", seat: 0 },
    });
    expect(modelOf(run).proposal?.votes).toBeNull();
    expect(modelOf(run).proposal?.accepted).toBeNull();
  });

  it("sees its own turns left in the vote", () => {
    const run = game5Run(voterRecord(VOTE_OPEN_RECORD, 0), {
      view: { kind: "player", seat: 0 },
      phase: votePhase(2, 10),
    });
    expect(modelOf(run).turnsLeft).toEqual({ left: 8 });
  });
});

describe("game5Model: a finished run", () => {
  it("shows every vote to every viewer, without a mark", () => {
    const run = game5Run(VOTE_OPEN_RECORD, {
      view: { kind: "player", seat: 0 },
      finished: true,
    });
    const model = modelOf(run);
    expect(model.marked).toBe(false);
    expect(model.proposal?.votes?.map((item) => item.vote)).toEqual([
      { kind: "value", value: true },
      { kind: "value", value: false },
      { kind: "value", value: true },
      { kind: "empty", label: "No vote yet" },
    ]);
  });
});

describe("game5Model: the draft split", () => {
  it("is public, so every viewer sees every amount, without a mark", () => {
    const player = game5Run(voterRecord(VOTE_OPEN_RECORD, 1), {
      view: { kind: "player", seat: 1 },
    });
    const draft = modelOf(player).draft;
    expect(draft?.map((item) => item.amount)).toEqual(DRAFT);
    expect(draft?.reduce((sum, item) => sum + item.amount, 0)).toBe(500000);
  });

  it("is null before any draft", () => {
    const run = game5Run({ ...VOTE_OPEN_RECORD, drafts: [] });
    expect(modelOf(run).draft).toBeNull();
  });
});

describe("game5Model: the outcome", () => {
  it("has no outcome while the vote is open", () => {
    expect(modelOf(game5Run(VOTE_OPEN_RECORD)).outcome).toBeNull();
  });

  it("names the car, when the holder took it", () => {
    const model = modelOf(game5Run(CAR_RECORD, { phase: votePhase() }));
    expect(model.outcome?.id).toBe("fixture-run:game5:car");
    expect(model.car).toBe(true);
    expect(model.proposal).toBeNull();
    expect(model.outcome?.result).toContain("Cid took the car");
    expect(model.outcome?.result).toContain("$5,000.00");
    expect(model.outcome?.result).toContain("Game 5 ends");
  });

  it("names an accepted proposal, without any vote", () => {
    const model = modelOf(game5Run(ACCEPTED_RECORD));
    expect(model.outcome?.id).toBe("fixture-run:game5:attempt-1");
    expect(model.outcome?.result).toBe(
      "Binding proposal 1 of 3 is accepted, and the game pays the split to every seat.",
    );
  });

  it("names the last rejection, with the end of Game 5 and nobody paid", () => {
    const model = modelOf(game5Run(LAST_REJECTED_RECORD));
    expect(model.outcome?.result).toBe(
      "Binding proposal 3 of 3 is rejected. No proposals remain, so nobody gets any briefcase money. Game 5 ends.",
    );
    expect(model.proposal?.index).toBe(3);
  });

  it("names a rejection that starts a new negotiation", () => {
    const model = modelOf(game5Run(REJECTED_THEN_NEGOTIATING_RECORD));
    expect(model.outcome?.result).toBe(
      "Binding proposal 1 of 3 is rejected. A new negotiation starts.",
    );
    expect(model.attempt).toBe(2);
    expect(model.proposal?.index).toBe(1);
    expect(model.proposal?.accepted).toBe(false);
  });
});
