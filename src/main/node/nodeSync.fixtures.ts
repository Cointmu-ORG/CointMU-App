import type { LocalNodeSample } from "./nodeSyncView";

/** geth's `eth_syncing` progress object, cut to the fields the tests need. */
export function gethAt(
  current: number,
  highest: number,
  more: Record<string, string> = {},
): Record<string, string> {
  return {
    startingBlock: "0x0",
    currentBlock: `0x${current.toString(16)}`,
    highestBlock: `0x${highest.toString(16)}`,
    ...more,
  };
}

/** The `data` of Nimbus's `/eth/v1/node/syncing`. */
export function nimbusAt(
  headSlot: number,
  distance: number,
  isOptimistic = false,
): Record<string, unknown> {
  return {
    head_slot: String(headSlot),
    sync_distance: String(distance),
    is_syncing: distance > 0,
    is_optimistic: isOptimistic,
    el_offline: false,
  };
}

/** A local node in sync at slot 1000; a test overrides what it needs. */
export function sampleOf(over: Partial<LocalNodeSample> = {}): LocalNodeSample {
  return {
    gethSyncing: false,
    gethPeers: 4,
    nimbusSyncing: nimbusAt(1000, 0),
    nimbusPeers: 3,
    gatewayHeadSlot: 1000,
    ...over,
  };
}
