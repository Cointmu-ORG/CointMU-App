import {
  ExplorerIndexPhase,
  type ExplorerIndexStatus,
} from "../../bridge/types";
import type { ChainHead } from "./blockSource";
import type { BlockStore } from "./blockStore";
import { MetaKey, type BlockRange, type IndexedBlock } from "./indexedBlock";

/** Before the merge (no finalized block), a reorg is followed this deep at most. */
export const MAX_REORG_DEPTH = 128;
const REORG_CHUNK_BLOCKS = 32;
const PERCENT = 100;

export const numbersBetween = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** @returns True when every block's parentHash is the previous block's hash. */
export function isChain(blocks: readonly IndexedBlock[]): boolean {
  return blocks.every(
    (block, i) => i === 0 || block.parentHash === blocks[i - 1].hash,
  );
}

/** @returns A numeric meta value, or null when it was never set. */
export function metaNumber(store: BlockStore, key: MetaKey): number | null {
  const value = store.meta(key);
  return value === null ? null : Number(value);
}

/** Keeps the highest finalized block seen: a lagging gateway reports an older one. */
export function recordFinalized(
  store: BlockStore,
  finalized: number | null,
): void {
  const known = metaNumber(store, MetaKey.FINALIZED);
  if (finalized !== null && (known === null || finalized > known)) {
    store.setMeta(MetaKey.FINALIZED, String(finalized));
  }
}

/**
 * The source head is below the index tip. A syncing or lagging source is
 * behind, not reorged (design 4.1): only a synced source with another block
 * at a height the index holds is a reorg.
 * @returns True when the indexer should wait.
 */
export async function isSourceBehind(
  store: BlockStore,
  chain: ChainHead,
  range: BlockRange,
  fetch: (numbers: readonly number[]) => Promise<IndexedBlock[]>,
): Promise<boolean> {
  if (chain.isSyncing || chain.head < range.low) return true;
  const [block] = await fetch([chain.head]);
  return block.hash === store.blockAt(chain.head)?.hash;
}

/** The highest block the source and the index share, or the floor the walk stopped at. */
export type CommonBlock =
  | { readonly number: number }
  | { readonly number: null; readonly floor: number };

/**
 * Walks back from `start` to the highest block whose hash the source still
 * has. Never below the finalized block (before the merge: MAX_REORG_DEPTH
 * below the tip) or the index (design 4.1).
 * @param store - The index.
 * @param fetch - Reads the source's blocks.
 * @param start - The first height to compare.
 * @param range - The indexed range.
 * @returns The common block, or none above the floor.
 */
export async function findCommonBlock(
  store: BlockStore,
  fetch: (numbers: readonly number[]) => Promise<IndexedBlock[]>,
  start: number,
  range: BlockRange,
): Promise<CommonBlock> {
  const finalized = metaNumber(store, MetaKey.FINALIZED);
  const floor = Math.max(range.low, finalized ?? range.high - MAX_REORG_DEPTH);
  for (let top = start; top >= floor; top -= REORG_CHUNK_BLOCKS) {
    const sourceBlocks = await fetch(
      numbersBetween(Math.max(floor, top - REORG_CHUNK_BLOCKS + 1), top),
    );
    const common = sourceBlocks.findLast(
      (block) => block.hash === store.blockAt(block.number)?.hash,
    );
    if (common !== undefined) return { number: common.number };
  }
  return { number: null, floor };
}

/** What the status of an index is computed from. */
export interface StatusInputs {
  readonly range: BlockRange | null;
  readonly head: number | null;
  /** The lowest block this run indexes down to. */
  readonly target: number;
  readonly haltPhase: ExplorerIndexPhase | null;
  readonly isSourceReachable: boolean;
}

/** @returns The status the renderer shows: phase, range and progress toward the target. */
export function indexStatus(inputs: StatusInputs): ExplorerIndexStatus {
  const { range, head, target } = inputs;
  const isSynced =
    range !== null &&
    head !== null &&
    range.low <= target &&
    range.high >= head;
  let phase: ExplorerIndexPhase = ExplorerIndexPhase.INDEXING;
  if (inputs.haltPhase !== null) phase = inputs.haltPhase;
  else if (!inputs.isSourceReachable)
    phase = ExplorerIndexPhase.NODE_UNREACHABLE;
  else if (isSynced) phase = ExplorerIndexPhase.SYNCED;
  const indexed =
    range === null ? 0 : range.high - Math.max(range.low, target) + 1;
  const wanted = head === null ? 0 : head - target + 1;
  return {
    phase,
    lowestBlock: range?.low ?? null,
    highestBlock: range?.high ?? null,
    nodeHead: head,
    percent: wanted <= 0 ? 0 : Math.min(PERCENT, (indexed / wanted) * PERCENT),
  };
}
