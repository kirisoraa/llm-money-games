/**
 * An editor for a split of the briefcase: one dollar amount for each seat, and a live line that says how the amounts
 * compare with the briefcase ("Over by $5.00; the briefcase holds $5,000.00."). It is used for a draft split and for a
 * proposal, which the engine checks in the same way (see RULES.md, section 9.5). A seat whose amount holds the error is
 * marked with aria-invalid, and it describes the error and the live line.
 */

import { useId } from "react";
import type { Cents } from "../../../engine/money.js";
import { SEATS } from "../../../engine/seats.js";
import { SeatText } from "../../components/SeatLabel.js";
import { describedBy, FieldError } from "./FieldError.js";
import { describeSplit } from "./reply.js";

interface SplitEditorProps {
  legend: string;
  help: string;
  /** One text per seat, in seat order. */
  amounts: string[];
  onChange: (amounts: string[]) => void;
  briefcase: Cents;
  names: readonly string[];
  error: string | undefined;
  /** The seats whose amount holds the error. */
  invalidSeats?: readonly number[];
}

export function SplitEditor({
  legend,
  help,
  amounts,
  onChange,
  briefcase,
  names,
  error,
  invalidSeats = [],
}: SplitEditorProps) {
  const idPrefix = useId();
  const helpId = useId();
  const statusId = useId();
  const errorId = useId();
  return (
    <fieldset
      className="field field--wide split-editor"
      aria-describedby={describedBy(helpId, statusId, error !== undefined && errorId)}
    >
      <legend className="field-label">{legend}</legend>
      <p id={helpId} className="help">
        {help}
      </p>
      <div className="split-grid">
        {SEATS.map((seat) => {
          const id = `${idPrefix}-${seat}`;
          return (
            <div key={seat} className="field">
              <label htmlFor={id} className="field-label">
                <SeatText seat={seat} names={names} /> in dollars
              </label>
              <input
                id={id}
                className="input"
                type="text"
                inputMode="decimal"
                value={amounts[seat] ?? ""}
                aria-invalid={invalidSeats.includes(seat)}
                aria-describedby={describedBy(statusId, invalidSeats.includes(seat) && errorId)}
                onChange={(event) =>
                  onChange(
                    amounts.map((text, position) =>
                      position === seat ? event.target.value : text,
                    ),
                  )
                }
              />
            </div>
          );
        })}
      </div>
      <p id={statusId} className="split-status" aria-live="polite">
        {describeSplit(amounts, briefcase)}
      </p>
      <FieldError id={errorId} message={error} />
    </fieldset>
  );
}
