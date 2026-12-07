import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ChainConfigFile } from "./networkProfiles";

const ERROR_NOT_FOUND = "ENOENT";

async function sha256Of(path: string): Promise<string | null> {
  try {
    return createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === ERROR_NOT_FOUND) return null;
    throw err;
  }
}

/**
 * Checks a profile's chain config files against their pinned sha256 (N12).
 * @param dir - Folder holding the files.
 * @param files - The profile's pinned file list.
 * @returns Names of files that are missing or differ; empty when all match.
 * @throws When a file exists but cannot be read.
 */
export async function findChainConfigMismatches(
  dir: string,
  files: readonly ChainConfigFile[],
): Promise<string[]> {
  const hashes = await Promise.all(
    files.map(({ name }) => sha256Of(join(dir, name))),
  );
  return files
    .filter(({ sha256 }, index) => hashes[index] !== sha256)
    .map(({ name }) => name);
}
