import { access } from "node:fs/promises";
import { join } from "node:path";

/** How much of geth init's stderr goes into the error. */
const STDERR_TAIL_CHARS = 2_000;
const ERROR_NOT_FOUND = "ENOENT";

/** Runs a binary with an argument array; rejects with `stderr` on failure. */
export type RunFile = (file: string, args: readonly string[]) => Promise<void>;

export class GethGenesisError extends Error {
  override name = "GethGenesisError";
}

export interface GethGenesisOptions {
  readonly binaryPath: string;
  readonly dataDir: string;
  readonly genesisPath: string;
  readonly run: RunFile;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === ERROR_NOT_FOUND) return false;
    throw err;
  }
}

function stderrOf(err: unknown): string {
  const stderr = (err as { stderr?: unknown }).stderr;
  const text =
    typeof stderr === "string" && stderr !== "" ? stderr : String(err);
  return text.slice(-STDERR_TAIL_CHARS);
}

/**
 * Writes the profile's PoS genesis into an empty geth datadir once (R4). An
 * existing database is left alone: geth itself refuses one whose genesis
 * differs, and the app never deletes chain data on its own.
 * @param opts - See GethGenesisOptions.
 * @returns "initialized" after geth init, "existing" when chaindata exists.
 * @throws {GethGenesisError} With the end of geth's stderr when init fails.
 */
export async function ensureGethGenesis(
  opts: GethGenesisOptions,
): Promise<"initialized" | "existing"> {
  if (await exists(join(opts.dataDir, "geth", "chaindata"))) return "existing";
  try {
    await opts.run(opts.binaryPath, [
      "init",
      "--datadir",
      opts.dataDir,
      opts.genesisPath,
    ]);
  } catch (err) {
    throw new GethGenesisError(
      `geth init failed for ${opts.dataDir}: ${stderrOf(err)}`,
    );
  }
  return "initialized";
}
