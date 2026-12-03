/**
 * The settings of an LLM seat, as a setup saves them (see docs/PROVIDERS.md, section 7). Each provider has
 * its own shape of settings, and the provider catalog (catalog.ts) describes the fields that the setup
 * form shows. This file holds the types, the catalog types, and the check and the cleaning of a seat's
 * settings. It does no I/O, and it reads no credential.
 */

import { catalogEntry } from "./catalog.js";
import { normaliseServerUrl } from "./llamacpp.js";
import type { ThinkingLevel } from "./provider.js";

export type ProviderId =
  "llamacpp" | "openrouter" | "openai" | "codex-subscription" | "anthropic" | "claude-subscription";

export type OpenAIEffort = "default" | "none" | "minimal" | "low" | "medium" | "high" | "xhigh";
export type AnthropicThinking = "default" | "disabled" | "enabled" | "adaptive";
export type AnthropicEffort = "default" | "low" | "medium" | "high" | "max";

/** The settings of one LLM seat, by provider. The setup adds the system prompt (see PlayerSetup). */
export type LlmSettings =
  | { provider: "llamacpp"; serverUrl: string; model: string; thinking: ThinkingLevel }
  | {
      provider: "openrouter" | "openai" | "codex-subscription";
      model: string;
      reasoningEffort: OpenAIEffort;
    }
  | {
      provider: "anthropic" | "claude-subscription";
      model: string;
      thinking: AnthropicThinking;
      thinkingBudget: number | null;
      effort: AnthropicEffort;
    };

/** A setting that the setup form shows as a list of choices. */
export interface SelectOption {
  value: string;
  label: string;
}

/**
 * One setting of a provider, as the setup form shows it. A `shownWhen` names the field and the value
 * that show an integer field. Without it, the field is always shown.
 */
export type SettingField =
  | {
      type: "select";
      key: string;
      label: string;
      help: string;
      options: SelectOption[];
      defaultValue: string;
    }
  | {
      type: "integer";
      key: string;
      label: string;
      help: string;
      min: number;
      max: number;
      defaultValue: number | null;
      shownWhen: { key: string; equals: string } | null;
    };

/** One provider in the catalog: its name, its group, its credential and its settings. */
export type ProviderCatalogEntry = {
  id: ProviderId;
  label: string;
  group: "local" | "api" | "subscription";
  credential:
    | { kind: "none" }
    | { kind: "env"; envVar: string }
    | { kind: "sign-in"; vendor: "codex" | "claude" };
  needsServerUrl: boolean;
  modelsHaveFreeFlag: boolean;
  settings: SettingField[];
};

/** The settings of one seat as the setup holds them: the provider's settings and the system prompt. */
export type SeatLlmSettings = LlmSettings & { systemPrompt: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True when the address works as a server URL after the provider's normalisation. */
function isServerUrl(raw: string): boolean {
  try {
    const { protocol } = new URL(normaliseServerUrl(raw));
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** True when a setting field holds an allowed value, given the other fields of the seat. */
function fieldErrors(seat: string, field: SettingField, llm: Record<string, unknown>): string[] {
  const value = llm[field.key];
  if (field.type === "select") {
    const allowed = field.options.some((option) => option.value === value);
    return allowed ? [] : [`${seat} has an unknown ${field.label.toLowerCase()}.`];
  }
  const shown = field.shownWhen === null || llm[field.shownWhen.key] === field.shownWhen.equals;
  if (!shown) {
    // A field that the seat does not use must hold null, so no number is saved for it by mistake.
    return value === null || value === undefined
      ? []
      : [`${seat} sets ${field.label.toLowerCase()} where it does not apply.`];
  }
  const whole = typeof value === "number" && Number.isSafeInteger(value);
  if (!whole || value < field.min || value > field.max) {
    return [`${seat} needs a ${field.label.toLowerCase()} from ${field.min} to ${field.max}.`];
  }
  return [];
}

/**
 * Checks the settings of one LLM seat and returns readable errors. An empty array means the settings
 * are valid. The provider must be in the catalog. The model must be text, the server address must work
 * when the provider needs one, and every catalog field must hold an allowed value. The system prompt
 * must be text. When the provider is unknown, only the provider and the common checks are made. Extra
 * keys are not an error here, because cleanLlmSettings drops them.
 */
export function validateLlmSettings(seat: string, llm: unknown): string[] {
  if (!isRecord(llm)) {
    return [`${seat} needs LLM settings.`];
  }
  const errors: string[] = [];
  const entry = typeof llm.provider === "string" ? catalogEntry(llm.provider) : null;
  if (entry === null) {
    errors.push(`${seat} has an unknown LLM provider.`);
  }
  if (entry?.needsServerUrl === true) {
    if (typeof llm.serverUrl !== "string" || !isServerUrl(llm.serverUrl)) {
      errors.push(`${seat} needs a valid server URL, such as http://localhost:33635.`);
    }
  }
  if (typeof llm.model !== "string" || llm.model.trim() === "") {
    errors.push(`${seat} needs a model id.`);
  }
  if (entry !== null) {
    for (const field of entry.settings) {
      errors.push(...fieldErrors(seat, field, llm));
    }
  }
  if (typeof llm.systemPrompt !== "string") {
    errors.push(`${seat} needs a system prompt.`);
  }
  return errors;
}

/**
 * The provider settings of a seat: the seat's settings without its system prompt. The prompt goes into the
 * messages (see messages.ts), so a provider never receives it as a setting.
 */
export function providerSettingsOf(llm: SeatLlmSettings): LlmSettings {
  const settings: Record<string, unknown> = { ...llm };
  delete settings.systemPrompt;
  return settings as LlmSettings;
}

/**
 * A copy of one seat's settings with only the known fields: the provider, the model, the system prompt,
 * the server address when the provider needs one, and the fields of the catalog. Any other key, such as
 * a key or a token that a client sent, is dropped. Call it only after validateLlmSettings has passed.
 * Throws a RangeError for an unknown provider.
 */
export function cleanLlmSettings(llm: SeatLlmSettings): SeatLlmSettings {
  const entry = catalogEntry(llm.provider);
  if (entry === null) {
    throw new RangeError(`"${llm.provider}" is not a provider in the catalog.`);
  }
  const source: Record<string, unknown> = { ...llm };
  const kept: Record<string, unknown> = {
    provider: llm.provider,
    model: llm.model,
    systemPrompt: llm.systemPrompt,
  };
  if (entry.needsServerUrl) {
    kept.serverUrl = source.serverUrl;
  }
  for (const field of entry.settings) {
    kept[field.key] = field.type === "integer" ? (source[field.key] ?? null) : source[field.key];
  }
  return kept as SeatLlmSettings;
}
