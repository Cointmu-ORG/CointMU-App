import { BrowserWindow } from "electron";
import { GethRecovery } from "./gethRecovery";
import {
  PeerWatchdog,
  isAnyBootnodeReachable,
  isTcpReachable,
} from "./peerWatchdog";
import { NODE_CHANNELS } from "../../../bridge/ipc-channels";
import type { SyncStallStep } from "../../../bridge/types";
import {
  reportPeerHint,
  reportRecoveryEvent,
} from "../../diagnostics/gethReporting";
import { callGethRpc } from "../rpc/rpcUtils";
import { getActiveBootnodeConfig } from "../bootnode/bootnodeWatcher";
import {
  attachNodeRecovery,
  getNodeRecovery,
  hasGethExited,
  isGethRunning,
  killGethProcess,
  spawnGethProcess,
} from "../process/gethProcess";
import { gethDataDir } from "../process/networkConfig";
import { getRpcPort } from "../process/ports";
import type { AppStore } from "../../store/appStore";
import { SyncStallWatchdog } from "./syncStallWatchdog";
import { fullNodeProgress } from "../../node/fullNodeProgress";
import { toStallProgress } from "../../node/stallProgress";
import { reregisterStaticPeers } from "../bootnode/staticPeers";
import { restartNodeByUser } from "../process/nodeRestart";
import { isChainDataMoveInProgress } from "../process/chainDataMove";
import { isResyncInProgress } from "../process/chainResync";

const PEER_COUNT_TIMEOUT_MS = 5_000;
const BOOTNODE_PROBE_TIMEOUT_MS = 3_000;

/**
 * Builds the recovery controller that owns geth restarts after a classified
 * failure, wired to the node lifecycle and the renderer recovery channel, and
 * starts the peer watchdog alongside it.
 * @param {AppStore} store - The electron-store instance containing user preferences.
 * @returns {GethRecovery} The recovery controller.
 */
export function createNodeRecovery(store: AppStore): GethRecovery {
  peerWatchdog.start();
  const recovery = new GethRecovery({
    spawnGeth: () => spawnGethProcess(store),
    stopGeth: killGethProcess,
    hasGethExited,
    resolveDataDir: gethDataDir,
    resolveRpcPort: () =>
      (store.get("advanced.httpRpc") ?? true) ? getRpcPort() : null,
    broadcast: (event) => {
      // The explorer index stays: the chain is the same, and the index
      // waits while geth syncs again (design 4.1).
      reportRecoveryEvent(event);
      BrowserWindow.getAllWindows().forEach((win) => {
        win.webContents.send(NODE_CHANNELS.RECOVERY, event);
      });
    },
  });
  syncStallWatchdog = createSyncStallWatchdog(store, recovery);
  syncStallWatchdog.start();
  return recovery;
}

/**
 * Attaches the recovery once, when full mode is first entered (launch or
 * switch). Light mode runs no geth and needs none; without it, full-mode
 * blocks (no bootnodes, off campus, Nimbus crashed) would show nowhere.
 * Its watchdogs idle while geth does not run, so it stays after a switch
 * back to light.
 * @param store - The settings store.
 * @returns The attached recovery.
 */
export function ensureNodeRecovery(store: AppStore): GethRecovery {
  const attached = getNodeRecovery();
  if (attached !== null) return attached;
  const recovery = createNodeRecovery(store);
  attachNodeRecovery(recovery);
  return recovery;
}

let syncStallWatchdog: SyncStallWatchdog | null = null;

/** @returns The sync stall step under way, or null. */
export function getSyncStallStep(): SyncStallStep | null {
  return syncStallWatchdog?.getStep() ?? null;
}

/**
 * The stall watchdog acts only while recovery is idle and no move runs, and
 * restarts through restartNodeByUser, so GethRecovery stays the single owner
 * of failure restarts and the peer watchdog (zero peers) never overlaps.
 */
function createSyncStallWatchdog(
  store: AppStore,
  recovery: GethRecovery,
): SyncStallWatchdog {
  return new SyncStallWatchdog({
    isGethRunning,
    isLifecycleBusy: () =>
      recovery.isRestartSuppressed() ||
      isChainDataMoveInProgress() ||
      isResyncInProgress(),
    readProgress: () => toStallProgress(fullNodeProgress.lastSample()),
    reregisterPeers: reregisterStaticPeers,
    restartNode: () => restartNodeByUser(store),
    broadcast: (step) => {
      BrowserWindow.getAllWindows().forEach((win) => {
        win.webContents.send(NODE_CHANNELS.SYNC_STALL, step);
      });
    },
  });
}

/**
 * Reads the peer count over the IPC endpoint (admin_peers), which works even
 * when the HTTP-RPC endpoint is disabled.
 * @returns {Promise<number | null>} The peer count, or null when geth did not answer.
 */
async function getPeerCount(): Promise<number | null> {
  const peers: unknown = await callGethRpc(
    getRpcPort(),
    "admin_peers",
    [],
    PEER_COUNT_TIMEOUT_MS,
  );
  return Array.isArray(peers) ? peers.length : null;
}

/**
 * Probes the TCP port of each bootnode the running node was started with,
 * custom ones included.
 * @returns {Promise<boolean>} True when any bootnode accepted a connection.
 */
async function isBootnodeReachable(): Promise<boolean> {
  const enodes = getActiveBootnodeConfig()?.enodes ?? [];
  return isAnyBootnodeReachable(enodes, (host, port) =>
    isTcpReachable(host, port, BOOTNODE_PROBE_TIMEOUT_MS),
  );
}

/** Explains a peerless node to the renderer; started once geth is spawned. */
export const peerWatchdog = new PeerWatchdog({
  isGethRunning,
  getPeerCount,
  isBootnodeReachable,
  broadcast: (hint) => {
    reportPeerHint(hint);
    BrowserWindow.getAllWindows().forEach((win) => {
      win.webContents.send(NODE_CHANNELS.PEER_HINT, hint);
    });
  },
});
