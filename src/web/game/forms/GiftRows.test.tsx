import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NAMES } from "../__fixtures__/runView.js";
import { MedalGiftRows, MoneyGiftRows } from "./GiftRows.js";

afterEach(() => {
  cleanup();
});

describe("MoneyGiftRows", () => {
  it("adds a blank row, and offers every seat but the giver as a receiver", () => {
    const onChange = vi.fn();
    render(
      <MoneyGiftRows
        from={3}
        names={NAMES}
        pool={20_000}
        rows={[]}
        onChange={onChange}
        error={undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add a money gift" }));
    expect(onChange).toHaveBeenCalledWith([{ to: null, dollars: "" }]);
    expect(screen.getByText(/You may give up to \$200\.00 in all\./)).toBeTruthy();
  });

  it("lists the receivers by name, leaving the giver out", () => {
    render(
      <MoneyGiftRows
        from={3}
        names={NAMES}
        pool={20_000}
        rows={[{ to: null, dollars: "" }]}
        onChange={vi.fn()}
        error={undefined}
      />,
    );
    const select = screen.getByLabelText("Gift 1: receiver") as HTMLSelectElement;
    const options = Array.from(select.options).map((option) => option.textContent);
    expect(options).toEqual([
      "Choose a seat",
      "Seat 1 · Ann",
      "Seat 2 · Ben",
      "Seat 3 · Cid",
      "Seat 5 · Eve",
    ]);
  });

  it("changes one row at a time, with the receiver as a 0-based seat and the amount as typed", () => {
    const onChange = vi.fn();
    render(
      <MoneyGiftRows
        from={3}
        names={NAMES}
        pool={null}
        rows={[
          { to: null, dollars: "" },
          { to: 0, dollars: "5" },
        ]}
        onChange={onChange}
        error={undefined}
      />,
    );
    fireEvent.change(screen.getByLabelText("Gift 2: receiver"), { target: { value: "1" } });
    expect(onChange).toHaveBeenLastCalledWith([
      { to: null, dollars: "" },
      { to: 1, dollars: "5" },
    ]);
    fireEvent.change(screen.getByLabelText("Gift 1: dollars"), { target: { value: "12.50" } });
    expect(onChange).toHaveBeenLastCalledWith([
      { to: null, dollars: "12.50" },
      { to: 0, dollars: "5" },
    ]);
  });

  it("removes a row, and keeps the others", () => {
    const onChange = vi.fn();
    render(
      <MoneyGiftRows
        from={3}
        names={NAMES}
        pool={null}
        rows={[
          { to: 0, dollars: "1" },
          { to: 1, dollars: "2" },
        ]}
        onChange={onChange}
        error={undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove gift 1" }));
    expect(onChange).toHaveBeenCalledWith([{ to: 1, dollars: "2" }]);
  });

  it("shows its error, linked to the group", () => {
    render(
      <MoneyGiftRows
        from={3}
        names={NAMES}
        pool={null}
        rows={[{ to: 0, dollars: "" }]}
        onChange={vi.fn()}
        error="Each gift needs a seat and an amount."
      />,
    );
    const group = screen.getByRole("group", { name: "Money gifts" });
    const error = screen.getByText("Each gift needs a seat and an amount.");
    expect(group.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  });
});

describe("MedalGiftRows", () => {
  it("says how many medals the seat holds, and sends the count as typed", () => {
    const onChange = vi.fn();
    render(
      <MedalGiftRows
        from={0}
        names={NAMES}
        held={1}
        rows={[{ to: 2, count: "" }]}
        onChange={onChange}
        error={undefined}
      />,
    );
    expect(screen.getByText(/You hold 1 medal\./)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Medal gift 1: medals"), { target: { value: "1" } });
    expect(onChange).toHaveBeenLastCalledWith([{ to: 2, count: "1" }]);
    const select = screen.getByLabelText("Medal gift 1: receiver") as HTMLSelectElement;
    expect(within(select).queryByText("Seat 1 · Ann")).toBeNull();
  });

  it("adds and removes medal gift rows", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <MedalGiftRows
        from={0}
        names={NAMES}
        held={3}
        rows={[]}
        onChange={onChange}
        error={undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add a medal gift" }));
    expect(onChange).toHaveBeenLastCalledWith([{ to: null, count: "" }]);
    rerender(
      <MedalGiftRows
        from={0}
        names={NAMES}
        held={3}
        rows={[{ to: 1, count: "1" }]}
        onChange={onChange}
        error={undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove medal gift 1" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});

describe("MoneyGiftRows: the rows that hold an error", () => {
  it("marks the receiver and the amount of the invalid row, and describes them with the group's error", () => {
    render(
      <MoneyGiftRows
        from={3}
        names={NAMES}
        pool={null}
        rows={[
          { to: 0, dollars: "5" },
          { to: 1, dollars: "" },
        ]}
        onChange={vi.fn()}
        error="Each gift needs a seat and an amount."
        invalidRows={[1]}
      />,
    );
    const error = screen.getByText("Each gift needs a seat and an amount.");
    const receiverOfRowTwo = screen.getByLabelText("Gift 2: receiver");
    const amountOfRowTwo = screen.getByLabelText("Gift 2: dollars");
    for (const input of [receiverOfRowTwo, amountOfRowTwo]) {
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
    }
    expect(screen.getByLabelText("Gift 1: receiver").getAttribute("aria-invalid")).toBe("false");
    expect(screen.getByLabelText("Gift 1: dollars").getAttribute("aria-invalid")).toBe("false");
    expect(screen.getByLabelText("Gift 1: dollars").getAttribute("aria-describedby")).toBeNull();
  });

  it("marks no row when the error is about the group as a whole", () => {
    render(
      <MoneyGiftRows
        from={3}
        names={NAMES}
        pool={20_000}
        rows={[{ to: 0, dollars: "300" }]}
        onChange={vi.fn()}
        error="Gifts total more than the $200.00 the giver holds."
      />,
    );
    expect(screen.getByLabelText("Gift 1: dollars").getAttribute("aria-invalid")).toBe("false");
  });
});

describe("MedalGiftRows: the rows that hold an error", () => {
  it("marks the row that holds the error, and describes it with the group's error", () => {
    render(
      <MedalGiftRows
        from={0}
        names={NAMES}
        held={2}
        rows={[
          { to: 1, count: "1" },
          { to: 2, count: "2" },
        ]}
        onChange={vi.fn()}
        error="Medal gifts total more than the 2 medals the giver holds."
        invalidRows={[1]}
      />,
    );
    const error = screen.getByText("Medal gifts total more than the 2 medals the giver holds.");
    const count = screen.getByLabelText("Medal gift 2: medals");
    expect(count.getAttribute("aria-invalid")).toBe("true");
    expect(count.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
    expect(screen.getByLabelText("Medal gift 2: receiver").getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(screen.getByLabelText("Medal gift 1: medals").getAttribute("aria-invalid")).toBe(
      "false",
    );
  });
});
