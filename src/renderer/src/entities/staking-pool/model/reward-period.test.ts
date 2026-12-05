import { describe, expect, it } from "vitest";
import { RECENT_REWARD_DAYS, recentRewardsEarned } from "./reward-period";
import type { PoolEventRecord, Position } from "./staking-pool.types";

const CMU = 10n ** 18n;
const POOL = `0x${"1".repeat(40)}` as const;
const DAY = 86_400;
const NOW = 1_796_400_000;

const report = (
  ago: number,
  totalAssets: bigint,
  rewards: bigint,
  totalShares = 1_000n * CMU,
): PoolEventRecord => ({
  kind: "ReportApplied",
  refSlot: 1,
  rewards,
  totalAssets,
  totalShares,
  pool: POOL,
  timestamp: NOW - ago,
});

const deposited = (ago: number): PoolEventRecord => ({
  kind: "Deposited",
  assets: 100n * CMU,
  shares: 100n * CMU,
  pool: POOL,
  timestamp: NOW - ago,
});

// 100 shares; the share value is 1.10 now.
const position: Position = {
  shares: 100n * CMU,
  assets: 110n * CMU,
  costBasis: 100n * CMU,
  pendingWithdrawalShares: 0n,
  claimableAssets: 0n,
};

describe("recentRewardsEarned", () => {
  it("covers 30 days", () => {
    expect(RECENT_REWARD_DAYS).toBe(30);
  });

  it("values the shares held now at the share value 30 days ago", () => {
    const events = [
      deposited(90 * DAY),
      report(40 * DAY, 1_050n * CMU, 50n * CMU),
      report(10 * DAY, 1_100n * CMU, 50n * CMU),
    ];

    // Share value 1.05 at the window start (last report before it), 1.10 now.
    expect(recentRewardsEarned(events, position, NOW)).toBe(5n * CMU);
  });

  it("uses the value before the first report when none is older", () => {
    const events = [
      deposited(90 * DAY),
      report(20 * DAY, 1_060n * CMU, 60n * CMU),
      report(5 * DAY, 1_100n * CMU, 40n * CMU),
    ];

    // Before the 20-day report the pool held 1,000 for 1,000 shares.
    expect(recentRewardsEarned(events, position, NOW)).toBe(10n * CMU);
  });

  it("starts at the first deposit when that is inside the window", () => {
    const events = [
      report(40 * DAY, 1_000n * CMU, 0n),
      deposited(12 * DAY),
      report(15 * DAY, 1_080n * CMU, 80n * CMU),
      report(3 * DAY, 1_100n * CMU, 20n * CMU),
    ];

    // Joined at share value 1.08 (report 15 days ago), not 1.00.
    expect(recentRewardsEarned(events, position, NOW)).toBe(2n * CMU);
  });

  it("is negative after a loss in the window", () => {
    const events = [
      deposited(90 * DAY),
      report(40 * DAY, 1_150n * CMU, 50n * CMU),
      report(2 * DAY, 1_100n * CMU, -50n * CMU),
    ];

    expect(recentRewardsEarned(events, position, NOW)).toBe(-5n * CMU);
  });

  it("is zero when no report changed the share value in the window", () => {
    const events = [deposited(90 * DAY), report(40 * DAY, 1_100n * CMU, 0n)];

    expect(recentRewardsEarned(events, position, NOW)).toBe(0n);
    expect(recentRewardsEarned([], position, NOW)).toBe(0n);
  });

  it("uses the window start when the history holds no deposit", () => {
    const events = [report(10 * DAY, 1_100n * CMU, 100n * CMU)];

    expect(recentRewardsEarned(events, position, NOW)).toBe(10n * CMU);
  });

  it("is zero without shares", () => {
    const events = [report(5 * DAY, 1_100n * CMU, 100n * CMU)];
    const empty = { ...position, shares: 0n, assets: 0n };

    expect(recentRewardsEarned(events, empty, NOW)).toBe(0n);
  });
});
