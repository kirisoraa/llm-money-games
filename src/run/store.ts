/**
 * File persistence of run records (see docs/ARCHITECTURE.md, section 3). Each run is saved as
 * `<dir>/<id>/run.json`. A save writes a temporary file in the same folder, flushes it to disk and
 * renames it over the old file, so a crash leaves either the old record or the new one, never a part
 * of one. The store is the only module in src/run that reads or writes run files.
 */

import { randomBytes, randomInt } from "node:crypto";
import type { Dirent } from "node:fs";
import { mkdir, open, readFile, readdir, rename, rm, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { Phase } from "../engine/index.js";
import { type RunRecord, type RunStatus, isRunId } from "./types.js";

/** The file name of a saved record inside its run folder. */
const RECORD_FILE = "run.json";
/** The format version that this build reads and writes. */
const FORMAT_VERSION = 1;

/** One row of the run list for a run whose record can be read. */
export interface ReadableRunSummary {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: RunStatus;
  playerNames: string[];
  phase: Phase;
}

/** One row of the run list for a run folder whose record is damaged or has an unknown format. */
export interface DamagedRunSummary {
  id: string;
  status: "damaged";
  error: string;
}

/** One row of the run list. A damaged run is listed with its problem instead of being left out. */
export type RunSummary = ReadableRunSummary | DamagedRunSummary;

/**
 * Makes a new run id from the UTC date and time and a random suffix, for example
 * `2026-01-31-1530-ab12`. The suffix comes from node:crypto, because the id is not game randomness.
 */
export function createRunId(now: Date): string {
  // toISOString gives "2026-01-31T15:30:00.000Z", and throws a RangeError for an invalid date.
  const iso = now.toISOString();
  const stamp = `${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}`;
  const suffix = randomInt(36 ** 4)
    .toString(36)
    .padStart(4, "0");
  return `${stamp}-${suffix}`;
}

function assertRunId(id: unknown): asserts id is string {
  if (!isRunId(id)) {
    throw new Error(
      `Invalid run id "${String(id)}": use 1 to 64 lowercase letters, digits or hyphens.`,
    );
  }
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function isAlreadyExists(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "EEXIST";
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Writes the text to a new file and flushes it to disk before it returns. */
async function writeAndSync(path: string, text: string): Promise<void> {
  const handle = await open(path, "wx");
  try {
    await handle.writeFile(text, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Flushes a folder entry (the rename) to disk. Platforms that cannot do this skip it. */
async function syncDirectory(folder: string): Promise<void> {
  const handle = await open(folder, "r").catch(() => null);
  if (handle === null) {
    return;
  }
  try {
    await handle.sync();
  } catch {
    // Some platforms cannot fsync a folder. The rename is still atomic there.
  } finally {
    await handle.close();
  }
}

function summarize(record: RunRecord): ReadableRunSummary {
  return {
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    status: record.status,
    playerNames: record.setup.players.map((player) => player.name),
    phase: record.state.phase,
  };
}

/** Saves and loads run records under one folder. */
export class RunStore {
  private readonly dir: string;

  /** The folder defaults to `runs/`, or to the RUNS_DIR environment variable when it is set. */
  constructor(dir?: string) {
    this.dir = dir ?? (process.env.RUNS_DIR || "runs");
  }

  /**
   * Saves the record atomically, creating the run folder if needed. The record's id must be valid,
   * because the id is the folder name. On success the file on disk holds exactly this record.
   */
  async save(record: RunRecord): Promise<void> {
    assertRunId(record.id);
    const folder = join(this.dir, record.id);
    const created = await mkdir(folder, { recursive: true });
    if (created !== undefined) {
      // A new run folder is a new entry in the runs folder, so the runs folder is flushed too.
      await syncDirectory(this.dir);
    }
    await this.writeRecord(folder, record);
  }

  /**
   * Saves a new run. Fails when the run folder already exists, so an existing run is never
   * overwritten. If the first write fails, the folder made by this call is removed again.
   */
  async create(record: RunRecord): Promise<void> {
    assertRunId(record.id);
    await mkdir(this.dir, { recursive: true });
    const folder = join(this.dir, record.id);
    try {
      await mkdir(folder);
    } catch (error) {
      if (isAlreadyExists(error)) {
        throw new Error(`Run "${record.id}" already exists.`, { cause: error });
      }
      throw error;
    }
    await syncDirectory(this.dir);
    try {
      await this.writeRecord(folder, record);
    } catch (error) {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  /** Writes the record to a temporary file, flushes it, and renames it over the record file. */
  private async writeRecord(folder: string, record: RunRecord): Promise<void> {
    const finalPath = join(folder, RECORD_FILE);
    const tempPath = join(folder, `${RECORD_FILE}.${randomBytes(6).toString("hex")}.tmp`);
    const text = `${JSON.stringify(record, null, 2)}\n`;
    try {
      await writeAndSync(tempPath, text);
      await rename(tempPath, finalPath);
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
    await syncDirectory(folder);
  }

  /**
   * Loads the saved record of a run. Throws when the id is invalid, when the run does not exist,
   * when the file is damaged, or when its format version is not one this build reads.
   */
  async load(id: string): Promise<RunRecord> {
    assertRunId(id);
    const record = await this.read(id);
    if (record === null) {
      throw new Error(`Run "${id}" does not exist.`);
    }
    return record;
  }

  /**
   * Lists the saved runs, in id order. A run whose record is damaged or has an unknown format is
   * listed with status "damaged" and the reason, and does not stop the other runs from being listed.
   * A folder without a record file is skipped. A missing runs folder means no runs.
   */
  async list(): Promise<RunSummary[]> {
    let entries: Dirent[];
    try {
      entries = await readdir(this.dir, { withFileTypes: true });
    } catch (error) {
      if (isNotFound(error)) {
        return [];
      }
      throw error;
    }
    const ids = entries
      .filter((entry) => entry.isDirectory() && isRunId(entry.name))
      .map((entry) => entry.name)
      .sort();
    const summaries: RunSummary[] = [];
    for (const id of ids) {
      try {
        const record = await this.read(id);
        if (record !== null) {
          summaries.push(summarize(record));
        }
      } catch (error) {
        summaries.push({ id, status: "damaged", error: messageOf(error) });
      }
    }
    return summaries;
  }

  /** Deletes the folder of a run and everything in it. Deleting a missing run does nothing. */
  async delete(id: string): Promise<void> {
    assertRunId(id);
    await rm(join(this.dir, id), { recursive: true, force: true });
  }

  /** Reads and checks one record. Returns null when the run has no record file. */
  private async read(id: string): Promise<RunRecord | null> {
    let text: string;
    try {
      text = await readFile(join(this.dir, id, RECORD_FILE), "utf8");
    } catch (error) {
      if (isNotFound(error)) {
        return null;
      }
      throw error;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch (error) {
      throw new Error(`The record of run "${id}" is not valid JSON: ${messageOf(error)}`, {
        cause: error,
      });
    }
    if (!isRecordObject(data)) {
      throw new Error(`The record of run "${id}" is not an object.`);
    }
    if (data.formatVersion !== FORMAT_VERSION) {
      throw new Error(
        `The record of run "${id}" uses format version ${String(data.formatVersion)}, ` +
          `but this build reads only format version ${FORMAT_VERSION}.`,
      );
    }
    if (data.id !== id) {
      throw new Error(`The record in the folder of run "${id}" is for run "${String(data.id)}".`);
    }
    return data as unknown as RunRecord;
  }
}
