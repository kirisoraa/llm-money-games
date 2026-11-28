/**
 * The medal market panel (see docs/RULES.md, section 8): the trading window that follows the Game 4 round 3 discussion. It
 * shows in the Game 4 tab, under the Game 4 panel, from the start of the window. The window's state and the turns left,
 * and the done status of each seat. Then every money and medal transfer of the window, in log order, as ledger lines. After
 * the window, the medal standings with the briefcase holder, and the tie-break when the medals tied: which stage decided,
 * labelled as an adaptation. The scoreboard keeps the balances and the medal counts; this panel does not repeat them as
 * a table. The window is public, so the panel has no marks and no legend.
 */

import { useId } from "react";
import { SEATS, type Seat } from "../../../engine/seats.js";
import type { RunView } from "../../../run/projection.js";
import { SeatLabel } from "../../components/SeatLabel.js";
import { formatMoney, seatName } from "../../format.js";
import {
  type MarketTransfer,
  type MarketWindow,
  type TieBreak,
  marketDoneSeats,
  marketStarted,
  marketTransfersOf,
  marketWindowOf,
  tieBreakOf,
} from "./marketModel.js";

interface MarketPanelProps {
  run: RunView;
}

/** The label of the tie-break, as the ticket and the docs name it: the tie-break is an adaptation (see RULES.md, section 8.6). */
const ADAPTATION_LABEL = "Adaptation: tie-break not in the original show";

/** Seats as a list in words, such as "Seat 1 · Ann and Seat 3 · Cy". */
function seatList(seats: readonly Seat[], names: readonly string[]): string {
  const labels = seats.map((seat) => seatName(seat, names));
  const last = labels.pop() ?? "";
  return labels.length === 0 ? last : `${labels.join(", ")} and ${last}`;
}

/** The window's state in words: the turns left while it is open, and closed once it has ended. */
function windowText(state: MarketWindow): string {
  if (state.state === "closed") {
    return "Closed";
  }
  if (state.turnsLeft === null) {
    return "Open, with no turn limit";
  }
  return `Open, ${state.turnsLeft} ${state.turnsLeft === 1 ? "turn" : "turns"} left`;
}

/** One party of a transfer: the game, the removed pool, or a seat with its name. */
function Party({ party, names }: { party: Seat | "game" | "removed"; names: readonly string[] }) {
  if (party === "game") {
    return <span>The game</span>;
  }
  if (party === "removed") {
    return <span>The removed pool</span>;
  }
  return <SeatLabel seat={party} names={names} />;
}

/** One transfer as a ledger line: the giver, the amount, the receiver and the reason. */
function TransferLine({ transfer, names }: { transfer: MarketTransfer; names: readonly string[] }) {
  if (transfer.kind === "money") {
    return (
      <li className="ledger market-line">
        <span>
          <Party party={transfer.from} names={names} />
        </span>
        <span className="ledger-amount num">{formatMoney(transfer.amount)}</span>
        <span>
          <Party party={transfer.to} names={names} />
        </span>
        <span className="log-label">{transfer.reason}</span>
      </li>
    );
  }
  return (
    <li className="ledger market-line">
      <span>
        <Party party={transfer.from} names={names} />
      </span>
      <span className="ledger-amount num">
        {transfer.count} {transfer.count === 1 ? "medal" : "medals"}
      </span>
      <span>
        {transfer.to === "removed" ? (
          "Removed from play"
        ) : (
          <Party party={transfer.to} names={names} />
        )}
      </span>
      <span className="log-label">{transfer.reason}</span>
    </li>
  );
}

/** The tie-break in words: the seats tied on medals, and the stage that decided the holder. */
function TieBreakNote({
  tieBreak,
  holder,
  names,
}: {
  tieBreak: TieBreak;
  holder: Seat;
  names: readonly string[];
}) {
  const medals = seatList(tieBreak.medalTied, names);
  const text =
    tieBreak.stage === "draw"
      ? `${medals} tied on medals, and ${seatList(tieBreak.moneyTied, names)} tied on banked money, so a seeded random draw between them decided the holder of the briefcase.`
      : `${medals} tied on medals. ${seatName(holder, names)} had the most banked money among them, so ${seatName(holder, names)} holds the briefcase.`;
  return (
    <div className="market-adaptation">
      <p>
        <span className="market-tag">{ADAPTATION_LABEL}</span>
      </p>
      <p className="market-note">{text}</p>
    </div>
  );
}

export function MarketPanel({ run }: MarketPanelProps) {
  const headingId = useId();
  if (!marketStarted(run)) {
    return null;
  }
  const names = run.game.names;
  const windowState = marketWindowOf(run);
  const done = marketDoneSeats(run);
  const transfers = marketTransfersOf(run);
  const award = run.game.games.briefcaseAward;
  const tieBreak = award === null ? null : tieBreakOf(award);

  return (
    <section className="market" aria-labelledby={headingId}>
      <h2 id={headingId} className="game-heading">
        Medal market
      </h2>
      <p className="market-status">
        <span className="facts-label">Window</span> {windowText(windowState)}
      </p>
      <ul className="market-seats" aria-label="Done status of each seat">
        {SEATS.map((seat) => (
          <li key={seat} className="market-seat">
            <SeatLabel seat={seat} names={names} />
            <span className="market-seat-done">{done.includes(seat) ? "Done" : "Not done"}</span>
          </li>
        ))}
      </ul>
      <section className="market-transfers" aria-label="Transfers of the market window">
        <h3 className="market-subtitle">Transfers</h3>
        {transfers.length === 0 ? (
          <p className="market-empty">No transfers yet.</p>
        ) : (
          <ol className="market-ledger">
            {transfers.map((transfer) => (
              <TransferLine key={transfer.id} transfer={transfer} names={names} />
            ))}
          </ol>
        )}
      </section>
      {award !== null && (
        <section className="market-standings" aria-label="Medal standings">
          <h3 className="market-subtitle">Medal standings</h3>
          <ol className="market-standing-list">
            {SEATS.map((seat) => {
              const holds = seat === award.holder;
              return (
                <li
                  key={seat}
                  className={holds ? "market-standing market-standing--holder" : "market-standing"}
                  aria-current={holds ? "true" : undefined}
                >
                  <SeatLabel seat={seat} names={names} />
                  <span className="num">
                    {award.medals[seat] ?? 0} {(award.medals[seat] ?? 0) === 1 ? "medal" : "medals"}
                  </span>
                  {holds && <span className="market-tag">Holds the briefcase</span>}
                </li>
              );
            })}
          </ol>
          {tieBreak === null ? (
            <p className="market-note">
              No tie on medals: {seatName(award.holder, names)} has the most.
            </p>
          ) : (
            <TieBreakNote tieBreak={tieBreak} holder={award.holder} names={names} />
          )}
        </section>
      )}
    </section>
  );
}
