/**
 * The provider registry (see docs/PROVIDERS.md, section 7). It holds the providers that the server can use,
 * by id, and it gives the credential source to the providers that need one. This file does no I/O of its
 * own: the network calls are in the providers.
 */

import { createAnthropicProvider } from "./anthropic.js";
import { createClaudeSubscriptionProvider } from "./claudeSubscription.js";
import { createCodexSubscriptionProvider } from "./codexSubscription.js";
import { createLlamacppProvider } from "./llamacpp.js";
import type { FetchFunction } from "./http.js";
import { createOpenAIProvider } from "./openai.js";
import { createOpenRouterProvider } from "./openrouter.js";
import {
  type CredentialSource,
  type LlmProvider,
  ProviderError,
  type ProviderRegistry,
} from "./provider.js";
import type { ProviderId } from "./settings.js";

/** What the registry needs: the credential source, and an optional fetch for the providers that call HTTP. */
export interface ProviderRegistryDeps {
  credentials: CredentialSource;
  fetch?: FetchFunction;
}

/**
 * Creates the registry. A provider
 * that is added later is registered here, with the credential source of the deps.
 */
export function createProviderRegistry(deps: ProviderRegistryDeps): ProviderRegistry {
  const providers = new Map<ProviderId, LlmProvider>();
  providers.set("llamacpp", createLlamacppProvider({ fetch: deps.fetch }));
  providers.set(
    "openrouter",
    createOpenRouterProvider({ credentials: deps.credentials, fetch: deps.fetch }),
  );
  providers.set(
    "openai",
    createOpenAIProvider({ credentials: deps.credentials, fetch: deps.fetch }),
  );
  providers.set("anthropic", createAnthropicProvider(deps));
  providers.set("codex-subscription", createCodexSubscriptionProvider(deps));
  providers.set("claude-subscription", createClaudeSubscriptionProvider(deps));
  return {
    get: (id) => providers.get(id) ?? null,
  };
}

/**
 * The credential source of a server with no credentials set up. No key is found, and no sign-in exists,
 * so a subscription token is refused with an `auth` error. It reads nothing from the environment.
 */
export const NO_CREDENTIALS: CredentialSource = {
  apiKey: () => null,
  subscriptionToken: (vendor) =>
    Promise.reject(new ProviderError("auth", `No ${vendor} sign-in is set up on this server.`)),
};
