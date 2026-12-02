/**
 * The provider catalog (see docs/PROVIDERS.md, section 7). It lists each provider with its label, its group,
 * the credential it needs and the settings that the setup form shows for it. Validation and cleaning of a
 * seat's settings (settings.ts) read this list, so a provider is usable only when it is listed here.
 * This file holds data and one lookup. It does no I/O.
 */

import type { ThinkingLevel } from "./provider.js";
import type { ProviderCatalogEntry } from "./settings.js";

/** The thinking levels of llama.cpp, in the order the setup form shows them, with their labels. */
const LLAMACPP_THINKING: { value: ThinkingLevel; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "off", label: "Off" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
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
];

/** The catalog entry of a provider id, or null when the catalog does not list the id. */
export function catalogEntry(id: string): ProviderCatalogEntry | null {
  return PROVIDER_CATALOG.find((entry) => entry.id === id) ?? null;
}
