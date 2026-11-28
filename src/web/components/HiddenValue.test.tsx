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
  });
});
