/**
 * The scoreboard: one row per seat, with the seat, its player type, the money, the Game 3 stack when Game 3 is open,
 * the medals and the status. A value that the viewer may not see uses the shared hidden treatment: a compact mark in
 * the cell, before the amount, so the amounts stay right-aligned in one column. The marks are not tab stops: one legend
 * line under the table explains them, when a mark is shown. The seat that speaks now gets the speaker highlight. The
 * briefcase amount is shown under the table, with its holder when known. A viewer outside the open discussion gets no
 * speaker highlight, and the participants show the discussion's word in their status (see outsideDiscussionOf).
 */

import { useId } from "react";
import { SEATS, type Seat } from "../../engine/seats.js";
import type { RunView } from "../../run/projection.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { HiddenValue } from "../components/HiddenValue.js";
import { formatMoney, seatName } from "../format.js";
import {
  briefcaseHolder,
  outsideDiscussionOf,
  playerTypeLabel,
  SEAT_STATUS_LABELS,
  seatStatus,
} from "./model.js";

interface ScoreboardProps {
  run: RunView;
}

interface MoneyCellProps {
  /** The value, or null when the viewer may not see it. */
  value: number | null;
  /**
   * True when the value is shown to the spectator but hidden from the players, so it carries the hidden treatment
   * before the amount. A player view never marks a value, because the player sees only what the player may see.
   */
  marked?: boolean;
}

/**
 * A money value, right-aligned in the mono face. A value that the viewer may not see is a compact mark in the cell;
 * a value that is marked is shown with the mark in front of it, so the amount keeps its place in the column.
 */
function MoneyCell({ value, marked = false }: MoneyCellProps) {
  if (value === null) {
    return (
      <td className="cell-num">
        <HiddenValue compact />
      </td>
    );
  }
  return (
    <td className="cell-num">
      <span className="cell-value">
        {marked && <HiddenValue compact />}
        <span className="num">{formatMoney(value)}</span>
      </span>
    </td>
  );
}

/** True when a value of the table shows the hidden mark: it is not visible to the viewer, or it is marked. */
function isHiddenMark(value: number | null | undefined, marked: boolean): boolean {
  return (value ?? null) === null || marked;
}

export function Scoreboard({ run }: ScoreboardProps) {
  const headingId = useId();
  const { game, activeSeat } = run;
  const stacks = game.game3Stacks;
  const spectator = run.view.kind === "spectator";
  // The players see only their own balance while the balances are private, and every balance once the run is
  // finished (see engine/view.ts). The spectator sees all of them, so the others carry the hidden treatment.
  const balancesMarked = spectator && run.setup.balanceVisibility === "private" && !game.finished;
  // The Game 3 stacks are secret from the players, so the spectator sees them with the hidden treatment.
  const holder = briefcaseHolder(run);
  const outside = outsideDiscussionOf(run);
  const rows: Seat[] = SEATS.slice();
  const anyMark = rows.some(
    (seat) =>
      isHiddenMark(game.balances[seat], balancesMarked) ||
      (stacks !== null && isHiddenMark(stacks[seat], spectator)),
  );

  return (
    <section className="game-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="game-heading">
        Scoreboard
      </h2>
      <div className="scoreboard-scroll">
        <table className="scoreboard-table" aria-labelledby={headingId}>
          <thead>
            <tr>
              <th scope="col">Seat</th>
              <th scope="col">Player</th>
              <th scope="col" className="cell-num">
                Money
              </th>
              {stacks !== null && (
                <th scope="col" className="cell-num">
                  Stack
                </th>
              )}
              <th scope="col" className="cell-num">
                Medals
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((seat) => {
              const speaker = activeSeat === seat && outside === null;
              const status = seatStatus(run, seat);
              return (
                <tr
                  key={seat}
                  className={speaker ? "scoreboard-row scoreboard-row--speaker" : "scoreboard-row"}
                  aria-current={speaker ? "true" : undefined}
                >
                  <th scope="row">
                    <SeatLabel seat={seat} names={game.names} />
                  </th>
                  <td>{playerTypeLabel(run.setup.players[seat])}</td>
                  <MoneyCell value={game.balances[seat] ?? null} marked={balancesMarked} />
                  {stacks !== null && <MoneyCell value={stacks[seat] ?? null} marked={spectator} />}
                  <td className="cell-num">
                    <span className="num">{game.medals[seat] ?? 0}</span>
                  </td>
                  <td>
                    <span className={speaker ? "speaker-highlight" : undefined}>
                      {SEAT_STATUS_LABELS[status]}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {anyMark && (
        <p className="scoreboard-legend">
          <HiddenValue />
          <span>This mark stands for a value that the players may not see.</span>
        </p>
      )}
      <p className="briefcase-line">
        <span className="facts-label">Briefcase</span>{" "}
        <span className="num">{formatMoney(game.briefcase)}</span>
        {" · "}
        {holder === null ? "holder not known yet" : `held by ${seatName(holder, game.names)}`}
      </p>
    </section>
  );
}
