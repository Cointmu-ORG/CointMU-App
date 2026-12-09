import type {
  ExplorerIndexStatus,
  JsonRpcEnvelope,
  MinerDistributionResult,
  MinerRange,
} from "../../bridge/types";
import type { BlockIndexer } from "./blockIndexer";
import type { RpcRequest } from "./blockSource";
import type { SlotTiming } from "./indexedBlock";

/** Where the worker reads blocks: the local node, or the gateways through main (design 4.4). */
export type IndexSourceSpec =
  | { readonly kind: "local"; readonly rpcUrl: string }
  | { readonly kind: "gateway" };

/** What the main process passes to the index worker at start. */
export interface IndexWorkerData {
  /** <userData>/explorer-index/<profile id>. */
  readonly dir: string;
  readonly source: IndexSourceSpec;
  readonly isLightMode: boolean;
  /** From the profile's chain params; null while they are not pinned. */
  readonly slotTiming: SlotTiming | null;
  /** Set when the user reset the index while no worker ran. */
  readonly rebuildReason: string | null;
}

/** Messages from the main process to the index worker. */
export type IndexWorkerRequest =
  | {
      readonly type: "distribution";
      readonly id: number;
      readonly range: MinerRange;
      readonly nowSeconds: number;
    }
  | { readonly type: "status"; readonly id: number }
  | { readonly type: "rebuild"; readonly reason: string }
  | {
      readonly type: "rpc-reply";
      readonly id: number;
      readonly replies: readonly JsonRpcEnvelope[];
    }
  | { readonly type: "stop" };

export type LogLevel = "log" | "warn" | "error";

/** Messages from the index worker to the main process. */
export type IndexWorkerMessage =
  | {
      readonly type: "reply";
      readonly id: number;
      readonly value: MinerDistributionResult | ExplorerIndexStatus | null;
    }
  | {
      readonly type: "rpc";
      readonly id: number;
      readonly requests: readonly RpcRequest[];
    }
  | { readonly type: "log"; readonly level: LogLevel; readonly message: string }
  | { readonly type: "stopped" };

/**
 * Answers one query inside the worker. A read error answers null, so the
 * renderer keeps its last data; the index is kept (design 4.1).
 * @param indexer - The worker's indexer.
 * @param request - A distribution or status request.
 * @returns The reply value.
 */
export function answerQuery(
  indexer: BlockIndexer,
  request: Extract<IndexWorkerRequest, { type: "distribution" | "status" }>,
): MinerDistributionResult | ExplorerIndexStatus | null {
  try {
    return request.type === "distribution"
      ? indexer.minerDistribution(request.range, request.nowSeconds)
      : indexer.status();
  } catch (err) {
    console.error(`[explorer-index] ${request.type} query failed:`, err);
    return null;
  }
}
