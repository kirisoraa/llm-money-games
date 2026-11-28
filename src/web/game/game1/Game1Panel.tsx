/**
 * The Game 1 panel (see docs/RULES.md, section 4): the prize draw, in the visualisation slot of the Game 1 tab. The
 * ledger has one column per round, with the prize, the payout, the status, the winner and the total, and one row per
 * seat with its tickets and its result. A value that the viewer may not see carries the hidden mark. So does a value
 * that the spectator sees and the players may not, while the run goes on (see Game1Access.marks), and a legend explains
 * the marks. Each drawn round plays its draw with Reveal: the spectator sees every box, and a seat sees only what it
 * learned. The round 3 medal is named above the ledger. The reply form is not here: GameLayout shows it above the panel.
 */

import { type ReactNode, useId } from "react";
import { SEATS, type Seat } from "../../../engine/seats.js";
import type { RunView } from "../../../run/projection.js";
import { HiddenValue } from "../../components/HiddenValue.js";
import { SeatLabel } from "../../components/SeatLabel.js";
import { formatMoney } from "../../format.js";
import { hasStarted } from "../model.js";
import { Reveal } from "../Reveal.js";
import {
  type Cell,
  GAME1_ROUNDS,
  type RoundRow,
  accessOf,
  drawPlayOf,
  roundRow,
  rowHasMark,
} from "./model.js";

interface Game1PanelProps {
  run: RunView;
}

const STATUS_LABELS: Record<RoundRow["status"], string> = {
  "not-started": "Not started",
  "not-drawn": "Not drawn",
  drawn: "Drawn",
};

/** The legend of the spectator's marks. It uses the words of the scoreboard legend. */
const SPECTATOR_LEGEND = "This mark stands for a value that the players may not see.";
/** The legend of a player view. A player sees hidden values only, so the legend names them. */
const PLAYER_LEGEND = "A hidden mark stands for a value that this view may not see.";

/** The compact mark in front of a value that the spectator sees and the players may not. */
function Marked({ marked, children }: { marked: boolean | undefined; children: ReactNode }) {
  return (
    <>
      {marked === true && <HiddenValue compact />}
      {children}
    </>
  );
}

/** A cell's value as the given renderer shows it, its label, or the hidden mark. A marked cell has the mark before it. */
function CellContent<T>({ cell, show }: { cell: Cell<T>; show: (value: T) => ReactNode }) {
  switch (cell.kind) {
    case "value":
      return <Marked marked={cell.marked}>{show(cell.value)}</Marked>;
    case "hidden":
      return <HiddenValue compact />;
    case "empty":
      return (
        <Marked marked={cell.marked}>
          <span className="game1-empty">{cell.label}</span>
        </Marked>
      );
  }
}

/** The round 3 medal. The medal winner is public, so a hidden value does not occur, and no winner means nobody won. */
function MedalLine({ row, names }: { row: RoundRow | undefined; names: readonly string[] }) {
  if (row === undefined || row.status === "not-started" || row.status === "not-drawn") {
    return <span>Not drawn yet.</span>;
  }
  switch (row.winner.kind) {
    case "value":
      return <SeatLabel seat={row.winner.value} names={names} />;
    case "hidden":
      return <HiddenValue />;
    case "empty":
      return <span>Nobody won the medal: nobody entered tickets in this round.</span>;
  }
}

export function Game1Panel({ run }: Game1PanelProps) {
  const headingId = useId();
  if (!hasStarted(run, "game1")) {
    return null;
  }
  const access = accessOf(run);
  const names = run.game.names;
  const rows = Array.from({ length: GAME1_ROUNDS }, (_, index) => roundRow(run, index + 1, access));
  const draws = rows.flatMap((row) => {
    const play = drawPlayOf(run, row.round, access);
    return play === null ? [] : [{ round: row.round, play }];
  });
  const anyMark = rows.some(rowHasMark) || draws.some(({ play }) => play.marked);

  return (
    <section className="game1" aria-labelledby={headingId}>
      <h2 id={headingId} className="game-heading">
        Prize draw
      </h2>
      <p className="game1-medal">
        <span className="facts-label">Round {GAME1_ROUNDS} medal</span>
        <MedalLine row={rows.at(-1)} names={names} />
      </p>
      <div className="game1-scroll">
        <table className="game1-table" aria-label="Prize draw ledger">
          <thead>
            <tr>
              <th scope="col">
                <span className="visually-hidden">Line</span>
              </th>
              {rows.map((row) => (
                <th key={row.round} scope="col">
                  Round {row.round}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Prize</th>
              {rows.map((row) => (
                <td key={row.round} className="cell-num">
                  <CellContent
                    cell={row.prize}
                    show={(prize) => <span className="num">{formatMoney(prize)}</span>}
                  />
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Payout</th>
              {rows.map((row) => (
                <td key={row.round} className="cell-num">
                  <CellContent
                    cell={row.payout}
                    show={(payout) => <span className="num">{formatMoney(payout)}</span>}
                  />
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Status</th>
              {rows.map((row) => (
                <td key={row.round}>{STATUS_LABELS[row.status]}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Winner</th>
              {rows.map((row) => (
                <td key={row.round}>
                  <CellContent
                    cell={row.winner}
                    show={(seat) => <SeatLabel seat={seat} names={names} />}
                  />
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Total tickets</th>
              {rows.map((row) => (
                <td key={row.round} className="cell-num">
                  <CellContent
                    cell={row.total}
                    show={(total) => <span className="num">{total}</span>}
                  />
                </td>
              ))}
            </tr>
            {SEATS.map((seat: Seat) => (
              <tr key={seat}>
                <th scope="row">
                  <SeatLabel seat={seat} names={names} />
                </th>
                {rows.map((row) => {
                  const cell = row.seats.find((entry) => entry.seat === seat);
                  if (cell === undefined) {
                    return <td key={row.round} />;
                  }
                  return (
                    <td key={row.round}>
                      <div className="game1-seat">
                        <span>
                          <CellContent
                            cell={cell.tickets}
                            show={(count) => (
                              <>
                                <span className="num">{count}</span>{" "}
                                {count === 1 ? "ticket" : "tickets"}
                              </>
                            )}
                          />
                        </span>{" "}
                        <span className="game1-result">
                          <CellContent
                            cell={cell.result}
                            show={(result) => (result === "won" ? "Won" : "Lost")}
                          />
                        </span>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {anyMark && (
        <p className="game1-legend">
          <HiddenValue compact />
          <span>{access.viewer === null ? SPECTATOR_LEGEND : PLAYER_LEGEND}</span>
        </p>
      )}
      {draws.length > 0 && (
        <div className="game1-draws">
          {draws.map(({ round, play }) => (
            <section key={round} className="game1-draw" aria-label={`Round ${round} draw`}>
              <h3 className="game1-draw-title">Round {round} draw</h3>
              <Reveal
                id={play.id}
                items={play.items.map((item) => ({
                  seat: item.seat,
                  value: <Marked marked={play.marked}>{item.value}</Marked>,
                }))}
                result={<Marked marked={play.marked}>{play.result}</Marked>}
                names={names}
              />
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
