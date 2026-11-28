/** The button that flips between the light and the dark theme. Its name shows the theme now in use. */

import type { Theme } from "../theme.js";

interface ThemeToggleProps {
  theme: Theme;
  onToggle: () => void;
}

export function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  return (
    <button type="button" className="button" onClick={onToggle}>
      {`Theme: ${theme}`}
    </button>
  );
}
