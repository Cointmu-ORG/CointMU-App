/**
 * Importing a key's EIP-3076 history into the Nimbus database before the key
 * first loads (phase 14 L5). Nimbus v26.11.2 exits 0 even when it imports
 * nothing (an unknown key only logs an error, measured 2026-12-22), so the
 * import is checked by exporting it again.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { makeOwnerOnlyDirs, writeOwnerOnlyFile } from "../node/nodeFiles";
import { exportFromNimbus, type SlashingExportDeps } from "./slashingExport";
import { exportableInterchange, highestSigned } from "./slashingInterchange";

/** Nimbus did not take the history; the key must not load. */
export class SlashingImportError extends Error {
  override name = "SlashingImportError";
}

/**
 * Nimbus must not run while this runs: the guard calls it before the spawn.
 * @param deps - The node root, the network and the pinned Nimbus.
 * @param pubkey - The key the file is about.
 * @param json - The EIP-3076 file.
 * @throws ValidatorKeyError INVALID_SLASHING_FILE before Nimbus runs;
 *   SlashingImportError when the export does not show the file's newest
 *   signatures.
 */
export async function importSlashingHistory(
  deps: SlashingExportDeps,
  pubkey: string,
  json: string,
): Promise<void> {
  const subject = { pubkey, genesisValidatorsRoot: deps.genesisValidatorsRoot };
  const wanted = highestSigned(json, subject);
  const dataDir = join(deps.nodeRoot, "nimbus");
  await makeOwnerOnlyDirs([dataDir]);
  const folder = await mkdtemp(join(deps.nodeRoot, "slashing-import-"));
  try {
    const path = join(folder, "import.json");
    await writeOwnerOnlyFile(path, json);
    await deps.runNimbus([
      "slashingdb",
      "import",
      `--network=${deps.networkDir}`,
      `--data-dir=${dataDir}`,
      path,
    ]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  const held = highestSigned(
    exportableInterchange(await exportFromNimbus(deps, pubkey), subject),
    subject,
  );
  if (held.slot < wanted.slot || held.targetEpoch < wanted.targetEpoch) {
    throw new SlashingImportError(
      "Nimbus does not hold the imported slashing protection",
    );
  }
}
