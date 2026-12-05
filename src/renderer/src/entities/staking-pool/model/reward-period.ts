import type { PoolEventRecord, Position } from "./staking-pool.types";

/** Length of the "Earned last 30 days" window. */
export const RECENT_REWARD_DAYS = 30;
const SECONDS_PER_DAY = 86_400;

type Report = Extract<PoolEventRecord, { kind: "ReportApplied" }>;

interface ShareValue {
  readonly assets: bigint;
  readonly shares: bigint;
}

/**
 * Pool assets per share at a moment: the totals after the last report at or
 * before it, else the totals before the first report after it (a report
 * changes assets, not shares).
 */
function shareValueAt(
  reports: readonly Report[],
  atSeconds: number,
): ShareValue | null {
  const before = reports.filter((r) => r.timestamp <= atSeconds).at(-1);
  if (before) return { assets: before.totalAssets, shares: before.totalShares };
  const after = reports.find((r) => r.timestamp > atSeconds);
  if (!after) return null;
  return {
    assets: after.totalAssets - after.rewards,
    shares: after.totalShares,
  };
}

/**
 * Rewards over the last RECENT_REWARD_DAYS: the shares held now, valued now
 * minus valued at the share value when the window started. The window starts
 * at the first deposit when that is later. Shares bought or sold inside the
 * window are valued as if held all along, so it is an estimate then.
 * @param events - The account's pool events, with the pool's reports.
 * @param position - The account's position now.
 * @param nowSeconds - The time the position was read, in unix seconds.
 * @returns The change in wei; negative after losses, 0 when no report fell
 *   in the window.
 */
export function recentRewardsEarned(
  events: readonly PoolEventRecord[],
  position: Position,
  nowSeconds: number,
): bigint {
  const reports = events
    .filter((e): e is Report => e.kind === "ReportApplied")
    .filter((r) => r.totalShares > 0n)
    .sort((a, b) => a.timestamp - b.timestamp);
  const deposits = events
    .filter((e) => e.kind === "Deposited")
    .map((e) => e.timestamp);
  // No deposit in the history (older than it reaches): the window start wins.
  const firstDeposit = deposits.length > 0 ? Math.min(...deposits) : 0;
  const start = Math.max(
    nowSeconds - RECENT_REWARD_DAYS * SECONDS_PER_DAY,
    firstDeposit,
  );
  const startValue = shareValueAt(reports, start);
  const hasChange = reports.some((r) => r.timestamp > start);
  if (position.shares === 0n || !startValue || !hasChange) return 0n;
  return (
    position.assets - (position.shares * startValue.assets) / startValue.shares
  );
}
