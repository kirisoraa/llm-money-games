/**
 * The credential source of the server and of the command-line runner (see docs/PROVIDERS.md, section 7.4).
 * It reads API keys from an environment object, and it refuses subscription tokens until sign-in exists.
 * The providers never read the environment themselves: they ask this source through CredentialSource.
 */

import { type CredentialSource, ProviderError } from "../players/llm/provider.js";

/**
 * A credential source that reads API keys from `env`. `apiKey` returns the trimmed value, or null when the
 * variable is unset or blank. Subscription tokens are refused with an `auth` error, because no sign-in is
 * implemented yet. Pass process.env (the default) so that a key set later is seen.
 */
export function createEnvCredentials(env: NodeJS.ProcessEnv = process.env): CredentialSource {
  return {
    apiKey(envVar) {
      const value = env[envVar]?.trim();
      return value === undefined || value === "" ? null : value;
    },
    async subscriptionToken(vendor) {
      throw new ProviderError("auth", `Sign in to ${vendor} in the Setup tab first.`);
    },
  };
}
