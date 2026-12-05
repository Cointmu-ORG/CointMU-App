import { describe, expect, it } from "vitest";
import {
  averageBlockTimeSeconds,
  txCountsOldestFirst,
} from "./recent-block-stats";

const block = (number: number, timestamp: number, txCount = 0) => ({
  number,
  timestamp,
  txCount,
});

describe("averageBlockTimeSeconds", () => {
  it("averages the gaps between the newest and the oldest block", () => {
    const blocks = [block(12, 1_036), block(11, 1_030), block(10, 1_000)];

    expect(averageBlockTimeSeconds(blocks)).toBe(18);
  });

  it("does not depend on the order the blocks arrive in", () => {
    const blocks = [block(10, 1_000), block(12, 1_036), block(11, 1_030)];

    expect(averageBlockTimeSeconds(blocks)).toBe(18);
  });

  it("is null with fewer than two blocks", () => {
    expect(averageBlockTimeSeconds([])).toBeNull();
    expect(averageBlockTimeSeconds([block(1, 100)])).toBeNull();
  });
});

describe("txCountsOldestFirst", () => {
  it("lists each block's transaction count from the oldest block", () => {
    const blocks = [block(12, 3, 7), block(10, 1, 2), block(11, 2, 0)];

    expect(txCountsOldestFirst(blocks)).toEqual([2, 0, 7]);
  });
});
