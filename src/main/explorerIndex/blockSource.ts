import type { JsonRpcEnvelope } from "../../bridge/types";
import type { IndexedBlock, Withdrawal } from "./indexedBlock";

const RPC_TIMEOUT_MS = 10_000;
const HEX_RADIX = 16;
const HASH_PATTERN = /^0x[0-9a-f]{64}$/;
const ADDRESS_PATTERN = /^0x[0-9a-f]{40}$/;
const QUANTITY_PATTERN = /^0x[0-9a-f]+$/;
const NONCE_PATTERN = /^0x[0-9a-f]{16}$/;
const GENESIS_TAG = "0x0";
const FINALIZED_TAG = "finalized";

/** The node's chain state at one moment. */
export interface ChainHead {
  readonly head: number;
  readonly genesisHash: string;
  readonly isSyncing: boolean;
  /** The finalized block; null before the merge or when the node has none. */
  readonly finalized: number | null;
}

/** Where the indexer reads blocks from. */
export interface BlockSource {
  chainHead(signal: AbortSignal): Promise<ChainHead>;
  /** @returns The canonical blocks at these heights, in the same order. */
  blocks(
    numbers: readonly number[],
    signal: AbortSignal,
  ): Promise<IndexedBlock[]>;
}

/** The node could not be reached or answered something unusable. */
export class BlockSourceError extends Error {
  override readonly name = "BlockSourceError";
}

export interface RpcRequest {
  readonly method: string;
  readonly params: readonly unknown[];
}

/**
 * Sends JSON-RPC calls and answers one envelope per request, in order.
 * @throws {BlockSourceError} When the transport fails as a whole.
 */
export type SendBatch = (
  requests: readonly RpcRequest[],
  signal: AbortSignal,
) => Promise<JsonRpcEnvelope[]>;

const toQuantity = (n: number): string => "0x" + n.toString(HEX_RADIX);

function parseQuantity(value: unknown, field: string): number {
  if (typeof value !== "string" || !QUANTITY_PATTERN.test(value)) {
    throw new BlockSourceError(`invalid ${field}`);
  }
  return parseInt(value, HEX_RADIX);
}

function parseHex(value: unknown, pattern: RegExp, field: string): string {
  const lower = typeof value === "string" ? value.toLowerCase() : "";
  if (!pattern.test(lower)) throw new BlockSourceError(`invalid ${field}`);
  return lower;
}

/** Difficulty can pass 2^53, so it is kept as a decimal string. */
function parseDifficulty(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !QUANTITY_PATTERN.test(value)) {
    throw new BlockSourceError("invalid difficulty");
  }
  return BigInt(value).toString();
}

function parseWithdrawals(value: unknown): Withdrawal[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new BlockSourceError("invalid withdrawals");
  return value.map((raw: unknown) => {
    const entry = (
      typeof raw === "object" && raw !== null ? raw : {}
    ) as Record<string, unknown>;
    return {
      index: parseQuantity(entry.index, "withdrawal index"),
      validatorIndex: parseQuantity(entry.validatorIndex, "validator index"),
      address: parseHex(entry.address, ADDRESS_PATTERN, "withdrawal address"),
      amountGwei: parseQuantity(entry.amount, "withdrawal amount"),
    };
  });
}

/**
 * Validates one eth_getBlockByNumber result from the node.
 * @param raw - The RPC result.
 * @param expected - The height that was asked for.
 * @returns The header fields the index keeps; a field the node did not send
 *   (difficulty, nonce, withdrawals) is null or empty.
 * @throws {BlockSourceError} When the block is missing or malformed.
 */
export function parseBlock(raw: unknown, expected: number): IndexedBlock {
  if (typeof raw !== "object" || raw === null) {
    throw new BlockSourceError(`block ${expected} not available`);
  }
  const block = raw as Record<string, unknown>;
  const number = parseQuantity(block.number, "block number");
  if (number !== expected) {
    throw new BlockSourceError(`asked block ${expected}, got ${number}`);
  }
  return {
    number,
    hash: parseHex(block.hash, HASH_PATTERN, "block hash"),
    parentHash: parseHex(block.parentHash, HASH_PATTERN, "parent hash"),
    timestamp: parseQuantity(block.timestamp, "timestamp"),
    miner: parseHex(block.miner, ADDRESS_PATTERN, "miner"),
    difficulty: parseDifficulty(block.difficulty),
    nonce:
      block.nonce === undefined
        ? null
        : parseHex(block.nonce, NONCE_PATTERN, "nonce"),
    withdrawals: parseWithdrawals(block.withdrawals),
  };
}

function resultOf(envelope: JsonRpcEnvelope, what: string): unknown {
  if ("error" in envelope) {
    throw new BlockSourceError(
      `node error on ${what}: ${envelope.error.message}`,
    );
  }
  return envelope.result;
}

/** A node error on the finalized tag means a chain before the merge. */
function finalizedOf(envelope: JsonRpcEnvelope): number | null {
  if ("error" in envelope || envelope.result === null) return null;
  const block = envelope.result as { number?: unknown } | undefined;
  return parseQuantity(block?.number, "finalized block number");
}

/**
 * Reads blocks through one batch per call, so a 100-block step is one
 * request on HTTP and one relay round trip for the gateway.
 * @param sendBatch - The transport: HTTP to the local node, or the relay.
 * @returns The block source.
 */
export function createBlockSource(sendBatch: SendBatch): BlockSource {
  return {
    async chainHead(signal) {
      const [head, genesis, syncing, finalized] = await sendBatch(
        [
          { method: "eth_blockNumber", params: [] },
          { method: "eth_getBlockByNumber", params: [GENESIS_TAG, false] },
          { method: "eth_syncing", params: [] },
          { method: "eth_getBlockByNumber", params: [FINALIZED_TAG, false] },
        ],
        signal,
      );
      return {
        head: parseQuantity(resultOf(head, "eth_blockNumber"), "head"),
        genesisHash: parseBlock(resultOf(genesis, "genesis"), 0).hash,
        isSyncing: resultOf(syncing, "eth_syncing") !== false,
        finalized: finalizedOf(finalized),
      };
    },
    async blocks(numbers, signal) {
      const envelopes = await sendBatch(
        numbers.map((n) => ({
          method: "eth_getBlockByNumber",
          params: [toQuantity(n), false],
        })),
        signal,
      );
      return envelopes.map((envelope, i) =>
        parseBlock(resultOf(envelope, `block ${numbers[i]}`), numbers[i]),
      );
    },
  };
}

/**
 * Posts one JSON-RPC batch to a node's HTTP endpoint, with a timeout.
 * @param rpcUrl - The node JSON-RPC URL (nodeHttpUrl).
 * @returns The batch transport.
 */
export function httpSendBatch(rpcUrl: string): SendBatch {
  return async (requests, signal) => {
    const body = requests.map((request, id) => ({
      jsonrpc: "2.0",
      id,
      ...request,
    }));
    let replies: unknown;
    try {
      const response = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(RPC_TIMEOUT_MS)]),
      });
      replies = await response.json();
    } catch (err) {
      throw new BlockSourceError(`node unreachable: ${(err as Error).message}`);
    }
    return envelopesInOrder(replies, requests.length);
  };
}

/**
 * Orders a JSON-RPC batch reply by id.
 * @throws {BlockSourceError} On a malformed batch or an unknown id.
 */
function envelopesInOrder(replies: unknown, count: number): JsonRpcEnvelope[] {
  if (!Array.isArray(replies) || replies.length !== count) {
    throw new BlockSourceError("node returned a malformed batch");
  }
  const envelopes: (JsonRpcEnvelope | undefined)[] = Array.from({
    length: count,
  });
  for (const reply of replies as {
    id?: unknown;
    result?: unknown;
    error?: { code?: unknown; message?: unknown };
  }[]) {
    if (typeof reply?.id !== "number" || reply.id >= count) {
      throw new BlockSourceError("node returned an unknown batch id");
    }
    envelopes[reply.id] = reply.error
      ? {
          error: {
            code: Number(reply.error.code),
            message: String(reply.error.message),
          },
        }
      : { result: reply.result ?? null };
  }
  const answered = envelopes.filter(
    (envelope): envelope is JsonRpcEnvelope => envelope !== undefined,
  );
  if (answered.length !== count) {
    throw new BlockSourceError("node returned a repeated batch id");
  }
  return answered;
}

/**
 * Reads blocks from the node over HTTP JSON-RPC batches. Every call has a timeout.
 * @param rpcUrl - The node JSON-RPC URL (nodeHttpUrl).
 * @returns The block source.
 */
export function createHttpBlockSource(rpcUrl: string): BlockSource {
  return createBlockSource(httpSendBatch(rpcUrl));
}
