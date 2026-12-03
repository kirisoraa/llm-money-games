/**
 * The form state of the new-run setup (the draft), and the conversion of a draft into a run setup. The draft keeps
 * each field as the user typed it, so a field may hold an invalid value until the user fixes it. The checks are in
 * validate.ts. buildSetup assumes that the draft has passed them, and it throws otherwise.
 */

import { type Seat, seatFromNumber } from "../../engine/seats.js";
import type { BalanceVisibility, DiscussionLimits } from "../../engine/types.js";
import type {
  ProviderCatalogEntry,
  ProviderId,
  SeatLlmSettings,
  SettingField,
} from "../../players/llm/settings.js";
import type { MockStrategy } from "../../players/mock.js";
import type { PlayerSetup, RunSetup } from "../../run/types.js";
import type { Defaults } from "../api.js";

export type PlayerKind = "llm" | "human" | "mock";
export type LimitKey = keyof DiscussionLimits;

/** The turn limits in the order that the form shows them. */
export const LIMIT_KEYS: readonly LimitKey[] = ["preChoice", "postRound", "market", "negotiation"];

/** The names that a new setup starts with, as in the example setups. */
export const DEFAULT_NAMES: readonly string[] = ["Ann", "Ben", "Cy", "Dee", "Eve"];
/**
 * The llama.cpp address that a new setup starts with. 33635 is this project's development server, and llama-server
 * defaults to 8080.
 */
export const DEFAULT_SERVER_URL = "http://localhost:33635";
/** The retries that a new setup starts with, as in the example setups. */
export const DEFAULT_MAX_RETRIES = 3;

export const PLAYER_KIND_OPTIONS: readonly { value: PlayerKind; label: string }[] = [
  { value: "llm", label: "LLM" },
  { value: "human", label: "Human" },
  { value: "mock", label: "Mock (for testing)" },
];

export const STRATEGY_OPTIONS: readonly { value: MockStrategy; label: string }[] = [
  { value: "random", label: "Random" },
  { value: "cooperative", label: "Cooperative" },
  { value: "greedy", label: "Greedy" },
];

/** The name and the help text of each turn limit, as the rules describe them (see docs/RULES.md, section 3.7). */
export const LIMIT_TEXT: Record<LimitKey, { label: string; help: string }> = {
  preChoice: {
    label: "Discussion before choices",
    help: "Messages before the secret choices of each round. 0 means no messages.",
  },
  postRound: {
    label: "Discussion after a round",
    help: "Messages, money gifts and done declarations after each round, and after Game 5.",
  },
  market: {
    label: "Medal market",
    help: "The trading window of Game 4. It ends early when every player is done.",
  },
  negotiation: {
    label: "Negotiation",
    help: "The holder's talks before each Game 5 proposal.",
  },
};

/** A seat as the form holds it. Only the fields of the seat's kind are sent. */
export interface SeatDraft {
  kind: PlayerKind;
  name: string;
  serverUrl: string;
  model: string;
  provider: ProviderId | "";
  settings: Record<string, string>;
  systemPrompt: string;
  strategy: MockStrategy;
}

/** A number field with an Unlimited box. While the box is ticked, the number is not sent. */
export interface CountDraft {
  text: string;
  unlimited: boolean;
}

/** The whole form. `seats` holds five seats in seat order, and `viewSeat` is used by a player view. */
export interface SetupDraft {
  seats: SeatDraft[];
  catalog: readonly ProviderCatalogEntry[];
  viewKind: "spectator" | "player";
  viewSeat: Seat;
  balanceVisibility: BalanceVisibility;
  limits: Record<LimitKey, CountDraft>;
  maxRetries: CountDraft;
  seed: string;
}

/** A new random seed: two 32-bit random numbers in base 36. The seed fixes the game's random draws. */
export function newSeed(): string {
  const words = crypto.getRandomValues(new Uint32Array(2));
  return Array.from(words, (word) => word.toString(36)).join("-");
}

/** The text of a count: its number, or an empty text when the count is unlimited. */
function countOf(value: number | null): CountDraft {
  return value === null ? { text: "", unlimited: true } : { text: String(value), unlimited: false };
}

/** Changing provider clears the model and replaces the complete set of provider fields. */
export function providerDefaults(
  entry: ProviderCatalogEntry | undefined,
): Pick<SeatDraft, "provider" | "model" | "settings"> {
  return {
    provider: entry?.id ?? "",
    model: "",
    settings: Object.fromEntries(
      (entry?.settings ?? []).map((field) => [field.key, String(field.defaultValue ?? "")]),
    ),
  };
}

export function settingShown(field: SettingField, seat: SeatDraft): boolean {
  return (
    field.type === "select" ||
    field.shownWhen === null ||
    seat.settings[field.shownWhen.key] === field.shownWhen.equals
  );
}

export function integerSetting(raw: string | undefined): number | null {
  const text = raw?.trim() ?? "";
  const value = Number(text);
  return /^-?\d+$/.test(text) && Number.isSafeInteger(value) ? value : null;
}

/** A new draft: the five seats of the example setup, the default limits and prompt, and the given seed. */
export function createDraft(
  defaults: Defaults,
  seed: string,
  catalog: readonly ProviderCatalogEntry[],
): SetupDraft {
  const provider = catalog.find((entry) => entry.id === "llamacpp") ?? catalog[0];
  const seats: SeatDraft[] = DEFAULT_NAMES.map((name) => ({
    kind: "llm",
    name,
    serverUrl: DEFAULT_SERVER_URL,
    ...providerDefaults(provider),
    systemPrompt: defaults.DEFAULT_SYSTEM_PROMPT,
    strategy: "random",
  }));
  const limits = Object.fromEntries(
    LIMIT_KEYS.map((key) => [key, countOf(defaults.DEFAULT_LIMITS[key])]),
  ) as Record<LimitKey, CountDraft>;
  return {
    seats,
    catalog,
    viewKind: "spectator",
    viewSeat: 0,
    balanceVisibility: "private",
    limits,
    maxRetries: countOf(DEFAULT_MAX_RETRIES),
    seed,
  };
}

/** The value of a count field: a whole number of 0 or more, null for unlimited, or invalid. */
export type CountValue = { ok: true; value: number | null } | { ok: false };

export function countValue(count: CountDraft): CountValue {
  if (count.unlimited) {
    return { ok: true, value: null };
  }
  const text = count.text.trim();
  if (!/^\d+$/.test(text)) {
    return { ok: false };
  }
  const value = Number(text);
  return Number.isSafeInteger(value) ? { ok: true, value } : { ok: false };
}

/** The run setup of a valid draft. Names and the server address are trimmed, as the server would trim them. */
export function buildSetup(draft: SetupDraft): RunSetup {
  const players = draft.seats.map((seat): PlayerSetup => {
    const name = seat.name.trim();
    if (seat.kind === "human") {
      return { kind: "human", name };
    }
    if (seat.kind === "mock") {
      return { kind: "mock", name, strategy: seat.strategy };
    }
    const entry = draft.catalog.find(({ id }) => id === seat.provider);
    if (entry === undefined) {
      throw new Error("The draft has an unknown LLM provider.");
    }
    const llm = {
      provider: entry.id,
      model: seat.model.trim(),
      systemPrompt: seat.systemPrompt,
      ...(entry.needsServerUrl ? { serverUrl: seat.serverUrl.trim() } : {}),
      ...Object.fromEntries(
        entry.settings.map((field) => [
          field.key,
          field.type === "select"
            ? seat.settings[field.key]
            : settingShown(field, seat)
              ? integerSetting(seat.settings[field.key])
              : null,
        ]),
      ),
    } as SeatLlmSettings;
    return { kind: "llm", name, llm };
  });
  const limits = {} as DiscussionLimits;
  for (const key of LIMIT_KEYS) {
    limits[key] = valueOrThrow(draft.limits[key], `the limit ${key}`);
  }
  const viewMode =
    draft.viewKind === "player"
      ? ({ kind: "player", seat: draft.viewSeat } as const)
      : ({ kind: "spectator" } as const);
  return {
    players,
    limits,
    maxRetries: valueOrThrow(draft.maxRetries, "the maximum retries"),
    seed: draft.seed.trim(),
    viewMode,
    balanceVisibility: draft.balanceVisibility,
  };
}

function valueOrThrow(count: CountDraft, what: string): number | null {
  const parsed = countValue(count);
  if (!parsed.ok) {
    throw new Error(`The draft has an invalid value for ${what}.`);
  }
  return parsed.value;
}

/** The seat number (1 to 5) of a select's value, or null when the value names no seat. */
export function seatOfNumberText(text: string): Seat | null {
  const number = Number(text);
  return Number.isInteger(number) ? seatFromNumber(number) : null;
}
