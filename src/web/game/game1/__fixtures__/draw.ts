/**
 * A Game 1 draw of three rounds, as the spectator and as seat 2 see it (see the rules in src/engine/view.ts). Round 1
 * is won by seat 1 with 20 tickets, round 2 by seat 4 with 4 tickets, and round 3 has no winner, since nobody entered
 * tickets. The values are written out by hand, so the tests check the panel against what the view promises.
 */

import type { LogEntry } from "../../../../engine/types.js";
import type { Game1RoundView } from "../../../../engine/view.js";
import type { RunView } from "../../../../run/projection.js";
import { entry, runOf } from "../../__fixtures__/runView.js";

/** The spectator's rounds: every box, the total, the winner and the prize of each round. */
export const SPECTATOR_ROUNDS: Game1RoundView[] = [
  { round: 1, tickets: [13, 2, 0, 5, 0], total: 20, winner: 0, prize: 500, resolved: true },
  { round: 2, tickets: [0, 0, 0, 4, 0], total: 4, winner: 3, prize: 7500, resolved: true },
  { round: 3, tickets: [0, 0, 0, 0, 0], total: 0, winner: null, prize: 0, resolved: true },
];

/** Seat 2's rounds (index 1). Its own boxes are shown; the winners and totals are hidden except in the final round. */
export const SEAT2_ROUNDS: Game1RoundView[] = [
  {
    round: 1,
    tickets: [null, 2, null, null, null],
    total: null,
    winner: null,
    prize: null,
    resolved: true,
  },
  {
    round: 2,
    tickets: [null, 0, null, null, null],
    total: null,
    winner: null,
    prize: null,
    resolved: true,
  },
  // The final round's winner is public, and nobody won it, so the winner is null for everyone.
  {
    round: 3,
    tickets: [null, 0, null, null, null],
    total: null,
    winner: null,
    prize: null,
    resolved: true,
  },
];

/** Seat 1's rounds (index 0), the winner of round 1: it sees its own total and prize. */
export const SEAT1_ROUNDS: Game1RoundView[] = [
  {
    round: 1,
    tickets: [13, null, null, null, null],
    total: 20,
    winner: 0,
    prize: 500,
    resolved: true,
  },
  {
    round: 2,
    tickets: [0, null, null, null, null],
    total: null,
    winner: null,
    prize: null,
    resolved: true,
  },
  {
    round: 3,
    tickets: [0, null, null, null, null],
    total: null,
    winner: null,
    prize: null,
    resolved: true,
  },
];

/** The spectator's log: a reveal for each round, after the rules and the private results of the seats. */
export const SPECTATOR_LOG: LogEntry[] = [
  entry(0, "game1", { type: "gm", text: "Game 1 rules.", tag: "rules" }, { round: 1 }),
  entry(
    1,
    "game1",
    { type: "gm", text: "Game 1 round 1 draw. Tickets: Seat 1 13.", tag: "reveal" },
    { round: 1, audience: { kind: "spectator" } },
  ),
  entry(
    2,
    "game1",
    { type: "gm", text: "Game 1 round 2 draw. Tickets: Seat 4 4.", tag: "reveal" },
    { round: 2, audience: { kind: "spectator" } },
  ),
  entry(
    3,
    "game1",
    { type: "gm", text: "Game 1 round 3 draw. Nobody won.", tag: "reveal" },
    { round: 3, audience: { kind: "spectator" } },
  ),
];

/** The private results of every seat, as the log has them. Seat 2 is index 1. */
export const PRIVATE_LOG: LogEntry[] = [
  entry(
    4,
    "game1",
    {
      type: "gm",
      text: "You won round 1. The total of all tickets T is 20, and your prize is $5.00.",
      tag: "private-result",
    },
    { round: 1, audience: { kind: "seats", seats: [0] } },
  ),
  entry(
    5,
    "game1",
    { type: "gm", text: "Your box is empty. You did not win round 1.", tag: "private-result" },
    { round: 1, audience: { kind: "seats", seats: [1] } },
  ),
  entry(
    6,
    "game1",
    { type: "gm", text: "Your box is empty. You did not win round 2.", tag: "private-result" },
    { round: 2, audience: { kind: "seats", seats: [1] } },
  ),
  entry(
    7,
    "game1",
    { type: "gm", text: "Your box is empty. You did not win round 3.", tag: "private-result" },
    { round: 3, audience: { kind: "seats", seats: [1] } },
  ),
];

/** A run of Game 1 with the given rounds and log, as the view of the viewer. */
export function gameOneRun(options: {
  view: RunView["view"];
  rounds: Game1RoundView[];
  log: LogEntry[];
  finished?: boolean;
  status?: RunView["status"];
}): RunView {
  const run = runOf({
    view: options.view,
    log: options.log,
    finished: options.finished ?? false,
    status: options.status ?? "running",
  });
  return {
    ...run,
    game: {
      ...run.game,
      games: { ...run.game.games, game1: options.rounds },
    },
  };
}
