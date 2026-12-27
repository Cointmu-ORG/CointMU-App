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
 * @returns The progress. Null without a check, or without Nimbus's answer or
 *   the peers: that proves nothing.
 */
export function toStallProgress(
  sample: LocalNodeSample | null,
): SyncProgress | null {
  if (sample === null) return null;
  const canAttest = canNimbusAttest(sample.nimbusSyncing);
  const { view, progressKey } = readGeth(sample);
  if (view.state === ClientSyncState.UNREADABLE) return { state: "silent" };
  if (canAttest === null) return null;
  const isBehind = (view.targetBlock ?? 0) > (view.currentBlock ?? 0);
  // "ok" allows the next restart, so it needs both clients. A validator that
  // may be attesting is never a reason to restart, whatever geth says.
  if (canAttest) return { state: isBehind ? "waiting" : "ok" };
  if (!isBehind || progressKey === null) return { state: "waiting" };
  if (view.peers === null) return null;
  return { state: "behind", progressKey, peers: view.peers };
}
