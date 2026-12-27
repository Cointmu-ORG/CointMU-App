import { ClientSyncState } from "../../bridge/node-progress";
import type { SyncProgress } from "../geth/recovery/syncStallWatchdog";
import {
  canNimbusAttest,
  readGeth,
  type LocalNodeSample,
} from "./nodeSyncView";

/**
 * What the stall watchdog makes of the last local check (#261). geth's block
 * number is no sign of progress: it stays 0 during the whole first snap sync.
 * @param sample - The last check, or null without one.
 * @returns The progress. Null when a client did not answer: that proves
 *   nothing.
 */
export function toStallProgress(
  sample: LocalNodeSample | null,
): SyncProgress | null {
  if (sample === null) return null;
  const canAttest = canNimbusAttest(sample.nimbusSyncing);
  const { view, progressKey } = readGeth(sample);
  if (canAttest === null || view.state === ClientSyncState.UNREADABLE)
    return null;
  // A validator may be attesting: never a reason to restart.
  if (canAttest) return { state: "ok" };
  const isBehind = (view.targetBlock ?? 0) > (view.currentBlock ?? 0);
  if (!isBehind || progressKey === null) return { state: "waiting" };
  if (view.peers === null) return null;
  return { state: "behind", progressKey, peers: view.peers };
}
