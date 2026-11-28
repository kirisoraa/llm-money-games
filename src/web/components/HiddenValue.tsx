/**
 * The one treatment for hidden information: a diagonal hatch, an inline lock icon and the label "Hidden from
 * players". Every hidden value in the app uses this component, so the viewer always sees the same mark.
 *
 * The compact variant is the same mark without the label, for table cells and log lines. It keeps the lock and the
 * hatch, and its accessible name and tooltip are the label, so the meaning is still there. A legend line says what the
 * mark means where the marks are many (see Scoreboard and ChatLog). A compact mark is not a tab stop unless the caller
 * asks for one with `focusable`: the chat does, so a keyboard user reaches each mark's name and tooltip, while the
 * scoreboard leaves its marks out of the tab order, because its legend already explains them.
 */

import { HIDDEN_LABEL } from "../format.js";

interface HiddenValueProps {
  /** True for the small mark without the visible label, for cells and log lines. */
  compact?: boolean;
  /** True when a compact mark takes the keyboard focus (tabIndex 0). It has no effect on the full mark. */
  focusable?: boolean;
}

export function HiddenValue({ compact = false, focusable = false }: HiddenValueProps) {
  if (compact) {
    return (
      <span
        className="hidden-value hidden-value--compact"
        role="img"
        aria-label={HIDDEN_LABEL}
        title={HIDDEN_LABEL}
        tabIndex={focusable ? 0 : undefined}
      >
        <HiddenIcon />
      </span>
    );
  }
  return (
    <span className="hidden-value">
      <HiddenIcon />
      <span>{HIDDEN_LABEL}</span>
    </span>
  );
}

function HiddenIcon() {
  return (
    <svg className="hidden-value-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="3" y="7" width="10" height="7" />
      <path d="M5 7V5a3 3 0 0 1 6 0v2" />
    </svg>
  );
}
