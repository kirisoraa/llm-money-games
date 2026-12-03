import { randomUUID } from "node:crypto";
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

type Credential = { access: string; refresh: string; expires: number };
type Credentials = { codex: Credential & { accountId: string }; claude: Credential };
type Vendor = keyof Credentials;
type AuthFile = { version: 1 } & Partial<Credentials>;
type Token = Awaited<ReturnType<CredentialSource["subscriptionToken"]>>;
type VendorStatus = { signedIn: boolean; expires: number | null };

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

  private load(): AuthFile | null {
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
    console.error("The subscription auth file is damaged. Sign in again in the Setup tab.");
    return null;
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
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  read<V extends Vendor>(vendor: V): Credentials[V] | null {
    const credentials: Partial<Credentials> | null = this.load();
    return credentials?.[vendor] ?? null;
  }

  save<V extends Vendor>(vendor: V, credential: NoInfer<Credentials[V]>): void {
    const file: AuthFile = this.load() ?? { version: 1 };
    const credentials: Partial<Credentials> = file;
    credentials[vendor] = credential;
    this.write(file);
    this.flights.delete(vendor);
  }

  remove(vendor: Vendor): void {
    const file = this.load();
    if (file?.[vendor]) {
      delete file[vendor];
      this.write(file);
    }
    this.flights.delete(vendor);
  }

  status(): Record<Vendor, VendorStatus> {
    const file = this.load();
    const status = (vendor: Vendor): VendorStatus => ({
      signedIn: file?.[vendor] !== undefined,
      expires: file?.[vendor]?.expires ?? null,
    });
    return { codex: status("codex"), claude: status("claude") };
  }

  async accessToken<V extends Vendor>(
    vendor: V,
    refresher: (refresh: string, signal?: AbortSignal) => Promise<Credentials[V]>,
    now: number,
    signal?: AbortSignal,
  ): Promise<Token> {
    const existing = this.flights.get(vendor);
    if (existing) return existing;
    const credential = this.read(vendor);
    if (!credential) throw new ProviderError("auth", `Sign in to ${vendor} in the Setup tab.`);
    if (credential.expires - now > 60_000) return token(vendor, credential);

    // Defer invocation until the flight is registered, even if the refresher throws synchronously.
    const flight = Promise.resolve().then(async () => {
      const expired = () =>
        new ProviderError("auth", `The ${vendor} sign-in expired. Sign in again in the Setup tab.`);
      let renewed: Credentials[V];
      try {
        renewed = await refresher(credential.refresh, signal);
      } catch {
        throw expired();
      }
      // An explicit save or sign-out must not be undone by an in-flight refresh.
      if (this.flights.get(vendor) !== flight) throw expired();
      this.save(vendor, renewed);
      return token(vendor, renewed);
    });
    this.flights.set(vendor, flight);
    try {
      return await flight;
    } finally {
      if (this.flights.get(vendor) === flight) this.flights.delete(vendor);
    }
  }
}
