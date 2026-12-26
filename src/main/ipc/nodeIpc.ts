import { ipcMain } from "electron";
import { NODE_CHANNELS } from "../../bridge/ipc-channels";
import { NodeRecoveryStage } from "../../bridge/types";
import { getRpcPort } from "../geth/process/ports";
import { getNetworkId } from "../geth/process/networkConfig";
import {
  checkFullModeAvailability,
  retryFullStart,
  switchNodeMode,
} from "../node/nodeModeWiring";
import { fullNodeProgress } from "../node/fullNodeProgress";
import type { SwitchRequest } from "../node/nodeModeSwitch";
import { getNodeMode, isNodeMode, NodeMode } from "../network/nodeMode";
import { getNodeRecovery, isGethRunning } from "../geth/process/gethProcess";
import { restartNodeByUser } from "../geth/process/nodeRestart";
import { isSessionValid } from "../app/session";
import { getSyncStallStep, peerWatchdog } from "../geth/recovery/nodeRecovery";
import { getGethStopWait } from "../geth/process/gethStopWait";
import {
  assertNodeStarted,
  isStartupInProgress,
} from "../geth/process/nodeStartup";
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
}

/** @returns The checked switch request; throws on anything else. */
function parseModeRequest(value: unknown): SwitchRequest {
  const { mode, isConfirmed } = (
    typeof value === "object" && value !== null ? value : {}
  ) as { mode?: unknown; isConfirmed?: unknown };
  if (!isNodeMode(mode)) {
    throw new TypeError("node:setMode expects mode light or full");
  }
  if (isConfirmed !== undefined && typeof isConfirmed !== "boolean") {
    throw new TypeError("node:setMode expects isConfirmed as a boolean");
  }
  return { target: mode, isConfirmed: isConfirmed === true };
}

/** A full start (launch or switch) blocked and light mode runs (R19). */
function isFullStartBlocked(): boolean {
  return (
    getNodeMode() === NodeMode.LIGHT &&
    getNodeRecovery()?.getActiveEvent()?.stage === NodeRecoveryStage.BLOCKED
  );
}

/**
 * Registers the node mode switch and the full-mode availability (Task C1).
 * @param store - The settings store.
 */
function registerNodeModeHandlers(store: AppStore): void {
  ipcMain.handle(NODE_CHANNELS.SET_MODE, (_, value: unknown) => {
    const request = parseModeRequest(value);
    assertNodeStarted();
    return switchNodeMode(store, request);
  });
  ipcMain.handle(NODE_CHANNELS.GET_FULL_MODE_AVAILABILITY, () =>
    checkFullModeAvailability(store),
  );
  // A window opened after a switch, or after a failed launch start, must
  // not trust the launch snapshot in appInfo.
  ipcMain.handle(NODE_CHANNELS.GET_MODE, () => getNodeMode());
  ipcMain.handle(NODE_CHANNELS.GET_FULL_PROGRESS, () =>
    getNodeMode() === NodeMode.FULL ? fullNodeProgress.read() : null,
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
  ipcMain.handle(NODE_CHANNELS.RETRY, () =>
    isFullStartBlocked() ? retryFullStart(store) : restart(),
  );
  registerNodeModeHandlers(store);
  ipcMain.handle(
    NODE_CHANNELS.GET_RECOVERY_STATE,
    () => getNodeRecovery()?.getActiveEvent() ?? null,
  );
}
