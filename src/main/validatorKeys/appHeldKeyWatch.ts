/** The held-key watch with this install's profile, gateways and node. */
import { restartNodeByUser } from "../geth/process/nodeRestart";
import { getActiveProfile } from "../network/activeNetwork";
import { getNodeMode, NodeMode } from "../network/nodeMode";
import { hasTrackedNimbus } from "../node/fullStop";
import type { AppStore } from "../store/appStore";
import { appKeyGuardChecks } from "./appKeyGuard";
import { appKeyVault } from "./appKeyVault";
import { watchHeldKey } from "./heldKeyWatch";
import { currentEpoch, epochLengthMs } from "./importKey";

/**
 * Starts the once-per-epoch check of a held key (phase 14 L7). The profile
 * is fixed for the run, so its epoch length is too.
 * @returns Stops the watch; a no-op on a network without chain parameters.
 */
export function startHeldKeyWatch(store: AppStore): () => void {
  const params = getActiveProfile().chainParams;
  if (params === null) return () => undefined;
  const vault = appKeyVault(store);
  return watchHeldKey(epochLengthMs(params), () => ({
    vault,
    epoch: currentEpoch(params, Date.now()),
    ...appKeyGuardChecks(),
    isFullRunning: () => getNodeMode() === NodeMode.FULL && hasTrackedNimbus(),
    restart: () => {
      console.warn("[validator:watch] Held key clear; restarting full mode");
      restartNodeByUser(store);
    },
  }));
}
