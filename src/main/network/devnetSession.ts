import { app, dialog } from "electron";
import { callGethRpcRaw } from "../geth/rpc/rpcUtils";
import { getRpcPort } from "../geth/process/ports";
import type { NodeStartupSteps } from "../geth/process/nodeStartup";
import { startExplorerIndex } from "../explorerIndex/explorerIndexService";
import { checkChainId } from "./chainIdCheck";
import { DEVNET } from "./networkProfiles";

const CHAIN_CHECK_TIMEOUT_MS = 10_000;
const ERROR_TITLE = "CointMU devnet mode";
const EXIT_REFUSED = 1;

/**
 * Devnet startup: no orphan stop, genesis init, IPC endpoint, supervisor or
 * geth spawn. Only the explorer index starts, reading the devnet RPC.
 */
export const DEVNET_STARTUP_STEPS: NodeStartupSteps = {
  stopOrphan: () => Promise.resolve(),
  initGenesis: () => Promise.resolve(),
  prepareIpc: () => Promise.resolve(),
  spawn: () => {
    startExplorerIndex();
    return Promise.resolve();
  },
};

/**
 * Checks the devnet's eth_chainId before anything else runs. On a mismatch
 * or an unreachable node it shows why and exits, so the app never runs on
 * the wrong chain.
 * @returns True when the session may go on.
 */
export async function confirmDevnetChainOrExit(): Promise<boolean> {
  const check = await checkChainId(
    () =>
      callGethRpcRaw(getRpcPort(), "eth_chainId", [], CHAIN_CHECK_TIMEOUT_MS),
    DEVNET.chainId,
  );
  if (check.isOk) return true;
  console.error(`[devnet] Refusing to start: ${check.reason}`);
  dialog.showErrorBox(ERROR_TITLE, `Refusing to start: ${check.reason}`);
  app.exit(EXIT_REFUSED);
  return false;
}
