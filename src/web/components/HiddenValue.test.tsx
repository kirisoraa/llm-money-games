import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HiddenValue } from "./HiddenValue.js";

describe("HiddenValue", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows the one hidden treatment: the label, a decorative lock and the hatch class", () => {
    const { container } = render(<HiddenValue />);
    expect(screen.getByText("Hidden from players")).toBeTruthy();
    const icon = container.querySelector("svg");
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".hidden-value")).not.toBeNull();
    expect(container.querySelector(".hidden-value--compact")).toBeNull();
  });

  it("the compact mark has no visible label, but keeps the lock, the hatch and the accessible name", () => {
    const { container } = render(<HiddenValue compact />);
    const mark = screen.getByRole("img", { name: "Hidden from players" });
    expect(mark.classList.contains("hidden-value")).toBe(true);
    expect(mark.classList.contains("hidden-value--compact")).toBe(true);
    expect(mark.getAttribute("title")).toBe("Hidden from players");
    expect(mark.textContent).toBe("");
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByText("Hidden from players")).toBeNull();
  });

  it("the compact mark is not a tab stop by default, so a table of marks adds no tab stops", () => {
    const { unmount } = render(<HiddenValue compact />);
    expect(screen.getByRole("img", { name: "Hidden from players" }).hasAttribute("tabindex")).toBe(
      false,
    );
    unmount();

    const { container } = render(<HiddenValue />);
    expect(container.querySelector(".hidden-value")?.hasAttribute("tabindex")).toBe(false);
  });

  it("the compact mark takes the keyboard focus when it is asked to, so its name and tooltip can be reached", () => {
    const { container } = render(<HiddenValue compact focusable />);
    expect(screen.getByRole("img", { name: "Hidden from players" }).tabIndex).toBe(0);
    expect(container.querySelector(".hidden-value")?.hasAttribute("tabindex")).toBe(true);
  });

  it("the full mark has no tab stop, even when focusable is set, because it is not a compact mark", () => {
    const { container } = render(<HiddenValue focusable />);
    expect(container.querySelector(".hidden-value")?.hasAttribute("tabindex")).toBe(false);
  });
});
