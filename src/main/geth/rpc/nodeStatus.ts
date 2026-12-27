import {
  ClientSyncState,
  type FullNodeProgress,
} from "../../../bridge/node-progress";
import { NodeMode } from "../../../bridge/types";
import { getNodeMode } from "../../network/nodeMode";
import { fullNodeProgress } from "../../node/fullNodeProgress";
import { syncPercentOf, type LocalNodeSample } from "../../node/nodeSyncView";
import { callGethRpc, safeParseHex } from "./rpcUtils";

const STATUS_RPC_TIMEOUT_MS = 2_000;

/** A short summary of the running node, for the tray and the quit check. */
export interface NodeStatus {
  /** False when the node did not answer. */
  readonly isOnline: boolean;
  /** The full node is on its way to its sync: no percent yet, not synced. */
  readonly isWaiting: boolean;
  /** Sync progress 0-100, or null when the node is not syncing. */
  readonly syncPercent: number | null;
  /** Null when unknown. */
  readonly peers: number | null;
}

const OFFLINE: NodeStatus = {
  isOnline: false,
  isWaiting: false,
  syncPercent: null,
  peers: null,
};

/**
 * @param progress - What the full node does; null without one.
 * @param sample - Its last local check; null before the first one.
 * @returns The local node's status, never a server's (#261).
 */
export function localNodeStatus(
  progress: FullNodeProgress | null,
  sample: LocalNodeSample | null,
): NodeStatus {
  if (progress === null) return OFFLINE;
  const online = {
    isOnline: true,
    isWaiting: false,
    syncPercent: null,
    peers: sample?.gethPeers ?? null,
  };
  if (progress.step === "ready") return online;
  const sync = progress.step === "syncing" ? progress.sync : null;
  if (sync?.geth.state === ClientSyncState.UNREADABLE) return OFFLINE;
  // geth has no percent while it waits for Nimbus to give it a target.
  const syncPercent = sync?.geth.percent ?? sync?.nimbus.percent ?? null;
  return { ...online, isWaiting: syncPercent === null, syncPercent };
}

/**
 * Reads the local node's last check in full mode; asks the selected server,
 * each call bounded, in light mode.
 * @param rpcPort - The node's RPC port.
 * @returns The status; isOnline is false when there was no answer.
 */
export async function readNodeStatus(rpcPort: number): Promise<NodeStatus> {
  if (getNodeMode() === NodeMode.FULL) {
    return localNodeStatus(
      fullNodeProgress.read(),
      fullNodeProgress.lastSample(),
    );
  }
  const [syncing, peers] = await Promise.all([
    callGethRpc(rpcPort, "eth_syncing", [], STATUS_RPC_TIMEOUT_MS),
    callGethRpc(rpcPort, "net_peerCount", [], STATUS_RPC_TIMEOUT_MS),
  ]);
  return {
    isOnline: syncing !== null,
    isWaiting: false,
    syncPercent: syncPercentOf(syncing),
    peers: typeof peers === "string" ? safeParseHex(peers) : null,
  };
}
