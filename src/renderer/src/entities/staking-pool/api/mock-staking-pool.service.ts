import {
  PoolErrorName,
  WithdrawalStatus,
  type Address,
  type PoolInfo,
  type Position,
} from "../model/staking-pool.types";
import type { MockPoolState } from "./mock-fixtures";
import {
  assertCanDeposit,
  findPool,
  newTicket,
  positionFrom,
  recordEvent,
  toAssets,
  toPoolInfo,
  toShares,
} from "./mock-pool-state";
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
    return { pools: page.map(toPoolInfo), total: this.pools.length };
  }

  async getPool(pool: Address): Promise<PoolInfo> {
    return toPoolInfo(this.find(pool));
  }

  async poolSummary(pool: Address) {
    return structuredClone(this.find(pool).summary);
  }

  async positionOf(pool: Address, _account: Address): Promise<Position> {
    return positionFrom(this.find(pool));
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
    return toShares(this.find(pool), assets);
  }

  async eventsOf(pool: Address, _account: Address) {
    return [...this.find(pool).events].sort(
      (a, b) => b.timestamp - a.timestamp,
    );
  }

  async deposit({ pool, assets }: DepositRequest) {
    const state = this.find(pool);
    const { summary } = state;
    assertCanDeposit(state, assets);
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
    recordEvent(
      state,
      { kind: "Deposited", assets, shares },
      this.nowSeconds(),
    );
    return { shares };
  }

  async requestWithdraw({ pool, shares }: WithdrawRequest) {
    const state = this.find(pool);
    const held = state.position?.shares ?? 0n;
    if (shares === 0n) throw new PoolError(PoolErrorName.ZERO_SHARES);
    if (!state.position || shares > held) {
      throw new PoolError(PoolErrorName.INSUFFICIENT_SHARES, [held, shares]);
    }
    const maxAssets = toAssets(state, shares);
    const requestId = state.nextRequestId;
    state.nextRequestId += 1n;
    state.position = {
      shares: held - shares,
      costBasis:
        state.position.costBasis - (state.position.costBasis * shares) / held,
    };
    state.tickets.push(
      newTicket(state, {
        id: requestId,
        shares,
        maxAssets,
        requestedAt: this.nowSeconds(),
      }),
    );
    state.summary = {
      ...state.summary,
      pendingWithdrawalAssets:
        state.summary.pendingWithdrawalAssets + maxAssets,
    };
    recordEvent(
      state,
      {
        kind: "WithdrawalRequested",
        requestId,
        shares,
        maxAssets,
      },
      this.nowSeconds(),
    );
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
    recordEvent(
      state,
      {
        kind: "WithdrawalClaimed",
        requestId,
        assets: found.assets,
      },
      this.nowSeconds(),
    );
    return { assets: found.assets };
  }

  private find(pool: Address): MockPoolState {
    return findPool(this.pools, pool);
  }
}
