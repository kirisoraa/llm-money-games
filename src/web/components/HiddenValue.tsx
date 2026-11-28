/**
 * The one treatment for hidden information: a diagonal hatch, an inline lock icon and the label "Hidden from
 * players". Every hidden value in the app uses this component, so the viewer always sees the same mark.
 */

import { HIDDEN_LABEL } from "../format.js";

export function HiddenValue() {
  return (
    <span className="hidden-value">
      <svg className="hidden-value-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <rect x="3" y="7" width="10" height="7" />
        <path d="M5 7V5a3 3 0 0 1 6 0v2" />
      </svg>
      <span>{HIDDEN_LABEL}</span>
    </span>
  );
}
