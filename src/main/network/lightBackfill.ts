/** How far back light mode reads history on a first scan (N13): 7 days. */
export const LIGHT_FIRST_BACKFILL_SECONDS = 604_800;

/**
 * Finds the first block not older than a time, by binary search over block
 * timestamps (they never decrease). Phase 6 reuses it for the explorer index.
 * @param targetSeconds - Unix time the block must not be older than.
 * @param head - The highest block to consider.
 * @param readTimestamp - Reads one block's timestamp; rejects on an RPC error.
 * @returns The lowest block in [0, head] with timestamp >= targetSeconds, or
 *   head when none is.
 */
export async function firstBlockAtOrAfter(
  targetSeconds: number,
  head: number,
  readTimestamp: (block: number) => Promise<number>,
): Promise<number> {
  let low = 0;
  let high = head;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if ((await readTimestamp(mid)) >= targetSeconds) high = mid;
    else low = mid + 1;
  }
  return low;
}

/**
 * @param head - The current head block.
 * @param readTimestamp - Reads one block's timestamp.
 * @returns The first block of the last LIGHT_FIRST_BACKFILL_SECONDS before
 *   the head: where light mode's first scan starts.
 */
export async function recentHistoryStart(
  head: number,
  readTimestamp: (block: number) => Promise<number>,
): Promise<number> {
  const headSeconds = await readTimestamp(head);
  return firstBlockAtOrAfter(
    headSeconds - LIGHT_FIRST_BACKFILL_SECONDS,
    head,
    readTimestamp,
  );
}
