import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SeatLabel } from "./SeatLabel.js";

describe("SeatLabel", () => {
  afterEach(() => {
    cleanup();
  });

  it("sets the seat number in the mono face, with the name and the seat colour", () => {
    const { container } = render(<SeatLabel seat={1} names={["Ann", "Ben"]} />);
    const seat = container.querySelector(".seat");
    expect(seat?.textContent).toBe("Seat 2 · Ben");
    expect(seat?.getAttribute("style")).toContain("var(--seat-2)");
    expect(seat?.querySelector(".num")?.textContent).toBe("2");
  });

  it("leaves out the name when it is blank", () => {
    const { container } = render(<SeatLabel seat={4} names={["Ann", "Ben", "Cy", "Dee", "  "]} />);
    expect(container.querySelector(".seat")?.textContent).toBe("Seat 5");
  });
});
