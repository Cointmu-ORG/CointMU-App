/** The block fields the dashboard's network figures need. */
interface RecentBlock {
  readonly number: number;
  /** Unix seconds. */
  readonly timestamp: number;
  readonly txCount: number;
}

const byNumber = (a: RecentBlock, b: RecentBlock): number =>
  a.number - b.number;

/**
 * Measures the block time over the recent blocks the node returned.
 * @param blocks - Recent blocks, in any order.
 * @returns The average seconds between blocks, or null with fewer than two.
 */
function averageBlockTimeSeconds(
  blocks: readonly RecentBlock[],
): number | null {
  if (blocks.length < 2) return null;
  const sorted = [...blocks].sort(byNumber);
  const oldest = sorted[0];
  const newest = sorted[sorted.length - 1];
  return (
    (newest.timestamp - oldest.timestamp) / (newest.number - oldest.number)
  );
}

/**
 * @param blocks - Recent blocks, in any order.
 * @returns Each block's transaction count, oldest block first.
 */
function txCountsOldestFirst(blocks: readonly RecentBlock[]): number[] {
  return [...blocks].sort(byNumber).map((block) => block.txCount);
}

export { averageBlockTimeSeconds, txCountsOldestFirst };
export type { RecentBlock };
