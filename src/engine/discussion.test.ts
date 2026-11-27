import { describe, expect, it } from "vitest";
import {
  closeDiscussion,
  createDiscussion,
  currentSpeaker,
  finishSeat,
  isClosed,
  recordTurn,
} from "./discussion.js";
import type { Seat } from "./seats.js";
import type { DiscussionKind, DiscussionState } from "./types.js";

const ALL: Seat[] = [0, 1, 2, 3, 4];

/** Runs a list of turns of [seat, finishesNow] and returns the state after each turn. */
function play(start: DiscussionState, turns: [Seat, boolean][]): DiscussionState {
  return turns.reduce((d, [seat, finishes]) => recordTurn(d, seat, finishes), start);
}

/** Lists the speakers of the next `count` turns, each one finishing or not as given. */
function speakersOf(
  start: DiscussionState,
  count: number,
  finishes: boolean,
): { speakers: Seat[]; end: DiscussionState } {
  const speakers: Seat[] = [];
  let d = start;
  for (let i = 0; i < count; i++) {
    const seat = currentSpeaker(d);
    if (seat === null) {
      break;
    }
    speakers.push(seat);
    d = recordTurn(d, seat, finishes);
  }
  return { speakers, end: d };
}

describe("createDiscussion", () => {
  it.each<[DiscussionKind, Seat[], Seat[], number | null, boolean]>([
    ["pre-choice", ALL, ALL, 5, false],
    ["pre-choice", ALL, ALL, 0, true],
    ["post-round", ALL, [], 0, false],
    ["post-round", ALL, [], null, false],
    ["negotiation", ALL, [2], 4, false],
    ["negotiation", ALL, [2], 0, true],
    ["vote", ALL, ALL, 0, true],
    ["market", ALL, [], 0, false],
    ["final", ALL, [], 3, false],
  ])(
    "starts %s with deciders %j and limit %s; forced is %s",
    (kind, participants, deciders, limit, forced) => {
      const d = createDiscussion(kind, participants, deciders, limit);
      expect(d).toEqual({
        kind,
        participants,
        deciders,
        finished: [],
        turnsUsed: 0,
        turnLimit: limit,
        cursor: 0,
        forced,
      });
    },
  );

  it("copies its inputs so later changes to the arrays do not reach the state", () => {
    const participants: Seat[] = [0, 1, 2];
    const deciders: Seat[] = [1];
    const d = createDiscussion("negotiation", participants, deciders, 3);
    participants.push(3);
    deciders.push(0);
    expect(d.participants).toEqual([0, 1, 2]);
    expect(d.deciders).toEqual([1]);
  });

  it.each<[string, number[], number[], number | null]>([
    ["a seat listed twice", [0, 1, 1], [], null],
    ["a seat outside 0 to 4", [0, 5], [], null],
    ["a decider who is not a participant", [0, 1], [2], null],
    ["a decider listed twice", [0, 1], [1, 1], null],
    ["a negative limit", [0, 1], [], -1],
    ["a fractional limit", [0, 1], [], 1.5],
    ["a NaN limit", [0, 1], [], NaN],
  ])("rejects %s", (_label, participants, deciders, limit) => {
    // The cases are not valid seats or limits on purpose, so they are cast for the call.
    const call = () =>
      createDiscussion("pre-choice", participants as Seat[], deciders as Seat[], limit);
    expect(call).toThrow(RangeError);
  });
});

describe("pre-choice discussion", () => {
  it("speaks in seat order and becomes forced once the limit is reached with nobody submitting", () => {
    const start = createDiscussion("pre-choice", ALL, ALL, 5);
    const { speakers, end } = speakersOf(start, 5, false);
    expect(speakers).toEqual([0, 1, 2, 3, 4]);
    expect(end.forced).toBe(true);
    expect(end.turnsUsed).toBe(5);
    expect(isClosed(end)).toBe(false);

    const forced = speakersOf(end, 5, true);
    expect(forced.speakers).toEqual([0, 1, 2, 3, 4]);
    expect(isClosed(forced.end)).toBe(true);
    expect(forced.end.turnsUsed).toBe(5);
  });

  it("skips a seat that submitted, and keeps turnsUsed at 7 during forced turns", () => {
    // Seat 2 submits on its first turn (the third turn), so it is skipped afterwards.
    const turns: [Seat, boolean][] = [
      [0, false],
      [1, false],
      [2, true],
      [3, false],
      [4, false],
      [0, false],
      [1, false],
    ];
    let d = createDiscussion("pre-choice", ALL, ALL, 7);
    const speakers: (Seat | null)[] = [];
    for (const [seat, finishes] of turns) {
      speakers.push(currentSpeaker(d));
      d = recordTurn(d, seat, finishes);
    }
    expect(speakers).toEqual([0, 1, 2, 3, 4, 0, 1]);
    expect(d.turnsUsed).toBe(7);
    expect(d.forced).toBe(true);

    const forced = speakersOf(d, 4, true);
    expect(forced.speakers).toEqual([0, 1, 3, 4]);
    expect(forced.end.turnsUsed).toBe(7);
    expect(isClosed(forced.end)).toBe(true);
  });

  it("never becomes forced with an unlimited limit", () => {
    const { speakers, end } = speakersOf(createDiscussion("pre-choice", ALL, ALL, null), 12, false);
    expect(speakers).toEqual([0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1]);
    expect(end.forced).toBe(false);
    expect(isClosed(end)).toBe(false);
  });

  it("makes the first speaker forced at once when the limit is 0", () => {
    const d = createDiscussion("pre-choice", ALL, ALL, 0);
    expect(d.forced).toBe(true);
    expect(currentSpeaker(d)).toBe(0);
  });
});

describe("post-round discussion", () => {
  it("closes after its limit of turns", () => {
    const start = createDiscussion("post-round", ALL, [], 3);
    const end = play(start, [
      [0, false],
      [1, false],
      [2, false],
    ]);
    expect(isClosed(end)).toBe(true);
    expect(currentSpeaker(end)).toBeNull();
    expect(end.forced).toBe(false);
  });

  it("with unlimited turns closes only when all five have declared done", () => {
    const start = createDiscussion("post-round", ALL, [], null);
    const almost = play(start, [
      [0, true],
      [1, true],
      [2, true],
      [3, true],
      [4, false],
    ]);
    expect(isClosed(almost)).toBe(false);
    expect(currentSpeaker(almost)).toBe(4);

    const done = recordTurn(almost, 4, true);
    expect(isClosed(done)).toBe(true);
    expect(currentSpeaker(done)).toBeNull();
  });

  it("is closed at once when the limit is 0", () => {
    const d = createDiscussion("post-round", ALL, [], 0);
    expect(isClosed(d)).toBe(true);
    expect(currentSpeaker(d)).toBeNull();
  });
});

describe("negotiation discussion", () => {
  it("forces only the holder once the limit is reached without a decision", () => {
    const start = createDiscussion("negotiation", ALL, [2], 4);
    const { speakers, end } = speakersOf(start, 4, false);
    expect(speakers).toEqual([0, 1, 2, 3]);
    expect(end.forced).toBe(true);
    expect(isClosed(end)).toBe(false);

    const forced = speakersOf(end, 3, false);
    expect(forced.speakers).toEqual([2, 2, 2]);
  });

  it("is closed by closeDiscussion, which marks the holder finished", () => {
    const start = createDiscussion("negotiation", ALL, [2], 4);
    const end = play(start, [
      [0, false],
      [1, false],
      [2, false],
      [3, false],
    ]);
    expect(isClosed(end)).toBe(false);
    const closed = closeDiscussion(end);
    expect(isClosed(closed)).toBe(true);
    expect(currentSpeaker(closed)).toBeNull();
  });

  it("closes as soon as the holder finishes during a normal turn", () => {
    const start = createDiscussion("negotiation", ALL, [2], null);
    const end = play(start, [
      [0, false],
      [1, false],
      [2, true],
    ]);
    expect(isClosed(end)).toBe(true);
  });
});

describe("speaker selection", () => {
  it("walks a cyclic order that does not start at seat 0", () => {
    const start = createDiscussion("post-round", [1, 3, 4], [], null);
    const { speakers } = speakersOf(start, 4, false);
    expect(speakers).toEqual([1, 3, 4, 1]);
  });

  it("skips a finished seat that the cursor reaches", () => {
    const start = finishSeat(createDiscussion("post-round", ALL, [], null), 3);
    const end = play(start, [
      [0, false],
      [1, false],
      [2, false],
    ]);
    // The cursor is now at seat 3, which is finished, so the next speaker is seat 4.
    expect(end.cursor).toBe(3);
    expect(currentSpeaker(end)).toBe(4);
  });

  it.each<[string, DiscussionState, Seat | null]>([
    ["an open discussion", createDiscussion("market", ALL, [], null), 0],
    ["an empty participant list", createDiscussion("market", [], [], null), null],
    ["a closed discussion", createDiscussion("post-round", ALL, [], 0), null],
  ])("finds the speaker for %s", (_label, d, expected) => {
    expect(currentSpeaker(d)).toBe(expected);
  });

  it("keeps the same forced decider when a forced turn does not finish", () => {
    const start = createDiscussion("negotiation", ALL, [2], 0);
    const end = recordTurn(start, 2, false);
    expect(end.forced).toBe(true);
    expect(end.turnsUsed).toBe(0);
    expect(currentSpeaker(end)).toBe(2);
  });
});

describe("recordTurn", () => {
  it("throws when the seat is not the current speaker", () => {
    const d = createDiscussion("pre-choice", ALL, ALL, 5);
    expect(() => recordTurn(d, 1, false)).toThrow(RangeError);
  });

  it("throws on a closed discussion", () => {
    const d = createDiscussion("post-round", ALL, [], 0);
    expect(() => recordTurn(d, 0, false)).toThrow(RangeError);
  });

  it("throws when a forced turn is taken by a seat that is not an unfinished decider", () => {
    const start = createDiscussion("negotiation", ALL, [2], 1);
    const forced = recordTurn(start, 0, false);
    expect(forced.forced).toBe(true);
    expect(() => recordTurn(forced, 0, false)).toThrow(RangeError);
  });

  it("records a finishing turn once in finished", () => {
    const d = createDiscussion("post-round", ALL, [], null);
    const once = recordTurn(d, 0, true);
    expect(once.finished).toEqual([0]);
    expect(once.cursor).toBe(1);
  });
});

describe("finishSeat", () => {
  it("marks a participant finished without using a turn", () => {
    const d = createDiscussion("post-round", ALL, [], null);
    const done = finishSeat(d, 3);
    expect(done.finished).toEqual([3]);
    expect(done.turnsUsed).toBe(0);
    expect(currentSpeaker(done)).toBe(0);
  });

  it("does nothing new when the seat is already finished", () => {
    const d = finishSeat(createDiscussion("post-round", ALL, [], null), 3);
    expect(finishSeat(d, 3).finished).toEqual([3]);
  });

  it("throws for a seat that is not a participant", () => {
    const d = createDiscussion("negotiation", [0, 1], [1], null);
    expect(() => finishSeat(d, 4)).toThrow(RangeError);
  });
});

describe("closeDiscussion", () => {
  it("marks every decider finished and no one else", () => {
    const d = createDiscussion("pre-choice", [0, 1, 2], [0, 1, 2], 5);
    const closed = closeDiscussion(finishSeat(d, 1));
    expect(closed.finished).toEqual([1, 0, 2]);
    expect(isClosed(closed)).toBe(true);
  });

  it("leaves a discussion without deciders unchanged", () => {
    const d = finishSeat(createDiscussion("market", ALL, [], 3), 2);
    expect(closeDiscussion(d)).toEqual(d);
    expect(isClosed(d)).toBe(false);
  });
});

describe("purity", () => {
  it("never mutates its input", () => {
    const start = createDiscussion("pre-choice", ALL, ALL, 2);
    const before = JSON.stringify(start);
    const afterTurn = recordTurn(start, 0, true);
    const afterFinish = finishSeat(start, 3);
    const afterClose = closeDiscussion(start);
    expect(JSON.stringify(start)).toBe(before);
    expect(afterTurn).not.toBe(start);
    expect(afterFinish).not.toBe(start);
    expect(afterClose).not.toBe(start);
  });
});
