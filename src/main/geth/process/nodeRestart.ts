import {
  NODE_RESTART_DELAY_MS,
  getNodeRecovery,
  killGethProcess,
  spawnGethProcess,
} from "./gethProcess";
import type { AppStore } from "../../store/appStore";
import { isChainDataMoveInProgress } from "./chainDataMove";
import { isResyncInProgress } from "./chainResync";
import { isStartupInProgress } from "./nodeStartup";
import { getNodeMode, NodeMode } from "../../network/nodeMode";
import {
  isFullStackStarting,
  restartFullNode,
} from "../../node/fullStartupWiring";

let isRestarting = false;

async function restartNode(store: AppStore): Promise<void> {
  // Full mode: Nimbus too, in the doc 2.3 stop and start order.
  if (getNodeMode() === NodeMode.FULL) return restartFullNode(store);
  await killGethProcess();
  await new Promise((resolve) => setTimeout(resolve, NODE_RESTART_DELAY_MS));
  await spawnGethProcess(store);
}

/**
 * Restarts geth on a user action (retry, settings change), clearing any
 * blocked or failed recovery state first. Skipped while the launch-time
 * startup, a recovery, a chain data move or a resync owns the node lifecycle. A call while a restart is under way joins it instead of
 * spawning a second geth on the same datadir.
 * @param {AppStore} store - The electron-store instance containing user preferences.
 * @returns {boolean} True when a restart was started or joined, false when skipped.
 */
export function restartNodeByUser(store: AppStore): boolean {
  // A move stops geth and starts it on the new folder itself; the launch-time
  // startup spawns geth itself, maybe while a leftover geth holds the datadir.
  if (
    isStartupInProgress() ||
    isChainDataMoveInProgress() ||
    isResyncInProgress()
  ) {
    return false;
  }
  // A switch to full owns the start, and its spawn reads the new settings;
  // a second start beside it would spawn a second geth and Nimbus.
  if (!isRestarting && isFullStackStarting()) return false;
  const nodeRecovery = getNodeRecovery();
  if (nodeRecovery && !nodeRecovery.resume()) return false;
  // ponytail: the joined change is picked up because spawn reads the store after
  // the kill; one saved in the few ms after that read waits for the next restart.
  // Queue a follow-up restart if that ever shows up.
  if (isRestarting) return true;
  isRestarting = true;
  console.log("[network] Restarting node with new configurations...");
  void restartNode(store)
    .catch((err: unknown) => {
      console.error("[network] Node restart failed:", err);
    })
    .finally(() => {
      isRestarting = false;
    });
  return true;
}
