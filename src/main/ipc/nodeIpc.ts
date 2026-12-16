import { statfs } from "node:fs/promises";
import { totalmem } from "node:os";
import { ipcMain } from "electron";
import { NODE_CHANNELS } from "../../bridge/ipc-channels";
import { getRpcPort } from "../geth/process/ports";
import { getNetworkId, nodeRoot } from "../geth/process/networkConfig";
import { checkFullModeResources } from "../node/fullModeResources";
import { getNodeRecovery, isGethRunning } from "../geth/process/gethProcess";
import { restartNodeByUser } from "../geth/process/nodeRestart";
import { isSessionValid } from "../app/session";
import { getSyncStallStep, peerWatchdog } from "../geth/recovery/nodeRecovery";
import { getGethStopWait } from "../geth/process/gethStopWait";
import { isStartupInProgress } from "../geth/process/nodeStartup";
import type { AppStore } from "../store/appStore";
import { assertFullNodeMode } from "../network/nodeModeGuard";

/**
 * Registers the RPC port and node status queries. Safe before startup resolves
 * the ports; they report the defaults until then.
 * @returns {void}
 */
export function registerNodeStatusHandlers(): void {
  ipcMain.handle("get-rpc-port", () => getRpcPort());
  ipcMain.handle("get-node-status", () => ({
    running: isGethRunning(),
    port: getRpcPort(),
    sessionValid: isSessionValid(),
    networkId: getNetworkId(),
  }));
  ipcMain.handle(NODE_CHANNELS.GET_PEER_HINT, () => peerWatchdog.getHint());
  ipcMain.handle(NODE_CHANNELS.GET_SYNC_STALL, () => getSyncStallStep());
  ipcMain.handle(NODE_CHANNELS.GET_STOP_WAIT, () => getGethStopWait());
  ipcMain.handle(NODE_CHANNELS.IS_STARTING, () => isStartupInProgress());
  ipcMain.handle(NODE_CHANNELS.GET_FULL_MODE_AVAILABILITY, () =>
    checkFullModeResources({
      nodeRoot: nodeRoot(),
      statfs,
      totalMemBytes: totalmem(),
    }),
  );
}

/**
 * Registers the user-driven node restart and the recovery state query.
 * @param {AppStore} store - The electron-store instance containing user preferences.
 * @returns {void}
 */
export function registerNodeControlHandlers(store: AppStore): void {
  const restart = (): void => {
    assertFullNodeMode();
    restartNodeByUser(store);
  };

  // A fire-and-forget message: nothing to answer, so light mode just logs.
  ipcMain.on("network:restartNode", () => {
    try {
      restart();
    } catch (err) {
      console.warn("[node] Restart refused:", (err as Error).message);
    }
  });
  ipcMain.handle(NODE_CHANNELS.RETRY, restart);
  ipcMain.handle(
    NODE_CHANNELS.GET_RECOVERY_STATE,
    () => getNodeRecovery()?.getActiveEvent() ?? null,
  );
}
