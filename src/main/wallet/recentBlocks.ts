import { postBatch } from "../explorerIndex/blockSource";
import { safeParseHex, toHex } from "../geth/rpc/rpcUtils";
import { getServerRpc } from "../serverRpc/serverRpc";

const RECENT_BLOCK_DEPTH = 500;
// Full blocks: small enough for one server to answer within the 3 s timeout.
const BLOCKS_PER_BATCH = 50;

/** The transaction fields of a full block the wallet reads. */
export interface RpcTransaction {
  readonly hash: string;
  readonly from?: string;
  readonly to?: string | null;
  readonly input?: string;
  readonly value?: string;
}

/** The fields of a full eth_getBlockByNumber result the wallet reads. */
export interface RpcBlock {
  readonly number: string;
  readonly timestamp: string;
  readonly hash?: string;
  readonly miner?: string;
  readonly difficulty?: string;
  readonly transactions?: readonly RpcTransaction[];
}

/** The newest blocks, newest first, without the genesis block. */
export interface RecentBlocks {
  readonly head: number;
  readonly blocks: readonly RpcBlock[];
}

let lastRead: RecentBlocks | null = null;
let pendingRead: Promise<RecentBlocks> | null = null;

async function readRecentBlocks(): Promise<RecentBlocks> {
  const client = getServerRpc();
  const { signal } = new AbortController();
  const [headHex] = await postBatch(
    client,
    [{ method: "eth_blockNumber", params: [] }],
    signal,
  );
  if (typeof headHex !== "string") throw new Error("no block number");
  const head = safeParseHex(headHex);
  // The chain stands still between the freeze and the relaunch.
  if (lastRead?.head === head) return lastRead;

  const numbers = Array.from(
    { length: Math.min(head, RECENT_BLOCK_DEPTH) },
    (_, i) => head - i,
  );
  const blocks: RpcBlock[] = [];
  for (let i = 0; i < numbers.length; i += BLOCKS_PER_BATCH) {
    const results = await postBatch(
      client,
      numbers.slice(i, i + BLOCKS_PER_BATCH).map((number) => ({
        method: "eth_getBlockByNumber",
        params: [toHex(number), true],
      })),
      signal,
    );
    if (results.some((block) => typeof block !== "object" || block === null)) {
      throw new Error(`blocks below ${numbers[i]} are incomplete`);
    }
    blocks.push(...(results as RpcBlock[]));
  }
  lastRead = { head, blocks };
  return lastRead;
}

/**
 * Reads the last 500 full blocks from the CointMU servers in batches. They are
 * read again only when the head moves, and callers that overlap share one read.
 * @returns The blocks; the previous full read when this one fails halfway.
 * @throws When the read fails and there is no earlier one.
 */
export async function fetchRecentBlocks(): Promise<RecentBlocks> {
  pendingRead ??= readRecentBlocks().finally(() => {
    pendingRead = null;
  });
  try {
    return await pendingRead;
  } catch (err) {
    if (lastRead === null) throw err;
    return lastRead;
  }
}
