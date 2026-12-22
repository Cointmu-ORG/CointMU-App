/** The key guard's checks with this install's gateways, profile and Nimbus. */
import { nodeRoot } from "../geth/process/networkConfig";
import { getActiveProfile } from "../network/activeNetwork";
import { getGatewaySelector } from "../network/gatewayRpc";
import type { ChainParams } from "../network/networkProfiles";
import { nodeFilePaths } from "../node/nodeFiles";
import { runNimbus } from "./appSlashingExport";
import { currentEpoch, epochLengthMs } from "./importKey";
import type { KeyGuardDeps } from "./keyGuard";
import { checkKeyLiveness, type LivenessResult } from "./livenessCheck";
import { gatewayLivenessReaders } from "./livenessReader";
import { importSlashingHistory } from "./slashingImport";

const MS_PER_SECOND = 1000;

async function checkWith(
  params: ChainParams,
  pubkey: string,
  notBeforeMs: number,
): Promise<LivenessResult> {
  // Never the local node: it may be the Nimbus that is about to start.
  const pair = (await getGatewaySelector()?.beaconGatewayPair()) ?? null;
  const genesisMs = params.beaconGenesisTime * MS_PER_SECOND;
  return checkKeyLiveness(gatewayLivenessReaders(pair), {
    pubkey,
    currentEpoch: currentEpoch(params, Date.now()),
    epochStartMs: (epoch) => genesisMs + epoch * epochLengthMs(params),
    notBeforeMs,
  });
}

/** @returns The guard's liveness check and slashing import for this install. */
export function appKeyGuardChecks(): Pick<
  KeyGuardDeps,
  "checkLiveness" | "importSlashing"
> {
  const profile = getActiveProfile();
  const params = profile.chainParams;
  return {
    checkLiveness:
      params === null
        ? null
        : (pubkey, notBeforeMs) => checkWith(params, pubkey, notBeforeMs),
    importSlashing: (pubkey, json) => {
      if (params === null) throw new Error("No chain parameters");
      const root = nodeRoot();
      return importSlashingHistory(
        {
          nodeRoot: root,
          networkDir: nodeFilePaths(root, profile.id).networkDir,
          genesisValidatorsRoot: params.genesisValidatorsRoot,
          runNimbus,
        },
        pubkey,
        json,
      );
    },
  };
}
