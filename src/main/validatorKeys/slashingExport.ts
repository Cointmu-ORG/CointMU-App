/** Exporting the key's EIP-3076 signing history (phase 12 ruling V12). */
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { SlashingProtection } from "../../bridge/validator-keys";
import { readHeldSlashingFile } from "./keyFiles";
import type { ValidatorKeyRecord } from "./keyRecord";
import { exportableInterchange } from "./slashingInterchange";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

const SLASHING_DB_FILE = "slashing_protection.sqlite3";
const ERROR_NOT_FOUND = "ENOENT";

export interface SlashingExportDeps {
  /** `<userData>/node`. */
  readonly nodeRoot: string;
  /** Nimbus --network: the profile's pinned chain config. */
  readonly networkDir: string;
  readonly genesisValidatorsRoot: string;
  /** Runs the pinned Nimbus to its end. */
  readonly runNimbus: (args: readonly string[]) => Promise<void>;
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

/**
 * Nimbus v26.11.2 exports while another Nimbus runs on the same database.
 * @returns Its export; null when it never had a database, so never signed.
 */
export async function exportFromNimbus(
  deps: SlashingExportDeps,
  pubkey: string,
): Promise<string | null> {
  const dataDir = join(deps.nodeRoot, "nimbus");
  if (!(await exists(join(dataDir, "validators", SLASHING_DB_FILE)))) {
    return null;
  }
  const folder = await mkdtemp(join(deps.nodeRoot, "slashing-export-"));
  try {
    const outPath = join(folder, "export.json");
    await deps.runNimbus([
      "slashingdb",
      "export",
      `--network=${deps.networkDir}`,
      `--data-dir=${dataDir}`,
      `--validator=${pubkey}`,
      outPath,
    ]);
    return await readFile(outPath, "utf8");
  } catch (error) {
    console.error("[validator:export] Nimbus export failed:", error);
    throw new ValidatorKeyError(
      ValidatorKeyErrorCode.EXPORT_FAILED,
      "Nimbus did not export the slashing protection",
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/**
 * @param deps - See SlashingExportDeps.
 * @param record - The install's key.
 * @returns The key's EIP-3076 file. A held, imported key never ran here, so
 *   it gives back the file it came with.
 * @throws ValidatorKeyError NO_SLASHING_HISTORY for a key imported without a
 *   file: an empty one would claim that it never signed. EXPORT_FAILED or
 *   INVALID_SLASHING_FILE when Nimbus gives no usable export.
 */
export async function readSlashingProtection(
  deps: SlashingExportDeps,
  record: ValidatorKeyRecord,
): Promise<string> {
  const { pubkey, slashingProtection, createdAtMs } = record;
  if (slashingProtection === SlashingProtection.CONFIRMED_NONE) {
    throw new ValidatorKeyError(
      ValidatorKeyErrorCode.NO_SLASHING_HISTORY,
      "The key was imported without its signing history",
    );
  }
  const json =
    slashingProtection === SlashingProtection.FILE
      ? await readHeldSlashingFile(deps.nodeRoot, pubkey, createdAtMs)
      : await exportFromNimbus(deps, pubkey);
  const { genesisValidatorsRoot } = deps;
  return exportableInterchange(json, { pubkey, genesisValidatorsRoot });
}
