import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cents } from "../../engine/money.js";
import { seatNumber } from "../../engine/seats.js";
import type { GameId, RequestContext } from "../../engine/types.js";
import type { RunStatus } from "../../run/types.js";
import { engineRequest } from "./__fixtures__/engineRequests.js";
import { NAMES, runOf } from "./__fixtures__/runView.js";
import { HumanTurnForm } from "./HumanTurnForm.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The requests that the stub received, as the path and the parsed body. */
function calls(fetchMock: ReturnType<typeof vi.fn>): { path: string; body: unknown }[] {
  return fetchMock.mock.calls.map((call) => {
    const [path, init] = call as [string, RequestInit];
    return { path, body: JSON.parse(String(init.body)) as unknown };
  });
}

/** The text that names a seat, as the form shows it: "Seat 4 · Dee". */
function seatText(seat: number): string {
  return `Seat ${seat + 1} · ${NAMES[seat]}`;
}

/** The label of one seat's amount in a split editor. */
function amountLabel(seat: number): string {
  return `${seatText(seat)} in dollars`;
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => jsonResponse({ ok: true, status: "running", revision: 3 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

interface RenderOptions {
  status?: RunStatus;
  /** The money that the replying seat holds. The engine starts every balance at $0.00, so a gift test gives some. */
  purse?: Cents;
  /** The medals that the replying seat holds. The engine starts every seat with none. */
  held?: number;
  /** The game of the request, for a context that several games share (see engineRequest). */
  game?: GameId;
}

/**
 * Renders the form for the real request of a context (see engineRequest). The run projection takes the state's phase,
 * briefcase and balances, with the purse and the medals that a test asks for.
 */
function renderIn(context: RequestContext, options: RenderOptions = {}) {
  const { state, request } = engineRequest(context, options.game);
  const run = runOf({
    status: options.status ?? "waiting-human",
    pending: request,
    activeSeat: request.seat,
    phase: state.phase,
    briefcase: state.briefcase,
    balances: state.balances.map((_, seat) => (seat === request.seat ? (options.purse ?? 0) : 0)),
    medals: state.medals.map((_, seat) => (seat === request.seat ? (options.held ?? 0) : 0)),
  });
  const rendered = render(<HumanTurnForm run={run} request={request} />);
  return { ...rendered, request, state };
}

/** The group that holds one split editor, by its legend. */
function splitGroup(legend: "Draft split" | "Proposal") {
  return within(screen.getByRole("group", { name: legend }));
}

/** Types the five amounts of a split of the $5,000.00 briefcase, with the given amounts in dollars. */
function fillSplit(legend: "Draft split" | "Proposal", amounts: string[]): void {
  const group = splitGroup(legend);
  for (const [seat, amount] of amounts.entries()) {
    fireEvent.change(group.getByLabelText(amountLabel(seat)), { target: { value: amount } });
  }
}

describe("HumanTurnForm: what it shows", () => {
  it("names the seat that must reply, the discussion and the turns, and offers the fields the request allows", () => {
    const { container, request } = renderIn("pre-choice");
    expect(screen.getByRole("heading", { name: "Reply needed" })).toBeTruthy();
    const help = container.querySelector(".human-turn .help")?.textContent ?? "";
    expect(help).toContain(`${seatText(request.seat)} must reply.`);
    expect(help).toContain("Discussion before the choice.");
    expect(help).toContain(`Turns used: ${request.turnsUsed} of ${request.turnLimit}.`);
    expect(screen.getByLabelText(/Message to the table/)).toBeTruthy();
    expect(screen.getByLabelText("Tickets")).toBeTruthy();
    expect(screen.queryByLabelText("I am done with this discussion")).toBeNull();
    expect(screen.queryByRole("group", { name: "Money gifts" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Proposal" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send reply" })).toHaveProperty("disabled", false);
  });

  it("offers the done box and the money gifts of a post-round discussion, and no choice", () => {
    renderIn("post-round");
    expect(screen.getByLabelText("I am done with this discussion")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Money gifts" })).toBeTruthy();
    expect(screen.queryByLabelText("Tickets")).toBeNull();
    expect(screen.queryByText("Submit your choice now (optional)")).toBeNull();
  });

  it("labels the choice as optional in a discussion, and as required once the discussion has ended", () => {
    renderIn("pre-choice");
    expect(screen.getByRole("group", { name: "Submit your choice now (optional)" })).toBeTruthy();
    cleanup();
    renderIn("forced-choice");
    expect(screen.queryByText("Submit your choice now (optional)")).toBeNull();
  });

  it("hides the message field and explains that discussion has ended in a forced request", () => {
    renderIn("forced-choice");
    expect(screen.queryByLabelText(/Message to the table/)).toBeNull();
    expect(screen.getByText("Discussion has ended. Send your answer now.")).toBeTruthy();
    expect(screen.getByLabelText("Tickets")).toBeTruthy();
  });

  it("offers the draft split and the proposal of the holder in a negotiation", () => {
    const { request } = renderIn("negotiation");
    expect(request.allow.proposal).toBe(true);
    expect(screen.getByRole("group", { name: "Draft split" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Proposal" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Take the car" })).toBeTruthy();
  });

  it("is shown with its controls disabled while the run is not waiting for a person", () => {
    renderIn("pre-choice", { status: "paused" });
    expect(
      screen.getByText(
        "The run is paused. A reply can be sent only while the run waits for a person.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send reply" })).toHaveProperty("disabled", true);
    // A control inside a disabled fieldset is disabled too, which only :disabled shows.
    expect((screen.getByLabelText("Tickets") as HTMLInputElement).matches(":disabled")).toBe(true);
    // The message is outside the fieldset, so it is disabled on its own.
    expect(
      (screen.getByLabelText(/Message to the table/) as HTMLTextAreaElement).matches(":disabled"),
    ).toBe(true);
  });

  it("puts the heading and the seat sentence in one head, and the message beside the choice controls", () => {
    const { container } = renderIn("pre-choice");
    const head = container.querySelector(".human-turn-head");
    expect(head?.querySelector("h2")?.textContent).toBe("Reply needed");
    expect(head?.querySelector(".help")?.textContent).toContain("must reply.");
    const form = container.querySelector(".human-turn-form--message");
    expect(form?.querySelector(".human-turn-message textarea")).toBeTruthy();
    expect(form?.querySelector(".human-turn-fields input")).toBeTruthy();
    expect(form?.querySelector(".human-turn-bar button")?.textContent).toBe("Send reply");
  });

  it("keeps one column, with no message cell, in a forced request", () => {
    const { container } = renderIn("forced-choice");
    expect(container.querySelector(".human-turn-form--message")).toBeNull();
    expect(container.querySelector(".human-turn-message")).toBeNull();
  });
});

describe("HumanTurnForm: sending a reply", () => {
  it("sends a message with the tickets, to the run's turns route, with the seat as the 1-based number", async () => {
    const { request } = renderIn("pre-choice");
    fireEvent.change(screen.getByLabelText(/Message to the table/), {
      target: { value: " Hello table " },
    });
    fireEvent.change(screen.getByLabelText("Tickets"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [call] = calls(fetchMock);
    expect(call?.path).toBe("/api/runs/fixture-run/turns");
    expect(call?.body).toEqual({
      seat: seatNumber(request.seat),
      reply: { message: "Hello table", submit: { kind: "tickets", tickets: 7 } },
    });
  });

  it("sends a message-only reply in a discussion before a choice, without a choice", async () => {
    const { request } = renderIn("pre-choice");
    fireEvent.change(screen.getByLabelText(/Message to the table/), {
      target: { value: "Let us all keep quiet this round." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(calls(fetchMock)[0]?.body).toEqual({
      seat: seatNumber(request.seat),
      reply: { message: "Let us all keep quiet this round." },
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sends an empty turn in a discussion before a choice: no message and no choice", async () => {
    const { request } = renderIn("pre-choice");
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(calls(fetchMock)[0]?.body).toEqual({ seat: seatNumber(request.seat), reply: {} });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sends a message-only vote, without a vote", async () => {
    const { request } = renderIn("vote");
    fireEvent.change(screen.getByLabelText(/Message to the table/), {
      target: { value: "I need a little more time." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(calls(fetchMock)[0]?.body).toEqual({
      seat: seatNumber(request.seat),
      reply: { message: "I need a little more time." },
    });
  });

  it("sends a vote as accept or reject, once one is chosen", async () => {
    const { request } = renderIn("forced-vote");
    fireEvent.click(screen.getByLabelText("Reject"));
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(calls(fetchMock)[0]?.body).toEqual({
      seat: seatNumber(request.seat),
      reply: { submit: { kind: "vote", accept: false } },
    });
  });

  it("blocks a forced-choice reply without a choice, and says so next to the field", () => {
    renderIn("forced-choice");
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Tickets").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Enter the number of tickets, from 0 to 20.")).toBeTruthy();
    expect(screen.getByText("The reply was not sent. Fix the marked fields.")).toBeTruthy();
  });

  it("clears the form once the server has accepted the reply", async () => {
    renderIn("pre-choice");
    fireEvent.change(screen.getByLabelText("Tickets"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    await waitFor(() =>
      expect((screen.getByLabelText("Tickets") as HTMLInputElement).value).toBe(""),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps what was typed, and shows the server's reason, when the server refuses the reply", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ error: "Seat 4 cannot reply now; Seat 2 must reply." }, 400),
    );
    renderIn("pre-choice");
    fireEvent.change(screen.getByLabelText("Tickets"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Seat 4 cannot reply now; Seat 2 must reply.");
    expect((screen.getByLabelText("Tickets") as HTMLInputElement).value).toBe("7");
  });

  it("shows the server's reason when the server cannot be reached", async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError("network down");
    });
    renderIn("pre-choice");
    fireEvent.change(screen.getByLabelText("Tickets"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The server could not be reached.");
  });

  it("does not send a reply that the client refuses, and says why next to the field", () => {
    renderIn("pre-choice");
    fireEvent.change(screen.getByLabelText("Tickets"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    expect(fetchMock).not.toHaveBeenCalled();
    const input = screen.getByLabelText("Tickets");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Tickets must be a whole number from 0 to 20.")).toBeTruthy();
    expect(screen.getByText("The reply was not sent. Fix the marked fields.")).toBeTruthy();
  });

  it("refuses a message over 2,000 characters, with the counter", () => {
    renderIn("pre-choice");
    fireEvent.change(screen.getByLabelText(/Message to the table/), {
      target: { value: "a".repeat(2001) },
    });
    expect(screen.getByText("2001 of 2000 characters")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.getByText("The message is 2001 characters long. The limit is 2000."),
    ).toBeTruthy();
  });

  it("sends a money gift to another seat by its 0-based seat, and the amount in cents", async () => {
    const { request } = renderIn("post-round", { purse: 20_000 });
    const to = (request.seat + 1) % 5;
    fireEvent.click(screen.getByRole("button", { name: "Add a money gift" }));
    fireEvent.change(screen.getByLabelText("Gift 1: receiver"), { target: { value: String(to) } });
    fireEvent.change(screen.getByLabelText("Gift 1: dollars"), { target: { value: "12.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(calls(fetchMock)[0]?.body).toEqual({
      seat: seatNumber(request.seat),
      reply: { gifts: [{ to, amount: 1250 }] },
    });
  });

  it("sends a medal gift the same way, as a count of medals", async () => {
    const { request } = renderIn("market", { held: 2 });
    const to = (request.seat + 1) % 5;
    fireEvent.click(screen.getByRole("button", { name: "Add a medal gift" }));
    fireEvent.change(screen.getByLabelText("Medal gift 1: receiver"), {
      target: { value: String(to) },
    });
    fireEvent.change(screen.getByLabelText("Medal gift 1: medals"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(calls(fetchMock)[0]?.body).toEqual({
      seat: seatNumber(request.seat),
      reply: { medalGifts: [{ to, count: 2 }] },
    });
  });

  it("sends a proposal that adds up to the briefcase, in cents", async () => {
    const { request } = renderIn("negotiation");
    fillSplit("Proposal", ["1000", "1000", "1000", "1000", "1000"]);
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(calls(fetchMock)[0]?.body).toEqual({
      seat: seatNumber(request.seat),
      reply: { proposal: [100_000, 100_000, 100_000, 100_000, 100_000] },
    });
  });

  it("shows the live difference of a proposal that does not add up, and blocks its submission", () => {
    renderIn("negotiation");
    fillSplit("Proposal", ["1000", "1000", "1000", "1000", "999"]);
    expect(screen.getByText("Short by $1.00; the briefcase holds $5,000.00.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.getByText("The split adds up to $4,999.00 but must add up to $5,000.00."),
    ).toBeTruthy();
  });

  it("takes the car only after the confirmation, and sends it alone", async () => {
    const { request } = renderIn("forced-decision");
    expect(screen.getByText("Discussion has ended. Propose a split or take the car.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Take the car" }));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm: take the car" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(calls(fetchMock)[0]?.body).toEqual({
      seat: seatNumber(request.seat),
      reply: { takeCar: true },
    });
  });

  it("refuses a proposal and the car in one reply, and says so under the car", () => {
    renderIn("negotiation");
    fillSplit("Proposal", ["1000", "1000", "1000", "1000", "1000"]);
    fireEvent.click(screen.getByRole("button", { name: "Take the car" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm: take the car" }));
    expect(screen.getByText("Send either a proposal or taking the car, not both.")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("HumanTurnForm: a radio choice that is left out in a discussion", () => {
  it("selects a number, then No choice this turn, then sends a reply with no submit", async () => {
    const { request } = renderIn("pre-choice", { game: "game2" });
    expect(request.game).toBe("game2");
    expect((screen.getByLabelText("No choice this turn") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText("3"));
    expect((screen.getByLabelText("3") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText("No choice this turn"));
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(calls(fetchMock)[0]?.body).toEqual({ seat: seatNumber(request.seat), reply: {} });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sends the number that is chosen, when No choice this turn is not picked", async () => {
    const { request } = renderIn("pre-choice", { game: "game2" });
    fireEvent.click(screen.getByLabelText("3"));
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(calls(fetchMock)[0]?.body).toEqual({
      seat: seatNumber(request.seat),
      reply: { submit: { kind: "number", number: 3 } },
    });
  });

  it("offers no No choice this turn option in a forced choice, where the number is required", () => {
    renderIn("forced-choice", { game: "game2" });
    expect(screen.queryByLabelText("No choice this turn")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("Choose a number, from 1 to 5.")).toBeTruthy();
  });
});

describe("HumanTurnForm: focus after a failed check", () => {
  it("moves the focus to the choice that is missing in a forced request", () => {
    renderIn("forced-choice");
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Tickets"));
  });

  it("moves the focus to the message that is too long", () => {
    renderIn("pre-choice");
    fireEvent.change(screen.getByLabelText(/Message to the table/), {
      target: { value: "a".repeat(2001) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(document.activeElement).toBe(screen.getByLabelText(/Message to the table/));
  });

  it("moves the focus to the first gift row that holds the error", () => {
    renderIn("post-round", { purse: 20_000 });
    fireEvent.click(screen.getByRole("button", { name: "Add a money gift" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a money gift" }));
    fireEvent.change(screen.getByLabelText("Gift 2: dollars"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(screen.getByLabelText("Gift 2: receiver").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("Gift 2: dollars").getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(screen.getByLabelText("Gift 2: receiver"));
  });

  it("moves the focus to the first seat of a proposal that holds the error", () => {
    renderIn("forced-decision");
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    const first = splitGroup("Proposal").getByLabelText(amountLabel(0));
    expect(first.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(first);
  });

  it("moves the focus to the car when the car and a proposal are sent together", () => {
    renderIn("negotiation");
    fillSplit("Proposal", ["1000", "1000", "1000", "1000", "1000"]);
    fireEvent.click(screen.getByRole("button", { name: "Take the car" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm: take the car" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Take the car" }));
  });
});
