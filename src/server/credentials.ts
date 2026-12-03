import { refreshClaude } from "../auth/claude.js";
import { refreshCodex } from "../auth/codex.js";
import { AuthStore } from "../auth/store.js";
import type { CredentialSource } from "../players/llm/provider.js";

/** Reads live environment keys and keeps subscription refreshes in the shared auth store. */
export function createEnvCredentials(
  env: NodeJS.ProcessEnv = process.env,
  authStore = new AuthStore(),
  fetcher = fetch,
): CredentialSource {
  return {
    apiKey(envVar) {
      return env[envVar]?.trim() || null;
    },
    subscriptionToken(vendor, signal) {
      const now = Date.now();
      return vendor === "codex"
        ? authStore.accessToken(
            vendor,
            (refresh, shared) => refreshCodex(refresh, shared, fetcher),
            now,
            signal,
          )
        : authStore.accessToken(
            vendor,
            (refresh, shared) => refreshClaude(refresh, shared, fetcher),
            now,
            signal,
          );
    },
  };
}
