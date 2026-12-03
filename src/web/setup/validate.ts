/**
 * The checks of the new-run form, with the same rules and messages as validateRunSetup in src/run/types.ts. The
 * web code cannot import src/run, so the rules are written out here. The server checks every setup again, and its
 * message is shown when the two disagree. The names and limits also go through the engine's validateConfig (the
 * function the server uses), which catches any rule that the field checks do not cover.
 */

import { DEFAULT_RULES, validateConfig } from "../../engine/config.js";
import type { DiscussionLimits } from "../../engine/types.js";
import { LIMIT_KEYS, type SetupDraft, countValue, integerSetting, settingShown } from "./draft.js";

/** The field errors of a draft, keyed by field id (see the field id helpers), and the problems with no field. */
export interface DraftErrors {
  fields: Record<string, string>;
  general: string[];
}

/** The ids of the form fields that can have an error. */
export const fieldId = {
  name: (index: number): string => `seat-${index + 1}-name`,
  serverUrl: (index: number): string => `seat-${index + 1}-server`,
  model: (index: number): string => `seat-${index + 1}-model`,
  provider: (index: number): string => `seat-${index + 1}-provider`,
  setting: (index: number, key: string): string => `seat-${index + 1}-setting-${key}`,
  limit: (key: string): string => `limit-${key}`,
  maxRetries: "max-retries",
  seed: "seed",
} as const;

/** The text that a count field shows for a value that is not a whole number of 0 or more. */
export const COUNT_MESSAGE = "Enter a whole number of 0 or more, or tick Unlimited.";

/**
 * True when the address works as a server URL. The rule is the one of normaliseServerUrl in llamacpp.ts: a
 * missing scheme means http, trailing slashes are dropped, and only http and https are accepted.
 */
export function isServerUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return false;
  }
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const { protocol } = new URL(withScheme.replace(/\/+$/, ""));
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** Checks a draft. An empty `fields` and `general` means the draft can be sent. */
export function validateDraft(draft: SetupDraft): DraftErrors {
  const fields: Record<string, string> = {};
  const seen = new Map<string, number>();

  draft.seats.forEach((seat, index) => {
    const number = index + 1;
    const name = seat.name.trim();
    if (name === "") {
      fields[fieldId.name(index)] = `Seat ${number} has an empty name.`;
    } else {
      const key = name.toLowerCase();
      const first = seen.get(key);
      if (first === undefined) {
        seen.set(key, index);
      } else {
        fields[fieldId.name(index)] =
          `Seat ${number} repeats the name "${name}" of seat ${first + 1}.`;
      }
    }
    if (seat.kind !== "llm") {
      return;
    }
    const entry = draft.catalog.find(({ id }) => id === seat.provider);
    if (entry === undefined) {
      fields[fieldId.provider(index)] = `Seat ${number} has an unknown LLM provider.`;
    }
    if (entry?.needsServerUrl && !isServerUrl(seat.serverUrl)) {
      fields[fieldId.serverUrl(index)] =
        `Seat ${number} needs a valid server URL, such as http://localhost:33635.`;
    }
    if (seat.model.trim() === "") {
      fields[fieldId.model(index)] = `Seat ${number} needs a model id.`;
    }
    for (const field of entry?.settings ?? []) {
      const raw = seat.settings[field.key];
      const id = fieldId.setting(index, field.key);
      const label = field.label.toLowerCase();
      if (field.type === "select") {
        if (!field.options.some(({ value }) => value === raw)) {
          fields[id] = `Seat ${number} has an unknown ${label}.`;
        }
      } else if (settingShown(field, seat)) {
        const value = integerSetting(raw);
        if (value === null || value < field.min || value > field.max) {
          fields[id] = `Seat ${number} needs a ${label} from ${field.min} to ${field.max}.`;
        }
      }
    }
  });

  for (const key of LIMIT_KEYS) {
    if (!countValue(draft.limits[key]).ok) {
      fields[fieldId.limit(key)] = COUNT_MESSAGE;
    }
  }
  if (!countValue(draft.maxRetries).ok) {
    fields[fieldId.maxRetries] = COUNT_MESSAGE;
  }
  if (draft.seed.trim() === "") {
    fields[fieldId.seed] = "The seed must not be empty.";
  }

  // The engine check runs only when the fields pass: it then covers the rules that no field check names.
  const general = Object.keys(fields).length > 0 ? [] : engineProblems(draft);
  return { fields, general };
}

/** The problems that the engine's validateConfig finds in the names, the limits and the visibility. */
function engineProblems(draft: SetupDraft): string[] {
  const limits: DiscussionLimits = {
    preChoice: null,
    postRound: null,
    market: null,
    negotiation: null,
  };
  for (const key of LIMIT_KEYS) {
    const parsed = countValue(draft.limits[key]);
    limits[key] = parsed.ok ? parsed.value : null;
  }
  return validateConfig({
    seed: draft.seed,
    playerNames: draft.seats.map((seat) => seat.name),
    limits,
    balanceVisibility: draft.balanceVisibility,
    rules: DEFAULT_RULES,
  });
}
