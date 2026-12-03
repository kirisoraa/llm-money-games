import { randomUUID } from "node:crypto";
import { addAbortListener } from "node:events";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { ProviderError, type CredentialSource } from "../players/llm/provider.js";
import { TokenHttpError } from "./tokenResponse.js";

type Credential = { access: string; refresh: string; expires: number };
type Credentials = { codex: Credential & { accountId: string }; claude: Credential };
type Vendor = keyof Credentials;
type AuthFile = { version: 1 } & Partial<Credentials>;
type Token = Awaited<ReturnType<CredentialSource["subscriptionToken"]>>;
type VendorStatus = { signedIn: boolean; expires: number | null; error: string | null };
const DAMAGED = "The subscription auth file is damaged. Sign in again in the Setup tab.";
let loggedDamage = false;

function waitFor<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  error: () => ProviderError,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const listener = addAbortListener(signal, () => reject(error()));
    void promise.then(resolve, reject).finally(() => listener[Symbol.dispose]());
  });
}

function defaultPath(): string {
  return (
    process.env.LLM_MONEY_GAMES_AUTH_FILE ??
    join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "llm-money-games", "auth.json")
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validCredential(value: unknown): value is Credential & Record<string, unknown> {
  return (
    record(value) &&
    typeof value.access === "string" &&
    typeof value.refresh === "string" &&
    typeof value.expires === "number" &&
    Number.isFinite(value.expires)
  );
}

function validFile(value: unknown): value is AuthFile {
  return (
    record(value) &&
    value.version === 1 &&
    (value.codex === undefined ||
      (validCredential(value.codex) && typeof value.codex.accountId === "string")) &&
    (value.claude === undefined || validCredential(value.claude))
  );
}

function token(vendor: Vendor, credential: Credentials[Vendor]): Token {
  return {
    accessToken: credential.access,
    accountId: vendor === "codex" ? (credential as Credentials["codex"]).accountId : null,
  };
}

/** Local subscription credentials. Refreshes are coalesced per vendor within this store. */
export class AuthStore {
  private readonly flights = new Map<Vendor, Promise<Token>>();

  constructor(private readonly path = defaultPath()) {}

  private load(): AuthFile | null | "damaged" {
    let text: string;
    try {
      text = readFileSync(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    try {
      const value: unknown = JSON.parse(text);
      if (validFile(value)) return value;
    } catch {
      // Report invalid JSON and invalid shapes the same way, without exposing credentials.
    }
    if (!loggedDamage) {
      loggedDamage = true;
      console.error(DAMAGED);
    }
    return "damaged";
  }

  private write(file: AuthFile): void {
    const folder = dirname(this.path);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const temporary = join(folder, `.auth-${randomUUID()}.tmp`);
    const fd = openSync(temporary, "wx", 0o600);
    try {
      try {
        writeFileSync(fd, `${JSON.stringify(file)}\n`);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(temporary, this.path);
      try {
        const directory = openSync(folder, "r");
        try {
          fsyncSync(directory);
        } finally {
          closeSync(directory);
        }
      } catch {
        // Some platforms cannot flush directory entries. The rename is still atomic.
      }
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  read<V extends Vendor>(vendor: V): Credentials[V] | null {
    const file = this.load();
    const credentials: Partial<Credentials> | null = file === "damaged" ? null : file;
    return credentials?.[vendor] ?? null;
  }

  save<V extends Vendor>(vendor: V, credential: NoInfer<Credentials[V]>): void {
    const loaded = this.load();
    const file: AuthFile = !loaded || loaded === "damaged" ? { version: 1 } : loaded;
    const credentials: Partial<Credentials> = file;
    credentials[vendor] = credential;
    this.write(file);
    this.flights.delete(vendor);
  }

  remove(vendor: Vendor): void {
    const file = this.load();
    if (file !== "damaged" && file?.[vendor]) {
      delete file[vendor];
      this.write(file);
    }
    this.flights.delete(vendor);
  }

  status(): Record<Vendor, VendorStatus> {
    const loaded = this.load();
    const file = loaded === "damaged" ? null : loaded;
    const status = (vendor: Vendor): VendorStatus => ({
      signedIn: file?.[vendor] !== undefined,
      expires: file?.[vendor]?.expires ?? null,
      error: loaded === "damaged" ? DAMAGED : null,
    });
    return { codex: status("codex"), claude: status("claude") };
  }

  async accessToken<V extends Vendor>(
    vendor: V,
    refresher: (refresh: string, signal?: AbortSignal) => Promise<Credentials[V]>,
    now: number,
    signal?: AbortSignal,
  ): Promise<Token> {
    const aborted = () =>
      new ProviderError("aborted", "The subscription token request was cancelled.");
    if (signal?.aborted) throw aborted();
    let flight = this.flights.get(vendor);
    if (!flight) {
      const name = vendor === "codex" ? "Codex" : "Claude";
      const missing = () => new ProviderError("auth", `Sign in to ${name} in the Setup tab first.`);
      const credential = this.read(vendor);
      if (!credential) throw missing();
      if (credential.expires - now > 60_000) return token(vendor, credential);

      const timeout = AbortSignal.timeout(30_000);
      const timedOut = () =>
        new ProviderError("timeout", `Refreshing the ${name} sign-in timed out. Try again.`);
      const refresh = Promise.resolve().then(() => refresher(credential.refresh, timeout));
      const replacement = () => {
        const saved = this.read(vendor);
        if (!saved) throw missing();
        return token(vendor, saved);
      };
      const shared = waitFor(refresh, timeout, timedOut)
        .then(
          (renewed) => {
            if (this.flights.get(vendor) !== shared) return replacement();
            this.save(vendor, renewed);
            return token(vendor, renewed);
          },
          (error: unknown) => {
            if (this.flights.get(vendor) !== shared) return replacement();
            if (error instanceof TokenHttpError && (error.status === 400 || error.status === 401)) {
              throw new ProviderError(
                "auth",
                `The ${name} sign-in expired. Sign in again in the Setup tab.`,
              );
            }
            if (timeout.aborted || (error instanceof Error && error.name === "TimeoutError"))
              throw timedOut();
            throw new ProviderError(
              "unreachable",
              `Could not refresh the ${name} sign-in. Try again.`,
            );
          },
        )
        .finally(() => {
          if (this.flights.get(vendor) === shared) this.flights.delete(vendor);
        });
      this.flights.set(vendor, shared);
      flight = shared;
    }
    return signal ? waitFor(flight, signal, aborted) : flight;
  }
}
