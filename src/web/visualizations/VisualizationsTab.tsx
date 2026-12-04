/**
 * The Visualizations tab: the banked money and the medals of each player as charts. The charts sit in the
 * `.viz-charts` container (see docs/DESIGN.md, section 9); it holds the balance chart and the money per
 * game, and the chart tickets add the medals and gift charts after them. Above the charts the tab
 * shows the heading, one line, the seat legend with each seat's player type, and the standings table: every seat's
 * balance, its share of the most one player can win from the game's own prizes, and its medals. A balance the
 * viewer may not see shows the shared hidden mark in the balance and the share cells. In a player view of an
 * unfinished run a notice says what stays hidden: the other players' money with private balances, or only
 * their money history with public balances. With no projection on screen, the tab
 * says that a run is loading, that it could not be loaded, or that no run is open, as the game tabs do (see
 * GameLayout).
 */

import { useId } from "react";
import { DEFAULT_RULES } from "../../engine/config.js";
import { BalanceChart } from "./BalanceChart.js";
import { GameEarnings } from "./GameEarnings.js";
import { SEATS, type Seat } from "../../engine/seats.js";
import type { RunView } from "../../run/projection.js";
import { HiddenValue } from "../components/HiddenValue.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { formatMoney } from "../format.js";
import { playerTypeLabel } from "../game/model.js";
import { runMaximum } from "../stats/maxima.js";

interface VisualizationsTabProps {
  run: RunView | null;
  /** True while the selected run loads. */
  loading?: boolean;
  /** The message of the failed load of the selected run, or null. */
  error?: string | null;
}

/** The share of the maximum, as a percent with one decimal, for example "10.0%". */
function shareOfMaximum(balance: number, maximum: number): string {
  return `${((balance / maximum) * 100).toFixed(1)}%`;
}

export function VisualizationsTab({ run, loading = false, error = null }: VisualizationsTabProps) {
  const standingsId = useId();

  if (run === null) {
    // The app shows the load's message at the top, so this state names the failure without another alert role.
    if (error !== null) {
      return (
        <div className="visualizations">
          <section className="error-panel" aria-label="The run could not be loaded">
            <h2 className="visualizations-heading">The run could not be loaded</h2>
            <p className="error-message">{error}</p>
          </section>
        </div>
      );
    }
    if (loading) {
      // The app's notice at the top is the one live region for the load, so this text is plain.
      return (
        <div className="visualizations">
          <p className="empty-state">
            The run is loading. The charts appear here once it has loaded.
          </p>
        </div>
      );
    }
    return (
      <div className="visualizations">
        <p className="empty-state">
          No run is open. Open a run in the Setup tab to see the visualizations.
        </p>
      </div>
    );
  }

  const rows: Seat[] = SEATS.slice();
  const names = run.game.names;
  const maximum = runMaximum(DEFAULT_RULES);
  const playerView = run.view.kind === "player";
  // In a player view of an unfinished run a notice names what stays hidden: with private balances the other
  // players' money, and with public balances only their money history, because their current balances are public.
  // The spectator sees everything, and a finished run shows everything to every viewer, so neither gets a notice.
  const hiddenNotice =
    playerView && !run.game.finished
      ? run.setup.balanceVisibility === "private"
        ? "Other players' money stays hidden until the run ends."
        : "Other players' money history stays hidden until the run ends. Their current balances are public."
      : null;

  return (
    <div className="visualizations">
      <h2 className="visualizations-heading">Visualizations</h2>
      <p className="visualizations-intro">
        Charts of the banked money and medals of each player. They update while the run runs.
      </p>
      <ul className="viz-legend" aria-label="Seats">
        {rows.map((seat) => (
          <li key={seat}>
            <SeatLabel seat={seat} names={names} />
            <span>{playerTypeLabel(run.setup.players[seat])}</span>
          </li>
        ))}
      </ul>
      <section className="viz-section" aria-labelledby={standingsId}>
        <h2 id={standingsId} className="viz-heading">
          Standings
        </h2>
        <div className="viz-scroll">
          <table className="viz-table" aria-labelledby={standingsId}>
            <thead>
              <tr>
                <th scope="col">Seat</th>
                <th scope="col">Player</th>
                <th scope="col" className="cell-num">
                  Balance
                </th>
                <th scope="col" className="cell-num">
                  Share of the maximum
                </th>
                <th scope="col" className="cell-num">
                  Medals
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((seat) => {
                const balance = run.game.balances[seat] ?? null;
                return (
                  <tr key={seat} className="viz-row">
                    <th scope="row">
                      <SeatLabel seat={seat} names={names} />
                    </th>
                    <td>{playerTypeLabel(run.setup.players[seat])}</td>
                    <td className="cell-num">
                      {balance === null ? (
                        <HiddenValue compact />
                      ) : (
                        <span className="num">{formatMoney(balance)}</span>
                      )}
                    </td>
                    <td className="cell-num">
                      {balance === null ? (
                        <HiddenValue compact />
                      ) : (
                        <span className="num">{shareOfMaximum(balance, maximum)}</span>
                      )}
                    </td>
                    <td className="cell-num">
                      <span className="num">{run.game.medals[seat] ?? 0}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="viz-max-note">
          The most one player could win from the game&apos;s own prizes is{" "}
          <span className="num">{formatMoney(maximum)}</span>.
        </p>
      </section>
      {hiddenNotice !== null && <p className="notice">{hiddenNotice}</p>}
      {/* The chart tickets add their sections here, in this order: balance over the run, money per game,
       * medals over the run, gifts (docs/DESIGN.md, section 9). */}
      <div className="viz-charts">
        <BalanceChart run={run} />
        <GameEarnings run={run} />
      </div>
    </div>
  );
}
