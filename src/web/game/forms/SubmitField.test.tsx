import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SubmitSpec } from "../../../engine/types.js";
import { SubmitField } from "./SubmitField.js";

afterEach(() => {
  cleanup();
});

describe("SubmitField: tickets", () => {
  const spec: SubmitSpec = { kind: "tickets", min: 0, max: 20 };

  it("is a whole-number input from the minimum to the maximum, labelled and described", () => {
    render(
      <SubmitField spec={spec} value="" onChange={vi.fn()} error={undefined} optional={false} />,
    );
    const input = screen.getByLabelText("Tickets") as HTMLInputElement;
    expect(input.type).toBe("number");
    expect(input.min).toBe("0");
    expect(input.max).toBe("20");
    expect(input.step).toBe("1");
    expect(input.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("A whole number from 0 to 20.")).toBeTruthy();
  });

  it("reports what is typed, and links its error to the input", () => {
    const onChange = vi.fn();
    render(
      <SubmitField
        spec={spec}
        value="25"
        onChange={onChange}
        error="Tickets must be a whole number from 0 to 20."
        optional={false}
      />,
    );
    const input = screen.getByLabelText("Tickets") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "12" } });
    expect(onChange).toHaveBeenCalledWith("12");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const error = screen.getByText("Tickets must be a whole number from 0 to 20.");
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  });
});

describe("SubmitField: number", () => {
  it("is a radio group with one button for each number from 1 to the maximum", () => {
    const onChange = vi.fn();
    render(
      <SubmitField
        spec={{ kind: "number", min: 1, max: 5 }}
        value="2"
        onChange={onChange}
        error={undefined}
        optional={false}
      />,
    );
    const radios = screen.getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((radio) => radio.value)).toEqual(["1", "2", "3", "4", "5"]);
    expect(radios[1]?.checked).toBe(true);
    fireEvent.click(radios[4] as HTMLInputElement);
    expect(onChange).toHaveBeenCalledWith("5");
    expect(screen.getByRole("group", { name: "Number" })).toBeTruthy();
  });
});

describe("SubmitField: contribution", () => {
  it("types whole dollars up to the stack, and says so", () => {
    const onChange = vi.fn();
    // A stack of $1,500.75 allows whole dollars up to $1,500.00.
    render(
      <SubmitField
        spec={{ kind: "contribution", max: 150_075 }}
        value=""
        onChange={onChange}
        error={undefined}
        optional={false}
      />,
    );
    const input = screen.getByLabelText("Contribution in dollars") as HTMLInputElement;
    expect(input.max).toBe("1500");
    expect(input.min).toBe("0");
    expect(screen.getByText("Whole dollars, from $0 to $1,500.00.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "40" } });
    expect(onChange).toHaveBeenCalledWith("40");
  });
});

describe("SubmitField: prize", () => {
  it("is a radio group of the cards on offer, each with its label", () => {
    const onChange = vi.fn();
    render(
      <SubmitField
        spec={{
          kind: "prize",
          options: [
            { id: "gold", label: "Gold card" },
            { id: "silver", label: "Silver card" },
          ],
        }}
        value=""
        onChange={onChange}
        error={undefined}
        optional={false}
      />,
    );
    expect(screen.getByRole("group", { name: "Prize card" })).toBeTruthy();
    const gold = screen.getByLabelText("Gold card") as HTMLInputElement;
    expect(gold.value).toBe("gold");
    expect(gold.checked).toBe(false);
    fireEvent.click(screen.getByLabelText("Silver card"));
    expect(onChange).toHaveBeenCalledWith("silver");
  });
});

describe("SubmitField: vote", () => {
  it("offers accept or reject, and reports the choice", () => {
    const onChange = vi.fn();
    render(
      <SubmitField
        spec={{ kind: "vote" }}
        value=""
        onChange={onChange}
        error="Choose to accept or to reject."
        optional={false}
      />,
    );
    expect(screen.getByRole("group", { name: "Your vote" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Accept"));
    expect(onChange).toHaveBeenLastCalledWith("accept");
    fireEvent.click(screen.getByLabelText("Reject"));
    expect(onChange).toHaveBeenLastCalledWith("reject");
    expect(screen.getByText("Choose to accept or to reject.")).toBeTruthy();
  });
});

describe("SubmitField: an optional choice", () => {
  it("labels the choice as optional, and says that an empty choice sends no choice", () => {
    render(
      <SubmitField
        spec={{ kind: "tickets", min: 0, max: 20 }}
        value=""
        onChange={vi.fn()}
        error={undefined}
        optional
      />,
    );
    expect(screen.getByRole("group", { name: "Submit your choice now (optional)" })).toBeTruthy();
    expect(screen.getByText(/Leave the choice empty to reply without one/)).toBeTruthy();
    expect(screen.getByLabelText("Tickets")).toBeTruthy();
  });

  it("keeps the vote group inside the optional label, so the vote keeps its own name", () => {
    render(
      <SubmitField
        spec={{ kind: "vote" }}
        value=""
        onChange={vi.fn()}
        error={undefined}
        optional
      />,
    );
    const optional = screen.getByRole("group", { name: "Submit your choice now (optional)" });
    expect(within(optional).getByRole("group", { name: "Your vote" })).toBeTruthy();
  });

  it("does not add the optional label where the choice is required", () => {
    render(
      <SubmitField
        spec={{ kind: "vote" }}
        value=""
        onChange={vi.fn()}
        error={undefined}
        optional={false}
      />,
    );
    expect(screen.queryByText("Submit your choice now (optional)")).toBeNull();
  });
});

describe("SubmitField: the no-choice option of an optional radio group", () => {
  const number: SubmitSpec = { kind: "number", min: 1, max: 5 };
  const prize: SubmitSpec = {
    kind: "prize",
    options: [
      { id: "gold", label: "Gold card" },
      { id: "silver", label: "Silver card" },
    ],
  };

  it("leads a number group with No choice this turn, selected while the choice is empty", () => {
    const onChange = vi.fn();
    render(<SubmitField spec={number} value="" onChange={onChange} error={undefined} optional />);
    const radios = screen.getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((radio) => radio.value)).toEqual(["", "1", "2", "3", "4", "5"]);
    expect(screen.getByLabelText("No choice this turn")).toBe(radios[0]);
    expect(radios[0]?.checked).toBe(true);
    expect(radios.slice(1).some((radio) => radio.checked)).toBe(false);
  });

  it("clears a chosen number back to no choice, which sends an empty submit", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <SubmitField spec={number} value="3" onChange={onChange} error={undefined} optional />,
    );
    expect((screen.getByLabelText("No choice this turn") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByLabelText("No choice this turn"));
    expect(onChange).toHaveBeenLastCalledWith("");

    rerender(<SubmitField spec={number} value="" onChange={onChange} error={undefined} optional />);
    expect((screen.getByLabelText("No choice this turn") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText("4"));
    expect(onChange).toHaveBeenLastCalledWith("4");
  });

  it("leads a prize group with No choice this turn, and clears a chosen card to it", () => {
    const onChange = vi.fn();
    render(
      <SubmitField spec={prize} value="silver" onChange={onChange} error={undefined} optional />,
    );
    const none = screen.getByLabelText("No choice this turn") as HTMLInputElement;
    expect(none.value).toBe("");
    expect(none.checked).toBe(false);
    fireEvent.click(none);
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("leads a vote with No choice this turn, before accept and reject", () => {
    render(
      <SubmitField
        spec={{ kind: "vote" }}
        value=""
        onChange={vi.fn()}
        error={undefined}
        optional
      />,
    );
    const labels = screen.getAllByRole("radio").map((radio) => radio.closest("label")?.textContent);
    expect(labels).toEqual(["No choice this turn", "Accept", "Reject"]);
    expect((screen.getByLabelText("No choice this turn") as HTMLInputElement).checked).toBe(true);
  });

  it("has no no-choice radio in a forced group, where the choice is required", () => {
    for (const spec of [number, prize, { kind: "vote" } as const]) {
      const { unmount } = render(
        <SubmitField spec={spec} value="" onChange={vi.fn()} error={undefined} optional={false} />,
      );
      expect(screen.queryByLabelText("No choice this turn")).toBeNull();
      unmount();
    }
  });
});

describe("SubmitField: the errors of a radio group", () => {
  it("marks every radio of the group as invalid, and describes each with the error", () => {
    render(
      <SubmitField
        spec={{ kind: "number", min: 1, max: 5 }}
        value=""
        onChange={vi.fn()}
        error="Choose a number, from 1 to 5."
        optional={false}
      />,
    );
    const error = screen.getByText("Choose a number, from 1 to 5.");
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio.getAttribute("aria-invalid")).toBe("true");
      expect(radio.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
    }
  });
});
