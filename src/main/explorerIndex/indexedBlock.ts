/** Keys of the index meta table (design 4.3). */
export const MetaKey = {
  GENESIS_HASH: "genesisHash",
  /** Every row at or below this block is final. */
  FINALIZED: "finalizedNumber",
  /** The first PoS block. */
  MERGE_BLOCK: "mergeBlockNumber",
  /** Light mode backfills no lower than this (N13): set when it seeds an empty index. */
  LIGHT_FLOOR: "lightBackfillFloor",
} as const;
export type MetaKey = (typeof MetaKey)[keyof typeof MetaKey];

/** One post-merge withdrawal; the address is lowercase 0x hex. */
export interface Withdrawal {
  /** The withdrawal's own index, counted across the chain. */
  readonly index: number;
  readonly validatorIndex: number;
  readonly address: string;
  readonly amountGwei: number;
}

/** The block header fields the explorer index keeps. Hashes and miner are lowercase 0x hex. */
export interface IndexedBlock {
  readonly number: number;
  readonly hash: string;
  readonly parentHash: string;
  /** Unix seconds. */
  readonly timestamp: number;
  /** The coinbase: the miner before the merge, the fee recipient after it. */
  readonly miner: string;
  /** Decimal; "0" after the merge; null when the source did not send it. */
  readonly difficulty: string | null;
  /** 0x hex, 8 bytes; null when the source did not send it. */
  readonly nonce: string | null;
  readonly withdrawals: readonly Withdrawal[];
}

/** The profile's beacon timing (N12). */
export interface SlotTiming {
  /** Unix seconds of beacon slot 0. */
  readonly beaconGenesisTime: number;
  readonly slotSeconds: number;
}

/**
 * @param timing - The profile's beacon timing, or null when not pinned.
 * @returns The slot of a block: (timestamp − beaconGenesisTime) / slot
 *   duration, for PoS blocks (difficulty "0") only; null otherwise.
 */
export function slotCalculator(
  timing: SlotTiming | null,
): (block: IndexedBlock) => number | null {
  return (block) => {
    if (timing === null || block.difficulty !== "0") return null;
    if (block.timestamp < timing.beaconGenesisTime) return null;
    return Math.floor(
      (block.timestamp - timing.beaconGenesisTime) / timing.slotSeconds,
    );
  };
}

/** A contiguous run of indexed block numbers. */
export interface BlockRange {
  readonly low: number;
  readonly high: number;
}
