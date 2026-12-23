import { isAddress } from "ethers";
import { createBeaconClient } from "../beacon/beaconClient";
import { callGethRpcRaw } from "../geth/rpc/rpcUtils";
import { getActiveProfile } from "../network/activeNetwork";
import type { EndpointPair } from "../network/endpointSelector";
import type { RoutedEndpoint } from "../network/gatewayHttp";
import { getGatewaySelector } from "../network/gatewayRpc";
import type { KeyVault } from "../validatorKeys/keyVault";
import { confirmExit } from "./confirmExit";
import { broadcastExit } from "./exitBroadcast";
import { readExitSubject } from "./exitSubject";
import { type ExitDeps, submitKeyExit } from "./keyExit";
import { createWalletExitSession, type WalletExitSession } from "./walletExit";

const endpointsOf = (pair: EndpointPair | null): RoutedEndpoint[] =>
  pair === null ? [] : [pair.primary, pair.secondary].filter((e) => e !== null);

/** @returns The caught-up local node and both gateways, each once. */
async function exitEndpoints(): Promise<RoutedEndpoint[]> {
  const selector = getGatewaySelector();
  if (!selector) return [];
  const pairs = await Promise.all([
    selector.beaconPair(),
    selector.beaconGatewayPair(),
  ]);
  const byId = new Map(pairs.flatMap(endpointsOf).map((e) => [e.id, e]));
  return [...byId.values()];
}

export interface AppExit {
  readonly submitKey: (typedIndex: string) => Promise<void>;
  readonly wallet: WalletExitSession;
}

/**
 * @param vault - This install's key vault.
 * @param getRpcPort - The local geth's HTTP port, for full mode.
 * @returns Both ways to exit on the active network.
 */
export function appExit(vault: KeyVault, getRpcPort: () => number): AppExit {
  const deps: ExitDeps = {
    vault,
    chainParams: () => getActiveProfile().chainParams,
    readSubject: async (id, epoch) =>
      readExitSubject(
        (await exitEndpoints()).map((endpoint) =>
          createBeaconClient(endpoint.beaconUrl, endpoint.fetch),
        ),
        id,
        epoch,
      ),
    confirm: confirmExit,
  };
  return {
    submitKey: (typedIndex) =>
      submitKeyExit(
        {
          ...deps,
          broadcast: async (exit) => broadcastExit(await exitEndpoints(), exit),
        },
        typedIndex,
      ),
    wallet: createWalletExitSession({
      ...deps,
      chainId: getActiveProfile().chainId,
      walletAddress: () => {
        const address = vault.store.get("activeWalletAddress");
        return isAddress(address) ? address : null;
      },
      rpc: (method, params) => callGethRpcRaw(getRpcPort(), method, params),
    }),
  };
}
