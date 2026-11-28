/**
 * Taking the car is final, so it has a confirmation step: the first button only opens the question, and the reply is sent
 * when the user confirms. The text says what the car does (RULES.md, section 9.15): the holder receives the whole
 * briefcase, the other seats get nothing from it, and Game 5 ends at once.
 */

import { useId, useState } from "react";
import { describedBy, FieldError } from "./FieldError.js";

interface TakeCarControlProps {
  /** Sends the reply with the car. Called only after the user confirms. */
  onConfirm: () => void;
  error: string | undefined;
  disabled: boolean;
}

export function TakeCarControl({ onConfirm, error, disabled }: TakeCarControlProps) {
  const [asking, setAsking] = useState(false);
  const titleId = useId();
  const helpId = useId();
  const errorId = useId();
  return (
    <div
      className="field field--wide take-car"
      aria-describedby={describedBy(error !== undefined && errorId)}
    >
      {asking ? (
        <div className="confirm" role="group" aria-labelledby={titleId} aria-describedby={helpId}>
          <p id={titleId} className="confirm-title">
            Take the car?
          </p>
          <p id={helpId} className="help">
            The holder receives the whole briefcase. The other seats get nothing from it, and Game 5
            ends at once.
          </p>
          <div className="confirm-actions">
            <button
              type="button"
              className="button button--primary"
              disabled={disabled}
              onClick={() => {
                setAsking(false);
                onConfirm();
              }}
            >
              Confirm: take the car
            </button>
            <button type="button" className="button" onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button
            type="button"
            className="button"
            disabled={disabled}
            onClick={() => setAsking(true)}
            aria-invalid={error !== undefined}
            aria-describedby={describedBy(error !== undefined && errorId)}
          >
            Take the car
          </button>
        </div>
      )}
      <FieldError id={errorId} message={error} />
    </div>
  );
}
