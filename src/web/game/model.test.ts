import { describe, expect, it } from "vitest";
import type { DiscussionKind } from "../../engine/types.js";
import type { RunView } from "../../run/projection.js";
import { engineRequest } from "./__fixtures__/engineRequests.js";
import {
  NAMES,
  discussion,
  entry,
  humanPlayer,
  llmPlayer,
  mockPlayer,
  runOf,
  turn,
} from "./__fixtures__/runView.js";
import {
  GAME_ORDER,
  announcementOf,
  announcementsAfter,
  briefcaseHolder,
  chatItems,
  discussionLabel,
  formatElapsed,
  gamesOfTab,
  hasStarted,
  phaseTitle,
  isWaitingForPerson,
  outsideDiscussionOf,
  personRequestOf,
  playerTypeLabel,
  seatStatus,
  splitFirstSentence,
} from "./model.js";

describe("gamesOfTab", () => {
  it("gives each game tab its phases, with the market in Game 4 and the final results in Game 5", () => {
    expect(gamesOfTab("game1")).toEqual(["game1"]);
    expect(gamesOfTab("game4")).toEqual(["game4", "market"]);
    expect(gamesOfTab("game5")).toEqual(["game5", "final"]);
  });

  it("lists every phase once, in the game order", () => {
    const all = (["game1", "game2", "game3", "game4", "game5"] as const).flatMap(gamesOfTab);
    expect(all).toEqual(GAME_ORDER);
  });
});

describe("hasStarted", () => {
  it("says no game has started in a run that is not started", () => {
    expect(hasStarted(runOf({ status: "idle" }), "game1")).toBe(false);
  });

  it("says a game has started when the run has reached its phase, and not before", () => {
    const run = runOf({ phase: { game: "game2", round: 1, discussion: null } });
    expect(hasStarted(run, "game1")).toBe(true);
    expect(hasStarted(run, "game2")).toBe(true);
    expect(hasStarted(run, "game3")).toBe(false);
  });

  it("counts the market as started with Game 4", () => {
    const run = runOf({ phase: { game: "market", round: null, discussion: null } });
    expect(hasStarted(run, "game4")).toBe(true);
    expect(hasStarted(run, "game5")).toBe(false);
  });

  it("counts every game as started once the run has finished", () => {
    const run = runOf({
      status: "finished",
      finished: true,
      phase: { game: "final", round: null, discussion: null },
    });
    expect(hasStarted(run, "game1")).toBe(true);
    expect(hasStarted(run, "game5")).toBe(true);
  });
});

describe("seatStatus", () => {
  it("shows an error for the seat that the error names", () => {
    const run = runOf({
      status: "error",
      activeSeat: 1,
      error: { kind: "invalid-reply", seat: 1, message: "bad", at: "2026-01-31T15:00:00.000Z" },
    });
    expect(seatStatus(run, 1)).toBe("error");
    expect(seatStatus(run, 0)).toBe("idle");
  });

  it("shows a seat that waits for a person as waiting, and one that a model is asked as thinking", () => {
    const humanRun = runOf({ status: "waiting-human", activeSeat: 3 });
    expect(seatStatus(humanRun, 3)).toBe("waiting-human");
    const modelRun = runOf({ status: "running", activeSeat: 0 });
    expect(seatStatus(modelRun, 0)).toBe("thinking");
  });

  it("shows the asked seat as idle when the run is paused", () => {
    expect(seatStatus(runOf({ status: "paused", activeSeat: 0 }), 0)).toBe("idle");
  });

  it("shows a person as waiting only while the run waits for one, and as a model is shown otherwise", () => {
    // Seat 4 is the human of the default fixture players.
    for (const status of ["paused", "stopped", "running"] as const) {
      const run = runOf({ status, activeSeat: 3 });
      expect(isWaitingForPerson(run, 3)).toBe(false);
      expect(seatStatus(run, 3)).toBe(status === "running" ? "thinking" : "idle");
    }
    const errorRun = runOf({
      status: "error",
      activeSeat: 3,
      error: { kind: "internal", seat: 1, message: "Save failed.", at: "2026-01-31T15:00:00.000Z" },
    });
    expect(seatStatus(errorRun, 3)).toBe("idle");
    expect(seatStatus(errorRun, 1)).toBe("error");
    expect(isWaitingForPerson(runOf({ status: "waiting-human", activeSeat: 3 }), 3)).toBe(true);
  });

  it("does not count a model seat as waiting for a person, even when the run waits for one", () => {
    const run = runOf({ status: "waiting-human", activeSeat: 0 });
    expect(isWaitingForPerson(run, 0)).toBe(false);
    expect(seatStatus(run, 0)).toBe("idle");
  });

  it("shows a seat that submitted in this round as submitted, and a seat that only finished as done", () => {
    const run = runOf({
      phase: {
        game: "game1",
        round: 2,
        discussion: discussion({ finished: [0, 1], turnsUsed: 2, cursor: 2 }),
      },
      log: [
        entry(10, "game1", { type: "submitted", seat: 0 }, { round: 2 }),
        entry(11, "game1", { type: "done", seat: 1 }, { round: 2 }),
      ],
    });
    expect(seatStatus(run, 0)).toBe("submitted");
    expect(seatStatus(run, 1)).toBe("done");
    expect(seatStatus(run, 2)).toBe("idle");
  });

  it("does not count a submission from an earlier round", () => {
    const run = runOf({
      phase: { game: "game1", round: 2, discussion: discussion({ finished: [0] }) },
      log: [entry(10, "game1", { type: "submitted", seat: 0 }, { round: 1 })],
    });
    expect(seatStatus(run, 0)).toBe("done");
  });

  it("shows every seat as done once the run has finished", () => {
    const run = runOf({
      status: "finished",
      finished: true,
      phase: { game: "final", round: null, discussion: null },
    });
    expect(seatStatus(run, 4)).toBe("done");
  });

  it("shows a seat as idle when no discussion is open", () => {
    const run = runOf({ phase: { game: "game2", round: 1, discussion: null } });
    expect(seatStatus(run, 2)).toBe("idle");
  });
});

/**
 * A Game 5 vote, with Seats 1, 2, 4 and 5 as the voters and Seat 3 as the holder outside the vote. Seat 1 has voted,
 * and Seat 2 is the one who is thinking.
 */
function voteRun(view: RunView["view"]): RunView {
  return runOf({
    view,
    status: "running",
    activeSeat: 1,
    phase: {
      game: "game5",
      round: null,
      discussion: discussion({
        kind: "vote",
        participants: [0, 1, 3, 4],
        deciders: [0, 1, 3, 4],
        finished: [0],
        turnsUsed: 2,
        turnLimit: 10,
      }),
    },
    log: [entry(0, "game5", { type: "submitted", seat: 0 }, { round: null })],
  });
}

describe("outsideDiscussionOf", () => {
  it("names the open discussion to a seat that does not take part in it", () => {
    const run = voteRun({ kind: "player", seat: 2 });
    expect(outsideDiscussionOf(run)?.kind).toBe("vote");
  });

  it("names nothing to a participant, to the spectator, when no discussion is open, or once the run has finished", () => {
    expect(outsideDiscussionOf(voteRun({ kind: "player", seat: 0 }))).toBeNull();
    expect(outsideDiscussionOf(voteRun({ kind: "spectator" }))).toBeNull();
    const noDiscussion = runOf({
      view: { kind: "player", seat: 2 },
      phase: { game: "game2", round: 1, discussion: null },
    });
    expect(outsideDiscussionOf(noDiscussion)).toBeNull();
    const finished = runOf({
      view: { kind: "player", seat: 2 },
      finished: true,
      status: "finished",
      phase: { game: "final", round: null, discussion: discussion({ participants: [0, 1] }) },
    });
    expect(outsideDiscussionOf(finished)).toBeNull();
  });
});

describe("seatStatus outside a discussion", () => {
  it("shows each voter as voting to the holder, with no thinking, submitted or done word", () => {
    const run = voteRun({ kind: "player", seat: 2 });
    expect(seatStatus(run, 0)).toBe("voting");
    expect(seatStatus(run, 1)).toBe("voting");
    expect(seatStatus(run, 3)).toBe("voting");
    // The holder is not a voter, so its own status is its own: it is not asked, and it has no turn in the vote.
    expect(seatStatus(run, 2)).toBe("idle");
  });

  it("shows the voters' statuses as they are to a voter and to the spectator", () => {
    expect(seatStatus(voteRun({ kind: "player", seat: 0 }), 0)).toBe("submitted");
    expect(seatStatus(voteRun({ kind: "player", seat: 0 }), 1)).toBe("thinking");
    expect(seatStatus(voteRun({ kind: "spectator" }), 1)).toBe("thinking");
  });

  it("keeps a seat's error, which the projection shows to every viewer", () => {
    const run = runOf({
      view: { kind: "player", seat: 2 },
      status: "error",
      error: { kind: "invalid-reply", seat: 1, message: "hidden", at: "2026-01-31T15:00:00.000Z" },
      phase: {
        game: "game5",
        round: null,
        discussion: discussion({
          kind: "vote",
          participants: [0, 1, 3, 4],
          deciders: [0, 1, 3, 4],
        }),
      },
    });
    expect(seatStatus(run, 1)).toBe("error");
  });
});

describe("chatItems", () => {
  it("keeps the entries of the given games, in log order", () => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "gm", text: "one", tag: "rules" }),
        entry(1, "game2", { type: "gm", text: "two", tag: "rules" }),
        entry(2, "game1", { type: "done", seat: 0 }),
      ],
    });
    const items = chatItems(run, ["game1"]);
    expect(items.map((item) => item.key)).toEqual(["entry-0", "entry-2"]);
  });

  it("attaches attempts to the first shown output by the turn seat", () => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "message", seat: 2, text: "Let me see." }),
        entry(1, "game1", { type: "submitted", seat: 2 }),
      ],
      turns: [
        turn({ index: 0, seat: 2, game: "game1", cursor: 0, reasoning: ["Weighing the odds."] }),
      ],
    });
    expect(chatItems(run, ["game1"])).toMatchObject([
      {
        key: "entry-0",
        reasoning: [
          {
            key: "reasoning-0-0",
            seat: 2,
            attemptNumber: 1,
            text: "Weighing the odds.",
            rejected: false,
          },
        ],
      },
      { key: "entry-1", reasoning: [] },
    ]);
  });

  it("uses the transfer sender, and skips out-of-span and unshown entries", () => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "done", seat: 2 }),
        entry(1, "game2", { type: "done", seat: 2 }),
        entry(2, "game1", { type: "money", from: "game", to: 2, amount: 100, reason: "prize" }),
        entry(3, "game1", { type: "message", seat: 1, text: "Another seat" }),
        entry(4, "game1", { type: "money", from: 2, to: 1, amount: 100, reason: "gift" }),
        entry(5, "game1", { type: "medals", from: 2, to: 1, count: 1, reason: "gift" }),
      ],
      turns: [
        turn({
          index: 0,
          seat: 2,
          game: "game1",
          cursor: 1,
          reasoning: ["Retry", "Gift"],
          failures: ["invalid"],
        }),
        turn({ index: 1, seat: 2, game: "game1", cursor: 5, reasoning: [null, "Medals"] }),
      ],
    });
    expect(chatItems(run, ["game1"])).toMatchObject([
      { key: "entry-0", reasoning: [] },
      { key: "entry-2", reasoning: [] },
      { key: "entry-3", reasoning: [] },
      {
        key: "entry-4",
        reasoning: [
          { attemptNumber: 1, text: "Retry", rejected: true },
          { attemptNumber: 2, text: "Gift", rejected: false },
        ],
      },
      { key: "entry-5", reasoning: [{ attemptNumber: 2, text: "Medals", rejected: false }] },
    ]);
  });

  it("keeps standalone reasoning at the end of its span when no entry has the turn's actor", () => {
    const run = runOf({
      log: [
        entry(0, "game1", { type: "gm", text: "Round 1.", tag: "phase" }),
        entry(1, "game1", { type: "done", seat: 2 }),
      ],
      turns: [
        turn({ index: 0, seat: 2, game: "game1", cursor: 0, reasoning: ["Hmm."] }),
        turn({ index: 1, seat: 2, game: "game2", cursor: 1 }),
      ],
    });
    expect(chatItems(run, ["game1"])).toMatchObject([
      { key: "entry-0", reasoning: [] },
      { kind: "reasoning", key: "reasoning-0-0", text: "Hmm." },
      { key: "entry-1", reasoning: [] },
    ]);
    expect(
      chatItems(runOf({ log: run.game.log.slice(0, 1), turns: run.turns.slice(0, 1) }), [
        "game1",
      ]).map((item) => item.key),
    ).toEqual(["entry-0", "reasoning-0-0"]);
  });

  it("numbers the attempts of a turn from one and skips the attempts without reasoning", () => {
    const run = runOf({
      turns: [
        turn({ index: 0, seat: 2, game: "game1", cursor: 0, reasoning: [null, "retry thoughts"] }),
      ],
    });
    const items = chatItems(run, ["game1"]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "reasoning", attemptNumber: 2, text: "retry thoughts" });
  });

  it("leaves out the turns of other games", () => {
    const run = runOf({
      turns: [turn({ index: 0, seat: 0, game: "game2", cursor: 0, reasoning: ["other game"] })],
    });
    expect(chatItems(run, ["game1"])).toEqual([]);
  });
});

describe("announcements", () => {
  it("reads nothing at the first projection, and then only the new entries", () => {
    const log = [entry(0, "game1", { type: "gm", text: "old", tag: "reveal" })];
    const first = announcementsAfter(log, NAMES, null);
    expect(first).toEqual({ messages: [], watermark: 0 });

    const next = [...log, entry(1, "game1", { type: "submitted", seat: 1 })];
    const second = announcementsAfter(next, NAMES, first.watermark);
    expect(second.messages).toEqual(["Seat 2 · Ben submitted a choice."]);
    expect(second.watermark).toBe(1);

    // The same log again is read once only.
    expect(announcementsAfter(next, NAMES, second.watermark).messages).toEqual([]);
  });

  it("reads a result once, with the same watermark rules as the other announcements", () => {
    const before = [entry(0, "game5", { type: "submitted", seat: 0 })];
    const first = announcementsAfter(before, NAMES, null);
    const next = [
      ...before,
      entry(1, "game5", { type: "gm", text: "Binding proposal 1 is rejected.", tag: "result" }),
    ];
    const second = announcementsAfter(next, NAMES, first.watermark);
    expect(second.messages).toEqual(["Binding proposal 1 is rejected."]);
    expect(announcementsAfter(next, NAMES, second.watermark).messages).toEqual([]);
  });

  it("reads an empty log as a baseline of -1", () => {
    expect(announcementsAfter([], NAMES, null)).toEqual({ messages: [], watermark: -1 });
  });

  it("reads submissions, reveals and transfers, and skips the other entries", () => {
    const log = [
      entry(0, "game1", { type: "gm", text: "start", tag: "phase" }),
      entry(1, "game1", { type: "message", seat: 0, text: "hi" }),
      entry(2, "game1", { type: "money", from: 0, to: "game", amount: 100, reason: "stake" }),
      entry(3, "game1", { type: "medals", from: "game", to: 2, count: 1, reason: "prize" }),
      entry(4, "game1", { type: "gm", text: "The draw is done.", tag: "reveal" }),
    ];
    const result = announcementsAfter(log, NAMES, -1);
    expect(result.messages).toEqual([
      "Seat 1 · Ann sent $1.00 to The game.",
      "The game sent 1 medal to Seat 3 · Cid.",
      "Reveal: The draw is done.",
    ]);
  });
});

describe("splitFirstSentence", () => {
  it("splits at the first full stop that ends a sentence, and keeps the rest", () => {
    expect(
      splitFirstSentence("Game 1: Prize draw, round 1 of 5. The prizes are $300.00, $400.00."),
    ).toEqual({
      first: "Game 1: Prize draw, round 1 of 5.",
      rest: "The prizes are $300.00, $400.00.",
    });
  });

  it("does not end a sentence at the point of a figure", () => {
    expect(splitFirstSentence("The prize is $300.00 for the round.")).toEqual({
      first: "The prize is $300.00 for the round.",
      rest: "",
    });
  });

  it("accepts an exclamation or a question mark, and a text with no end", () => {
    expect(splitFirstSentence("Ready? Go on.")).toEqual({ first: "Ready?", rest: "Go on." });
    expect(splitFirstSentence("No full stop here")).toEqual({
      first: "No full stop here",
      rest: "",
    });
  });
});

describe("announcementOf", () => {
  it("reads the plural of medals and the removed pool", () => {
    expect(
      announcementOf(
        entry(0, "game1", {
          type: "medals",
          from: 1,
          to: "removed",
          count: 2,
          reason: "unclaimed",
        }),
        NAMES,
      ),
    ).toBe("Seat 2 · Ben sent 2 medals to the removed pool.");
  });

  it("does not read a gamemaster message that is not a reveal", () => {
    expect(
      announcementOf(entry(0, "game1", { type: "gm", text: "rules", tag: "rules" }), NAMES),
    ).toBeNull();
  });

  it("reads a gamemaster result as it is written, and not a private result", () => {
    expect(
      announcementOf(
        entry(0, "game5", {
          type: "gm",
          text: "Binding proposal 1 is accepted.",
          tag: "result",
        }),
        NAMES,
      ),
    ).toBe("Binding proposal 1 is accepted.");
    expect(
      announcementOf(
        entry(0, "game5", {
          type: "gm",
          text: "Your amount in binding proposal 1 is $10.00.",
          tag: "private-result",
        }),
        NAMES,
      ),
    ).toBeNull();
  });

  it("does not read a private message", () => {
    expect(
      announcementOf(entry(0, "game1", { type: "message", seat: 0, text: "hi" }), NAMES),
    ).toBeNull();
  });
});

describe("labels", () => {
  it("gives the elapsed time as minutes and seconds, or hours", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(65_000)).toBe("1:05");
    expect(formatElapsed(3_725_000)).toBe("1:02:05");
    expect(formatElapsed(Number.NaN)).toBe("0:00");
    expect(formatElapsed(-5_000)).toBe("0:00");
  });

  it("names the type of each player", () => {
    expect(playerTypeLabel(llmPlayer("Ann", "qwen"))).toBe("Model qwen");
    expect(playerTypeLabel(humanPlayer("Ben"))).toBe("Person");
    expect(playerTypeLabel(mockPlayer("Cid"))).toBe("Mock, random");
    expect(playerTypeLabel(undefined)).toBe("—");
  });

  it("titles every phase, and names the discussion of every kind", () => {
    for (const game of GAME_ORDER) {
      expect(phaseTitle({ game, round: null, discussion: null })).toMatch(/^Game \d · /);
    }
    const kinds: DiscussionKind[] = [
      "pre-choice",
      "post-round",
      "market",
      "negotiation",
      "vote",
      "final",
    ];
    for (const kind of kinds) {
      expect(discussionLabel(kind).length).toBeGreaterThan(0);
    }
  });

  it("gives the briefcase holder once an award names one, and none before", () => {
    expect(briefcaseHolder(runOf({ briefcaseHolder: 2 }))).toBe(2);
    expect(briefcaseHolder(runOf())).toBeNull();
  });
});

describe("personRequestOf", () => {
  /**
   * The engine's own request of the pre-choice of Game 1, with the players of a run that seats it: the seat of the request
   * is a person's, or a model's, and the other seats are models.
   */
  function requestSeatedBy(seated: "person" | "model") {
    const { request } = engineRequest("pre-choice");
    const players = NAMES.map((name, seat) =>
      seated === "person" && seat === request.seat ? humanPlayer(name) : llmPlayer(name),
    );
    return { pending: request, players };
  }

  it("names the person's request in the tab of its game, for the spectator and the seat", () => {
    const { pending, players } = requestSeatedBy("person");
    const run = runOf({ status: "waiting-human", pending, activeSeat: pending.seat, players });
    expect(personRequestOf(run, ["game1"])).toBe(pending);
  });

  it("leaves the request out of a tab that does not show its game", () => {
    const { pending, players } = requestSeatedBy("person");
    const run = runOf({ status: "waiting-human", pending, activeSeat: pending.seat, players });
    expect(personRequestOf(run, ["game4"])).toBeNull();
  });

  it("leaves out a request of a model seat, and a run with no request", () => {
    const { pending, players } = requestSeatedBy("model");
    expect(
      personRequestOf(runOf({ status: "running", pending, activeSeat: pending.seat, players }), [
        "game1",
      ]),
    ).toBeNull();
    expect(personRequestOf(runOf({ status: "waiting-human" }), ["game1"])).toBeNull();
  });

  it("names a person's request whatever the status, so that the form can show it as not open", () => {
    const { pending, players } = requestSeatedBy("person");
    expect(
      personRequestOf(runOf({ status: "paused", pending, activeSeat: pending.seat, players }), [
        "game1",
      ]),
    ).toBe(pending);
  });
});
