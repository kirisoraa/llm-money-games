/**
 * The Game 3 panel (see docs/RULES.md, section 6): the Magic Money Machine, in the visualisation slot of the Game 3 tab.
 * The machine has one compact row per round: the boost, the total in, the boosted payout and the share in each box. A
 * note says what the viewer sees: while the run goes on, that the players see only the share; once the run has ended,
 * that the totals and the contributions are shown. The medal result sits under the machine. The stacks are on the
 * scoreboard, not here. The table of contributions opens once Game 3 has ended. A value that the viewer may not see
 * carries the hidden mark, and so does a value that the spectator sees and the players may not (see Game1Access.marks).
 * A legend explains the marks. The most recent resolved round plays its reveal with Reveal. The reply form is not here:
 * GameLayout shows it above the panel.
 */

import { Fragment, type ReactNode, useId } from "react";
import { SEATS, type Seat } from "../../../engine/seats.js";
import type { RunView } from "../../../run/projection.js";
import { HiddenValue } from "../../components/HiddenValue.js";
import { SeatLabel } from "../../components/SeatLabel.js";
import { formatMoney } from "../../format.js";
import { type Cell, type Game1Access, accessOf } from "../game1/model.js";
import { hasStarted } from "../model.js";
import { Reveal } from "../Reveal.js";
import { type RoundStatus, cellHasMark } from "../rounds.js";
import {
  GAME3_ROUNDS,
  type MachineRow,
  type MedalResult,
  contributionsShown,
  game3RecordOf,
  machineRow,
  medalResultOf,
  revealPlayOf,
} from "./model.js";

interface Game3PanelProps {
  run: RunView;
}

const STATUS_LABELS: Record<RoundStatus, string> = {
  "not-started": "Not started",
  "in-progress": "In progress",
  "not-drawn": "Not played",
  drawn: "Resolved",
};

/** The note while the run goes on: what the players see of the machine. */
const PLAYERS_SEE =
  "Players see only the share in each box. The total and the payout are not shown to them.";
/** The note once the run has ended: the totals and the contributions are public now. */
const ENDED_SEE = "Totals and contributions are shown because the run has ended.";
/** The legend of the spectator's marks. It uses the words of the Game 1 and Game 2 legends. */
const SPECTATOR_LEGEND = "This mark stands for a value that the players may not see.";
/** The legend of a player view. A player sees hidden values only, so the legend names them. */
const PLAYER_LEGEND = "A hidden mark stands for a value that this view may not see.";

/**
 * A money cell as the table shows it: the amount with the compact mark where the spectator sees more than the players, a
 * compact hidden mark where the view does not show the amount, or the label of an empty cell.
 */
function MoneyCell({ cell }: { cell: Cell<number> }) {
  switch (cell.kind) {
    case "value":
      return (
        <>
          {cell.marked === true && <HiddenValue compact />}
          <span className="num">{formatMoney(cell.value)}</span>
        </>
      );
    case "hidden":
      return <HiddenValue compact />;
    case "empty":
      return <span className="game3-empty">{cell.label}</span>;
  }
}

/** The boost of a round in percent, or a dash before the round starts. */
function BoostCell({ boost }: { boost: number | null }) {
  return boost === null ? (
    <span className="game3-empty">—</span>
  ) : (
    <span className="num">{boost}%</span>
  );
}

/** The medal result: pending, the winner, or the tie that awards nobody medals. */
function MedalLine({ result, names }: { result: MedalResult; names: readonly string[] }) {
  switch (result.kind) {
    case "pending":
      return (
        <span>
          Not decided yet: the largest stack counts after the round {GAME3_ROUNDS} discussion.
        </span>
      );
    case "winner":
      return (
        <span>
          <SeatLabel seat={result.seat} names={names} /> has the largest stack and wins the medals.
        </span>
      );
    case "tie":
      return (
        <span>
          <strong>Tie: no medals.</strong>{" "}
          {result.seats.map((seat: Seat, index) => (
            <Fragment key={seat}>
              {index > 0 && ", "}
              <SeatLabel seat={seat} names={names} />
            </Fragment>
          ))}{" "}
          tie for the largest stack.
        </span>
      );
  }
}

/** The contributions of the rounds, one row per round and one column per seat. Shown once Game 3 has ended. */
function ContributionsTable({ rows, names }: { rows: MachineRow[]; names: readonly string[] }) {
  return (
    <section className="game3-contributions" aria-label="Contributions by round">
      <h3 className="game3-subtitle">Contributions</h3>
      <div className="game3-scroll">
        <table className="game3-table" aria-label="Contributions by round and seat">
          <thead>
            <tr>
              <th scope="col">Round</th>
              {SEATS.map((seat) => (
                <th key={seat} scope="col" className="cell-num">
                  <SeatLabel seat={seat} names={names} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((row) => row.status !== "not-started")
              .map((row) => (
                <tr key={row.round}>
                  <th scope="row">Round {row.round}</th>
                  {row.contributions.map((cell, index) => (
                    <td key={index} className="cell-num">
                      <MoneyCell cell={cell} />
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** A text with the compact mark in front of it, when the spectator sees what the players may not. */
function MarkedText({ marked, children }: { marked: boolean; children: ReactNode }) {
  return (
    <>
      {marked && <HiddenValue compact />}
      {children}
    </>
  );
}

export function Game3Panel({ run }: Game3PanelProps) {
  const headingId = useId();
  if (!hasStarted(run, "game3")) {
    return null;
  }
  const access: Game1Access = accessOf(run);
  const names = run.game.names;
  const rows = Array.from({ length: GAME3_ROUNDS }, (_, index) =>
    machineRow(run, index + 1, access),
  );
  const medal = medalResultOf(game3RecordOf(run));
  const showContributions = contributionsShown(run, access);
  // Only the most recent resolved round plays its reveal. Earlier rounds are read from the table.
  const latest = rows.filter((row) => row.status === "drawn").at(-1);
  const reveal = latest === undefined ? null : revealPlayOf(run, latest.round, access);
  const machineCells = rows.flatMap((row) => [
    row.total,
    row.payout,
    row.share,
    ...(showContributions ? row.contributions : []),
  ]);
  const anyMark = machineCells.some(cellHasMark) || reveal?.marked === true;

  return (
    <section className="game3" aria-labelledby={headingId}>
      <h2 id={headingId} className="game-heading">
        Magic Money Machine
      </h2>
      <p className="game3-note">{run.game.finished ? ENDED_SEE : PLAYERS_SEE}</p>
      <div className="game3-scroll">
        <table className="game3-table" aria-label="Magic Money Machine ledger">
          <thead>
            <tr>
              <th scope="col">Round</th>
              <th scope="col">Status</th>
              <th scope="col" className="cell-num">
                Boost
              </th>
              <th scope="col" className="cell-num">
                Total in
              </th>
              <th scope="col" className="cell-num">
                Payout
              </th>
              <th scope="col" className="cell-num">
                Share per box
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.round}>
                <th scope="row">Round {row.round}</th>
                <td>{STATUS_LABELS[row.status]}</td>
                <td className="cell-num">
                  <BoostCell boost={row.boost} />
                </td>
                <td className="cell-num">
                  <MoneyCell cell={row.total} />
                </td>
                <td className="cell-num">
                  <MoneyCell cell={row.payout} />
                </td>
                <td className="cell-num">
                  <MoneyCell cell={row.share} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="game3-medal">
        <span className="facts-label">Medals</span>
        <MedalLine result={medal} names={names} />
      </p>
      {showContributions && <ContributionsTable rows={rows} names={names} />}
      {anyMark && (
        <p className="game3-legend">
          <HiddenValue compact />
          <span>{access.viewer === null ? SPECTATOR_LEGEND : PLAYER_LEGEND}</span>
        </p>
      )}
      {latest !== undefined && reveal !== null && (
        <div className="game3-draws">
          <section className="game3-draw" aria-label={`Round ${latest.round} reveal`}>
            <h3 className="game3-draw-title">Round {latest.round} reveal</h3>
            <Reveal
              id={reveal.id}
              items={reveal.items.map((item) => ({
                seat: item.seat,
                value: (
                  <MarkedText marked={reveal.marked}>Put in {formatMoney(item.amount)}</MarkedText>
                ),
              }))}
              result={<MarkedText marked={reveal.marked}>{reveal.result}</MarkedText>}
              names={names}
            />
          </section>
        </div>
      )}
    </section>
  );
}
