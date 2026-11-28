import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NAMES } from "./__fixtures__/runView.js";
import { Reveal, type RevealItem } from "./Reveal.js";

const ITEMS: RevealItem[] = [
  { seat: 0, value: "Rock" },
  { seat: 1, value: "Paper" },
  { seat: 2, value: "Scissors" },
];
const RESULT = "Seat 3 · Cid wins the round.";
/** Three items and the result line make four steps. */
const STEP_MS = 200;

/** Sets the motion token the way tokens.css does, on the root element. */
function setMotion(value: string | null): void {
  if (value === null) {
    document.documentElement.style.removeProperty("--motion-base");
  } else {
    document.documentElement.style.setProperty("--motion-base", value);
  }
}

/** A matchMedia that reports the reduced-motion preference as given. */
function stubReducedMotion(matches: boolean): void {
  window.matchMedia = vi.fn(() => ({
    matches,
    media: "(prefers-reduced-motion: reduce)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function shownItems(container: HTMLElement): number {
  return container.querySelectorAll(".reveal-item").length;
}

function resultElement(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>(".reveal-result");
}

function renderReveal(id = "run-1:entry-7", items: RevealItem[] = ITEMS) {
  return render(<Reveal id={id} items={items} result={RESULT} names={NAMES} />);
}

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  setMotion("200ms");
  stubReducedMotion(false);
  // Start every test with focus on the body, the state of a page with nothing focused.
  (document.activeElement as HTMLElement | null)?.blur();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setMotion(null);
  Reflect.deleteProperty(window, "matchMedia");
});

describe("Reveal", () => {
  it("shows the items one at a time and then the result, and does not announce the result itself", () => {
    const { container } = renderReveal();
    expect(shownItems(container)).toBe(0);
    expect(resultElement(container)).toBeNull();

    advance(STEP_MS);
    expect(shownItems(container)).toBe(1);
    advance(STEP_MS);
    expect(shownItems(container)).toBe(2);
    advance(STEP_MS);
    expect(shownItems(container)).toBe(3);
    // The result comes last.
    expect(resultElement(container)).toBeNull();

    advance(STEP_MS);
    expect(resultElement(container)?.textContent).toBe(RESULT);
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    // The shared announcer reads the result, so the reveal has no polite region of its own.
    expect(container.querySelector('[aria-live="polite"]')).toBeNull();
  });

  it("marks the reveal complete only when every step is shown, which turns the item fade off", () => {
    const { container } = renderReveal();
    expect(container.querySelector(".reveal")?.hasAttribute("data-complete")).toBe(false);
    advance(STEP_MS * 3);
    expect(container.querySelector(".reveal")?.hasAttribute("data-complete")).toBe(false);
    advance(STEP_MS);
    expect(container.querySelector(".reveal")?.getAttribute("data-complete")).toBe("true");
  });

  it("a skipped reveal is complete at once, so its items do not fade in", () => {
    const { container } = renderReveal();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(container.querySelector(".reveal")?.getAttribute("data-complete")).toBe("true");
  });

  it("shows each seat with its name", () => {
    const { container } = renderReveal();
    advance(STEP_MS);
    expect(container.querySelector(".reveal-seat")?.textContent).toBe("Seat 1 · Ann");
    expect(container.querySelector(".reveal-value")?.textContent).toBe("Rock");
  });

  it("keeps the whole reveal within 2.5 seconds, even when the motion token is long", () => {
    setMotion("2000ms");
    const { container } = renderReveal();
    // Four steps at 2000 ms would take 8 seconds, so each step is cut to 625 ms.
    advance(2499);
    expect(resultElement(container)).toBeNull();
    advance(1);
    expect(resultElement(container)?.textContent).toBe(RESULT);
  });

  it("Skip shows the final state at once, moves focus to the result, and stops the timers", () => {
    const { container } = renderReveal();
    advance(STEP_MS);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));

    expect(shownItems(container)).toBe(3);
    expect(resultElement(container)?.textContent).toBe(RESULT);
    expect(document.activeElement).toBe(resultElement(container));
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
    // No step of the cancelled sequence runs later and takes the final state back, not even for one step.
    advance(STEP_MS);
    expect(shownItems(container)).toBe(3);
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
    advance(STEP_MS * 3);
    expect(shownItems(container)).toBe(3);
    expect(resultElement(container)?.textContent).toBe(RESULT);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("moves focus to the result when the sequence ends while the Skip button has focus", () => {
    const { container } = renderReveal();
    const skip = screen.getByRole("button", { name: "Skip" });
    skip.focus();
    advance(STEP_MS * 4);

    expect(document.activeElement).toBe(resultElement(container));
  });

  it("does not move focus when the sequence ends and focus is elsewhere", () => {
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    outside.focus();
    renderReveal();
    advance(STEP_MS * 4);

    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  describe("Escape", () => {
    it("skips the reveal that contains focus, and only that reveal takes focus", () => {
      const first = renderReveal("run-1:entry-1");
      const second = renderReveal("run-1:entry-2");
      const skip = within(second.container).getByRole("button", { name: "Skip" });
      skip.focus();
      fireEvent.keyDown(skip, { key: "Escape" });

      expect(shownItems(second.container)).toBe(3);
      expect(resultElement(second.container)?.textContent).toBe(RESULT);
      expect(document.activeElement).toBe(resultElement(second.container));
      // The other reveal is not skipped and keeps playing.
      expect(shownItems(first.container)).toBe(0);
      expect(resultElement(first.container)).toBeNull();
      advance(STEP_MS);
      expect(shownItems(first.container)).toBe(1);
    });

    it("with focus on the body, skips every reveal, and only the first takes focus", () => {
      const first = renderReveal("run-1:entry-1");
      const second = renderReveal("run-1:entry-2");
      expect(document.activeElement).toBe(document.body);
      fireEvent.keyDown(window, { key: "Escape" });

      expect(resultElement(first.container)?.textContent).toBe(RESULT);
      expect(resultElement(second.container)?.textContent).toBe(RESULT);
      expect(shownItems(first.container)).toBe(3);
      expect(shownItems(second.container)).toBe(3);
      expect(document.activeElement).toBe(resultElement(first.container));
      // Neither sequence runs later, and the second reveal does not take focus back.
      advance(STEP_MS * 4);
      expect(shownItems(first.container)).toBe(3);
      expect(shownItems(second.container)).toBe(3);
      expect(document.activeElement).toBe(resultElement(first.container));
    });

    it("does nothing when focus is on an element outside every reveal", () => {
      const outside = document.createElement("button");
      document.body.appendChild(outside);
      outside.focus();
      const { container } = renderReveal();
      fireEvent.keyDown(outside, { key: "Escape" });

      expect(shownItems(container)).toBe(0);
      expect(screen.getByRole("button", { name: "Skip" })).toBeTruthy();
      expect(document.activeElement).toBe(outside);
      outside.remove();
    });

    it("does nothing when an earlier listener has already handled the press", () => {
      const handled = (event: KeyboardEvent) => event.preventDefault();
      window.addEventListener("keydown", handled);
      try {
        const { container } = renderReveal();
        const notCancelled = fireEvent.keyDown(window, { key: "Escape", cancelable: true });

        expect(notCancelled).toBe(false);
        expect(shownItems(container)).toBe(0);
        advance(STEP_MS * 4);
        expect(resultElement(container)?.textContent).toBe(RESULT);
      } finally {
        window.removeEventListener("keydown", handled);
      }
    });
  });

  describe("reduced motion", () => {
    it("with the reduced-motion preference, shows the final state at once and runs no timer", () => {
      stubReducedMotion(true);
      const { container } = renderReveal();

      expect(shownItems(container)).toBe(3);
      expect(resultElement(container)?.textContent).toBe(RESULT);
      expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      advance(STEP_MS * 4);
      expect(shownItems(container)).toBe(3);
    });

    it("with a motion token of zero, shows the final state at once", () => {
      setMotion("0ms");
      const { container } = renderReveal();

      expect(shownItems(container)).toBe(3);
      expect(resultElement(container)?.textContent).toBe(RESULT);
    });

    it("with a motion token that cannot be read, shows the final state at once", () => {
      setMotion(null);
      const { container } = renderReveal();

      expect(shownItems(container)).toBe(3);
      expect(resultElement(container)?.textContent).toBe(RESULT);
    });
  });

  describe("play once", () => {
    it("a finished reveal, shown again in the session, shows its final state without animation", () => {
      const first = renderReveal();
      advance(STEP_MS * 4);
      expect(resultElement(first.container)?.textContent).toBe(RESULT);
      first.unmount();

      const { container } = renderReveal();
      expect(shownItems(container)).toBe(3);
      expect(resultElement(container)?.textContent).toBe(RESULT);
      expect(vi.getTimerCount()).toBe(0);
      expect(sessionStorage.getItem("reveal:run-1:entry-7")).toBe("played");
    });

    it("a skipped reveal stays played: shown again, it does not animate", () => {
      const first = renderReveal();
      fireEvent.click(screen.getByRole("button", { name: "Skip" }));
      first.unmount();

      const { container } = renderReveal();
      expect(shownItems(container)).toBe(3);
      expect(resultElement(container)?.textContent).toBe(RESULT);
      advance(STEP_MS * 4);
      expect(shownItems(container)).toBe(3);
    });

    it("a reveal that was unmounted part way through shows its final state on return, and does not start again", () => {
      const first = renderReveal();
      advance(STEP_MS);
      first.unmount();

      const { container } = renderReveal();
      expect(shownItems(container)).toBe(3);
      expect(resultElement(container)?.textContent).toBe(RESULT);
      advance(STEP_MS * 4);
      expect(shownItems(container)).toBe(3);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("a different id plays its own sequence", () => {
      const first = renderReveal("run-1:entry-7");
      advance(STEP_MS * 4);
      first.unmount();

      const { container } = renderReveal("run-1:entry-8");
      expect(shownItems(container)).toBe(0);
      advance(STEP_MS * 4);
      expect(resultElement(container)?.textContent).toBe(RESULT);
    });

    it("two runs with the same log entry id both play, because the id carries the run id", () => {
      const runA = renderReveal("run-a:entry-7");
      advance(STEP_MS * 4);
      expect(resultElement(runA.container)?.textContent).toBe(RESULT);
      runA.unmount();

      const runB = renderReveal("run-b:entry-7");
      expect(shownItems(runB.container)).toBe(0);
      expect(resultElement(runB.container)).toBeNull();
      advance(STEP_MS * 4);
      expect(resultElement(runB.container)?.textContent).toBe(RESULT);
      expect(sessionStorage.getItem("reveal:run-a:entry-7")).toBe("played");
      expect(sessionStorage.getItem("reveal:run-b:entry-7")).toBe("played");
    });

    it("plays the sequence when session storage is unavailable", () => {
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("storage is off");
      });
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("storage is off");
      });
      const { container } = renderReveal();
      advance(STEP_MS * 4);

      expect(resultElement(container)?.textContent).toBe(RESULT);
    });
  });
});
