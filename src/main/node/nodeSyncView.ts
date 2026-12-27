import {
  ClientSyncState,
  type GethSync,
  type NimbusSync,
} from "../../bridge/node-progress";
import { safeParseHex, toHex } from "../geth/rpc/rpcUtils";
import {
  isLocalNodeCaughtUp,
  LOCAL_HEAD_MAX_LAG_SLOTS,
  parseNodeSyncing,
} from "../network/localNodeSource";

const PERCENT = 100;
const DECIMAL = /^\d+$/;
const NO_PEERS_KEY = "no peers";

/** Raw answers of one local check; null when that read failed. */
export interface LocalNodeSample {
  /** The `eth_syncing` result: false or geth's progress object. */
  readonly gethSyncing: unknown;
  readonly gethPeers: number | null;
  /** The `data` of the local `/eth/v1/node/syncing`. */
  readonly nimbusSyncing: unknown;
  readonly nimbusPeers: number | null;
  /** Null when no beacon gateway answers. */
  readonly gatewayHeadSlot: number | null;
}

/** One client's line, and a key that changes only when its sync moves. */
export interface GethReading {
  readonly view: Omit<GethSync, "isStalled">;
  readonly progressKey: string | null;
}
export interface NimbusReading {
  readonly view: Omit<NimbusSync, "isStalled">;
  readonly progressKey: string | null;
}

/**
 * Converts the node's eth_syncing answer to a percentage.
 * @param syncing - false, or geth's progress object (hex block numbers).
 * @returns 0-100 while syncing, null when synced or unknown.
 */
export function syncPercentOf(syncing: unknown): number | null {
  if (typeof syncing !== "object" || syncing === null) return null;
  const { currentBlock, highestBlock } = syncing as Record<string, unknown>;
  const current = safeParseHex(currentBlock as string);
  const highest = safeParseHex(highestBlock as string);
  if (highest <= 0) return null;
  return Math.min(PERCENT, (current / highest) * PERCENT);
}

interface NimbusAnswer {
  readonly headSlot: number;
  readonly isSyncing: boolean;
  readonly syncDistance: number;
  /** geth has checked the head block; false when Nimbus does not say. */
  readonly isHeadVerified: boolean;
}

function parseNimbus(data: unknown): NimbusAnswer | null {
  if (typeof data !== "object" || data === null) return null;
  const { sync_distance: distance, is_optimistic: isOptimistic } =
    data as Record<string, unknown>;
  if (typeof distance !== "string" || !DECIMAL.test(distance)) return null;
  try {
    return {
      ...parseNodeSyncing(data),
      syncDistance: Number(distance),
      isHeadVerified: isOptimistic === false,
    };
  } catch {
    // Malformed: the line says the status can't be read.
    return null;
  }
}

/**
 * @param data - The `data` of the local `/eth/v1/node/syncing`.
 * @returns Whether Nimbus is in sync with a head geth has verified, so a
 *   validator on it can attest; null when it did not answer.
 */
export function canNimbusAttest(data: unknown): boolean | null {
  const answer = parseNimbus(data);
  return answer === null ? null : !answer.isSyncing && answer.isHeadVerified;
}

/** A geth line without numbers. */
function idleGeth(state: ClientSyncState, peers: number | null): GethReading {
  // geth fetches headers without saying so, so waiting is no stall unless it
  // has nobody to fetch from.
  const isAlone = state === ClientSyncState.WAITING && peers === 0;
  return {
    view: {
      state,
      percent: null,
      currentBlock: null,
      targetBlock: null,
      peers,
    },
    progressKey: isAlone ? NO_PEERS_KEY : null,
  };
}

/**
 * @param sample - One local check.
 * @returns geth's line. Before geth has a target, `eth_syncing` is false or
 *   has block 0 of 0, so only a verified head makes it synced.
 */
export function readGeth(sample: LocalNodeSample): GethReading {
  const { gethSyncing: syncing, gethPeers: peers } = sample;
  if (syncing === false) {
    const isVerified = parseNimbus(sample.nimbusSyncing)?.isHeadVerified;
    return idleGeth(
      isVerified ? ClientSyncState.SYNCED : ClientSyncState.WAITING,
      peers,
    );
  }
  if (typeof syncing !== "object" || syncing === null) {
    return idleGeth(ClientSyncState.UNREADABLE, peers);
  }
  // The state download moves other fields than the block; the target moves
  // with the chain, not with geth.
  const { highestBlock, ...moving } = syncing as Record<string, unknown>;
  const currentBlock = safeParseHex(moving.currentBlock as string);
  // A restarted geth that only builds indexes reports no target (0).
  const targetBlock = Math.max(
    currentBlock,
    safeParseHex(highestBlock as string),
  );
  if (targetBlock === 0) return idleGeth(ClientSyncState.WAITING, peers);
  const percent = syncPercentOf({
    currentBlock: toHex(currentBlock),
    highestBlock: toHex(targetBlock),
  });
  return {
    view: {
      state: ClientSyncState.SYNCING,
      percent: percent ?? 0,
      currentBlock,
      targetBlock,
      peers,
    },
    progressKey: JSON.stringify(moving),
  };
}

/**
 * @param sample - One local check.
 * @param largestGap - The most slots Nimbus was behind in this run so far.
 * @returns Nimbus's line. It starts from a recent checkpoint, so head / target
 *   would be near 100% at once; the percent is the closed share of the gap.
 */
export function readNimbus(
  sample: LocalNodeSample,
  largestGap: number,
): NimbusReading {
  const answer = parseNimbus(sample.nimbusSyncing);
  const peers = sample.nimbusPeers;
  if (answer === null) {
    return {
      view: {
        state: ClientSyncState.UNREADABLE,
        percent: null,
        slotsBehind: null,
        peers,
      },
      progressKey: null,
    };
  }
  const behindServers = (sample.gatewayHeadSlot ?? 0) - answer.headSlot;
  const slotsBehind = Math.max(answer.syncDistance, behindServers, 0);
  if (!answer.isSyncing && slotsBehind <= LOCAL_HEAD_MAX_LAG_SLOTS) {
    return {
      view: {
        state: ClientSyncState.SYNCED,
        percent: null,
        slotsBehind,
        peers,
      },
      progressKey: null,
    };
  }
  const gap = Math.max(largestGap, slotsBehind);
  return {
    view: {
      state: ClientSyncState.SYNCING,
      percent: gap === 0 ? 0 : ((gap - slotsBehind) / gap) * PERCENT,
      slotsBehind,
      peers,
    },
    progressKey: String(answer.headSlot),
  };
}

/**
 * @param sample - One local check.
 * @returns True when the app may read from the local node (C2) and geth has
 *   verified the head.
 */
export function isNodeReady(sample: LocalNodeSample): boolean {
  const nimbus = parseNimbus(sample.nimbusSyncing);
  if (nimbus === null || !nimbus.isHeadVerified) return false;
  return isLocalNodeCaughtUp({
    gethSyncing: sample.gethSyncing !== false,
    nimbusSyncing: nimbus.isSyncing,
    localHeadSlot: nimbus.headSlot,
    gatewayHeadSlot: sample.gatewayHeadSlot,
  });
}
