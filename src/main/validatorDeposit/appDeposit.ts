import { isAddress } from "ethers";
import { callGethRpcRaw } from "../geth/rpc/rpcUtils";
import { getActiveProfile } from "../network/activeNetwork";
import { getGatewaySelector } from "../network/gatewayRpc";
import type { KeyVault } from "../validatorKeys/keyVault";
import { confirmDeposit } from "./confirmDeposit";
import { checkDepositOnChain } from "./depositChainChecks";
import { createDepositSession, type DepositSession } from "./depositSession";

/**
 * @param vault - This install's key vault.
 * @param getRpcPort - The local geth's HTTP port, for full mode.
 * @returns The deposit flow on the active network.
 */
export function appDepositSession(
  vault: KeyVault,
  getRpcPort: () => number,
): DepositSession {
  const { chainId } = getActiveProfile();
  return createDepositSession({
    vault,
    chainId,
    chainParams: () => getActiveProfile().chainParams,
    walletAddress: () => {
      const address = vault.store.get("activeWalletAddress");
      return isAddress(address) ? address : null;
    },
    checkOnChain: async (subject) =>
      checkDepositOnChain(
        (await getGatewaySelector()?.beaconPair()) ?? null,
        subject,
      ),
    rpc: (method, params) => callGethRpcRaw(getRpcPort(), method, params),
    confirm: confirmDeposit,
  });
}
