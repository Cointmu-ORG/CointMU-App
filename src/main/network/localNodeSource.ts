import type { RoutedEndpoint } from "./gatewayHttp";

/** C2: a local head at most this many slots behind the gateways' is caught up. */
export const LOCAL_HEAD_MAX_LAG_SLOTS = 2;

/** The selector's id of our own geth and Nimbus. */
export const LOCAL_ENDPOINT_ID = "local";

const DECIMAL = /^\d+$/;

/** What decides whether the local node may serve reads. */
export interface LocalSyncInput {
  readonly gethSyncing: boolean;
  readonly nimbusSyncing: boolean;
  readonly localHeadSlot: number;
  /** Null when no beacon gateway answers (off campus). */
  readonly gatewayHeadSlot: number | null;
}

/** The fields of `/eth/v1/node/syncing` this check needs. */
export interface NodeSyncing {
  readonly headSlot: number;
  readonly isSyncing: boolean;
}

/**
 * @param data - The `data` field of `/eth/v1/node/syncing`.
 * @returns Its head slot and sync flag.
 * @throws When either is missing or malformed.
 */
export function parseNodeSyncing(data: unknown): NodeSyncing {
  const record = (typeof data === "object" && data !== null ? data : {}) as {
    head_slot?: unknown;
    is_syncing?: unknown;
  };
  const { head_slot: headSlot, is_syncing: isSyncing } = record;
  if (
    typeof headSlot !== "string" ||
    !DECIMAL.test(headSlot) ||
    typeof isSyncing !== "boolean"
  ) {
    throw new Error("malformed /eth/v1/node/syncing");
  }
  return { headSlot: Number(headSlot), isSyncing };
}

/**
 * True only when neither client syncs and the local head is at most
 * LOCAL_HEAD_MAX_LAG_SLOTS behind the gateways. With no gateway to compare
 * (off campus), the sync flags alone decide: there is no better source.
 * @param input - Both clients' sync state and the two head slots.
 * @returns Whether the local node may be the preferred source.
 */
export function isLocalNodeCaughtUp(input: LocalSyncInput): boolean {
  if (input.gethSyncing || input.nimbusSyncing) return false;
  if (input.gatewayHeadSlot === null) return true;
  return (
    input.gatewayHeadSlot - input.localHeadSlot <= LOCAL_HEAD_MAX_LAG_SLOTS
  );
}

export interface LocalNodeCheckDeps {
  readonly endpoint: RoutedEndpoint;
  /** @throws When the local node does not answer. */
  readonly readSyncInput: () => Promise<LocalSyncInput>;
  readonly setLocal: (endpoint: RoutedEndpoint | null) => void;
}

/**
 * One check: the local node joins the selector once caught up and leaves it
 * when it falls behind or does not answer.
 * @param deps - The local endpoint, the reads and the selector setter.
 */
export async function checkLocalNode(deps: LocalNodeCheckDeps): Promise<void> {
  let isCaughtUp = false;
  try {
    isCaughtUp = isLocalNodeCaughtUp(await deps.readSyncInput());
  } catch (err) {
    console.warn("[local-node] Sync state unreadable:", (err as Error).message);
  }
  deps.setLocal(isCaughtUp ? deps.endpoint : null);
}
