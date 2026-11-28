/**
 * The repeatable gift rows of a reply: money gifts (a receiver and an amount in dollars) and medal gifts (a receiver and a
 * number of medals). A row is added and removed with a button, and each row has its own labels. A seat cannot give to
 * itself, so the receiver list leaves the giver out. Blank rows are not sent. A row that holds an error has its receiver
 * and its amount marked with aria-invalid, and both describe the error of the group.
 */

import { useId } from "react";
import { type Cents, formatMoney } from "../../../engine/money.js";
import { SEATS, type Seat } from "../../../engine/seats.js";
import { seatName } from "../../format.js";
import { describedBy, FieldError } from "./FieldError.js";
import type { GiftDraft, MedalDraft } from "./reply.js";

/** The seat that a receiver list has chosen, from the value of its option. */
function seatOf(value: string): Seat | null {
  return SEATS.find((seat) => String(seat) === value) ?? null;
}

/** The receivers that a seat may give to: every seat but its own. */
function receiversOf(from: Seat): Seat[] {
  return SEATS.filter((seat) => seat !== from);
}

/** The error state of one row: whether it holds the error, and the error of the group that it describes. */
interface RowError {
  invalid: boolean;
  errorId: string;
}

interface ReceiverSelectProps extends RowError {
  id: string;
  label: string;
  from: Seat;
  names: readonly string[];
  value: Seat | null;
  onChange: (seat: Seat | null) => void;
}

function ReceiverSelect({
  id,
  label,
  from,
  names,
  value,
  onChange,
  invalid,
  errorId,
}: ReceiverSelectProps) {
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <select
        id={id}
        className="input"
        value={value === null ? "" : String(value)}
        onChange={(event) => onChange(seatOf(event.target.value))}
        aria-invalid={invalid}
        aria-describedby={describedBy(invalid && errorId)}
      >
        <option value="">Choose a seat</option>
        {receiversOf(from).map((seat) => (
          <option key={seat} value={String(seat)}>
            {seatName(seat, names)}
          </option>
        ))}
      </select>
    </div>
  );
}

interface MoneyGiftRowProps extends RowError {
  number: number;
  from: Seat;
  names: readonly string[];
  row: GiftDraft;
  onChange: (change: Partial<GiftDraft>) => void;
  onRemove: () => void;
}

function MoneyGiftRow({
  number,
  from,
  names,
  row,
  onChange,
  onRemove,
  invalid,
  errorId,
}: MoneyGiftRowProps) {
  const toId = useId();
  const amountId = useId();
  return (
    <div className="gift-row">
      <ReceiverSelect
        id={toId}
        label={`Gift ${number}: receiver`}
        from={from}
        names={names}
        value={row.to}
        onChange={(to) => onChange({ to })}
        invalid={invalid}
        errorId={errorId}
      />
      <div className="field">
        <label htmlFor={amountId} className="field-label">
          Gift {number}: dollars
        </label>
        <input
          id={amountId}
          className="input input--count"
          type="text"
          inputMode="decimal"
          value={row.dollars}
          onChange={(event) => onChange({ dollars: event.target.value })}
          aria-invalid={invalid}
          aria-describedby={describedBy(invalid && errorId)}
        />
      </div>
      <button type="button" className="button" onClick={onRemove}>
        Remove gift {number}
      </button>
    </div>
  );
}

interface MoneyGiftRowsProps {
  from: Seat;
  names: readonly string[];
  /** The money the seat may give now, or null when the view does not show it. */
  pool: Cents | null;
  rows: GiftDraft[];
  onChange: (rows: GiftDraft[]) => void;
  error: string | undefined;
  /** The indexes of the rows that hold the error. */
  invalidRows?: readonly number[];
}

export function MoneyGiftRows({
  from,
  names,
  pool,
  rows,
  onChange,
  error,
  invalidRows = [],
}: MoneyGiftRowsProps) {
  const helpId = useId();
  const errorId = useId();
  const poolText = pool === null ? "" : ` You may give up to ${formatMoney(pool)} in all.`;
  return (
    <fieldset
      className="field field--wide gift-rows"
      aria-describedby={describedBy(helpId, error !== undefined && errorId)}
    >
      <legend className="field-label">Money gifts</legend>
      <p id={helpId} className="help">
        Give money to another seat, in dollars and cents. Blank rows are not sent.{poolText}
      </p>
      {rows.map((row, index) => (
        <MoneyGiftRow
          // The rows keep no state of their own, so the position is a stable key.
          key={index}
          number={index + 1}
          from={from}
          names={names}
          row={row}
          onChange={(change) =>
            onChange(
              rows.map((item, position) => (position === index ? { ...item, ...change } : item)),
            )
          }
          onRemove={() => onChange(rows.filter((_, position) => position !== index))}
          invalid={invalidRows.includes(index)}
          errorId={errorId}
        />
      ))}
      <div>
        <button
          type="button"
          className="button"
          onClick={() => onChange([...rows, { to: null, dollars: "" }])}
        >
          Add a money gift
        </button>
      </div>
      <FieldError id={errorId} message={error} />
    </fieldset>
  );
}

interface MedalGiftRowProps extends RowError {
  number: number;
  from: Seat;
  names: readonly string[];
  row: MedalDraft;
  onChange: (change: Partial<MedalDraft>) => void;
  onRemove: () => void;
}

function MedalGiftRow({
  number,
  from,
  names,
  row,
  onChange,
  onRemove,
  invalid,
  errorId,
}: MedalGiftRowProps) {
  const toId = useId();
  const countId = useId();
  return (
    <div className="gift-row">
      <ReceiverSelect
        id={toId}
        label={`Medal gift ${number}: receiver`}
        from={from}
        names={names}
        value={row.to}
        onChange={(to) => onChange({ to })}
        invalid={invalid}
        errorId={errorId}
      />
      <div className="field">
        <label htmlFor={countId} className="field-label">
          Medal gift {number}: medals
        </label>
        <input
          id={countId}
          className="input input--count"
          type="text"
          inputMode="numeric"
          value={row.count}
          onChange={(event) => onChange({ count: event.target.value })}
          aria-invalid={invalid}
          aria-describedby={describedBy(invalid && errorId)}
        />
      </div>
      <button type="button" className="button" onClick={onRemove}>
        Remove medal gift {number}
      </button>
    </div>
  );
}

interface MedalGiftRowsProps {
  from: Seat;
  names: readonly string[];
  /** The medals the seat holds. */
  held: number;
  rows: MedalDraft[];
  onChange: (rows: MedalDraft[]) => void;
  error: string | undefined;
  /** The indexes of the rows that hold the error. */
  invalidRows?: readonly number[];
}

export function MedalGiftRows({
  from,
  names,
  held,
  rows,
  onChange,
  error,
  invalidRows = [],
}: MedalGiftRowsProps) {
  const helpId = useId();
  const errorId = useId();
  return (
    <fieldset
      className="field field--wide gift-rows"
      aria-describedby={describedBy(helpId, error !== undefined && errorId)}
    >
      <legend className="field-label">Medal gifts</legend>
      <p id={helpId} className="help">
        Give whole medals to another seat. You hold {held} {held === 1 ? "medal" : "medals"}. Blank
        rows are not sent.
      </p>
      {rows.map((row, index) => (
        <MedalGiftRow
          // The rows keep no state of their own, so the position is a stable key.
          key={index}
          number={index + 1}
          from={from}
          names={names}
          row={row}
          onChange={(change) =>
            onChange(
              rows.map((item, position) => (position === index ? { ...item, ...change } : item)),
            )
          }
          onRemove={() => onChange(rows.filter((_, position) => position !== index))}
          invalid={invalidRows.includes(index)}
          errorId={errorId}
        />
      ))}
      <div>
        <button
          type="button"
          className="button"
          onClick={() => onChange([...rows, { to: null, count: "" }])}
        >
          Add a medal gift
        </button>
      </div>
      <FieldError id={errorId} message={error} />
    </fieldset>
  );
}
