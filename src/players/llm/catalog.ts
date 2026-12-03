/**
 * The provider catalog (see docs/PROVIDERS.md, section 7). It lists each provider with its label, its group,
 * the credential it needs and the settings that the setup form shows for it. Validation and cleaning of a
 * seat's settings (settings.ts) read this list, so a provider is usable only when it is listed here.
 * This file holds data and one lookup. It does no I/O.
 */

import type { ThinkingLevel } from "./provider.js";
import type { OpenAIEffort, ProviderCatalogEntry } from "./settings.js";

/** The thinking levels of llama.cpp, in the order the setup form shows them, with their labels. */
const LLAMACPP_THINKING: { value: ThinkingLevel; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "off", label: "Off" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

/** The reasoning efforts of OpenRouter and OpenAI, in the order the setup form shows them. `default` sends no reasoning field. */
const REASONING_EFFORT: { value: OpenAIEffort; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "none", label: "None" },
  { value: "minimal", label: "Minimal" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra high" },
];

export const PROVIDER_CATALOG: readonly ProviderCatalogEntry[] = [
  {
    id: "llamacpp",
    label: "llama.cpp",
    group: "local",
    credential: { kind: "none" },
    needsServerUrl: true,
    modelsHaveFreeFlag: false,
    settings: [
      {
        type: "select",
        key: "thinking",
        label: "Thinking level",
        help: "How much the model may think before it replies.",
        options: LLAMACPP_THINKING,
        defaultValue: "default",
      },
    ],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    group: "api",
    credential: { kind: "env", envVar: "OPENROUTER_API_KEY" },
    needsServerUrl: false,
    modelsHaveFreeFlag: true,
    settings: [
      {
        type: "select",
        key: "reasoningEffort",
        label: "Reasoning effort",
        help: "How hard the model may reason before it replies. Default sends no setting, so OpenRouter decides.",
        options: REASONING_EFFORT,
        defaultValue: "default",
      },
    ],
  },
  {
    id: "openai",
    label: "OpenAI API (Codex and GPT models)",
    group: "api",
    credential: { kind: "env", envVar: "OPENAI_API_KEY" },
    needsServerUrl: false,
    modelsHaveFreeFlag: false,
    settings: [
      {
        type: "select",
        key: "reasoningEffort",
        label: "Reasoning effort",
        help: "How hard the model may reason before it replies. Default sends no setting, so OpenAI decides.",
        options: REASONING_EFFORT.map((option) =>
          option.value === "default" ? { ...option, label: "Default (send nothing)" } : option,
        ),
        defaultValue: "default",
      },
    ],
  },
];

/** The catalog entry of a provider id, or null when the catalog does not list the id. */
export function catalogEntry(id: string): ProviderCatalogEntry | null {
  return PROVIDER_CATALOG.find((entry) => entry.id === id) ?? null;
}
