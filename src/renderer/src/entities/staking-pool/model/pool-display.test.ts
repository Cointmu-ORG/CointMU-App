import { describe, expect, it } from "vitest";
import {
  PoolBadge,
  canDeposit,
  formatBps,
  formatPoolShare,
  poolBadgeOf,
  queueAheadOf,
  rewardRowsOf,
  rewardsEarned,
} from "./pool-display";
import { PoolStatus, type PoolEventRecord } from "./staking-pool.types";

const CMU = 10n ** 18n;
const POOL = `0x${"1".repeat(40)}` as const;

describe("poolBadgeOf", () => {
  it.each([
    [PoolStatus.DELISTED, true, true, PoolBadge.DELISTED],
    [PoolStatus.CLOSED, true, true, PoolBadge.CLOSED],
    [PoolStatus.ACTIVE, true, true, PoolBadge.REPORT_HELD],
    [PoolStatus.ACTIVE, true, false, PoolBadge.DEPOSITS_PAUSED],
    [PoolStatus.ACTIVE, false, false, PoolBadge.ACCEPTING],
  ] as const)(
    "status %s, paused %s, held %s shows %s",
    (status, isDepositsPaused, isHeld, badge) => {
      expect(poolBadgeOf({ status, isDepositsPaused }, isHeld)).toBe(badge);
    },
  );
});

describe("canDeposit", () => {
  const open = { depositsPaused: false, isReportHeld: false };

  it("allows an active, open pool only", () => {
    expect(canDeposit(PoolStatus.ACTIVE, open)).toBe(true);
    expect(canDeposit(PoolStatus.CLOSED, open)).toBe(false);
    expect(canDeposit(PoolStatus.ACTIVE, { ...open, isReportHeld: true })).toBe(
      false,
    );
    expect(
      canDeposit(PoolStatus.ACTIVE, { ...open, depositsPaused: true }),
    ).toBe(false);
  });
});

describe("formatting", () => {
  it("formats commission and pool share", () => {
    expect(formatBps(500)).toBe("5.0%");
    expect(formatPoolShare(288n * CMU, 180_000n * CMU)).toBe("0.16%");
    expect(formatPoolShare(1n, 0n)).toBe("0.00%");
  });
});

describe("rewardsEarned", () => {
  const position = {
    shares: 0n,
    costBasis: 280n * CMU,
    pendingWithdrawalShares: 0n,
    claimableAssets: 0n,
  };

  it("is position value minus net deposits, losses negative", () => {
    expect(rewardsEarned({ ...position, assets: 291n * CMU })).toBe(11n * CMU);
    expect(rewardsEarned({ ...position, assets: 270n * CMU })).toBe(-10n * CMU);
  });
});

describe("queueAheadOf", () => {
  it("counts CMU queued before the ticket, never below zero", () => {
    const ticket = { cumulativeMaxAssets: 6_440n * CMU, maxAssets: 200n * CMU };

    expect(queueAheadOf(ticket, 5_000n * CMU)).toBe(1_240n * CMU);
    expect(queueAheadOf(ticket, 7_000n * CMU)).toBe(0n);
  });
});

describe("rewardRowsOf", () => {
  const report = (timestamp: number, rewards: bigint): PoolEventRecord => ({
    kind: "ReportApplied",
    refSlot: timestamp,
    rewards,
    totalAssets: 1_000n * CMU,
    totalShares: 1_000n * CMU,
    pool: POOL,
    timestamp,
  });

  it("gives each report's value change pro rata, newest first", () => {
    const rows = rewardRowsOf(
      [
        report(1, 10n * CMU),
        { kind: "Deposited", assets: 1n, shares: 1n, pool: POOL, timestamp: 3 },
        report(2, -5n * CMU),
      ],
      100n * CMU,
    );

    expect(rows.map((r) => [r.timestamp, r.amount])).toEqual([
      [2, -5n * 10n ** 17n],
      [1, CMU],
    ]);
  });
});
