import { describe, expect, it } from "vitest";
import {
  firstBlockAtOrAfter,
  LIGHT_FIRST_BACKFILL_SECONDS,
  recentHistoryStart,
} from "./lightBackfill";

const TIMESTAMPS = [0, 10, 20, 30, 40];
const HEAD = TIMESTAMPS.length - 1;

function chain(): {
  readTimestamp: (block: number) => Promise<number>;
  reads: number[];
} {
  const reads: number[] = [];
  return {
    reads,
    readTimestamp: async (block) => {
      reads.push(block);
      return TIMESTAMPS[block] ?? Number.NaN;
    },
  };
}

describe("firstBlockAtOrAfter", () => {
  it.each([
    [25, 3],
    [0, 0],
    [20, 2],
    [50, HEAD],
    [-1, 0],
  ])("target %i gives block %i", async (target, block) => {
    const { readTimestamp, reads } = chain();

    expect(await firstBlockAtOrAfter(target, HEAD, readTimestamp)).toBe(block);
    // ceil(log2(head + 1)) + 1 reads at most.
    expect(reads.length).toBeLessThanOrEqual(4);
  });

  it("returns 0 on a chain of only genesis", async () => {
    expect(await firstBlockAtOrAfter(100, 0, chain().readTimestamp)).toBe(0);
  });

  it("recentHistoryStart finds the first block of the last 7 days", async () => {
    const day = 86_400;
    const times = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => d * day);
    const read = async (block: number): Promise<number> => times[block] ?? 0;

    // Head at day 9: day 2 is exactly 7 days back.
    expect(await recentHistoryStart(9, read)).toBe(2);
  });

  it("covers 7 days", () => {
    expect(LIGHT_FIRST_BACKFILL_SECONDS).toBe(7 * 24 * 60 * 60);
  });
});
