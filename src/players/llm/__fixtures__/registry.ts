/**
 * Shared test helpers for the provider registry: a registry that holds one fake provider, and the model
 * list that a fake provider returns for a list of ids. Only the tests import this file. It does no I/O.
 */

import type { LlmProvider, ModelInfo, ProviderRegistry } from "../provider.js";

/** A registry that holds the given provider under its own id, and no other provider. */
export function registryOf(provider: LlmProvider): ProviderRegistry {
  return { get: (id) => (id === provider.id ? provider : null) };
}

/** The models of a list of ids, as a provider lists them: the label is the id and the free flag is unknown. */
export function listedModels(...ids: string[]): ModelInfo[] {
  return ids.map((id) => ({ id, label: id, free: null }));
}
