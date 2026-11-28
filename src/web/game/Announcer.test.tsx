import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { entry, runOf } from "./__fixtures__/runView.js";
import { Announcer } from "./Announcer.js";

afterEach(() => {
  cleanup();
});

function liveText(container: HTMLElement): string {
  const region = container.querySelector('[aria-live="polite"]');
  return region?.textContent ?? "";
}

describe("Announcer", () => {
  it("is a polite live region that is out of sight", () => {
    const { container } = render(<Announcer run={null} />);
    const region = container.querySelector('[aria-live="polite"]');
    expect(region).toBeTruthy();
    expect(region?.classList.contains("visually-hidden")).toBe(true);
    expect(region?.getAttribute("aria-atomic")).toBe("true");
  });

  it("reads the entries that arrive after the first projection, and each one once", () => {
    const first = runOf({ log: [entry(0, "game1", { type: "gm", text: "Start.", tag: "phase" })] });
    const { container, rerender } = render(<Announcer run={first} />);
    expect(liveText(container)).toBe("");

    const second = runOf({
      log: [...first.game.log, entry(1, "game1", { type: "submitted", seat: 0 })],
    });
    rerender(<Announcer run={second} />);
    expect(liveText(container)).toBe("Seat 1 · Ann submitted a choice.");

    // The same projection again, with nothing new, reads nothing new.
    rerender(<Announcer run={second} />);
    expect(liveText(container)).toBe("Seat 1 · Ann submitted a choice.");

    const third = runOf({
      log: [
        ...second.game.log,
        entry(2, "game1", { type: "gm", text: "Cards are shown.", tag: "reveal" }),
      ],
    });
    rerender(<Announcer run={third} />);
    expect(liveText(container)).toBe("Reveal: Cards are shown.");
  });

  it("reads an identical text again when a new entry repeats it", () => {
    const first = runOf({ log: [entry(0, "game1", { type: "gm", text: "Start.", tag: "phase" })] });
    const { container, rerender } = render(<Announcer run={first} />);

    const once = runOf({
      log: [...first.game.log, entry(1, "game1", { type: "submitted", seat: 0 })],
    });
    rerender(<Announcer run={once} />);
    const firstNode = container.querySelector('[aria-live="polite"] > span');
    expect(liveText(container)).toBe("Seat 1 · Ann submitted a choice.");

    const twice = runOf({
      log: [...once.game.log, entry(2, "game1", { type: "submitted", seat: 0 })],
    });
    rerender(<Announcer run={twice} />);
    const secondNode = container.querySelector('[aria-live="polite"] > span');
    expect(liveText(container)).toBe("Seat 1 · Ann submitted a choice.");
    // The same words are a new node, so a screen reader announces them again.
    expect(secondNode).not.toBe(firstNode);
  });

  it("starts a new baseline when the view changes, so the entries that the switch reveals are not read", () => {
    const playerLog = [entry(0, "game1", { type: "submitted", seat: 0 })];
    const { container, rerender } = render(
      <Announcer run={runOf({ log: playerLog, view: { kind: "player", seat: 0 } })} />,
    );
    expect(liveText(container)).toBe("");

    // The spectator view reveals two older entries, which are not read out.
    const spectatorLog = [
      ...playerLog,
      entry(1, "game1", { type: "submitted", seat: 1 }),
      entry(2, "game1", { type: "submitted", seat: 2 }),
    ];
    rerender(<Announcer run={runOf({ log: spectatorLog })} />);
    expect(liveText(container)).toBe("");

    // A new entry after the switch is read.
    rerender(
      <Announcer
        run={runOf({
          log: [...spectatorLog, entry(3, "game1", { type: "submitted", seat: 3 })],
        })}
      />,
    );
    expect(liveText(container)).toBe("Seat 4 · Dee submitted a choice.");
  });

  it("reads a gamemaster result once, and not a private result", () => {
    const first = runOf({ log: [entry(0, "game5", { type: "submitted", seat: 0 })] });
    const { container, rerender } = render(<Announcer run={first} />);

    const second = runOf({
      log: [
        ...first.game.log,
        entry(1, "game5", { type: "gm", text: "Binding proposal 1 is accepted.", tag: "result" }),
        entry(2, "game5", {
          type: "gm",
          text: "Your amount in binding proposal 1 is $10.00.",
          tag: "private-result",
        }),
      ],
    });
    rerender(<Announcer run={second} />);
    expect(liveText(container)).toBe("Binding proposal 1 is accepted.");

    rerender(<Announcer run={second} />);
    expect(liveText(container)).toBe("Binding proposal 1 is accepted.");
  });

  it("reads nothing already in the log when the run opens", () => {
    const log = [
      entry(0, "game1", { type: "submitted", seat: 0 }),
      entry(1, "game1", { type: "money", from: 0, to: "game", amount: 500, reason: "stake" }),
    ];
    const { container } = render(<Announcer run={runOf({ log })} />);
    expect(liveText(container)).toBe("");
  });
});
