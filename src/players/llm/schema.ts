/**
 * The JSON Schema of one reply (see docs/RULES.md, section 11.1). The schema lists only the keys that
 * the request allows, so a reply in a post-round discussion has no `submit`, and a forced choice has
 * no `message`. The engine still checks every rule. This file does no I/O.
 */

import type { PendingRequest, SubmitSpec } from "../../engine/index.js";

/** A JSON Schema document. */
export type JsonSchema = { [key: string]: unknown };

/** The contexts in which a seat must submit a choice or a vote (see RULES.md, section 3.10). */
function submitIsRequired(request: PendingRequest): boolean {
  return request.context === "forced-choice" || request.context === "forced-vote";
}

/** The schema of the submit value: a bare number, card id or vote word, as the request asks. */
function submitSchema(spec: SubmitSpec): JsonSchema {
  switch (spec.kind) {
    case "tickets":
      return { type: "integer", minimum: spec.min, maximum: spec.max };
    case "number":
      return { type: "integer", minimum: spec.min, maximum: spec.max };
    case "contribution":
      // Whole dollars from 0 up to the whole-dollar part of the stack (see RULES.md, section 6.2).
      return { type: "integer", minimum: 0, maximum: Math.floor(spec.max / 100) };
    case "prize":
      return { type: "string", enum: spec.options.map((option) => option.id) };
    case "vote":
      return { type: "string", enum: ["accept", "reject"] };
  }
}

/** One dollar amount per seat, in seat order: five non-negative numbers. */
function splitSchema(): JsonSchema {
  return {
    type: "array",
    minItems: 5,
    maxItems: 5,
    items: { type: "number", minimum: 0 },
  };
}

/** The seat number of a player, from 1 to 5. */
const SEAT_NUMBER: JsonSchema = { type: "integer", minimum: 1, maximum: 5 };

/** A closed object schema: only the listed keys, and the listed keys that are required. */
function closedObject(properties: Record<string, JsonSchema>, required: string[]): JsonSchema {
  const schema: JsonSchema = {
    type: "object",
    properties,
    additionalProperties: false,
  };
  if (required.length > 0) {
    schema.required = required;
  }
  return schema;
}

/** The property schemas of every key that the request allows, and the keys it requires. */
function allowedProperties(request: PendingRequest): {
  properties: Record<string, JsonSchema>;
  required: string[];
} {
  const { allow } = request;
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];

  if (allow.message) {
    properties.message = {
      type: ["string", "null"],
      description: "Your message to the other players, at most 2,000 characters, or null.",
    };
  }
  if (allow.submit !== null) {
    properties.submit = submitSchema(allow.submit);
    if (submitIsRequired(request)) {
      required.push("submit");
    }
  }
  if (allow.gifts) {
    properties.give_money = {
      type: "array",
      items: {
        type: "object",
        properties: {
          to_seat: SEAT_NUMBER,
          amount_dollars: { type: "number", exclusiveMinimum: 0 },
        },
        required: ["to_seat", "amount_dollars"],
        additionalProperties: false,
      },
    };
  }
  if (allow.medalGifts) {
    properties.give_medals = {
      type: "array",
      items: {
        type: "object",
        properties: {
          to_seat: SEAT_NUMBER,
          count: { type: "integer", minimum: 1 },
        },
        required: ["to_seat", "count"],
        additionalProperties: false,
      },
    };
  }
  if (allow.done) {
    properties.done = { type: "boolean" };
  }
  if (allow.draftSplit) {
    properties.draft_split = splitSchema();
  }
  if (allow.proposal) {
    properties.proposal = splitSchema();
  }
  if (allow.takeCar) {
    properties.take_car = { type: "boolean" };
  }
  return { properties, required };
}

/**
 * The JSON Schema of the reply that the request allows. Every key that the request does not allow is
 * left out, and `additionalProperties` is false, so an extra key is a schema error.
 *
 * In a forced decision the holder must propose or take the car (see RULES.md, section 9.7). The
 * schema is then `anyOf` of two complete closed objects: branch A requires `proposal` and has no
 * `take_car`; branch B requires `take_car` to be `true` and has no `proposal`. So `{"take_car": false}`
 * matches neither branch, and a reply with both keys matches neither either.
 */
export function replySchema(request: PendingRequest): JsonSchema {
  const { properties, required } = allowedProperties(request);

  if (request.context === "forced-decision") {
    const others = Object.fromEntries(
      Object.entries(properties).filter(([key]) => key !== "proposal" && key !== "take_car"),
    );
    return {
      type: "object",
      anyOf: [
        closedObject({ ...others, proposal: splitSchema() }, ["proposal"]),
        closedObject({ ...others, take_car: { type: "boolean", const: true } }, ["take_car"]),
      ],
    };
  }
  return closedObject(properties, required);
}
