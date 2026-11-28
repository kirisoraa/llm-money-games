import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "./components/ThemeToggle.js";
import { systemTheme, useTheme } from "./theme.js";

/** A stand-in for matchMedia that reports the given preference and keeps the change listeners. */
function stubPreference(prefersDark: boolean): {
  listeners: ((event: MediaQueryListEvent) => void)[];
} {
  const listeners: ((event: MediaQueryListEvent) => void)[] = [];
  const query = {
    matches: prefersDark,
    media: "(prefers-color-scheme: dark)",
    addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.push(listener);
    },
    removeEventListener: () => undefined,
  };
  window.matchMedia = vi.fn(() => query) as unknown as typeof window.matchMedia;
  return { listeners };
}

/** The theme toggle with the theme hook, as the app uses them. */
function ThemeHarness() {
  const { theme, toggleTheme } = useTheme();
  return <ThemeToggle theme={theme} onToggle={toggleTheme} />;
}

describe("the theme", () => {
  beforeEach(() => {
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    cleanup();
    delete document.documentElement.dataset.theme;
    Reflect.deleteProperty(window, "matchMedia");
    vi.restoreAllMocks();
  });

  it("follows the system preference when no theme is chosen", () => {
    stubPreference(true);
    expect(systemTheme()).toBe("dark");
    render(<ThemeHarness />);
    expect(screen.getByRole("button", { name: "Theme: dark" })).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("uses light when the browser cannot tell the preference", () => {
    Reflect.deleteProperty(window, "matchMedia");
    expect(systemTheme()).toBe("light");
    render(<ThemeHarness />);
    expect(screen.getByRole("button", { name: "Theme: light" })).toBeTruthy();
  });

  it("keeps a theme that the page already set on <html>", () => {
    stubPreference(false);
    document.documentElement.dataset.theme = "dark";
    render(<ThemeHarness />);
    expect(screen.getByRole("button", { name: "Theme: dark" })).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("flips the theme on each click and writes it to data-theme on <html>", () => {
    stubPreference(false);
    render(<ThemeHarness />);

    fireEvent.click(screen.getByRole("button", { name: "Theme: light" }));
    expect(screen.getByRole("button", { name: "Theme: dark" })).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe("dark");

    fireEvent.click(screen.getByRole("button", { name: "Theme: dark" }));
    expect(screen.getByRole("button", { name: "Theme: light" })).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("follows a change of the system preference until the user chooses", () => {
    const { listeners } = stubPreference(false);
    render(<ThemeHarness />);

    act(() => {
      for (const listener of listeners) {
        listener({ matches: true } as MediaQueryListEvent);
      }
    });
    expect(screen.getByRole("button", { name: "Theme: dark" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Theme: dark" }));
    act(() => {
      for (const listener of listeners) {
        listener({ matches: false } as MediaQueryListEvent);
      }
    });
    expect(screen.getByRole("button", { name: "Theme: light" })).toBeTruthy();
  });
});
