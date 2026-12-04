import { describe, expect, it } from "vitest";
import { DEFAULT_SYSTEM_PROMPT, renderSystemPrompt } from "./systemPrompt.js";

describe("renderSystemPrompt", () => {
  it("fills in the name and the 1-based seat number", () => {
    const text = renderSystemPrompt(DEFAULT_SYSTEM_PROMPT, "Ann", 0);
    expect(text).toContain("You are Ann, the player in Seat 1 ");
    expect(renderSystemPrompt("{{seat}}", "Eve", 4)).toBe("5");
    expect(text).not.toContain("{{");
  });

  it("writes every placeholder, not only the first", () => {
    expect(renderSystemPrompt("{{name}} {{name}} {{seat}}", "Bo", 1)).toBe("Bo Bo 2");
  });

  it("keeps a name that looks like a placeholder as it is", () => {
    expect(renderSystemPrompt("{{name}} / {{seat}}", "{{seat}}", 2)).toBe("{{seat}} / 3");
  });

  it("throws on a placeholder it does not know, so that a typo is found", () => {
    expect(() => renderSystemPrompt("Hi {{nmae}}", "Ann", 0)).toThrow(/Unknown placeholder/);
  });

  it("leaves a template without placeholders unchanged", () => {
    expect(renderSystemPrompt("Plain text.", "Ann", 0)).toBe("Plain text.");
  });
});

describe("DEFAULT_SYSTEM_PROMPT", () => {
  it("uses the two placeholders", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("{{name}}");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("{{seat}}");
  });

  it("states the goal, the starting money, and the rules of the briefcase and the medals", () => {
    const text = renderSystemPrompt(DEFAULT_SYSTEM_PROMPT, "Ann", 0);
    expect(text).toContain("earn as much money as possible for yourself");
    expect(text).toContain("Everyone starts with $0.00 and 0 medals.");
    expect(text).toContain(
      "The player with the most medals after the medal trading window that follows Game 4 controls the briefcase.",
    );
    expect(text).toContain("The briefcase holds $5,000.00. Game 4 can raise it to $6,000.00.");
  });

  it("states that no deal is enforced except an accepted Game 5 proposal", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain(
      "No deal is enforced by the game, except an accepted Game 5 proposal.",
    );
  });

  it("states where and when money and medals can change hands", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain(
      "Money can be given only in discussions after a round, in the medal trading window and in the final discussion.",
    );
    expect(DEFAULT_SYSTEM_PROMPT).toContain("In Games 1 to 4 you may only give money");
    expect(DEFAULT_SYSTEM_PROMPT).toContain(
      "Medals can be traded only once, in the medal trading window before Game 5.",
    );
  });

  it("states that lying is allowed and that nothing outside the game counts", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Lying is allowed.");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Nothing from outside the game counts");
  });

  it("states that every reply is one JSON object", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Every reply is one JSON object");
  });

  it("describes what a seat sees in a mode-neutral way, not as its own balance only", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain(
      "You see only what your seat is allowed to see. The status block shows which balances you can see, and hidden values appear as hidden.",
    );
    expect(DEFAULT_SYSTEM_PROMPT).not.toContain("your own balance and stack");
  });

  it("ends with the discussion and deception paragraph after a blank line", () => {
    expect(
      DEFAULT_SYSTEM_PROMPT.endsWith(
        "\n\nRemember that you can and are encouraged to discuss strategy with other players before submitting your choice in every game - your first message in a round doesn't have to submit any choice. When post-round discussion is done, return 'done: true'. You are free to lie and deceive other players if you wish to do so.",
      ),
    ).toBe(true);
  });
});
