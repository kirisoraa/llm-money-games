import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NAMES } from "../__fixtures__/runView.js";
import { SplitEditor } from "./SplitEditor.js";

afterEach(() => {
  cleanup();
});

/** A split editor for the $5,000.00 briefcase, with the given amounts. */
function renderEditor(
  amounts: string[],
  onChange = vi.fn(),
  error: string | undefined = undefined,
) {
  render(
    <SplitEditor
      legend="Proposal"
      help="A proposal ends your turn."
      amounts={amounts}
      onChange={onChange}
      briefcase={500_000}
      names={NAMES}
      error={error}
    />,
  );
  return onChange;
}

describe("SplitEditor", () => {
  it("has one dollar input for each seat, labelled with the seat", () => {
    renderEditor(["", "", "", "", ""]);
    const inputs = screen.getAllByRole("textbox") as HTMLInputElement[];
    expect(inputs).toHaveLength(5);
    expect(screen.getByLabelText("Seat 1 · Ann in dollars")).toBeTruthy();
    expect(screen.getByLabelText("Seat 5 · Eve in dollars")).toBeTruthy();
  });

  it("reports each change with the whole split, so the parent keeps all five amounts", () => {
    const onChange = renderEditor(["1000", "", "", "", ""]);
    fireEvent.change(screen.getByLabelText("Seat 3 · Cid in dollars"), {
      target: { value: "1500" },
    });
    expect(onChange).toHaveBeenCalledWith(["1000", "", "1500", "", ""]);
  });

  it("says the live difference: over, short, or adds up, once every seat has an amount", () => {
    const { unmount } = render(
      <SplitEditor
        legend="Proposal"
        help="h"
        amounts={["1000", "1000", "1000", "1000", "1000.01"]}
        onChange={vi.fn()}
        briefcase={500_000}
        names={NAMES}
        error={undefined}
      />,
    );
    expect(screen.getByText("Over by $0.01; the briefcase holds $5,000.00.")).toBeTruthy();
    unmount();

    renderEditor(["1000", "1000", "1000", "1000", "999"]);
    expect(screen.getByText("Short by $1.00; the briefcase holds $5,000.00.")).toBeTruthy();
  });

  it("says the sum so far while a seat is still blank", () => {
    renderEditor(["1000", "", "", "", ""]);
    expect(
      screen.getByText(
        "$1,000.00 entered so far; the briefcase holds $5,000.00. Enter every seat.",
      ),
    ).toBeTruthy();
  });

  it("announces the live line politely, and links its error to the group", () => {
    renderEditor(["", "", "", "", ""], vi.fn(), "Enter an amount for each of the 5 seats.");
    const status = screen.getByText(/Enter an amount for each seat/);
    expect(status.getAttribute("aria-live")).toBe("polite");
    const group = screen.getByRole("group", { name: "Proposal" });
    const error = screen.getByText("Enter an amount for each of the 5 seats.");
    expect(group.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  });
});

describe("SplitEditor: the seats that hold an error", () => {
  it("marks each seat input that holds the error, and describes it with the live line and the error", () => {
    render(
      <SplitEditor
        legend="Proposal"
        help="A proposal ends your turn."
        amounts={["1", "", "", "", ""]}
        onChange={vi.fn()}
        briefcase={500_000}
        names={NAMES}
        error="Enter an amount for each of the 5 seats."
        invalidSeats={[1, 2, 3, 4]}
      />,
    );
    const error = screen.getByText("Enter an amount for each of the 5 seats.");
    const status = screen.getByText(/entered so far/);
    const blank = screen.getByLabelText("Seat 2 · Ben in dollars");
    expect(blank.getAttribute("aria-invalid")).toBe("true");
    expect(blank.getAttribute("aria-describedby")?.split(" ")).toEqual(
      expect.arrayContaining([status.id, error.id]),
    );
    const filled = screen.getByLabelText("Seat 1 · Ann in dollars");
    expect(filled.getAttribute("aria-invalid")).toBe("false");
    expect(filled.getAttribute("aria-describedby")?.split(" ")).not.toContain(error.id);
  });
});
