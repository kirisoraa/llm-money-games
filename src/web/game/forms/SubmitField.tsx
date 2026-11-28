/**
 * The submit control of a request: one control for each kind of submit (see SubmitSpec in the engine's types). A
 * ticket count and a contribution are typed; a number, a prize card and a vote are radio groups. Every control names
 * its own help and error, so a screen reader reads them with the choice. Where the engine takes no choice from the
 * seat (see isChoiceOptional), the control is labelled as optional, and an empty control sends no choice. Each radio group
 * then leads with "No choice this turn", which is selected while the choice is empty.
 */

import { type ReactNode, useId } from "react";
import { formatMoney } from "../../../engine/money.js";
import type { SubmitSpec } from "../../../engine/types.js";
import { describedBy, FieldError } from "./FieldError.js";

interface SubmitFieldProps {
  spec: SubmitSpec;
  /** The submit text: a number as typed or chosen, a card id, "accept" or "reject", or the dollars of a contribution. */
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  /** True when the seat may leave the choice out, so the control says so. */
  optional: boolean;
}

type Spec<K extends SubmitSpec["kind"]> = Extract<SubmitSpec, { kind: K }>;

interface ControlProps<K extends SubmitSpec["kind"]> {
  spec: Spec<K>;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
}

/** The props of a radio group: the control, and whether the seat may leave the choice out. */
type RadioProps<K extends SubmitSpec["kind"]> = ControlProps<K> & { optional: boolean };

/** Tickets: a whole number, typed, from the spec's minimum to its maximum. */
function TicketsControl({ spec, value, onChange, error }: ControlProps<"tickets">) {
  const id = useId();
  const helpId = useId();
  const errorId = useId();
  return (
    <div className="field reply-count">
      <label htmlFor={id} className="field-label">
        Tickets
      </label>
      <input
        id={id}
        className="input input--count"
        type="number"
        inputMode="numeric"
        min={spec.min}
        max={spec.max}
        step={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy(helpId, error !== undefined && errorId)}
      />
      <p id={helpId} className="help">
        A whole number from {spec.min} to {spec.max}.
      </p>
      <FieldError id={errorId} message={error} />
    </div>
  );
}

/**
 * The first radio of an optional group: it sends no choice, and it is selected while the choice is empty. The forced groups
 * have none, since the engine asks for a choice there.
 */
function NoChoiceRadio({
  name,
  choice,
  onChange,
  error,
  errorId,
}: {
  name: string;
  choice: string;
  onChange: (value: string) => void;
  error: string | undefined;
  errorId: string;
}) {
  return (
    <label className="choice">
      <input
        type="radio"
        name={name}
        value=""
        checked={choice === ""}
        onChange={() => onChange("")}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy(error !== undefined && errorId)}
      />
      <span className="choice-title">No choice this turn</span>
    </label>
  );
}

/** A number: one radio button for each number from 1 to the spec's maximum. */
function NumberControl({ spec, value, onChange, error, optional }: RadioProps<"number">) {
  const name = useId();
  const helpId = useId();
  const errorId = useId();
  const numbers = Array.from({ length: spec.max - spec.min + 1 }, (_, index) => spec.min + index);
  return (
    <fieldset
      className="field field--wide"
      aria-describedby={describedBy(helpId, error !== undefined && errorId)}
    >
      <legend className="field-label">Number</legend>
      <p id={helpId} className="help">
        Choose one number, from {spec.min} to {spec.max}.
      </p>
      <div className="choice-group">
        {optional && (
          <NoChoiceRadio
            name={name}
            choice={value}
            onChange={onChange}
            error={error}
            errorId={errorId}
          />
        )}
        {numbers.map((number) => (
          <label key={number} className="choice">
            <input
              type="radio"
              name={name}
              value={String(number)}
              checked={value === String(number)}
              onChange={() => onChange(String(number))}
              aria-invalid={error !== undefined}
              aria-describedby={describedBy(error !== undefined && errorId)}
            />
            <span className="choice-title num">{number}</span>
          </label>
        ))}
      </div>
      <FieldError id={errorId} message={error} />
    </fieldset>
  );
}

/** A contribution: whole dollars, typed, from $0 up to the stack's whole dollars (the engine's own rule). */
function ContributionControl({ spec, value, onChange, error }: ControlProps<"contribution">) {
  const id = useId();
  const helpId = useId();
  const errorId = useId();
  const wholeDollars = Math.floor(spec.max / 100);
  return (
    <div className="field reply-count">
      <label htmlFor={id} className="field-label">
        Contribution in dollars
      </label>
      <input
        id={id}
        className="input input--count"
        type="number"
        inputMode="numeric"
        min={0}
        max={wholeDollars}
        step={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy(helpId, error !== undefined && errorId)}
      />
      <p id={helpId} className="help">
        Whole dollars, from $0 to {formatMoney(wholeDollars * 100)}.
      </p>
      <FieldError id={errorId} message={error} />
    </div>
  );
}

/** A prize card: one radio button for each card that is on offer. */
function PrizeControl({ spec, value, onChange, error, optional }: RadioProps<"prize">) {
  const name = useId();
  const helpId = useId();
  const errorId = useId();
  return (
    <fieldset
      className="field field--wide"
      aria-describedby={describedBy(helpId, error !== undefined && errorId)}
    >
      <legend className="field-label">Prize card</legend>
      <p id={helpId} className="help">
        Choose one card.
      </p>
      <div className="choice-group">
        {optional && (
          <NoChoiceRadio
            name={name}
            choice={value}
            onChange={onChange}
            error={error}
            errorId={errorId}
          />
        )}
        {spec.options.map((option) => (
          <label key={option.id} className="choice">
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={value === option.id}
              onChange={() => onChange(option.id)}
              aria-invalid={error !== undefined}
              aria-describedby={describedBy(error !== undefined && errorId)}
            />
            <span className="choice-title">{option.label}</span>
          </label>
        ))}
      </div>
      <FieldError id={errorId} message={error} />
    </fieldset>
  );
}

/** A vote: accept or reject the proposal on the table. */
function VoteControl({ value, onChange, error, optional }: RadioProps<"vote">) {
  const name = useId();
  const helpId = useId();
  const errorId = useId();
  const options: { value: "accept" | "reject"; label: string }[] = [
    { value: "accept", label: "Accept" },
    { value: "reject", label: "Reject" },
  ];
  return (
    <fieldset
      className="field field--wide"
      aria-describedby={describedBy(helpId, error !== undefined && errorId)}
    >
      <legend className="field-label">Your vote</legend>
      <p id={helpId} className="help">
        Accept or reject the proposal.
      </p>
      <div className="choice-group">
        {optional && (
          <NoChoiceRadio
            name={name}
            choice={value}
            onChange={onChange}
            error={error}
            errorId={errorId}
          />
        )}
        {options.map((option) => (
          <label key={option.value} className="choice">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              aria-invalid={error !== undefined}
              aria-describedby={describedBy(error !== undefined && errorId)}
            />
            <span className="choice-title">{option.label}</span>
          </label>
        ))}
      </div>
      <FieldError id={errorId} message={error} />
    </fieldset>
  );
}

/** The group that labels a choice as optional, with the words that say what an empty choice does. */
function OptionalChoice({ children }: { children: ReactNode }) {
  const helpId = useId();
  return (
    <fieldset className="field field--wide submit-optional" aria-describedby={helpId}>
      <legend className="field-label">Submit your choice now (optional)</legend>
      <p id={helpId} className="help">
        Leave the choice empty to reply without one: a message, or an empty turn, is still sent.
      </p>
      {children}
    </fieldset>
  );
}

/** The submit control of the request, the one that matches its kind. */
export function SubmitField({ spec, value, onChange, error, optional }: SubmitFieldProps) {
  const control = (() => {
    switch (spec.kind) {
      case "tickets":
        return <TicketsControl spec={spec} value={value} onChange={onChange} error={error} />;
      case "number":
        return (
          <NumberControl
            spec={spec}
            value={value}
            onChange={onChange}
            error={error}
            optional={optional}
          />
        );
      case "contribution":
        return <ContributionControl spec={spec} value={value} onChange={onChange} error={error} />;
      case "prize":
        return (
          <PrizeControl
            spec={spec}
            value={value}
            onChange={onChange}
            error={error}
            optional={optional}
          />
        );
      case "vote":
        return (
          <VoteControl
            spec={spec}
            value={value}
            onChange={onChange}
            error={error}
            optional={optional}
          />
        );
    }
  })();
  return optional ? <OptionalChoice>{control}</OptionalChoice> : control;
}
