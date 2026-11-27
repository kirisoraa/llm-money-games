import { describe, expect, it } from "vitest";
import { handRequest } from "./__fixtures__/play.js";
import { type JsonSchema, replySchema } from "./schema.js";

type Props = Record<string, JsonSchema>;

/** The JSON type names that the schemas in this file use. */
function typeMatches(value: unknown, type: string): boolean {
  switch (type) {
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value);
    case "array":
      return Array.isArray(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    default:
      throw new Error(`Unsupported JSON type ${type} in the test checker.`);
  }
}

/**
 * A small JSON Schema check for the keywords that replySchema emits: type, const, enum, anyOf,
 * properties, required, additionalProperties (false only), items, minItems, maxItems, minimum,
 * maximum and exclusiveMinimum. It returns true when the value matches.
 */
function matches(schema: JsonSchema, value: unknown): boolean {
  if (Array.isArray(schema.anyOf)) {
    const branches = schema.anyOf as JsonSchema[];
    if (!branches.some((branch) => matches(branch, value))) {
      return false;
    }
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? (schema.type as string[]) : [schema.type as string];
    if (!types.some((type) => typeMatches(value, type))) {
      return false;
    }
  }
  if ("const" in schema && value !== schema.const) {
    return false;
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    return false;
  }
  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      return false;
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      return false;
    }
    if (typeof schema.exclusiveMinimum === "number" && value <= schema.exclusiveMinimum) {
      return false;
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) {
      return false;
    }
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
      return false;
    }
    if (schema.items !== undefined) {
      const items = schema.items as JsonSchema;
      if (!value.every((item) => matches(items, item))) {
        return false;
      }
    }
  }
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const props = (schema.properties ?? {}) as Props;
    const required = (schema.required ?? []) as string[];
    if (!required.every((key) => Object.hasOwn(record, key))) {
      return false;
    }
    if (schema.additionalProperties === false) {
      if (Object.keys(record).some((key) => !Object.hasOwn(props, key))) {
        return false;
      }
    }
    for (const [key, sub] of Object.entries(props)) {
      if (Object.hasOwn(record, key) && !matches(sub, record[key])) {
        return false;
      }
    }
  }
  return true;
}

function propertiesOf(schema: JsonSchema): Props {
  return schema.properties as Props;
}

function itemPropertiesOf(schema: JsonSchema, key: string): Props {
  const list = propertiesOf(schema)[key] as { items: { properties: Props } };
  return list.items.properties;
}

describe("replySchema", () => {
  it("is a closed object schema", () => {
    const schema = replySchema(handRequest("post-round", { message: true, done: true }));
    expect(schema.type).toBe("object");
    expect(schema.additionalProperties).toBe(false);
  });

  it("has no submit key for a post-round discussion", () => {
    const schema = replySchema(
      handRequest("post-round", { message: true, gifts: true, done: true }),
    );
    expect(Object.keys(propertiesOf(schema)).sort()).toEqual(
      ["done", "give_money", "message"].sort(),
    );
    expect(schema.required).toBeUndefined();
  });

  it("requires submit and has no message key for a forced choice", () => {
    const schema = replySchema(
      handRequest("forced-choice", { submit: { kind: "tickets", min: 0, max: 20 } }),
    );
    expect(propertiesOf(schema)).not.toHaveProperty("message");
    expect(propertiesOf(schema)).toHaveProperty("submit");
    expect(schema.required).toEqual(["submit"]);
  });

  it("requires submit in a forced vote too", () => {
    const schema = replySchema(handRequest("forced-vote", { submit: { kind: "vote" } }));
    expect(schema.required).toEqual(["submit"]);
  });

  it("does not require submit in a pre-choice discussion, which allows it", () => {
    const schema = replySchema(
      handRequest("pre-choice", { message: true, submit: { kind: "number", min: 1, max: 5 } }),
    );
    expect(propertiesOf(schema).submit).toEqual({ type: "integer", minimum: 1, maximum: 5 });
    expect(schema.required).toBeUndefined();
  });

  it("bounds tickets from min to max", () => {
    const schema = replySchema(
      handRequest("pre-choice", { submit: { kind: "tickets", min: 0, max: 20 } }),
    );
    expect(propertiesOf(schema).submit).toEqual({ type: "integer", minimum: 0, maximum: 20 });
  });

  it("gives a contribution as whole dollars up to the stack", () => {
    const schema = replySchema(
      handRequest("pre-choice", { submit: { kind: "contribution", max: 1999 } }),
    );
    expect(propertiesOf(schema).submit).toEqual({ type: "integer", minimum: 0, maximum: 19 });
  });

  it("lists the card ids of a prize submit as an enum", () => {
    const schema = replySchema(
      handRequest("pre-choice", {
        submit: {
          kind: "prize",
          options: [
            { id: "a", label: "A" },
            { id: "b", label: "B" },
          ],
        },
      }),
    );
    expect(propertiesOf(schema).submit).toEqual({ type: "string", enum: ["a", "b"] });
  });

  it("accepts only accept or reject for a vote", () => {
    const schema = replySchema(handRequest("vote", { submit: { kind: "vote" } }));
    expect(propertiesOf(schema).submit).toEqual({ type: "string", enum: ["accept", "reject"] });
  });

  it("describes a gift as a seat from 1 to 5 and a positive dollar amount", () => {
    const schema = replySchema(handRequest("final", { message: true, gifts: true, done: true }));
    const item = itemPropertiesOf(schema, "give_money");
    expect(item.to_seat).toEqual({ type: "integer", minimum: 1, maximum: 5 });
    expect(item.amount_dollars).toEqual({ type: "number", exclusiveMinimum: 0 });
  });

  it("describes a medal gift with a positive count", () => {
    const schema = replySchema(
      handRequest("market", { gifts: true, medalGifts: true, done: true }),
    );
    const item = itemPropertiesOf(schema, "give_medals");
    expect(item.count).toEqual({ type: "integer", minimum: 1 });
  });

  it("describes a proposal and a draft split as five dollar amounts", () => {
    const schema = replySchema(
      handRequest("negotiation", { draftSplit: true, proposal: true, takeCar: true }),
    );
    for (const key of ["draft_split", "proposal"]) {
      const list = propertiesOf(schema)[key];
      expect(list).toEqual({
        type: "array",
        minItems: 5,
        maxItems: 5,
        items: { type: "number", minimum: 0 },
      });
    }
    expect(propertiesOf(schema).take_car).toEqual({ type: "boolean" });
  });

  it("allows a null message only", () => {
    const schema = replySchema(handRequest("pre-choice", { message: true }));
    expect(propertiesOf(schema).message).toMatchObject({ type: ["string", "null"] });
  });

  it("gives a forced decision two complete closed branches, one for a proposal and one for the car", () => {
    const schema = replySchema(handRequest("forced-decision", { proposal: true, takeCar: true }));
    expect(schema.type).toBe("object");
    const branches = schema.anyOf as JsonSchema[];
    expect(branches).toHaveLength(2);
    for (const branch of branches) {
      expect(branch.type).toBe("object");
      expect(branch.additionalProperties).toBe(false);
      expect(branch.properties).toBeTypeOf("object");
      expect(branch.required).toHaveLength(1);
    }
    const [proposalBranch, carBranch] = branches as [JsonSchema, JsonSchema];
    expect(proposalBranch.required).toEqual(["proposal"]);
    expect(Object.keys(propertiesOf(proposalBranch))).toEqual(["proposal"]);
    expect(propertiesOf(proposalBranch).proposal).toEqual({
      type: "array",
      minItems: 5,
      maxItems: 5,
      items: { type: "number", minimum: 0 },
    });
    expect(carBranch.required).toEqual(["take_car"]);
    expect(Object.keys(propertiesOf(carBranch))).toEqual(["take_car"]);
    expect(propertiesOf(carBranch).take_car).toEqual({ type: "boolean", const: true });
  });

  it("has no key for an action the request does not allow", () => {
    const schema = replySchema(handRequest("pre-choice", { message: true }));
    expect(Object.keys(propertiesOf(schema))).toEqual(["message"]);
  });
});

describe("replySchema, checked against sample replies", () => {
  const decision = replySchema(handRequest("forced-decision", { proposal: true, takeCar: true }));
  const SPLIT = [5000, 0, 0, 0, 0];

  it("rejects take_car false in a forced decision", () => {
    expect(matches(decision, { take_car: false })).toBe(false);
  });

  it("accepts take_car true in a forced decision", () => {
    expect(matches(decision, { take_car: true })).toBe(true);
  });

  it("accepts a proposal of five amounts in a forced decision", () => {
    expect(matches(decision, { proposal: SPLIT })).toBe(true);
  });

  it("rejects a reply with both a proposal and take_car, or with neither", () => {
    expect(matches(decision, { proposal: SPLIT, take_car: true })).toBe(false);
    expect(matches(decision, {})).toBe(false);
  });

  it("rejects a proposal of other than five amounts, or an extra key", () => {
    expect(matches(decision, { proposal: [5000, 0] })).toBe(false);
    expect(matches(decision, { proposal: SPLIT, message: "hi" })).toBe(false);
    expect(matches(decision, { take_car: true, done: false })).toBe(false);
  });

  it("keeps take_car a boolean in a negotiation, where a proposal is also allowed", () => {
    const negotiation = replySchema(handRequest("negotiation", { proposal: true, takeCar: true }));
    expect(matches(negotiation, { take_car: false })).toBe(true);
    expect(matches(negotiation, { take_car: "yes" })).toBe(false);
  });

  it("requires submit in a forced choice and rejects a message there", () => {
    const choice = replySchema(
      handRequest("forced-choice", { submit: { kind: "tickets", min: 0, max: 20 } }),
    );
    expect(matches(choice, { submit: 3 })).toBe(true);
    expect(matches(choice, {})).toBe(false);
    expect(matches(choice, { submit: 21 })).toBe(false);
    expect(matches(choice, { message: null, submit: 3 })).toBe(false);
  });

  it("accepts only accept or reject as a vote", () => {
    const vote = replySchema(handRequest("forced-vote", { submit: { kind: "vote" } }));
    expect(matches(vote, { submit: "accept" })).toBe(true);
    expect(matches(vote, { submit: "maybe" })).toBe(false);
  });

  it("rejects a gift to seat 6 and a gift of zero dollars", () => {
    const gifts = replySchema(handRequest("final", { gifts: true, done: true }));
    expect(matches(gifts, { give_money: [{ to_seat: 2, amount_dollars: 12.5 }] })).toBe(true);
    expect(matches(gifts, { give_money: [{ to_seat: 6, amount_dollars: 12.5 }] })).toBe(false);
    expect(matches(gifts, { give_money: [{ to_seat: 2, amount_dollars: 0 }] })).toBe(false);
  });
});
