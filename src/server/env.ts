/**
 * Loads the settings of a `.env` file into the environment at startup (see docs/PROVIDERS.md, section 7.4).
 * The file is `ENV_FILE` when that variable is set, and `.env` in the working directory otherwise. A missing
 * file is not an error. A variable that is already set keeps its value, so the real environment always wins.
 * This file reads the file and sets variables. It never logs a value.
 */

/** The file that is read when ENV_FILE is not set, relative to the working directory. */
export const DEFAULT_ENV_FILE = ".env";

/** Whether a file was loaded, and the path that was tried. */
export interface DotEnvResult {
  loaded: boolean;
  path: string;
}

/** The path of the settings file: ENV_FILE when it is set and not blank, otherwise `.env`. */
export function envFilePath(env: NodeJS.ProcessEnv): string {
  return env.ENV_FILE?.trim() || DEFAULT_ENV_FILE;
}

/**
 * Loads the settings file into process.env. The path is the one given, or the path of envFilePath. A missing
 * file gives `loaded: false`. Any other read or parse error is thrown.
 */
export function loadDotEnv(path?: string): DotEnvResult {
  const file = path ?? envFilePath(process.env);
  try {
    // Node's loadEnvFile keeps the value of a variable that is already set (see env.test.ts).
    process.loadEnvFile(file);
    return { loaded: true, path: file };
  } catch (error) {
    if (isMissingFile(error)) {
      return { loaded: false, path: file };
    }
    throw error;
  }
}

function isMissingFile(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
