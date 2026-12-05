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
import { createMockState } from "./mock-scenario";
import {
  PoolError,
  type ClaimRequest,
  type DepositRequest,
  type PoolPage,
  type StakingPoolService,
  type WithdrawRequest,
} from "./staking-pool.service";

/** Largest page getPools accepts, like the registry's maxPageSize. */
export const MOCK_MAX_PAGE_SIZE = 50;
const MS_PER_SECOND = 1000;

const sum = (values: readonly bigint[]): bigint =>
  values.reduce((total, value) => total + value, 0n);

/**
 * In-memory StakingPoolService for the app until the pool contracts ship.
 * Deterministic: it starts from createMockState() and changes only through
 * deposit, requestWithdraw and claim, which simulate the contract rules and
 * never send a transaction. Single-user: every account sees the one mock
 * position, answered with its own address as the owner.
 */
export class MockStakingPoolService implements StakingPoolService {
  readonly source = "mock";
  private readonly pools: MockPoolState[] = createMockState();

  /** @param nowSeconds - Clock for new events and tickets; tests pass a fixed one. */
  constructor(
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / MS_PER_SECOND),
  ) {}

  async getPools(offset: number, limit: number): Promise<PoolPage> {
    if (limit > MOCK_MAX_PAGE_SIZE) {
      throw new PoolError(PoolErrorName.PAGE_LIMIT_TOO_LARGE, [limit]);
    }
    const page = this.pools.slice(offset, offset + limit);
    return { pools: page.map((p) => this.info(p)), total: this.pools.length };
  }

  async getPool(pool: Address): Promise<PoolInfo> {
    return this.info(this.find(pool));
  }

  async poolSummary(pool: Address) {
    return structuredClone(this.find(pool).summary);
  }

  async positionOf(pool: Address, _account: Address): Promise<Position> {
    const state = this.find(pool);
    const shares = state.position?.shares ?? 0n;
    const tickets = state.tickets;
    const withStatus = (status: WithdrawalStatus) =>
      tickets.filter((t) => t.status === status);
    return {
      shares,
      assets: this.toAssets(state, shares),
      costBasis: state.position?.costBasis ?? 0n,
      pendingWithdrawalShares: sum(
        withStatus(WithdrawalStatus.PENDING).map((t) => t.shares),
      ),
      claimableAssets: sum(
        withStatus(WithdrawalStatus.FINALIZED).map((t) => t.assets),
      ),
    };
  }

  async withdrawalRequestsOf(pool: Address, account: Address) {
    return this.find(pool)
      .tickets.map((t) => ({ ...t, owner: account }))
      .sort((a, b) => (a.id > b.id ? -1 : 1));
  }

  async lastFinalizedCumulativeMaxAssets(pool: Address) {
    return this.find(pool).lastFinalizedCumulativeMaxAssets;
  }

  async heldReport(pool: Address) {
    return structuredClone(this.find(pool).heldReport);
  }

  async forcedExits(pool: Address) {
    return { ...this.find(pool).forcedExits };
  }

  async convertToShares(pool: Address, assets: bigint) {
    const { totalAssets, totalShares } = this.find(pool).summary;
    return totalAssets === 0n ? assets : (assets * totalShares) / totalAssets;
  }

  async eventsOf(pool: Address, _account: Address) {
    return [...this.find(pool).events].sort(
      (a, b) => b.timestamp - a.timestamp,
    );
  }

  async deposit({ pool, assets }: DepositRequest) {
    const state = this.find(pool);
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
    const shares = await this.convertToShares(pool, assets);
    state.summary = {
      ...summary,
      totalAssets: summary.totalAssets + assets,
      totalShares: summary.totalShares + shares,
      bufferedAssets: summary.bufferedAssets + assets,
    };
    const position = state.position ?? { shares: 0n, costBasis: 0n };
    state.position = {
      shares: position.shares + shares,
      costBasis: position.costBasis + assets,
    };
    this.record(state, { kind: "Deposited", assets, shares });
    return { shares };
  }

  async requestWithdraw({ pool, shares }: WithdrawRequest) {
    const state = this.find(pool);
    const held = state.position?.shares ?? 0n;
    if (shares === 0n) throw new PoolError(PoolErrorName.ZERO_SHARES);
    if (!state.position || shares > held) {
      throw new PoolError(PoolErrorName.INSUFFICIENT_SHARES, [held, shares]);
    }
    const maxAssets = this.toAssets(state, shares);
    const queueEnd = state.tickets.reduce(
      (end, t) => (t.cumulativeMaxAssets > end ? t.cumulativeMaxAssets : end),
      state.lastFinalizedCumulativeMaxAssets,
    );
    const requestId = state.nextRequestId;
    state.nextRequestId += 1n;
    state.position = {
      shares: held - shares,
      costBasis:
        state.position.costBasis - (state.position.costBasis * shares) / held,
    };
    state.tickets.push(this.newTicket(requestId, shares, maxAssets, queueEnd));
    state.summary = {
      ...state.summary,
      pendingWithdrawalAssets:
        state.summary.pendingWithdrawalAssets + maxAssets,
    };
    this.record(state, {
      kind: "WithdrawalRequested",
      requestId,
      shares,
      maxAssets,
    });
    return { requestId };
  }

  async claim({ pool, requestId }: ClaimRequest) {
    const state = this.find(pool);
    const index = state.tickets.findIndex((t) => t.id === requestId);
    if (index === -1) {
      throw new PoolError(PoolErrorName.UNKNOWN_REQUEST, [requestId]);
    }
    const found = state.tickets[index];
    if (found.status !== WithdrawalStatus.FINALIZED) {
      throw new PoolError(PoolErrorName.INVALID_REQUEST_STATUS, [
        requestId,
        found.status,
      ]);
    }
    state.tickets[index] = { ...found, status: WithdrawalStatus.CLAIMED };
    state.summary = {
      ...state.summary,
      reservedAssets: state.summary.reservedAssets - found.assets,
    };
    this.record(state, {
      kind: "WithdrawalClaimed",
      requestId,
      assets: found.assets,
    });
    return { assets: found.assets };
  }

  private find(pool: Address): MockPoolState {
    const state = this.pools.find(
      (p) => p.info.pool.toLowerCase() === pool.toLowerCase(),
    );
    if (!state) throw new PoolError(PoolErrorName.UNKNOWN_POOL, [pool]);
    return state;
  }

  private info({ info, summary }: MockPoolState): PoolInfo {
    return {
      ...info,
      commissionBps: summary.commissionBps,
      totalAssets: summary.totalAssets,
      totalShares: summary.totalShares,
      isDepositsPaused: summary.depositsPaused,
      stakedValidators: summary.stakedValidators,
    };
  }

  private toAssets({ summary }: MockPoolState, shares: bigint): bigint {
    if (summary.totalShares === 0n) return shares;
    return (shares * summary.totalAssets) / summary.totalShares;
  }

  private newTicket(
    id: bigint,
    shares: bigint,
    maxAssets: bigint,
    queueEnd: bigint,
  ): WithdrawalRequest {
    return {
      id,
      owner: `0x${"0".repeat(40)}`,
      status: WithdrawalStatus.PENDING,
      shares,
      maxAssets,
      assets: 0n,
      cumulativeMaxAssets: queueEnd + maxAssets,
      requestedAt: this.nowSeconds(),
      finalizedAt: 0,
    };
  }

  private record(state: MockPoolState, event: PoolEvent): void {
    state.events.push({
      ...event,
      pool: state.info.pool,
      timestamp: this.nowSeconds(),
    });
  }
}
