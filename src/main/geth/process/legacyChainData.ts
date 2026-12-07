import { rm } from "node:fs/promises";
import { join } from "node:path";
import { getDirectorySize } from "../../app/directorySize";
import { assertSafeLegacyChainDataTarget } from "../recovery/recoveryPathGuard";

/**
 * @param dataDir - The geth data directory (<data root>/<network id>).
 * @returns '<dataDir>/geth': 1.x's chaindata, its quarantines and nodekey.
 *   The keystore beside it is never part of it.
 */
export function legacyChainDataDir(dataDir: string): string {
  return join(dataDir, "geth");
}

/**
 * @param dataDir - The geth data directory.
 * @returns The bytes 1.x's chain data takes; 0 when there is none.
 */
export function legacyChainDataSizeBytes(dataDir: string): Promise<number> {
  return getDirectorySize(legacyChainDataDir(dataDir));
}

/**
 * Deletes 1.x's chain data, which light mode never reads (N18). Keeps the
 * keystore and anything else in the datadir.
 * @param dataDir - The geth data directory main resolved; never the renderer's.
 */
export async function deleteLegacyChainData(dataDir: string): Promise<void> {
  const target = legacyChainDataDir(dataDir);
  assertSafeLegacyChainDataTarget(dataDir, target);
  await rm(target, { recursive: true, force: true });
  console.log(`[maintenance] Deleted the 1.x chain data in ${target}`);
}
