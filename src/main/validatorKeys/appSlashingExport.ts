import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { nodeRoot } from "../geth/process/networkConfig";
import { resolveNodeLaunch } from "../geth/process/nodeLaunch";
import { getActiveProfile } from "../network/activeNetwork";
import type { ChainParams } from "../network/networkProfiles";
import { nodeFilePaths } from "../node/nodeFiles";
import type { ValidatorKeyRecord } from "./keyRecord";
import {
  readSlashingProtection,
  type SlashingExportDeps,
} from "./slashingExport";

const EXPORT_TIMEOUT_MS = 60_000;

const execFileAsync = promisify(execFile);

/** Runs the pinned Nimbus binary to its end (slashingdb export and import). */
export async function runNimbus(args: readonly string[]): Promise<void> {
  const launch = await resolveNodeLaunch("nimbus");
  if (launch === null) throw new Error("The Nimbus binary is not usable");
  await execFileAsync(launch.binaryPath, [...args], {
    env: launch.env,
    timeout: EXPORT_TIMEOUT_MS,
    windowsHide: true,
  });
}

/** @returns The export deps with this install's folders and pinned Nimbus. */
export function appSlashingExportDeps(params: ChainParams): SlashingExportDeps {
  const root = nodeRoot();
  return {
    nodeRoot: root,
    networkDir: nodeFilePaths(root, getActiveProfile().id).networkDir,
    genesisValidatorsRoot: params.genesisValidatorsRoot,
    runNimbus,
  };
}

/** readSlashingProtection with this install's folders and pinned Nimbus. */
export function readAppSlashingProtection(
  record: ValidatorKeyRecord,
  params: ChainParams,
  lastRunEndMs: number,
): Promise<string> {
  return readSlashingProtection(
    appSlashingExportDeps(params),
    record,
    lastRunEndMs,
  );
}
