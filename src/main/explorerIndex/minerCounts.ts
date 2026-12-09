import type { DatabaseSync, StatementSync } from "node:sqlite";
import type { BlockRange } from "./indexedBlock";

const SECONDS_PER_DAY = 86_400;

/** What the counts read from the store besides their own statements. */
export interface MinerCountReads {
  readonly range: () => BlockRange | null;
  readonly timestampAt: (number: number) => number | null;
}

/**
 * Per-miner block counts of the explorer index: read-only queries over the
 * per-day table plus the blocks of the first, partial day.
 */
export class MinerCounts {
  private readonly countSince: StatementSync;
  private readonly countBetween: StatementSync;

  constructor(
    db: DatabaseSync,
    private readonly reads: MinerCountReads,
  ) {
    this.countSince = db.prepare(
      `SELECT m.address AS address, SUM(d.blocks) AS blocks FROM miner_days d
       JOIN miners m ON m.id = d.miner_id WHERE d.day > ? GROUP BY d.miner_id`,
    );
    this.countBetween = db.prepare(
      `SELECT m.address AS address, COUNT(*) AS blocks FROM blocks b
       JOIN miners m ON m.id = b.miner_id
       WHERE b.number BETWEEN ? AND ? AND b.number > 0 GROUP BY b.miner_id`,
    );
  }

  /**
   * Counts mined blocks per miner with a timestamp at or after `since`, from
   * the per-day counts plus the blocks of the first, partial day.
   * @param since - Unix seconds; 0 for all time.
   * @returns Blocks per lowercase miner address, genesis excluded.
   */
  countByMiner(since: number): Map<string, number> {
    const counts = new Map<string, number>();
    const range = this.reads.range();
    if (range === null) return counts;
    const sinceDay = Math.floor(since / SECONDS_PER_DAY);
    const add = (rows: unknown[]): void => {
      for (const row of rows as { address: string; blocks: number }[]) {
        counts.set(row.address, (counts.get(row.address) ?? 0) + row.blocks);
      }
    };
    add(this.countSince.all(sinceDay));
    const first = this.firstAtOrAfter(since, range);
    const nextDay = this.firstAtOrAfter(
      (sinceDay + 1) * SECONDS_PER_DAY,
      range,
    );
    if (first < nextDay) add(this.countBetween.all(first, nextDay - 1));
    return counts;
  }

  /**
   * Binary search for the first indexed block at or after a time. Valid because
   * consensus requires each block's timestamp to exceed its parent's.
   * @returns That block number, or range.high + 1 when every block is older.
   */
  private firstAtOrAfter(timestamp: number, range: BlockRange): number {
    let low = range.low;
    let high = range.high + 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const blockTime = this.reads.timestampAt(mid);
      if (blockTime !== null && blockTime >= timestamp) high = mid;
      else low = mid + 1;
    }
    return low;
  }
}
