import {
  PoolErrorName,
  WithdrawalStatus,
  type Address,
  type PoolEvent,
  type PoolInfo,
  type Position,
  type WithdrawalRequest,
} from "../model/staking-pool.types";
import type { MockPoolState } from "./mock-fixtures";
import { PoolError } from "./staking-pool.service";

/** Pure reads and helpers over MockPoolState for MockStakingPoolService. */

const sum = (values: readonly bigint[]): bigint =>
  values.reduce((total, value) => total + value, 0n);

/** @throws PoolError UNKNOWN_POOL when no pool has this address. */
export function findPool(
  pools: readonly MockPoolState[],
  pool: Address,
): MockPoolState {
  const state = pools.find(
    (p) => p.info.pool.toLowerCase() === pool.toLowerCase(),
  );
  if (!state) throw new PoolError(PoolErrorName.UNKNOWN_POOL, [pool]);
  return state;
}

/** @throws PoolError with the pool contract's revert for a refused deposit. */
export function assertCanDeposit(state: MockPoolState, assets: bigint): void {
  const { summary } = state;
  if (assets === 0n) throw new PoolError(PoolErrorName.ZERO_AMOUNT);
  if (summary.depositsPaused) {
    throw new PoolError(PoolErrorName.DEPOSITS_PAUSED);
  }
  if (summary.isReportHeld) {
    throw new PoolError(PoolErrorName.REPORT_IS_HELD, [
      state.heldReport?.refSlot,
    ]);
  }
  if (assets < summary.minDeposit) {
    throw new PoolError(PoolErrorName.DEPOSIT_TOO_SMALL, [
      assets,
      summary.minDeposit,
    ]);
  }
}

export function toPoolInfo({ info, summary }: MockPoolState): PoolInfo {
  return {
    ...info,
    commissionBps: summary.commissionBps,
    totalAssets: summary.totalAssets,
    totalShares: summary.totalShares,
    isDepositsPaused: summary.depositsPaused,
    stakedValidators: summary.stakedValidators,
  };
}

export function toAssets({ summary }: MockPoolState, shares: bigint): bigint {
  if (summary.totalShares === 0n) return shares;
  return (shares * summary.totalAssets) / summary.totalShares;
}

export function toShares({ summary }: MockPoolState, assets: bigint): bigint {
  const { totalAssets, totalShares } = summary;
  return totalAssets === 0n ? assets : (assets * totalShares) / totalAssets;
}

export function positionFrom(state: MockPoolState): Position {
  const shares = state.position?.shares ?? 0n;
  const withStatus = (status: WithdrawalStatus) =>
    state.tickets.filter((t) => t.status === status);
  return {
    shares,
    assets: toAssets(state, shares),
    costBasis: state.position?.costBasis ?? 0n,
    pendingWithdrawalShares: sum(
      withStatus(WithdrawalStatus.PENDING).map((t) => t.shares),
    ),
    claimableAssets: sum(
      withStatus(WithdrawalStatus.FINALIZED).map((t) => t.assets),
    ),
  };
}

export interface NewTicket {
  id: bigint;
  shares: bigint;
  maxAssets: bigint;
  requestedAt: number;
}

/** @returns A pending ticket queued after every ticket the pool holds. */
export function newTicket(
  state: MockPoolState,
  ticket: NewTicket,
): WithdrawalRequest {
  const queueEnd = state.tickets.reduce(
    (end, t) => (t.cumulativeMaxAssets > end ? t.cumulativeMaxAssets : end),
    state.lastFinalizedCumulativeMaxAssets,
  );
  return {
    id: ticket.id,
    owner: `0x${"0".repeat(40)}`,
    status: WithdrawalStatus.PENDING,
    shares: ticket.shares,
    maxAssets: ticket.maxAssets,
    assets: 0n,
    cumulativeMaxAssets: queueEnd + ticket.maxAssets,
    requestedAt: ticket.requestedAt,
    finalizedAt: 0,
  };
}

export function recordEvent(
  state: MockPoolState,
  event: PoolEvent,
  timestamp: number,
): void {
  state.events.push({ ...event, pool: state.info.pool, timestamp });
}
