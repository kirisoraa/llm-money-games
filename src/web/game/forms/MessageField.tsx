/**
 * The optional message of a reply, with a counter of its characters. The counter counts the text as the engine checks it:
 * without the spaces at its ends, in characters (not in UTF-16 units).
 */

import { useId } from "react";
import { MAX_MESSAGE_CHARS } from "../../../engine/flow/reply.js";
import { describedBy, FieldError } from "./FieldError.js";

interface MessageFieldProps {
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  /** True while the reply form takes no reply, so the field is shown with its text and cannot be changed. */
  disabled?: boolean;
}

export function MessageField({ value, onChange, error, disabled = false }: MessageFieldProps) {
  const id = useId();
  const counterId = useId();
  const errorId = useId();
  const length = Array.from(value.trim()).length;
  return (
    <div className="field field--wide">
      <label htmlFor={id} className="field-label">
        Message to the table <span className="help">(optional)</span>
      </label>
      <textarea
        id={id}
        className="input input--area"
        rows={3}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy(counterId, error !== undefined && errorId)}
      />
      <p id={counterId} className="help">
        {length} of {MAX_MESSAGE_CHARS} characters
      </p>
      <FieldError id={errorId} message={error} />
    </div>
  );
}
