import {
  PoolStatus,
  type PoolEventRecord,
  type PoolInfo,
  type PoolSummary,
  type Position,
  type WithdrawalRequest,
} from "./staking-pool.types";

/** The one status badge a pool shows; the first that applies wins. */
export const PoolBadge = {
  DELISTED: "delisted",
  CLOSED: "closed",
  REPORT_HELD: "reportHeld",
  DEPOSITS_PAUSED: "depositsPaused",
  ACCEPTING: "accepting",
} as const;
export type PoolBadge = (typeof PoolBadge)[keyof typeof PoolBadge];

const BPS_PER_PERCENT = 100;
const PERCENT_DECIMALS = 1;
const SHARE_DECIMALS = 2;
const PERCENT_SCALE = 10n ** BigInt(2 + SHARE_DECIMALS);

/**
 * @param info - The registry row.
 * @param isReportHeld - From the pool summary.
 * @returns The badge to show: delisted, closed, report held, paused, else accepting.
 */
export function poolBadgeOf(
  info: Pick<PoolInfo, "status" | "isDepositsPaused">,
  isReportHeld: boolean,
): PoolBadge {
  if (info.status === PoolStatus.DELISTED) return PoolBadge.DELISTED;
  if (info.status === PoolStatus.CLOSED) return PoolBadge.CLOSED;
  if (isReportHeld) return PoolBadge.REPORT_HELD;
  if (info.isDepositsPaused) return PoolBadge.DEPOSITS_PAUSED;
  return PoolBadge.ACCEPTING;
}

/** A deposit would go through: listed as active, not paused, no held report. */
export function canDeposit(
  status: PoolStatus,
  summary: Pick<PoolSummary, "depositsPaused" | "isReportHeld">,
): boolean {
  return (
    status === PoolStatus.ACTIVE &&
    !summary.depositsPaused &&
    !summary.isReportHeld
  );
}

/** @returns 500 bps as "5.0%". */
export function formatBps(bps: number): string {
  return `${(bps / BPS_PER_PERCENT).toFixed(PERCENT_DECIMALS)}%`;
}

/**
 * @returns The account's share of the pool as "0.16%"; "0.00%" for an empty pool.
 */
export function formatPoolShare(shares: bigint, totalShares: bigint): string {
  if (totalShares === 0n) return `${(0).toFixed(SHARE_DECIMALS)}%`;
  const scaled = (shares * PERCENT_SCALE) / totalShares;
  const divisor = 10n ** BigInt(SHARE_DECIMALS);
  const fraction = (scaled % divisor).toString().padStart(SHARE_DECIMALS, "0");
  return `${scaled / divisor}.${fraction}%`;
}

/**
 * Rewards build up in the share value; there is no separate claim.
 * @returns Position value minus net deposits; negative after losses.
 */
export function rewardsEarned(position: Position): bigint {
  return position.assets - position.costBasis;
}

/**
 * @param ticket - A pending withdrawal request.
 * @param lastFinalizedCumulative - lastFinalizedCumulativeMaxAssets().
 * @returns CMU (wei) queued ahead of it, never negative.
 */
export function queueAheadOf(
  ticket: Pick<WithdrawalRequest, "cumulativeMaxAssets" | "maxAssets">,
  lastFinalizedCumulative: bigint,
): bigint {
  const ahead =
    ticket.cumulativeMaxAssets - ticket.maxAssets - lastFinalizedCumulative;
  return ahead > 0n ? ahead : 0n;
}

export interface RewardRow {
  readonly refSlot: number;
  readonly timestamp: number;
  /** The account's part of the report's value change, in wei. */
  readonly amount: bigint;
}

/**
 * One row per applied report: the account's part of the pool value change,
 * pro rata to the shares it holds now (an estimate for older reports).
 * @returns Newest first.
 */
export function rewardRowsOf(
  events: readonly PoolEventRecord[],
  shares: bigint,
): RewardRow[] {
  const rows: RewardRow[] = [];
  for (const event of events) {
    if (event.kind !== "ReportApplied" || event.totalShares === 0n) continue;
    rows.push({
      refSlot: event.refSlot,
      timestamp: event.timestamp,
      amount: (event.rewards * shares) / event.totalShares,
    });
  }
  return rows.sort((a, b) => b.timestamp - a.timestamp);
}
