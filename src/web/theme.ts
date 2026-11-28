/**
 * The colour theme. The theme follows the system preference until the user toggles it. A toggle sets
 * data-theme on <html>, and tokens.css reads that attribute (see styles/tokens.css).
 */

import { useEffect, useState } from "react";

export type Theme = "light" | "dark";

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The theme that the system prefers. Light when the browser cannot tell. */
export function systemTheme(): Theme {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches
    ? "dark"
    : "light";
}

/**
 * The theme that data-theme on <html> names when it is already set, such as by a script before the app loads.
 * Null when the attribute is missing or names no theme, so the system preference applies.
 */
function explicitThemeOnPage(): Theme | null {
  const value = document.documentElement.dataset.theme;
  return value === "light" || value === "dark" ? value : null;
}

/** The theme and a function that flips it. The choice is written to data-theme on <html>. */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [explicit, setExplicit] = useState<Theme | null>(explicitThemeOnPage);
  const [system, setSystem] = useState<Theme>(systemTheme);

  // While the user has not chosen a theme, the page follows changes of the system preference.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia(DARK_QUERY);
    const onChange = (event: MediaQueryListEvent): void =>
      setSystem(event.matches ? "dark" : "light");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (explicit === null) {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = explicit;
    }
  }, [explicit]);

  const theme = explicit ?? system;
  return {
    theme,
    toggleTheme: () => setExplicit(theme === "light" ? "dark" : "light"),
  };
}
