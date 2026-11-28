import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TakeCarControl } from "./TakeCarControl.js";

afterEach(() => {
  cleanup();
});

describe("TakeCarControl", () => {
  it("does not send anything on the first press: it asks for a confirmation, and says what the car does", () => {
    const onConfirm = vi.fn();
    render(<TakeCarControl onConfirm={onConfirm} error={undefined} disabled={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Take the car" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Take the car?" })).toBeTruthy();
    expect(
      screen.getByText(
        /The holder receives the whole briefcase\. The other seats get nothing from it, and Game 5 ends at once\./,
      ),
    ).toBeTruthy();
  });

  it("sends the reply only when the user confirms, and then closes the question", () => {
    const onConfirm = vi.fn();
    render(<TakeCarControl onConfirm={onConfirm} error={undefined} disabled={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Take the car" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm: take the car" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("group", { name: "Take the car?" })).toBeNull();
  });

  it("goes back without sending when the user cancels", () => {
    const onConfirm = vi.fn();
    render(<TakeCarControl onConfirm={onConfirm} error={undefined} disabled={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Take the car" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Take the car" })).toBeTruthy();
  });

  it("shows the reason it cannot be sent, linked to the control", () => {
    render(
      <TakeCarControl
        onConfirm={vi.fn()}
        error="Send either a proposal or taking the car, not both."
        disabled={false}
      />,
    );
    const control = screen.getByRole("button", { name: "Take the car" }).closest(".take-car");
    const error = screen.getByText("Send either a proposal or taking the car, not both.");
    expect(control?.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
    // The button that takes the car is the control that holds the error, so it is the focus of a failed check.
    const trigger = screen.getByRole("button", { name: "Take the car" });
    expect(trigger.getAttribute("aria-invalid")).toBe("true");
    expect(trigger.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  });
});
